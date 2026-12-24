import Foundation

// 시험지 폴더의 사진을 앱과 똑같은 "눈"(PoseReader)으로 읽어, 사진 옆에 같은 이름의 .json을 만든다.
// 실행: npm run read-photos            (기본 폴더 "시험지")
//       npm run read-photos -- 폴더경로

let root = URL(fileURLWithPath: CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "시험지", isDirectory: true)
let imageExtensions: Set<String> = ["jpg", "jpeg", "png", "heic", "webp"]
let manager = FileManager.default

var isDirectory: ObjCBool = false
guard manager.fileExists(atPath: root.path, isDirectory: &isDirectory), isDirectory.boolValue,
      let walker = manager.enumerator(at: root, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) else {
  print("\"\(root.lastPathComponent)\" 폴더가 없어요.")
  exit(1)
}

let images = walker.compactMap { $0 as? URL }
  .filter { imageExtensions.contains($0.pathExtension.lowercased()) }
  .sorted { $0.path < $1.path }

var found = 0, missing = 0, failed = 0
for image in images {
  let label = "\(image.deletingLastPathComponent().lastPathComponent)/\(image.lastPathComponent)".precomposedStringWithCanonicalMapping
  do {
    let reading = try PoseReader.read(fileURL: image)
    var landmarks: [String: Any] = [:]
    for (joint, point) in zip(PoseReader.joints, reading.landmarks) {
      guard let point else { continue }
      landmarks[joint.name] = ["x": point.x, "y": point.y, "confidence": point.confidence]
    }
    let person: Any = reading.person.map {
      ["x": Double($0.minX), "y": Double($0.minY), "width": Double($0.width), "height": Double($0.height)]
    } ?? NSNull()
    var object: [String: Any] = ["frameAspect": reading.frameAspect, "person": person, "landmarks": landmarks]
    if let blur = reading.blur { object["blur"] = blur }
    if reading.content != CGRect(x: 0, y: 0, width: 1, height: 1) {
      object["content"] = ["x": Double(reading.content.minX), "y": Double(reading.content.minY), "width": Double(reading.content.width), "height": Double(reading.content.height)]
    }
    let data = try JSONSerialization.data(
      withJSONObject: object,
      options: [.prettyPrinted, .sortedKeys]
    )
    try data.write(to: image.deletingPathExtension().appendingPathExtension("json"), options: .atomic)
    if reading.person == nil {
      missing += 1
      print("사람 없음  \(label)")
    } else {
      found += 1
      let clear = reading.landmarks.compactMap { $0 }.filter { $0.confidence >= 0.4 }.count
      print("읽음       \(label)  또렷한 관절 \(clear)/13")
    }
  } catch {
    failed += 1
    print("실패       \(label)  \(error.localizedDescription)")
  }
}
print("사진 \(images.count)장: 읽음 \(found), 사람 없음 \(missing), 실패 \(failed)")
exit(failed > 0 ? 2 : 0)
