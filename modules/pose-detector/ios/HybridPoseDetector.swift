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
      lastProcessedTimestamp = frame.timestamp
    }
    timestampLock.unlock()
    guard shouldProcess else {
      return []
    }

    let orientation = imageOrientation(for: frame.orientation)
    let isSideways = orientation == .left || orientation == .right
    let aspect = isSideways ? frame.height / frame.width : frame.width / frame.height
    let handler = VNImageRequestHandler(cmSampleBuffer: sampleBuffer, orientation: orientation, options: [:])
    return try PoseReader.read(handler: handler, frameAspect: aspect, segmentation: .balanced).values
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
