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
    /// 사람 자리가 얼마나 흐린지(0 또렷함 ~ 1 아주 흐림). 잴 수 없으면 nil.
    var blur: Double? = nil
    /// 사진에서 실제로 읽은 부분(0~1). 화면 캡처의 위아래 검은 띠처럼 한 가지 색으로 채운 띠를 뺀 곳이다. 좌표는 모두 이 안을 기준으로 한다.
    var content = CGRect(x: 0, y: 0, width: 1, height: 1)
    /// 사람 틀 안과 밖의 평균 밝기(0~1). 역광인지 보려고 잰다. 잴 수 없으면 nil.
    var light: (person: Double, back: Double)? = nil
    /// 주인공의 얼굴. 못 찾으면 nil. 각도의 부호는 FaceReading을 본다.
    var face: FaceReading? = nil
    /// 이 장면이 좌우로 뒤집혀 들어왔는지(앞 카메라에서 카메라가 알려 주는 값). 좌표와 각도는 들어온 그대로이고 뒤집지 않는다.
    /// Frame.isMirrored 그대로: 아직 좌우로 뒤집어야 출력과 같아지면 true(장면이 뒤집혔다는 뜻이 아님).
    var mirrored = false
    /// 주인공을 이어서 봤지만, 주인공보다 두 배 넘게 큰 다른 사람이 함께 보였다. 앱으로 넘기지 않고 SubjectTracker만 쓴다.
    var challenged = false

    /// 앱으로 넘기는 숫자 줄: [가로÷세로, 사람 있음(0/1), x, y, 너비, 높이, 관절 13개 x (x, y, 자신감), 흐림(못 쟀으면 -1), 읽은 부분 x, y, 너비, 높이, 사람 밝기, 배경 밝기(못 쟀으면 -1),
    ///  얼굴 있음(0/1), 얼굴 x, y, 너비, 높이, 기울기, 좌우 돌림, 위아래(도), 얼굴 품질(0~1, 못 쟀으면 -1), 뒤집힘(0/1),
    ///  얼굴 밝기, 화면 전체 밝기(0~1, 못 쟀으면 -1), 얼굴 비율 있음(0/1), lower, side, wide,
    ///  세로 인상 있음(0/1), jawCheek, noseL, eyeMouth]
    /// src/domain/observation-values.ts와 짝이 맞아야 한다.
    var values: [Double] {
      let box = person ?? .zero
      let head = [frameAspect, person == nil ? 0 : 1, box.minX, box.minY, box.width, box.height].map { Double($0) }
      return head + landmarks.flatMap { [$0?.x ?? 0, $0?.y ?? 0, $0?.confidence ?? 0] } + [blur ?? -1]
        + [content.minX, content.minY, content.width, content.height].map { Double($0) }
        + [light?.person ?? -1, light?.back ?? -1]
        + faceValues + [mirrored ? 1 : 0] + faceLightValues + faceShapeValues + faceLookValues
    }

    private var faceValues: [Double] {
      guard let face else { return [0, 0, 0, 0, 0, 0, 0, 0, -1] }
      return [1, face.box.minX, face.box.minY, face.box.width, face.box.height].map { Double($0) } + [face.roll, face.yaw, face.pitch, face.quality ?? -1]
    }

    private var faceLightValues: [Double] {
      guard let light = face?.light else { return [-1, -1] }
      return [light.face, light.frame]
    }

    private var faceShapeValues: [Double] {
      guard let shape = face?.shape else { return [0, 0, 0, 0] }
      return [1, shape.lower, shape.side, shape.wide]
    }

    private var faceLookValues: [Double] {
      guard let look = face?.look else { return [0, 0, 0, 0] }
      return [1, look.jawCheek, look.noseL, look.eyeMouth]
    }
  }

  /// 얼굴 하나. 좌표는 사람 틀과 같이 0~1, 위가 0이다. 각도는 도 단위이고 장면에 보이는 그대로 잰다.
  /// - roll: 머리 꼭대기가 장면의 오른쪽으로 기울면 +. (Vision의 roll은 반대 부호라 뒤집어 넣는다.)
  /// - yaw: 코가 장면의 오른쪽을 향하면 +. (Vision과 같다.)
  /// - pitch: Vision의 값 그대로. 2026-12-26 셀카 7장에서는 턱을 당긴 사진도 든 사진도 모두 +11~+26이라 부호를 아직 확인하지 못했다.
  ///   폰에서 고개를 들고 숙여 보고 정한다.
  /// 좌우로 뒤집힌 장면에서는 x가 1-x로, roll과 yaw는 부호가 바뀐다. pitch는 그대로다(같은 7장을 뒤집어 재서 확인).
  struct FaceReading {
    let box: CGRect
    let roll: Double
    let yaw: Double
    let pitch: Double
    /// Vision의 얼굴 품질(0~1). 흐리거나 가려지거나 옆을 보면 낮다. 잴 수 없으면 nil.
    var quality: Double? = nil
    /// 얼굴 틀 안의 평균 밝기와 장면 전체의 평균 밝기(0~1). 잴 수 없으면 nil.
    var light: (face: Double, frame: Double)? = nil
    /// 보이는 얼굴 비율. 윤곽 점을 못 찾으면(머리카락이 얼굴을 덮은 사진 등) nil. FaceShape를 본다.
    var shape: FaceShape? = nil

    /// 믿을 만할 때만 내는 세로 인상(FaceLook). 품질이 0.1 아래이거나 |yaw|·|roll|이 45도 이상이면 nil.
    /// (좋은 셀카 79장의 품질은 0.15~0.64였다. 옆얼굴과 크게 기운 얼굴은 윤곽 점을 지어내서 뺀다.)
    var look: FaceLook? {
      guard let look = shape?.look, abs(yaw) < 45, abs(roll) < 45, (quality ?? 1) >= 0.1 else { return nil }
      return look
    }
  }

  /// 보이는 얼굴 비율(윤곽 점으로 잼). 두 눈을 잇는 선이 수평이 되게 세운 뒤, 장면의 가로세로 비를 반영한 길이로 잰다.
  /// - lower: (입 가운데~턱 끝) ÷ (두 눈 가운데~입 가운데), 세로 거리. 위에서 찍거나 턱을 당기면 작아진다.
  /// - side: ln((코 가운데~왼쪽 윤곽) ÷ (코 가운데~오른쪽 윤곽)). 정면이면 0이고 yaw와 같은 부호(코가 오른쪽을 향하면 +).
  ///   완전한 옆얼굴 쪽으로 갈수록 크게 흔들려서 ±2.5에서 자른다.
  /// - wide: 윤곽의 가장 넓은 가로 폭 ÷ (두 눈 가운데~턱 끝).
  /// 18장을 좌우로 뒤집어 다시 쟀을 때 lower는 가운데 0.015(최대 0.07), wide는 0.03(최대 0.11) 흔들렸다.
  /// side는 부호가 바뀌고 크기는 0.1쯤 달랐다(|side|가 1.2를 넘는 옆얼굴에서는 0.5~0.7).
  struct FaceShape {
    let lower: Double
    let side: Double
    let wide: Double
    /// 눈썹 점이 있어야 잴 수 있다. 없으면 nil.
    var look: FaceLook? = nil
  }

  /// 폰 높이로 바뀌는 세로 인상(윤곽·눈썹 점으로 잼). FaceShape와 같이 눈을 수평으로 세운 좌표다.
  /// 얼굴 길이 = 눈썹 맨 위~턱 끝(윤곽에 이마선이 없어서 눈썹부터 잰다).
  /// - jawCheek: 입 높이에서의 윤곽 폭 ÷ 윤곽의 가장 넓은 폭. 위에서 찍으면 작아진다.
  /// - noseL: (두 눈 가운데~코끝) ÷ 얼굴 길이. 위에서 찍으면 커진다.
  /// - eyeMouth: (두 눈 가운데~입 가운데) ÷ 얼굴 길이. 위에서 찍으면 커진다.
  /// 셀카 45장에서 pitch와의 상관은 jawCheek -0.63, noseL +0.69, eyeMouth +0.64.
  /// 좌우로 뒤집어 다시 쟀을 때의 흔들림(가운데/90%)은 0.021/0.064, 0.011/0.050, 0.012/0.042. 뒤집어도 부호는 그대로다.
  struct FaceLook {
    let jawCheek: Double
    let noseL: Double
    let eyeMouth: Double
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
  static func read(fileURL: URL, previous: CGRect? = nil) throws -> Reading {
    guard let source = CGImageSourceCreateWithURL(fileURL as CFURL, nil),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 2048,
          ] as CFDictionary) else {
      throw ReadError.unreadableImage(fileURL.path)
    }
    let content = filledArea(of: image)
    let pixels = CGRect(x: (content.minX * CGFloat(image.width)).rounded(), y: (content.minY * CGFloat(image.height)).rounded(),
                        width: (content.width * CGFloat(image.width)).rounded(), height: (content.height * CGFloat(image.height)).rounded())
    let photo = content == CGRect(x: 0, y: 0, width: 1, height: 1) ? image : (image.cropping(to: pixels) ?? image)
    let aspect = Double(photo.width) / Double(photo.height)
    let handler = VNImageRequestHandler(cgImage: photo, orientation: .up, options: [:])
    var reading = try read(handler: handler, frameAspect: aspect, segmentation: .accurate, previous: previous)
    if let person = reading.person { reading.blur = blur(of: photo, person: person); reading.light = light(of: photo, person: person) }
    if let box = reading.face?.box { reading.face?.light = light(of: photo, person: box, whole: true).map { (face: $0.person, frame: $0.back) } }
    if photo !== image { reading.content = content }
    return reading
  }

  // MARK: - 띠 잘라 내기

  /// 띠로 보는 줄: 한 줄 안의 색이 거의 같고(차이 이 값 이하), 아주 어둡거나 아주 밝다.
  private static let bandSpread = 14
  /// 한쪽 띠가 이보다 얇으면 사진 가장자리로 보고 자르지 않는다. 화면 캡처의 상태 표시줄 위 빈 줄(약 2%)은 띠가 아니다.
  private static let minBand = 0.04

  /// 화면 캡처처럼 위아래(또는 양옆)에 검은 띠나 흰 띠가 있으면 그것을 뺀 사진 부분(0~1)을 돌려준다. 띠가 없으면 전체.
  /// 인스타 화면처럼 글자와 단추가 섞인 띠는 한 가지 색이 아니라서 자르지 않는다.
  static func filledArea(of image: CGImage) -> CGRect {
    let width = 160, height = max(1, Int((Double(image.height) / Double(image.width) * 160).rounded()))
    var data = [UInt8](repeating: 0, count: width * height * 4)
    let drawn = data.withUnsafeMutableBytes { buffer -> Bool in
      guard let context = CGContext(data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4,
                                    space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return false }
      context.interpolationQuality = .low
      context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
      return true
    }
    let full = CGRect(x: 0, y: 0, width: 1, height: 1)
    guard drawn else { return full }
    // 그림 데이터의 첫 줄이 사진의 맨 위다.
    func plain(_ points: [(Int, Int)]) -> Bool {
      var low = [255, 255, 255], high = [0, 0, 0]
      for (x, y) in points {
        let i = (y * width + x) * 4
        for c in 0..<3 { low[c] = min(low[c], Int(data[i + c])); high[c] = max(high[c], Int(data[i + c])) }
      }
      let spread = (0..<3).map { high[$0] - low[$0] }.max()!
      let level = (low[0] + low[1] + low[2]) / 3
      return spread <= bandSpread && (high.max()! <= 40 || level >= 225)
    }
    if Double(image.width) / Double(image.height) < screenshotAspect, let post = postPhoto(data: data, width: width, height: height) {
      // 인스타 게시물 화면: 위아래에 글자와 단추가 있는 흰(또는 검은) 화면 줄이 있고, 사진은 가운데에 가로로 꽉 찬다.
      // 사진 앱 화면처럼 9:16 사진이 들어간 캡처는 비율이 맞지 않아 여기서 빠지고, 아래의 띠 벗기기로 간다.
      return post
    }
    // 아이폰 카메라 사진(3:4, 4:3)은 띠가 있을 수 없다. 밤하늘처럼 완전히 검은 부분을 띠로 잘못 자르지 않게 그대로 둔다(사진 IMG_3815).
    let shape = Double(image.width) / Double(image.height)
    if cameraShapes.contains(where: { abs(shape - $0) / $0 < 0.01 }) { return full }
    let row = { (y: Int) in plain((0..<width).map { ($0, y) }) }
    let column = { (x: Int) in plain((0..<height).map { (x, $0) }) }
    var top = 0, bottom = height, left = 0, right = width
    while top < bottom && row(top) { top += 1 }
    while bottom > top && row(bottom - 1) { bottom -= 1 }
    while left < right && column(left) { left += 1 }
    while right > left && column(right - 1) { right -= 1 }
    // 띠 안쪽 첫 줄은 줄여 그리면서 섞인 색이라 한 줄 더 들어간다.
    let cut = { (amount: Int, size: Int) in Double(amount) / Double(size) >= minBand ? amount + 1 : 0 }
    let t = cut(top, height), b = cut(height - bottom, height), l = cut(left, width), r = cut(width - right, width)
    let w = width - l - r, h = height - t - b
    guard t + b + l + r > 0, Double(w) / Double(width) >= 0.4, Double(h) / Double(height) >= 0.4 else { return full }
    return CGRect(x: Double(l) / Double(width), y: Double(t) / Double(height), width: Double(w) / Double(width), height: Double(h) / Double(height))
  }

  /// 가로÷세로가 이보다 작으면 휴대폰 화면 캡처로 본다(아이폰 화면은 0.46). 사진기 사진은 9:16(0.56)보다 길쭉하지 않다.
  private static let screenshotAspect = 0.52
  /// 아이폰 카메라가 찍는 가로÷세로(세로 3:4, 가로 4:3). 이런 그림은 띠 벗기기를 하지 않는다.
  private static let cameraShapes = [0.75, 4.0 / 3.0]
  /// 화면 줄: 양 끝이 배경색이고 줄의 이 비율 이상이 배경색이다(글자 줄, 계정 이름 줄, 하트 줄).
  private static let screenRowShare = 0.6
  /// 사진 덩어리 안에서 이보다 짧게(세로의 2%) 끊긴 틈은 사진의 흰 부분으로 보고 잇는다.
  private static let photoGap = 0.02
  /// 틈을 이을 때 양쪽 덩어리가 모두 이보다(세로의 5%) 커야 한다.
  private static let gapPieceShare = 0.05
  /// 사진 위에 화면 줄이 이만큼(세로의 2%) 이상 있어야 게시물 화면으로 믿는다.
  private static let screenMargin = 0.02
  /// 사진 아래에는 하트 줄과 탭 줄이 있어 화면 줄이 이만큼(세로의 12%) 이상이다. 탭 줄(약 10%)만 있으면 사진이 탭 줄에 가려 잘린 것이다.
  private static let screenMarginBelow = 0.12
  /// 사진 바로 위나 아래에 아무것도 없는 빈 줄이 이보다(세로의 3%) 길게 이어지면 자르지 않는다.
  /// 인스타 화면에서는 사진 바로 위에 계정 이름 줄, 바로 아래에 하트 줄이 붙어 있다. 길게 비어 있으면 사진 속 흰 벽이나 하늘일 수 있다.
  private static let maxBlankNextToPhoto = 0.03
  /// 인스타 사진으로 있을 법한 가로÷세로: 3:4(0.75)에서 1.91:1까지. 9:16(스토리, 릴스)은 사진 위에 글자가 얹혀 있어 자르지 않는다.
  private static let postAspects = 0.72...2.05
  /// 사진 경계 바깥에서 빈 줄을 찾아보는 줄 수.
  private static let edgeSearch = 3

  /// 인스타 게시물 같은 화면 캡처에서 사진 부분(0~1). 자신이 없으면 nil(자르지 않는다). 틀리게 자르는 것이 안 자르는 것보다 나쁘다.
  static func postPhoto(data: [UInt8], width: Int, height: Int) -> CGRect? {
    // 배경색: 맨 위 3% 줄(상태 표시줄)의 평균 밝기로 밝은 모드인지 어두운 모드인지 정한다.
    let head = max(1, height * 3 / 100)
    var sum = 0
    for y in 0..<head { for x in 0..<width { let i = (y * width + x) * 4; sum += Int(data[i]) + Int(data[i + 1]) + Int(data[i + 2]) } }
    let light = sum / (head * width * 3) >= 128
    func background(_ x: Int, _ y: Int) -> Bool {
      let i = (y * width + x) * 4
      let r = Int(data[i]), g = Int(data[i + 1]), b = Int(data[i + 2])
      return light ? min(r, g, b) >= 232 : max(r, g, b) <= 28
    }
    let edge = max(1, width / 80)
    let screenRow = (0..<height).map { y -> Bool in
      for x in 0..<edge where !background(x, y) || !background(width - 1 - x, y) { return false }
      let count = (0..<width).filter { background($0, y) }.count
      return Double(count) >= Double(width) * screenRowShare
    }
    let blankRow = (0..<height).map { y in screenRow[y] && Double((0..<width).filter { background($0, y) }.count) >= Double(width) * 0.99 }
    let maxBlank = Int(Double(height) * maxBlankNextToPhoto)
    func blankRun(from start: Int, step: Int) -> Int {
      var y = start, count = 0
      while y >= 0 && y < height && blankRow[y] { count += 1; y += step }
      return count
    }
    // 사진 줄이 이어진 덩어리들. 짧은 틈은 잇는다.
    var blocks: [(Int, Int)] = []
    var y = 0
    while y < height {
      if screenRow[y] { y += 1; continue }
      var end = y
      while end < height && !screenRow[end] { end += 1 }
      // 양쪽 덩어리가 모두 클 때만 잇는다. 글자가 빽빽한 줄(노래 제목, 긴 설명 글)은 배경색이 적어 사진 줄처럼 읽히는데, 그런 짧은 덩어리가 사진에 붙지 않게 한다.
      let minPiece = Double(height) * gapPieceShare
      if let last = blocks.last, Double(y - last.1) <= Double(height) * photoGap, Double(last.1 - last.0) >= minPiece, Double(end - y) >= minPiece {
        blocks[blocks.count - 1].1 = end
      } else { blocks.append((y, end)) }
      y = end
    }
    let margin = Int((Double(height) * screenMargin).rounded(.up))
    var best: CGRect?
    var bestHeight = 0
    let marginBelow = Int(Double(height) * screenMarginBelow)
    func share(_ y: Int, _ test: (Int, Int, Int) -> Bool) -> Double {
      var count = 0
      for x in 0..<width { let i = (y * width + x) * 4; if test(Int(data[i]), Int(data[i + 1]), Int(data[i + 2])) { count += 1 } }
      return Double(count) / Double(width)
    }
    /// 사진 경계 바로 바깥 3줄 안에서 처음 나오는 빈 줄. 경계 줄은 줄여 그리면서 색이 섞여 빈 줄로 안 보일 수 있다.
    func firstBlank(from start: Int, step: Int) -> Int? {
      for offset in 0..<edgeSearch { let y = start + offset * step; if y >= 0 && y < height && blankRow[y] { return y } }
      return nil
    }
    /// 빈 줄이 길게 이어져도 받아 주는 경우: 어두운 화면의 사진 보기(배경이 정확히 검정)에서 3:4보다 납작한 사진.
    /// 빈 줄이 거의 완전한 검정이고, 사진 쪽 첫 줄은 거의 다 검정이 아니어야 한다(곧은 사진 가장자리).
    func viewerEdge(run start: Int, length: Int, step: Int, inside: Int) -> Bool {
      guard !light, inside >= 0, inside < height else { return false }
      for k in 1..<max(1, length) where share(start + k * step, { max($0, $1, $2) <= 4 }) < 0.99 { return false }
      return share(inside, { max($0, $1, $2) > 6 }) >= 0.9
    }
    for (top, bottom) in blocks where top >= margin && height - bottom >= marginBelow && bottom - top > bestHeight {
      // 경계 바깥에 빈 줄이 없으면 화면 줄이 아니라 사진 속 경계(하얗게 날아간 하늘과 지평선 등)다.
      guard let above = firstBlank(from: top - 1, step: -1), let below = firstBlank(from: bottom, step: 1) else { continue }
      let runAbove = blankRun(from: above, step: -1), runBelow = blankRun(from: below, step: 1)
      if runAbove > maxBlank && !viewerEdge(run: above, length: runAbove, step: -1, inside: top + 1) { continue }
      if runBelow > maxBlank && !viewerEdge(run: below, length: runBelow, step: 1, inside: bottom - 2) { continue }
      // 양옆도 배경색 기둥이 있으면 벗긴다(가로를 꽉 채우지 않는 사진).
      let column = { (x: Int) in Double((top..<bottom).filter { background(x, $0) }.count) >= Double(bottom - top) * 0.9 }
      var left = 0, right = width
      while left < right && column(left) { left += 1 }
      while right > left && column(right - 1) { right -= 1 }
      // 경계 줄은 줄여 그리면서 섞인 색이라 한 줄씩 더 들어간다.
      let t = top + 1, b = bottom - 1, l = left > 0 ? left + 1 : 0, r = right < width ? right - 1 : width
      guard b > t, r - l >= width * 6 / 10 else { continue }
      // 실제 가로세로 비율(그림을 가로 160칸으로 줄였으니 칸 비율이 곧 사진 비율이다).
      guard postAspects.contains(Double(r - l) / Double(b - t)) else { continue }
      best = CGRect(x: Double(l) / Double(width), y: Double(t) / Double(height), width: Double(r - l) / Double(width), height: Double(b - t) / Double(height))
      bestHeight = bottom - top
    }
    return best
  }

  // MARK: - 초점

  /// 흐림을 재는 그림의 긴 변(칸 수). 사진이든 카메라 장면이든 비슷한 크기로 줄여서 재야 같은 합격선을 쓸 수 있다.
  private static let blurLongSide = 640.0

  // MARK: - 밝기

  /// 카메라 장면에서 사람 틀 안과 밖의 평균 밝기(0~1). `person`은 회전을 적용한 뒤의 좌표다.
  /// `whole`이면 두 번째 값이 틀 밖이 아니라 장면 전체의 평균이다(얼굴 밝기용: 얼굴 안, 화면 전체).
  static func light(of buffer: CVPixelBuffer, orientation: CGImagePropertyOrientation, person: CGRect, whole: Bool = false) -> (person: Double, back: Double)? {
    let format = CVPixelBufferGetPixelFormatType(buffer)
    let video = format == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
    guard video || format == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange else { return nil }
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddressOfPlane(buffer, 0), let box = unrotate(person, orientation) else { return nil }
    guard let raw = meanLight(pixels: base.assumingMemoryBound(to: UInt8.self), width: CVPixelBufferGetWidthOfPlane(buffer, 0),
                              height: CVPixelBufferGetHeightOfPlane(buffer, 0), stride: CVPixelBufferGetBytesPerRowOfPlane(buffer, 0), box: box, whole: whole) else { return nil }
    // 비디오 범위는 밝기를 16~235로 적는다.
    let fix = { (v: Double) in video ? min(1, max(0, (v * 255 - 16) / 219)) : v }
    return (fix(raw.person), fix(raw.back))
  }

  static func light(of image: CGImage, person: CGRect, whole: Bool = false) -> (person: Double, back: Double)? {
    let width = 96, height = max(1, Int(Double(image.height) / Double(image.width) * 96))
    var pixels = [UInt8](repeating: 0, count: width * height)
    return pixels.withUnsafeMutableBufferPointer { buffer -> (person: Double, back: Double)? in
      guard let base = buffer.baseAddress,
            let context = CGContext(data: base, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width,
                                    space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
      context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
      return meanLight(pixels: base, width: width, height: height, stride: width, box: person, whole: whole)
    }
  }

  /// 틀 안과 밖의 평균 밝기. 몇 칸씩 건너뛰며 잰다. 틀 밖이 거의 없으면(화면을 꽉 채운 사람) 밖은 잴 수 없다.
  /// `whole`이면 두 번째 값은 장면 전체 평균이고, 틀이 작거나 화면을 꽉 채워도 잰다(안에 칸이 하나라도 있으면).
  private static func meanLight(pixels: UnsafePointer<UInt8>, width: Int, height: Int, stride: Int, box: CGRect, whole: Bool = false) -> (person: Double, back: Double)? {
    let step = max(1, max(width, height) / 96)
    var inside = 0, insideCount = 0, outside = 0, outsideCount = 0
    var y = 0
    while y < height {
      var x = 0
      let fy = (Double(y) + 0.5) / Double(height)
      while x < width {
        let value = Int(pixels[y * stride + x])
        if box.contains(CGPoint(x: (Double(x) + 0.5) / Double(width), y: fy)) { inside += value; insideCount += 1 } else { outside += value; outsideCount += 1 }
        x += step
      }
      y += step
    }
    let total = insideCount + outsideCount
    if whole {
      guard insideCount > 0 else { return nil }
      return (Double(inside) / Double(insideCount) / 255, Double(inside + outside) / Double(total) / 255)
    }
    guard insideCount > total / 50, outsideCount > total / 20 else { return nil }
    return (Double(inside) / Double(insideCount) / 255, Double(outside) / Double(outsideCount) / 255)
  }

  /// 회전을 적용한 뒤의 틀을 카메라 그림(돌리기 전) 좌표로 되돌린다.
  private static func unrotate(_ person: CGRect, _ orientation: CGImagePropertyOrientation) -> CGRect? {
    switch orientation {
    case .up: return person
    case .down: return CGRect(x: 1 - person.maxX, y: 1 - person.maxY, width: person.width, height: person.height)
    case .right: return CGRect(x: person.minY, y: 1 - person.maxX, width: person.height, height: person.width)
    case .left: return CGRect(x: 1 - person.maxY, y: person.minX, width: person.height, height: person.width)
    default: return nil
    }
  }

  /// 카메라 장면에서 사람 자리의 흐림. `person`은 회전을 적용한 뒤의 좌표다.
  static func blur(of buffer: CVPixelBuffer, orientation: CGImagePropertyOrientation, person: CGRect) -> Double? {
    let format = CVPixelBufferGetPixelFormatType(buffer)
    guard format == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange || format == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange else { return nil }
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    // 첫 번째 판이 밝기만 담은 그림이다.
    guard let base = CVPixelBufferGetBaseAddressOfPlane(buffer, 0) else { return nil }
    let box: CGRect
    switch orientation {
    case .up: box = person
    case .down: box = CGRect(x: 1 - person.maxX, y: 1 - person.maxY, width: person.width, height: person.height)
    case .right: box = CGRect(x: person.minY, y: 1 - person.maxX, width: person.height, height: person.width)
    case .left: box = CGRect(x: 1 - person.maxY, y: person.minX, width: person.height, height: person.width)
    default: return nil
    }
    return blur(
      pixels: base.assumingMemoryBound(to: UInt8.self),
      width: CVPixelBufferGetWidthOfPlane(buffer, 0), height: CVPixelBufferGetHeightOfPlane(buffer, 0),
      stride: CVPixelBufferGetBytesPerRowOfPlane(buffer, 0), box: box
    )
  }

  private static func blur(of image: CGImage, person: CGRect) -> Double? {
    // 카메라 장면과 비슷한 크기로 먼저 줄인다.
    let scale = min(1, blurLongSide * 2 / Double(max(image.width, image.height)))
    let width = Int(Double(image.width) * scale), height = Int(Double(image.height) * scale)
    guard width > 0, height > 0 else { return nil }
    var pixels = [UInt8](repeating: 0, count: width * height)
    return pixels.withUnsafeMutableBufferPointer { buffer -> Double? in
      guard let base = buffer.baseAddress,
            let context = CGContext(data: base, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width,
                                    space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
      context.interpolationQuality = .high
      context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
      return blur(pixels: base, width: width, height: height, stride: width, box: person)
    }
  }

  /// 그림을 일부러 한 번 더 흐리게 만들어 본다. 또렷한 그림은 이때 많이 바뀌고, 이미 흐린 그림은 거의 그대로다.
  /// 가로와 세로 중 더 흐린 쪽을 쓴다(한쪽으로만 흔들린 사진도 잡으려고).
  private static func blur(pixels: UnsafePointer<UInt8>, width: Int, height: Int, stride: Int, box: CGRect) -> Double? {
    // 사진 잡음에 속지 않게 몇 칸씩 묶어 평균 낸다.
    let step = max(1, Int((Double(max(width, height)) / blurLongSide).rounded()))
    let x0 = max(0, Int(box.minX * Double(width))), x1 = min(width, Int(box.maxX * Double(width)))
    let y0 = max(0, Int(box.minY * Double(height))), y1 = min(height, Int(box.maxY * Double(height)))
    let columns = (x1 - x0) / step, rows = (y1 - y0) / step
    guard columns >= 24, rows >= 24 else { return nil }

    var cells = [Int32](repeating: 0, count: columns * rows)
    for row in 0..<rows {
      for column in 0..<columns {
        var sum: Int32 = 0
        for dy in 0..<step {
          let line = (y0 + row * step + dy) * stride + x0 + column * step
          for dx in 0..<step { sum += Int32(pixels[line + dx]) }
        }
        cells[row * columns + column] = sum
      }
    }

    let span = 9
    func measure(lines: Int, length: Int, lineStep: Int, cellStep: Int) -> Double? {
      var total = 0, lost = 0
      for line in 0..<lines {
        let start = line * lineStep
        for i in (span / 2)..<(length - span / 2 - 1) {
          let sharp = abs(Int(cells[start + (i + 1) * cellStep]) - Int(cells[start + i * cellStep])) * span
          // 9칸 평균끼리의 차이는 양 끝 칸의 차이와 같다.
          let soft = abs(Int(cells[start + (i + 1 + span / 2) * cellStep]) - Int(cells[start + (i - span / 2) * cellStep]))
          total += sharp
          lost += max(0, sharp - soft)
        }
      }
      // 무늬가 거의 없는 자리(민무늬 벽, 깜깜한 화면)는 흐린지 알 수 없다.
      guard total > lines * length * span * step * step / 2 else { return nil }
      return 1 - Double(lost) / Double(total)
    }
    guard let across = measure(lines: rows, length: columns, lineStep: columns, cellStep: 1),
          let down = measure(lines: columns, length: rows, lineStep: 1, cellStep: columns) else { return nil }
    return max(across, down)
  }

  /// `frameAspect`는 회전을 적용한 뒤의 가로 ÷ 세로.
  static func read(
    handler: VNImageRequestHandler,
    frameAspect: Double,
    segmentation: VNGeneratePersonSegmentationRequest.QualityLevel,
    previous: CGRect? = nil
  ) throws -> Reading {
    let poseRequest = VNDetectHumanBodyPoseRequest()
    let faceRequest = VNDetectFaceRectanglesRequest()
    faceRequest.revision = VNDetectFaceRectanglesRequestRevision3
    let bodyRequest = VNDetectHumanRectanglesRequest()
    bodyRequest.upperBodyOnly = false
    let maskRequest = VNGeneratePersonSegmentationRequest()
    maskRequest.qualityLevel = segmentation
    maskRequest.outputPixelFormat = kCVPixelFormatType_OneComponent8
    try handler.perform([poseRequest, bodyRequest, maskRequest, faceRequest])
    let faces = faceRequest.results ?? []

    let bodies = (bodyRequest.results ?? []).map { flip($0.boundingBox) }
    let poses = (poseRequest.results ?? []).map(landmarks(of:))
    let poseBoxes = poses.map(bounds(of:))

    // 여러 명이면 가장 크게 나온 사람을 주인공으로 본다.
    // 단, 직전 장면의 주인공이 그대로 있으면 계속 그 사람을 본다. 카메라 가까이 지나가는 사람이 훨씬 크게 보여도
    // 주인공이 가장 큰 사람의 15% 이상으로 보이면 넘어가지 않는다. 큰 사람이 계속 머물면 SubjectTracker가 3초 뒤에 넘겨준다.
    let candidates = bodies + poseBoxes.compactMap { $0 }
    let largest = candidates.max(by: { area($0) < area($1) })
    let same = previous.flatMap { before in candidates.max(by: { overlapRatio($0, before) < overlapRatio($1, before) }).flatMap { overlapRatio($0, before) > 0.4 ? $0 : nil } }
    let kept = same.flatMap { candidate in area(candidate) >= area(largest ?? candidate) * keepShare ? candidate : nil }
    let challenged = kept.flatMap { mine in largest.map { area($0) >= area(mine) * 2 && overlapRatio($0, mine) < 0.3 } } ?? false
    guard let main = kept ?? largest ?? faceFallback(faces: faces) else {
      return Reading(frameAspect: frameAspect, person: nil, landmarks: empty, face: mainFace(faces, in: nil, handler: handler, frameAspect: frameAspect))
    }

    // 주인공과 가장 많이 겹치는 관절 묶음을 고른다. 겹치지 않으면 다른 사람의 관절이라 버린다.
    var pose = empty
    var poseBox: CGRect?
    var bestOverlap: CGFloat = 0
    for (index, box) in poseBoxes.enumerated() {
      guard let box else { continue }
      let overlap = area(box.intersection(main)) / max(area(box), .ulpOfOne)
      // 주인공 틀 안에 쏙 들어가는 작은 관절 묶음은 뒤에 있는 다른 사람이다(2026-12-25 예랑님 인스타 캡처: 가까운 주인공 뒤 골목의 작은 사람).
      if overlap > 0.5 && area(box) >= area(main) * minPoseShare && overlap * area(box) > bestOverlap {
        bestOverlap = overlap * area(box)
        pose = poses[index]
        poseBox = box
      }
    }

    let rough = poseBox.map { main.union($0) } ?? main
    let mask = maskRequest.results?.first?.pixelBuffer
    let silhouette = mask.flatMap { silhouetteBounds(in: $0, near: rough) }
    // 몸과 떨어져 보이는 손처럼 실루엣에서 빠진 곳도, 관절을 찾았으면 틀 안에 넣는다.
    let person = silhouette.map { box in poseBox.map { box.union($0) } ?? box } ?? rough
    var reading = Reading(frameAspect: frameAspect, person: person, landmarks: pose)
    reading.challenged = challenged
    reading.face = mainFace(faces, in: person, handler: handler, frameAspect: frameAspect)
    return reading
  }

  /// 몸을 못 찾았을 때 얼굴로 사람 자리를 어림한다. 얼굴이 크게 나온 옆얼굴 사진이나 사람 많은 지하철 안처럼
  /// 몸 찾기가 실패해도 얼굴은 보이는 사진이 있다(예랑님 '별로인 사진' IMG_2715, 2848). 실루엣이 이 어림을 실제 몸 크기로 넓힌다.
  /// 얼굴이 사진 폭의 이 비율(8%)보다 작으면 쓰지 않는다. 멀리 있는 작은 얼굴은 몸 찾기가 놓친 지나가는 사람일 수 있다.
  private static let minFallbackFace: CGFloat = 0.08
  private static func faceFallback(faces: [VNFaceObservation]) -> CGRect? {
    guard let face = faces.map({ flip($0.boundingBox) }).max(by: { area($0) < area($1) }), face.width >= minFallbackFace else { return nil }
    // 어깨까지: 얼굴 폭의 세 배, 얼굴 위 이마부터 얼굴 높이의 두 배 아래까지. 사진 밖은 자른다.
    let guess = CGRect(x: face.midX - face.width * 1.5, y: face.minY - face.height * 0.3, width: face.width * 3, height: face.height * 3.3)
    return guess.intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
  }

  /// 주인공의 얼굴: 얼굴 가운데가 사람 틀 안에 있는 얼굴 중 가장 큰 것. 사람을 못 찾았으면 가장 큰 얼굴.
  /// 얼굴을 찾았을 때만 품질을 한 번 더 잰다(그 얼굴 하나만).
  private static func mainFace(_ faces: [VNFaceObservation], in person: CGRect?, handler: VNImageRequestHandler, frameAspect: Double) -> FaceReading? {
    let inside = faces.filter { face in
      let box = flip(face.boundingBox)
      return person.map { $0.contains(CGPoint(x: box.midX, y: box.midY)) } ?? true
    }
    guard let face = inside.max(by: { area($0.boundingBox) < area($1.boundingBox) }) else { return nil }
    let degrees = { (value: NSNumber?) in (value?.doubleValue ?? 0) * 180 / .pi }
    var reading = FaceReading(box: flip(face.boundingBox), roll: -degrees(face.roll), yaw: degrees(face.yaw), pitch: degrees(face.pitch))
    let quality = VNDetectFaceCaptureQualityRequest()
    quality.inputFaceObservations = [face]
    let marks = VNDetectFaceLandmarksRequest()
    marks.revision = VNDetectFaceLandmarksRequestRevision3
    marks.inputFaceObservations = [face]
    if (try? handler.perform([quality, marks])) != nil {
      if let value = quality.results?.first?.faceCaptureQuality { reading.quality = Double(value) }
      if let found = marks.results?.first { reading.shape = faceShape(found, frameAspect: frameAspect) }
    }
    return reading
  }

  /// FaceShape를 잰다. 좌표는 장면 기준(가로는 frameAspect를 곱해 세로와 같은 단위로, 아래가 +).
  static func faceShape(_ face: VNFaceObservation, frameAspect: Double) -> FaceShape? {
    guard let marks = face.landmarks, let contour = marks.faceContour, let lips = marks.outerLips, let nose = marks.nose,
          let leftEye = marks.leftEye, let rightEye = marks.rightEye else { return nil }
    let box = face.boundingBox, aspect = CGFloat(frameAspect)
    func points(_ region: VNFaceLandmarkRegion2D) -> [CGPoint] {
      region.normalizedPoints.map { CGPoint(x: (box.minX + $0.x * box.width) * aspect, y: 1 - (box.minY + $0.y * box.height)) }
    }
    func center(_ list: [CGPoint]) -> CGPoint {
      CGPoint(x: list.map(\.x).reduce(0, +) / CGFloat(list.count), y: list.map(\.y).reduce(0, +) / CGFloat(list.count))
    }
    let a = center(points(leftEye)), b = center(points(rightEye))
    let eyes = CGPoint(x: (a.x + b.x) / 2, y: (a.y + b.y) / 2)
    // 두 눈이 수평이 되게 세운다. 눈 가운데가 (0, 0)이고 아래가 +.
    let angle = atan2(b.y - a.y, b.x - a.x)
    let upright = { (p: CGPoint) -> CGPoint in
      let dx = p.x - eyes.x, dy = p.y - eyes.y
      return CGPoint(x: dx * cos(-angle) - dy * sin(-angle), y: dx * sin(-angle) + dy * cos(-angle))
    }
    let outline = points(contour).map(upright), mouth = upright(center(points(lips))), noseX = center(points(nose).map(upright)).x
    guard let chin = outline.max(by: { $0.y < $1.y }), let left = outline.min(by: { $0.x < $1.x }), let right = outline.max(by: { $0.x < $1.x }),
          mouth.y > 0, chin.y > mouth.y else { return nil }
    let tiny: CGFloat = 1e-4
    let side = log(Double(max(noseX - left.x, tiny)) / Double(max(right.x - noseX, tiny)))
    var shape = FaceShape(lower: Double((chin.y - mouth.y) / mouth.y), side: min(2.5, max(-2.5, side)), wide: Double((right.x - left.x) / chin.y))
    let brows = [marks.leftEyebrow, marks.rightEyebrow].compactMap { $0 }.flatMap(points).map(upright)
    if let browTop = brows.map(\.y).min(), let noseTip = points(nose).map(upright).map(\.y).max(),
       let jaw = width(of: outline, at: mouth.y) {
      let length = chin.y - browTop, widest = right.x - left.x
      if length > tiny, widest > tiny {
        shape.look = FaceLook(jawCheek: Double(jaw / widest), noseL: Double(noseTip / length), eyeMouth: Double(mouth.y / length))
      }
    }
    return shape
  }

  /// 윤곽 선이 높이 y를 지나는 곳들 가운데 가장 왼쪽과 가장 오른쪽의 거리. 두 곳 미만이면 nil.
  private static func width(of outline: [CGPoint], at y: CGFloat) -> CGFloat? {
    var xs: [CGFloat] = []
    for (p, q) in zip(outline, outline.dropFirst()) where (p.y - y) * (q.y - y) <= 0 && p.y != q.y {
      xs.append(p.x + (y - p.y) * (q.x - p.x) / (q.y - p.y))
    }
    guard xs.count >= 2, let low = xs.min(), let high = xs.max() else { return nil }
    return high - low
  }

  /// 직전 주인공이 가장 큰 사람 넓이의 이 비율 이상이면 계속 그 사람을 본다.
  private static let keepShare: CGFloat = 0.15

  /// 관절 묶음의 틀이 주인공 틀의 이 비율(8%)보다 작으면 주인공의 관절로 보지 않는다.
  private static let minPoseShare: CGFloat = 0.08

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
    // 대략의 틀 안에서 시작해 이어진 부분만 따라간다. 옆에 떨어져 선 사람은 이어져 있지 않아서 들어오지 않는다.
    let inner = rough.insetBy(dx: rough.width * 0.2, dy: rough.height * 0.1)
    let spanX = x1 - x0
    var visited = [Bool](repeating: false, count: spanX * (y1 - y0))
    var stack = [Int]()
    func visit(_ x: Int, _ y: Int) {
      guard x >= x0, x < x1, y >= y0, y < y1, pixels[y * stride + x] >= 128 else { return }
      let index = (y - y0) * spanX + (x - x0)
      if !visited[index] { visited[index] = true; stack.append(index) }
    }
    let seedX0 = min(x1, max(x0, Int(inner.minX * Double(width)))), seedX1 = max(seedX0, min(x1, Int(inner.maxX * Double(width))))
    let seedY0 = min(y1, max(y0, Int(inner.minY * Double(height)))), seedY1 = max(seedY0, min(y1, Int(inner.maxY * Double(height))))
    for y in seedY0..<seedY1 {
      for x in seedX0..<seedX1 { visit(x, y) }
    }
    while let index = stack.popLast() {
      let column = index % spanX, row = index / spanX
      columns[column] += 1
      rows[row] += 1
      for dy in -1...1 { for dx in -1...1 where dx != 0 || dy != 0 { visit(x0 + column + dx, y0 + row + dy) } }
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

  /// 두 틀이 얼마나 같은 자리인지(0~1).
  private static func overlapRatio(_ a: CGRect, _ b: CGRect) -> CGFloat {
    let common = area(a.intersection(b))
    return common / max(area(a) + area(b) - common, .ulpOfOne)
  }

  private static func area(_ box: CGRect) -> CGFloat {
    box.isNull ? 0 : box.width * box.height
  }
}

/// 실시간 장면에서 주인공을 이어서 본다. 앱(HybridPoseDetector)과 맥북 시험 도구가 같이 쓴다.
/// 장면이 1초 넘게 끊기면 새로 고르고, 주인공보다 두 배 넘게 큰 다른 사람이 3초 넘게 머물면 그 사람으로 넘어간다
/// (사진 찍어 줄 사람이 바뀐 것으로 본다). 잠깐 지나가는 사람에게는 끌려가지 않는다.
struct SubjectTracker {
  static let forgetAfter = 1.0
  static let switchAfter = 3.0
  private(set) var last: CGRect?
  private var lastTime = -Double.infinity
  private var challengerSince: Double?

  /// 이번 장면에서 이어서 볼 주인공 자리. time은 초.
  mutating func previous(at time: Double) -> CGRect? {
    if time - lastTime > Self.forgetAfter { last = nil; challengerSince = nil }
    lastTime = time
    return last
  }

  mutating func update(with reading: PoseReader.Reading, at time: Double) {
    // 한두 장면 놓친 정도로는 주인공을 잊지 않는다.
    if let person = reading.person { last = person }
    guard reading.challenged else { challengerSince = nil; return }
    let since = challengerSince ?? time
    challengerSince = since
    if time - since >= Self.switchAfter { last = nil; challengerSince = nil }
  }
}
