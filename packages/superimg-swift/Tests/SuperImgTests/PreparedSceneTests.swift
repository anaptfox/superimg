import CoreGraphics
import Foundation
import Testing
@testable import SuperImg

struct PreparedSceneTests {
    @Test(.enabled(if: ProcessInfo.processInfo.environment["SUPERIMG_RUST_PARITY"] != nil))
    func comparePreparedFrames() async throws {
        let env = ProcessInfo.processInfo.environment
        let directory = URL(fileURLWithPath: try #require(env["SUPERIMG_RUST_PARITY"]))
        let library = env["SUPERIMG_RUST_LIBRARY"].map { URL(fileURLWithPath: $0) }
        for name in ["pulse", "card", "copy", "layout", "lower", "cover", "transforms"] {
            func data(_ ext: String) throws -> Data {
                try Data(contentsOf: directory.appendingPathComponent(name + "." + ext))
            }
            let scene = try SuperImgPreparedScene(program: data("json"), libraryURL: library)
            let requests = try JSONDecoder().decode([SuperImgPreparedScene.Request].self, from: data("requests.json"))
            let reference = try data("node.bin")
            var cursor = 0
            for request in requests {
                let bytes = try await scene.sampleBinary(request)
                let length = UInt32(bytes.count).littleEndian
                let end = cursor + 4 + bytes.count
                try #require(end <= reference.count)
                #expect(reference[cursor..<(cursor + 4)] == withUnsafeBytes(of: length) { Data($0) })
                #expect(reference[(cursor + 4)..<end] == bytes)
                _ = try DisplayListBinaryDecoder.decode(bytes)
                cursor = end
            }
            #expect(cursor == reference.count)
            await scene.close()
        }
    }

    @Test(.enabled(if: ProcessInfo.processInfo.environment["SUPERIMG_RUST_PARITY"] != nil))
    func fittedCardHitTestingAndCompositing() async throws {
        let env = ProcessInfo.processInfo.environment
        let directory = URL(fileURLWithPath: try #require(env["SUPERIMG_RUST_PARITY"]))
        let scene = try SuperImgPreparedScene(
            program: Data(contentsOf: directory.appendingPathComponent("card.json")),
            libraryURL: env["SUPERIMG_RUST_LIBRARY"].map { URL(fileURLWithPath: $0) }
        )
        let request = SuperImgPreparedScene.Request(frame: 50, events: [.init(frame: 30, trigger: "tap:cta")],
                                                    viewport: .init(width: 640, height: 480))
        let fitted = try await scene.sample(request)
        #expect(fitted.hitTest(CGPoint(x: 80, y: 260), entityOnly: true)?.entity == "cta")
        #expect(fitted.hitTest(CGPoint(x: 80, y: 35), entityOnly: true) == nil)
        #expect(fitted.ops.first { $0.id == "emblem" }?.mask != nil)
        #expect(fitted.ops.first { $0.id == "cta-card" }?.shadow != nil)
        #expect(fitted.ops.first { $0.id == "broll-video" }?.asset == "clips/broll.mp4")
        #expect(fitted.ops.first { $0.id == "runs-caption" }?.lines?.first?.text.hasPrefix("ACTIVE") == true)
        #expect(fitted.ops.allSatisfy { $0.matrix?.f == 60 })
        let image = try SuperImgGraphicsRenderer.render(fitted)
        #expect(image.width == 640 && image.height == 480)
        let restored = try await scene.sample(.init(frame: 0))
        #expect(restored.width == 960 && restored.height == 540)
        await scene.close()
    }

    @Test func missingRuntimeThrowsWithoutFallback() {
        let program = Data(#"{"frames":10,"fps":10}"#.utf8)
        #expect(throws: SuperImgError.self) {
            try SuperImgPreparedScene(program: program, libraryURL: URL(fileURLWithPath: "/missing/rust.dylib"))
        }
    }

    @Test func missingPreparedBundleThrowsIntegrityError() {
        #expect(throws: SuperImgError.self) {
            try SuperImgPreparedScene.load(
                directory: URL(fileURLWithPath: "/nonexistent/missing.superimg"),
                libraryURL: URL(fileURLWithPath: "/missing/rust.dylib")
            )
        }
    }

    @Test(.enabled(if: ProcessInfo.processInfo.environment["SUPERIMG_RUST_BUNDLE"] != nil))
    func loadPreparedFromArtifactBundleAndRenderOnGPU() async throws {
        let env = ProcessInfo.processInfo.environment
        let bundleDir = URL(fileURLWithPath: try #require(env["SUPERIMG_RUST_BUNDLE"]))
        let library = env["SUPERIMG_RUST_LIBRARY"].map { URL(fileURLWithPath: $0) }
        let scene = try SuperImgPreparedScene.load(directory: bundleDir, libraryURL: library)
        #expect(scene.totalFrames == 180)
        #expect(scene.fps == 60)
        let taps = [SuperImgPreparedScene.Event(frame: 30, trigger: "tap:cta")]
        let frame = try await scene.sample(.init(frame: 45, inputs: ["speed": 1.3], text: ["headline": "Bundle Rust"], events: taps))
        #expect(frame.ops.first { $0.id == "headline" }?.lines?.first?.text == "Bundle Rust")
        #expect(frame.ops.first { $0.id == "cta-label" }?.lines?.first?.text == "State: Celebrate!")
        #if canImport(Metal) && canImport(CoreImage)
        if let gpu = try? SuperImgGPURenderer() {
            let tex = try gpu.renderTexture(frame, assets: scene.assets, scale: 1)
            #expect(tex.width == 960 && tex.height == 540)
            #expect(gpu.mediaStatistics.textDraws > 0)
        }
        #endif
        await scene.close()
    }

    @Test(.enabled(if: ProcessInfo.processInfo.environment["SUPERIMG_RUST_CARD"] != nil))
    func launchCardPlayback() async throws {
        let environment = ProcessInfo.processInfo.environment
        let path = try #require(environment["SUPERIMG_RUST_CARD"])
        let library = environment["SUPERIMG_RUST_LIBRARY"].map { URL(fileURLWithPath: $0) }
        let program = try Data(contentsOf: URL(fileURLWithPath: path))
        let scene = try SuperImgPreparedScene(program: program, libraryURL: library)
        #expect(scene.totalFrames == 180)
        #expect(scene.fps == 60)
        let first = try await scene.sampleBinary(.init(frame: 0))
        let taps = [SuperImgPreparedScene.Event(frame: 30, trigger: "tap:cta")]
        let active = try await scene.sample(at: 0.75, inputs: ["speed": 1.5], events: taps)
        #expect(active.ops.first { $0.id == "cta-label" }?.lines?.first?.text == "State: Celebrate!")
        #expect(active.hitTest(CGPoint(x: 100, y: 300), entityOnly: true)?.entity == "cta")
        let normal = try await scene.sample(.init(frame: 45, events: taps))
        #expect(active.ops.first { $0.id == "rail-fill" }?.bounds.width != normal.ops.first { $0.id == "rail-fill" }?.bounds.width)
        let rewind = try await scene.sample(at: -1, events: taps)
        #expect(try DisplayListBinaryDecoder.decode(first) == rewind)
        let last = try await scene.sample(.init(frame: 179))
        #expect(try await scene.sample(at: 100) == last)
        await #expect(throws: SuperImgError.self) { try await scene.sample(.init(frame: 180)) }
        await #expect(throws: SuperImgError.self) { try await scene.sample(.init(frame: 45, variant: "missing")) }
        await #expect(throws: SuperImgError.self) { try await scene.sample(.init(frame: 45, inputs: ["speed": -1])) }
        #expect(try await scene.sampleBinary(.init(frame: 0)) == first)
        #expect(try SuperImgGraphicsRenderer.render(active).width == 960)
        await #expect(throws: SuperImgError.self) {
            try await scene.sample(.init(frame: 0, text: ["unknown": "Entry"]))
        }
        let title = "Swift 🦊 native layout for a second line"
        let changed = try await scene.sample(.init(frame: 45, text: ["headline": title], events: taps))
        let headline = try #require(changed.ops.first { $0.id == "headline" })
        let original = try #require(normal.ops.first { $0.id == "headline" })
        let lines = try #require(headline.lines)
        #expect(lines.count > 1)
        #expect(lines.map(\.text).joined(separator: " ") == title)
        #expect(headline.bounds.height > original.bounds.height)
        #expect(changed.ops.first { $0.id == "cta-card" } == normal.ops.first { $0.id == "cta-card" })
        #expect(try SuperImgGraphicsRenderer.render(changed).width == 960)
        #expect(try await scene.sample(.init(frame: 45, events: taps)) == normal)
        await scene.close()
        await scene.close()
        await #expect(throws: SuperImgError.self) { try await scene.sample(.init(frame: 0)) }
    }
}
