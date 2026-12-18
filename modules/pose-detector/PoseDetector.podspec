require "json"

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

Pod::Spec.new do |s|
  s.name         = "PoseDetector"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = "https://github.com/yerang2018/insta-shot"
  s.license      = package["license"]
  s.author       = "Insta Shot"
  s.platforms    = { :ios => min_ios_version_supported }
  s.source       = { :git => "https://github.com/yerang2018/insta-shot.git", :tag => s.version.to_s }
  s.source_files = "ios/**/*.swift"

  load "nitrogen/generated/ios/PoseDetector+autolinking.rb"
  add_nitrogen_files(s)

  s.dependency "VisionCamera"
  install_modules_dependencies(s)
end
