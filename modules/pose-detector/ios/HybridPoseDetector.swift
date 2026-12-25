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
  /// 주인공을 장면마다 이어서 본다(지나가는 사람에게 끌려가지 않게).
  private var tracker = SubjectTracker()

  func detectPose(frame: any HybridFrameSpec) throws -> [Double] {
    guard let nativeFrame = frame as? NativeFrame,
          let sampleBuffer = nativeFrame.sampleBuffer,
          frame.width > 0, frame.height > 0 else {
      return []
    }

    // 1초에 최대 10번만 분석한다. 살짝 여유를 둬야 30fps에서 3장마다 한 번이 된다.
    // 폰이 뜨거우면 줄인다(꽤 뜨거움 5번, 아주 뜨거움 3번). 그대로 두면 iOS가 카메라를 멈춘다.
    let interval: Double
    switch ProcessInfo.processInfo.thermalState {
    case .critical: interval = 0.32
    case .serious: interval = 0.19
    default: interval = 0.095
    }
    timestampLock.lock()
    let shouldProcess = frame.timestamp - lastProcessedTimestamp >= interval
    var previous: CGRect?
    if shouldProcess {
      lastProcessedTimestamp = frame.timestamp
      previous = tracker.previous(at: frame.timestamp)
    }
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
      // 앞 카메라 장면은 뒤집혀 들어올 수 있다. 좌표는 그대로 두고 표시만 넘긴다(뒤집기는 앱이 한 곳에서 한다).
      reading.mirrored = frame.isMirrored
      if let box = reading.face?.box, let buffer = CMSampleBufferGetImageBuffer(sampleBuffer) {
        reading.face?.light = PoseReader.light(of: buffer, orientation: orientation, person: box, whole: true).map { (face: $0.person, frame: $0.back) }
      }
      if let person = reading.person, let buffer = CMSampleBufferGetImageBuffer(sampleBuffer) {
        reading.blur = PoseReader.blur(of: buffer, orientation: orientation, person: person)
        reading.light = PoseReader.light(of: buffer, orientation: orientation, person: person)
      }
      return reading
    }
    timestampLock.lock()
    tracker.update(with: reading, at: frame.timestamp)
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
