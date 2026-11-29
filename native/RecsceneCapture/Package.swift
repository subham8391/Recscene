// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "RecsceneCapture",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(
            name: "recscene-capture",
            dependencies: ["WhisperFramework"],
            path: "Sources/recscene-capture",
            exclude: ["Info.plist"],
            linkerSettings: [
                // Embed an Info.plist so TCC has usage descriptions when the helper runs on its own.
                .unsafeFlags([
                    "-Xlinker", "-sectcreate",
                    "-Xlinker", "__TEXT",
                    "-Xlinker", "__info_plist",
                    "-Xlinker", "Sources/recscene-capture/Info.plist"
                ])
            ]
        ),
        // Spec 205: whisper.cpp as the prebuilt XCFramework its README documents (Metal on Apple silicon); models are downloaded by the app on first use.
        .binaryTarget(
            name: "WhisperFramework",
            url: "https://github.com/ggml-org/whisper.cpp/releases/download/v1.7.5/whisper-v1.7.5-xcframework.zip",
            checksum: "c7faeb328620d6012e130f3d705c51a6ea6c995605f2df50f6e1ad68c59c6c4a"
        )
    ],
    swiftLanguageVersions: [.v5]
)
