// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "Pulse",
    platforms: [.iOS(.v18), .macOS(.v13)],
    dependencies: [.package(path: "../../superimg-swift")],
    targets: [
        .executableTarget(name: "Pulse", dependencies: [
            .product(name: "SuperImg", package: "superimg-swift")
        ])
    ]
)
