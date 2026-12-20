import CoreMedia
import Foundation
import ImageIO
import NitroModules
import Vision
import VisionCamera

/// 앱과 "눈"(PoseReader)을 잇는 다리. 읽는 일 자체는 PoseReader가 한다.
final class HybridPoseDetector: HybridPoseDetectorSpec {
  private let timestampLock = NSLock()
  private var lastProcessedTimestamp = -Double.infinity
  /// 직전 장면의 주인공 자리. 장면이 1초 넘게 끊기면 새로 고른다.
  private var lastPerson: CGRect?

  func detectPose(frame: any HybridFrameSpec) throws -> [Double] {
    guard let nativeFrame = frame as? NativeFrame,
          let sampleBuffer = nativeFrame.sampleBuffer,
          frame.width > 0, frame.height > 0 else {
      return []
    }

    // 1초에 최대 10번만 분석한다. 살짝 여유를 둬야 30fps에서 3장마다 한 번이 된다.
    timestampLock.lock()
    let shouldProcess = frame.timestamp - lastProcessedTimestamp >= 0.095
    if shouldProcess {
      if frame.timestamp - lastProcessedTimestamp > 1 { lastPerson = nil }
      lastProcessedTimestamp = frame.timestamp
    }
    let previous = lastPerson
    timestampLock.unlock()
    guard shouldProcess else {
      return []
    }

    let orientation = imageOrientation(for: frame.orientation)
    let isSideways = orientation == .left || orientation == .right
    let aspect = isSideways ? frame.height / frame.width : frame.width / frame.height
    // 1초에 10번씩 도는 일이라, 임시로 쓴 메모리를 장면마다 바로 돌려준다.
    let reading = try autoreleasepool {
      let handler = VNImageRequestHandler(cmSampleBuffer: sampleBuffer, orientation: orientation, options: [:])
      var reading = try PoseReader.read(handler: handler, frameAspect: aspect, segmentation: .balanced, previous: previous)
      if let person = reading.person, let buffer = CMSampleBufferGetImageBuffer(sampleBuffer) {
        reading.blur = PoseReader.blur(of: buffer, orientation: orientation, person: person)
      }
      return reading
    }
    timestampLock.lock()
    // 한두 장면 놓친 정도로는 주인공을 잊지 않는다.
    if let person = reading.person { lastPerson = person }
    timestampLock.unlock()
    return reading.values
  }

  func readPhoto(path: String) throws -> Promise<[Double]> {
    return Promise.parallel(.global(qos: .userInitiated)) {
      let url = path.hasPrefix("file://") ? URL(string: path) : URL(fileURLWithPath: path)
      guard let url else { throw PoseReader.ReadError.unreadableImage(path) }
      return try PoseReader.read(fileURL: url).values
    }
  }

  private func imageOrientation(for orientation: CameraOrientation) -> CGImagePropertyOrientation {
    switch orientation {
    case .up:
      return .up
    case .right:
      return .right
    case .down:
      return .down
    case .left:
      return .left
    }
  }
}
