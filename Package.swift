// swift-tools-version: 5.9
// myeditor の Mac のアプリ。殻は Swift、中身は app/ の画面。

import PackageDescription

let package = Package(
    name: "MyEditor",
    platforms: [.macOS(.v13)],
    targets: [
        .target(name: "EditorKit", path: "mac/Sources/EditorKit"),
        .executableTarget(name: "MyEditor", dependencies: ["EditorKit"], path: "mac/Sources/MyEditor"),
        .executableTarget(name: "EditorSnapshot", dependencies: ["EditorKit"], path: "mac/Sources/EditorSnapshot"),
        .testTarget(name: "EditorKitTests", dependencies: ["EditorKit"], path: "mac/Tests/EditorKitTests"),
    ]
)
