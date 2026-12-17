import AVFoundation
import CoreGraphics
import Foundation
import XCTest
@testable import SuperImg

final class ExporterTests: XCTestCase {
    func testFrameAssetOverrideExpiresAndRestoresStaticAsset() async throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID()).mp4")
        defer { try? FileManager.default.removeItem(at: url) }
        var surface = try SuperImgRasterSurface(width: 1, height: 1)
        let red = try surface.update(indices: Data([0]), palette: Data([255, 0, 0, 255]))
        let blue = try surface.updatePalette(Data([0, 0, 255, 255]))
        let frame = DisplayListFrame(width: 64, height: 48, ops: [
            DisplayOp(id: "screen", kind: .image, bounds: .init(x: 0, y: 0, width: 64, height: 48),
                      asset: "grid", fit: "fill", pixelArt: true)
        ])
        let options = SuperImgExportOptions(width: 64, height: 48, fps: 12)
        _ = try await SuperImgExporter.exportMP4(
            to: url, frameCount: 3, options: options, assets: ["grid": red],
            assetProvider: { index, seconds in
                XCTAssertEqual(seconds, Double(index) / 12)
                return index == 1 ? ["grid": blue] : [:]
            }
        ) { _, _ in frame }
        let generator = AVAssetImageGenerator(asset: AVURLAsset(url: url))
        generator.requestedTimeToleranceBefore = .zero
        generator.requestedTimeToleranceAfter = .zero
        for i in 0..<3 {
            let time = CMTime(value: Int64(i), timescale: 12)
            let sample = try await generator.image(at: time)
            var rgba = [UInt8](repeating: 0, count: 4)
            try rgba.withUnsafeMutableBytes { bytes in
                let ctx = try XCTUnwrap(CGContext(
                    data: bytes.baseAddress, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
                    space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
                ))
                ctx.draw(sample.image, in: CGRect(x: 0, y: 0, width: 1, height: 1))
            }
            XCTAssertGreaterThan(rgba[i == 1 ? 2 : 0], 200)
            XCTAssertLessThan(rgba[i == 1 ? 0 : 2], 50)
        }

        // Without a static fallback, omission must surface the missing image.
        do {
            _ = try await SuperImgExporter.exportMP4(
                to: url, frameCount: 2, options: options,
                assetProvider: { i, _ in i == 0 ? ["grid": blue] : [:] }
            ) { _, _ in frame }
            XCTFail("A live asset leaked into the next frame")
        } catch SuperImgError.missingAsset("grid") {}
    }

    func testExportMP4ProducesValidTrackDimensionsAndDuration() async throws {
        let outputURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("superimg-export-\(UUID().uuidString).mp4")
        defer { try? FileManager.default.removeItem(at: outputURL) }

        let options = SuperImgExportOptions(
            width: 64,
            height: 48,
            fps: 24,
            codec: .h264,
            scale: 1
        )
        let frameCount = 12

        let exportedURL = try await SuperImgExporter.exportMP4(
            to: outputURL,
            frameCount: frameCount,
            options: options
        ) { index, seconds in
            let progress = Double(index) / Double(max(1, frameCount - 1))
            let boxX = 4.0 + progress * 36.0
            let frame = DisplayListFrame(
                kind: "@foxworth/superimg/display-list",
                schemaVersion: 1,
                width: 64,
                height: 48,
                ops: [
                    DisplayOp(
                        id: "bg",
                        kind: .rect,
                        bounds: .init(x: 0, y: 0, width: 64, height: 48),
                        matrix: nil,
                        opacity: 1,
                        blendMode: nil,
                        clips: nil,
                        fill: .solid(color: "#111827"),
                        stroke: nil,
                        radius: nil,
                        d: nil,
                        fillRule: nil,
                        asset: nil,
                        fit: nil,
                        pixelArt: nil,
                        lines: nil,
                        fontFamily: nil,
                        fontSize: nil,
                        fontWeight: nil,
                        fontStyle: nil,
                        letterSpacing: nil,
                        lineHeight: nil,
                        align: nil,
                        color: nil,
                        metricsExact: nil
                    ),
                    DisplayOp(
                        id: "mover",
                        kind: .rect,
                        bounds: .init(x: boxX, y: 14, width: 20, height: 20),
                        matrix: nil,
                        opacity: 1,
                        blendMode: nil,
                        clips: nil,
                        fill: .solid(color: seconds >= 0.25 ? "#22c55e" : "#38bdf8"),
                        stroke: nil,
                        radius: 4,
                        d: nil,
                        fillRule: nil,
                        asset: nil,
                        fit: nil,
                        pixelArt: nil,
                        lines: nil,
                        fontFamily: nil,
                        fontSize: nil,
                        fontWeight: nil,
                        fontStyle: nil,
                        letterSpacing: nil,
                        lineHeight: nil,
                        align: nil,
                        color: nil,
                        metricsExact: nil
                    ),
                ],
                anchors: [],
                issues: []
            )
            try frame.validate()
            return frame
        }

        XCTAssertEqual(exportedURL, outputURL)
        XCTAssertTrue(FileManager.default.fileExists(atPath: outputURL.path))

        let asset = AVURLAsset(url: outputURL)
        let videoTracks = try await asset.loadTracks(withMediaType: .video)
        XCTAssertEqual(videoTracks.count, 1)

        let track = try XCTUnwrap(videoTracks.first)
        let naturalSize = try await track.load(.naturalSize)
        XCTAssertEqual(naturalSize, CGSize(width: 64, height: 48))

        let duration = try await asset.load(.duration)
        XCTAssertEqual(CMTimeGetSeconds(duration), 0.5, accuracy: 0.1)
    }
}
