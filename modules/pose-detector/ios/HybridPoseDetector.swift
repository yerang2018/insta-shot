import CoreMedia
import ImageIO
import NitroModules
import Vision
import VisionCamera

final class HybridPoseDetector: HybridPoseDetectorSpec {
  private let timestampLock = NSLock()
  private var lastProcessedTimestamp = -Double.infinity

  func detectPose(frame: any HybridFrameSpec) throws -> [Double] {
    guard let nativeFrame = frame as? NativeFrame,
          let sampleBuffer = nativeFrame.sampleBuffer else {
      return []
    }

    timestampLock.lock()
    let shouldProcess = frame.timestamp - lastProcessedTimestamp >= 0.1
    if shouldProcess {
      lastProcessedTimestamp = frame.timestamp
    }
    timestampLock.unlock()
    guard shouldProcess else {
      return []
    }

    let poseRequest = VNDetectHumanBodyPoseRequest()
    let personRequest = VNDetectHumanRectanglesRequest()
    personRequest.upperBodyOnly = true
    let handler = VNImageRequestHandler(
      cmSampleBuffer: sampleBuffer,
      orientation: imageOrientation(for: frame.orientation),
      options: [:]
    )
    try handler.perform([poseRequest, personRequest])

    let personBox = personRequest.results?.first?.boundingBox
    guard let observation = poseRequest.results?.first else {
      return emptyResult(status: personBox == nil ? 0 : 1, personBox: personBox)
    }

    let joints: [(String, VNHumanBodyPoseObservation.JointName)] = [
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

    let recognized = try observation.recognizedPoints(.all)
    let visibleLocations = joints.compactMap { _, joint -> CGPoint? in
      guard let point = recognized[joint], point.confidence >= 0.4 else {
        return nil
      }
      return point.location
    }
    let poseBox: CGRect?
    if let first = visibleLocations.first {
      var minX = first.x
      var minY = first.y
      var maxX = first.x
      var maxY = first.y
      for location in visibleLocations.dropFirst() {
        minX = min(minX, location.x)
        minY = min(minY, location.y)
        maxX = max(maxX, location.x)
        maxY = max(maxY, location.y)
      }
      poseBox = maxX > minX && maxY > minY
        ? CGRect(x: minX, y: minY, width: maxX - minX, height: maxY - minY)
        : nil
    } else {
      poseBox = nil
    }

    return [2.0] + boxValues(poseBox ?? personBox) + joints.flatMap { _, joint in
      guard let point = recognized[joint] else {
        return [0.0, 0.0, 0.0]
      }
      return [
        Double(point.location.x),
        Double(1 - point.location.y),
        Double(point.confidence),
      ]
    }
  }

  private func emptyResult(status: Double, personBox: CGRect?) -> [Double] {
    return [status] + boxValues(personBox) + Array(repeating: 0, count: 13 * 3)
  }

  private func boxValues(_ box: CGRect?) -> [Double] {
    guard let box else {
      return [0, 0, 0, 0]
    }
    return [
      Double(box.origin.x),
      Double(1 - box.origin.y - box.height),
      Double(box.width),
      Double(box.height),
    ]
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
