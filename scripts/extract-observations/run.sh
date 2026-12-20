#!/bin/sh
# 맥북 도구를 만들고 바로 실행한다. 앱과 같은 PoseReader.swift를 쓴다.
set -e
here="$(cd "$(dirname "$0")" && pwd)"
tool="${TMPDIR:-/tmp}/insta-shot-extract-observations"
xcrun swiftc -O "$here/../../modules/pose-detector/ios/PoseReader.swift" "$here/main.swift" -o "$tool"
exec "$tool" "$@"
