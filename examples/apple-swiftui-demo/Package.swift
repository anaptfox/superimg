// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "SuperImgDemoApp",
    platforms: [.iOS(.v18), .macOS(.v14)],
    products: [
        .library(name: "SuperImgDemoKit", targets: ["SuperImgDemoKit"]),
        .executable(name: "SuperImgDemoApp", targets: ["SuperImgDemoApp"]),
    ],
    dependencies: [
        .package(path: "../../packages/superimg-swift"),
    ],
    targets: [
        .target(
            name: "SuperImgDemoKit",
            dependencies: [
                .product(name: "SuperImg", package: "superimg-swift"),
            ],
            resources: [
                .copy("Resources/LaunchCard.superimg"),
            ]
        ),
        .executableTarget(
            name: "SuperImgDemoApp",
            dependencies: ["SuperImgDemoKit"]
        ),
        .executableTarget(
            name: "PlaybackBenchmark",
            dependencies: [
                "SuperImgDemoKit",
                .product(name: "SuperImg", package: "superimg-swift"),
            ]
        ),
        .testTarget(
            name: "SuperImgDemoTests",
            dependencies: ["SuperImgDemoKit"]
        ),
    ]
)
