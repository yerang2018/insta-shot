import CoreImage
import Foundation
import ImageIO
import Vision

// 테마 표를 만들려고 사진마다 장면을 잰다: 어떤 장소인지(Vision 장면 이름), 전체 밝기, 사람과 배경의 밝기, 수평선 기울기.
// 쓰는 법: swift scripts/measure-scene/main.swift <사진 폴더>  → 사진 옆에 <이름>.scene.json
// 사진 파일 정보 가운데 장소(GPS)는 읽지 않는다.

func round3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }

/// 밝기(0~1)의 평균. mask가 있으면 mask 값(0~1)으로 가중한다. inverse면 mask 바깥을 잰다.
func meanLuma(_ image: CGImage, mask: CVPixelBuffer?, inverse: Bool) -> Double? {
  let w = 96, h = max(1, Int(Double(image.height) / Double(image.width) * 96))
  var px = [UInt8](repeating: 0, count: w * h * 4)
  guard let ctx = CGContext(data: &px, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
  ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
  var weights = [Double](repeating: 1, count: w * h)
  if let mask {
    CVPixelBufferLockBaseAddress(mask, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(mask, .readOnly) }
    let mw = CVPixelBufferGetWidth(mask), mh = CVPixelBufferGetHeight(mask), stride = CVPixelBufferGetBytesPerRow(mask)
    let base = CVPixelBufferGetBaseAddress(mask)!.assumingMemoryBound(to: UInt8.self)
    for y in 0..<h { for x in 0..<w {
      let m = Double(base[(y * mh / h) * stride + (x * mw / w)]) / 255
      weights[y * w + x] = inverse ? 1 - m : m
    } }
  }
  var sum = 0.0, total = 0.0
  for i in 0..<(w * h) {
    let luma = (0.299 * Double(px[i * 4]) + 0.587 * Double(px[i * 4 + 1]) + 0.114 * Double(px[i * 4 + 2])) / 255
    sum += luma * weights[i]; total += weights[i]
  }
  return total > w.double * h.double * 0.03 ? sum / total : nil
}
extension Int { var double: Double { Double(self) } }

let folder = URL(fileURLWithPath: CommandLine.arguments[1])
let files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
  .filter { ["png", "jpg", "jpeg", "heic"].contains($0.pathExtension.lowercased()) }.sorted { $0.path < $1.path }
var done = 0
for url in files {
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
        let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true,
          kCGImageSourceCreateThumbnailWithTransform: true, kCGImageSourceThumbnailMaxPixelSize: 1024] as CFDictionary) else { continue }
  let handler = VNImageRequestHandler(cgImage: image, options: [:])
  let classify = VNClassifyImageRequest()
  let horizon = VNDetectHorizonRequest()
  let mask = VNGeneratePersonSegmentationRequest(); mask.qualityLevel = .balanced; mask.outputPixelFormat = kCVPixelFormatType_OneComponent8
  try? handler.perform([classify, horizon, mask])
  let labels = (classify.results ?? []).filter { $0.confidence > 0.05 }.prefix(12).map { [$0.identifier, round3(Double($0.confidence))] as [Any] }
  let buffer = mask.results?.first?.pixelBuffer
  var out: [String: Any] = ["labels": labels]
  if let all = meanLuma(image, mask: nil, inverse: false) { out["luma"] = round3(all) }
  if let buffer, let person = meanLuma(image, mask: buffer, inverse: false), let back = meanLuma(image, mask: buffer, inverse: true) {
    out["personLuma"] = round3(person); out["backLuma"] = round3(back)
  }
  if let h = horizon.results?.first { out["horizon"] = round3(h.angle * 180 / .pi) }
  let data = try JSONSerialization.data(withJSONObject: out, options: [.sortedKeys])
  try data.write(to: url.deletingPathExtension().appendingPathExtension("scene.json"))
  done += 1
}
print("장면 \(done)장 잼")
