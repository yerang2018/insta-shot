import CoreGraphics
import CoreVideo
import Foundation
import ImageIO
import Vision

/// 사진이나 카메라 장면에서 사람 틀과 관절을 읽는 "눈".
/// 아이폰 앱과 맥북 도구(scripts/extract-observations)가 이 파일을 똑같이 쓴다.
/// 그래서 이 파일은 Vision 말고 앱 전용 기능(Nitro, VisionCamera)을 쓰지 않는다.
enum PoseReader {
  static let joints: [(name: String, key: VNHumanBodyPoseObservation.JointName)] = [
    ("nose", .nose),
    ("leftShoulder", .leftShoulder),
    ("rightShoulder", .rightShoulder),
    ("leftElbow", .leftElbow),
    ("rightElbow", .rightElbow),
    ("leftWrist", .leftWrist),
    ("rightWrist", .rightWrist),
    ("leftHip", .leftHip),
    ("rightHip", .rightHip),
    ("leftKnee", .leftKnee),
    ("rightKnee", .rightKnee),
    ("leftAnkle", .leftAnkle),
    ("rightAnkle", .rightAnkle),
  ]

  struct Joint {
    let x: Double
    let y: Double
    let confidence: Double
  }

  /// 좌표는 모두 0~1, 왼쪽 위가 (0, 0).
  struct Reading {
    let frameAspect: Double
    let person: CGRect?
    /// `joints`와 같은 순서. 못 찾은 관절은 nil.
    let landmarks: [Joint?]

    /// 앱으로 넘기는 숫자 줄: [가로÷세로, 사람 있음(0/1), x, y, 너비, 높이, 관절 13개 x (x, y, 자신감)]
    var values: [Double] {
      let box = person ?? .zero
      let head = [frameAspect, person == nil ? 0 : 1, box.minX, box.minY, box.width, box.height].map { Double($0) }
      return head + landmarks.flatMap { [$0?.x ?? 0, $0?.y ?? 0, $0?.confidence ?? 0] }
    }
  }

  enum ReadError: LocalizedError {
    case unreadableImage(String)
    var errorDescription: String? {
      switch self {
      case .unreadableImage(let path): return "사진을 열 수 없어요: \(path)"
      }
    }
  }

  private static let minJointConfidence: Float = 0.3

