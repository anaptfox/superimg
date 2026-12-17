// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "NativePixels",
    platforms: [.iOS(.v18), .macOS(.v13)],
    dependencies: [.package(path: "../../superimg-swift")],
    targets: [
        .executableTarget(name: "NativePixels", dependencies: [
            .product(name: "SuperImg", package: "superimg-swift")
        ])
    ]
)
