#if canImport(Metal) && canImport(CoreImage)
import CoreGraphics
import Foundation
import Metal
import QuartzCore
import Testing
@testable import SuperImg

struct MetalPlayerViewTests {
    @MainActor
    @Test(.enabled(if: ProcessInfo.processInfo.environment["SUPERIMG_RUST_CARD"] != nil))
    func preparedPlaybackDriverRendersSeeksUpdatesAndHitTests() async throws {
        guard let device = MTLCreateSystemDefaultDevice() else { return }
        let env = ProcessInfo.processInfo.environment
        let cardPath = try #require(env["SUPERIMG_RUST_CARD"])
        let library = env["SUPERIMG_RUST_LIBRARY"].map { URL(fileURLWithPath: $0) }
        let scene = try SuperImgPreparedScene(
            program: try Data(contentsOf: URL(fileURLWithPath: cardPath)),
            libraryURL: library
        )
        let layer = CAMetalLayer()
        layer.device = device
        layer.pixelFormat = .bgra8Unorm
        layer.drawableSize = CGSize(width: 960, height: 540)

        let gpu = try SuperImgGPURenderer(device: device)
        let driver = try SuperImgPreparedPlaybackDriver(
            scene: scene,
            layer: layer,
            state: .init(text: ["headline": "Metal Player Live"]),
            gpuRenderer: gpu
        )
        driver.update(boundsSize: CGSize(width: 960, height: 540))
        driver.seek(toFrame: 45)

        // Wait up to 3 seconds for the off-main-thread render queue + GPU completion handler.
        let deadline = CACurrentMediaTime() + 3.0
        while driver.stats.completedFrames < 1 && CACurrentMediaTime() < deadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        #expect(driver.stats.submittedFrames >= 1)
        #expect(driver.stats.completedFrames >= 1)
        #expect(driver.stats.fallbackDraws == 0)
        #expect(driver.stats.lastFrameIndex == 45)
        let rendered = try #require(driver.currentFrame)
        #expect(rendered.ops.first { $0.id == "headline" }?.lines?.first?.text == "Metal Player Live")
        #expect(driver.hitTest(CGPoint(x: 100, y: 300), in: CGSize(width: 960, height: 540))?.entity == "cta")

        // Verify live state mutation redraws cleanly while paused.
        let before = driver.stats.completedFrames
        driver.update(state: .init(
            text: ["headline": "Updated Live"],
            events: [.init(frame: 30, trigger: "tap:cta")]
        ))
        let updateDeadline = CACurrentMediaTime() + 3.0
        while driver.stats.completedFrames <= before && CACurrentMediaTime() < updateDeadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        let updated = try #require(driver.currentFrame)
        #expect(updated.ops.first { $0.id == "headline" }?.lines?.first?.text == "Updated Live")
        #expect(updated.ops.first { $0.id == "cta-label" }?.lines?.first?.text == "State: Celebrate!")

        // Verify brief automatic playback advances frames off the main thread.
        let framesBeforePlay = driver.stats.completedFrames
        driver.play()
        try await Task.sleep(for: .milliseconds(150))
        driver.pause()
        let drainDeadline = CACurrentMediaTime() + 2.0
        while driver.stats.inFlight > 0 && CACurrentMediaTime() < drainDeadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        #expect(driver.stats.completedFrames > framesBeforePlay)
        driver.stop()
        await scene.close()
    }

    @MainActor
    @Test func playerViewInitializesCleanlyWithoutScene() {
        let view = SuperImgMetalPlayerView(frame: CGRect(x: 0, y: 0, width: 320, height: 180))
        #expect(view.driver == nil)
        #expect(view.hitTestEntity(at: CGPoint(x: 50, y: 50)) == nil)
        view.unmount()
    }

    @MainActor
    @Test func playbackSourceFallsBackToJavaScriptCoreWhenNoPreparedJson() async throws {
        guard let device = MTLCreateSystemDefaultDevice() else { return }
        let fixtureDir = try #require(
            Bundle.module.url(forResource: "hello-world", withExtension: "superimg", subdirectory: "ArtifactFixtures")
        )
        let source = try await SuperImgPlaybackSource.load(directory: fixtureDir)
        #expect(source.backend == .javascriptCore)
        let layer = CAMetalLayer()
        layer.device = device
        layer.pixelFormat = .bgra8Unorm
        layer.drawableSize = CGSize(width: 320, height: 180)
        let gpu = try SuperImgGPURenderer(device: device)
        let driver = try SuperImgPreparedPlaybackDriver(source: source, layer: layer, gpuRenderer: gpu)
        driver.seek(toFrame: 0)
        let deadline = CACurrentMediaTime() + 5.0
        while driver.stats.completedFrames < 1 && CACurrentMediaTime() < deadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        #expect(driver.stats.completedFrames >= 1)
        #expect(driver.currentFrame != nil)
        driver.stop()
    }

    @MainActor
    @Test(.enabled(if: ProcessInfo.processInfo.environment["SUPERIMG_RUST_BUNDLE"] != nil))
    func playbackSourceAutoSelectsRustPreparedFromVerifiedBundle() async throws {
        let env = ProcessInfo.processInfo.environment
        let bundleDir = URL(fileURLWithPath: try #require(env["SUPERIMG_RUST_BUNDLE"]))
        let library = env["SUPERIMG_RUST_LIBRARY"].map { URL(fileURLWithPath: $0) }
        let source = try await SuperImgPlaybackSource.load(directory: bundleDir, libraryURL: library)
        #expect(source.backend == .rustPrepared)
        // Missing Rust dylib falls back cleanly to JavaScriptCore on the same bundle.
        let fallback = try await SuperImgPlaybackSource.load(
            directory: bundleDir,
            libraryURL: URL(fileURLWithPath: "/nonexistent/libsuperimg_rust.dylib")
        )
        #expect(fallback.backend == .javascriptCore)
    }
}
#endif