  /// 사진 파일 한 장을 읽는다. 휴대폰 사진의 회전 정보(EXIF)를 적용한 뒤의 좌표를 돌려준다.
  static func read(fileURL: URL) throws -> Reading {
    guard let source = CGImageSourceCreateWithURL(fileURL as CFURL, nil),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 2048,
          ] as CFDictionary) else {
      throw ReadError.unreadableImage(fileURL.path)
    }
    let aspect = Double(image.width) / Double(image.height)
    let handler = VNImageRequestHandler(cgImage: image, orientation: .up, options: [:])
    return try read(handler: handler, frameAspect: aspect, segmentation: .accurate)
  }

  /// `frameAspect`는 회전을 적용한 뒤의 가로 ÷ 세로.
  static func read(
    handler: VNImageRequestHandler,
    frameAspect: Double,
    segmentation: VNGeneratePersonSegmentationRequest.QualityLevel
  ) throws -> Reading {
    let poseRequest = VNDetectHumanBodyPoseRequest()
    let bodyRequest = VNDetectHumanRectanglesRequest()
    bodyRequest.upperBodyOnly = false
    let maskRequest = VNGeneratePersonSegmentationRequest()
    maskRequest.qualityLevel = segmentation
    maskRequest.outputPixelFormat = kCVPixelFormatType_OneComponent8
    try handler.perform([poseRequest, bodyRequest, maskRequest])

    let bodies = (bodyRequest.results ?? []).map { flip($0.boundingBox) }
    let poses = (poseRequest.results ?? []).map(landmarks(of:))
    let poseBoxes = poses.map(bounds(of:))

    // 여러 명이면 가장 크게 나온 사람을 주인공으로 본다.
    let candidates = bodies + poseBoxes.compactMap { $0 }
    guard let main = candidates.max(by: { area($0) < area($1) }) else {
      return Reading(frameAspect: frameAspect, person: nil, landmarks: empty)
    }

    // 주인공과 가장 많이 겹치는 관절 묶음을 고른다. 겹치지 않으면 다른 사람의 관절이라 버린다.
    var pose = empty
    var poseBox: CGRect?
    var bestOverlap: CGFloat = 0
    for (index, box) in poseBoxes.enumerated() {
      guard let box else { continue }
      let overlap = area(box.intersection(main)) / max(area(box), .ulpOfOne)
      if overlap > 0.5 && overlap * area(box) > bestOverlap {
        bestOverlap = overlap * area(box)
        pose = poses[index]
        poseBox = box
      }
    }

    let rough = poseBox.map { main.union($0) } ?? main
    let mask = maskRequest.results?.first?.pixelBuffer
    let person = mask.flatMap { silhouetteBounds(in: $0, near: rough) } ?? rough
    return Reading(frameAspect: frameAspect, person: person, landmarks: pose)
  }

  private static var empty: [Joint?] { Array(repeating: nil, count: joints.count) }

  private static func landmarks(of observation: VNHumanBodyPoseObservation) -> [Joint?] {
    guard let points = try? observation.recognizedPoints(.all) else { return empty }
    return joints.map { joint in
      guard let point = points[joint.key], point.confidence > 0 else { return nil }
      return Joint(x: point.location.x, y: 1 - point.location.y, confidence: Double(point.confidence))
    }
  }

  private static func bounds(of landmarks: [Joint?]) -> CGRect? {
    let seen = landmarks.compactMap { $0 }.filter { Float($0.confidence) >= minJointConfidence }
    guard seen.count >= 3 else { return nil }
    let xs = seen.map(\.x), ys = seen.map(\.y)
    let box = CGRect(x: xs.min()!, y: ys.min()!, width: xs.max()! - xs.min()!, height: ys.max()! - ys.min()!)
    return box.width > 0 && box.height > 0 ? box : nil
  }

  /// 사람 영역 그림에서 주인공의 머리 끝부터 발끝까지의 틀을 구한다.
  /// 배경의 다른 사람이 섞이지 않도록, 대략의 틀을 조금 넓힌 안쪽만 본다.
  private static func silhouetteBounds(in buffer: CVPixelBuffer, near rough: CGRect) -> CGRect? {
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(buffer) else { return nil }
    let width = CVPixelBufferGetWidth(buffer), height = CVPixelBufferGetHeight(buffer)
    let stride = CVPixelBufferGetBytesPerRow(buffer)
    let pixels = base.assumingMemoryBound(to: UInt8.self)

    let search = rough
      .insetBy(dx: -rough.width * 0.15, dy: -rough.height * 0.15)
      .intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
    guard !search.isNull, search.width > 0, search.height > 0 else { return nil }
    let x0 = Int(search.minX * Double(width)), x1 = min(width, Int((search.maxX * Double(width)).rounded(.up)))
    let y0 = Int(search.minY * Double(height)), y1 = min(height, Int((search.maxY * Double(height)).rounded(.up)))
    guard x1 > x0, y1 > y0 else { return nil }

    var columns = [Int](repeating: 0, count: x1 - x0)
    var rows = [Int](repeating: 0, count: y1 - y0)
    for y in y0..<y1 {
      for x in x0..<x1 where pixels[y * stride + x] >= 128 {
        columns[x - x0] += 1
        rows[y - y0] += 1
      }
    }
    // 점 하나짜리 잡음은 무시한다.
    let minRow = max(1, (x1 - x0) / 100), minColumn = max(1, (y1 - y0) / 100)
    guard let left = columns.firstIndex(where: { $0 >= minColumn }),
          let right = columns.lastIndex(where: { $0 >= minColumn }),
          let top = rows.firstIndex(where: { $0 >= minRow }),
          let bottom = rows.lastIndex(where: { $0 >= minRow }) else { return nil }
    let box = CGRect(
      x: Double(x0 + left) / Double(width),
      y: Double(y0 + top) / Double(height),
      width: Double(right - left + 1) / Double(width),
      height: Double(bottom - top + 1) / Double(height)
    )
    // 실루엣이 사람 틀에 비해 너무 작으면 잘못 잡은 것이니 쓰지 않는다.
    return box.height >= rough.height * 0.6 ? box : nil
  }

  private static func flip(_ box: CGRect) -> CGRect {
    CGRect(x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height)
  }

  private static func area(_ box: CGRect) -> CGFloat {
    box.isNull ? 0 : box.width * box.height
  }
}
