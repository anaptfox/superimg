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

    @MainActor
    @Test func zeroJsTimelinePlaysOffMainThreadFiresTriggersAndLoopsCleanly() async throws {
        guard let device = MTLCreateSystemDefaultDevice() else { return }

        let baseFrame = DisplayListFrame(width: 240, height: 240, ops: [
            DisplayOp(
                id: "horizon-glow",
                kind: .ellipse,
                bounds: .init(x: 12, y: 96, width: 216, height: 108),
                opacity: 0.72,
                fill: .radialGradient(cx: 0.5, cy: 0.5, r: 0.5, stops: [
                    .init(color: "#d9a6473d", offset: 0.0),
                    .init(color: "#d9a64714", offset: 0.48),
                    .init(color: "#d9a64700", offset: 1.0),
                ])
            ),
            DisplayOp(
                id: "grain-halo",
                kind: .ellipse,
                bounds: .init(x: 24, y: 24, width: 192, height: 192),
                opacity: 0.84,
                entity: "halo",
                fill: .radialGradient(cx: 0.5, cy: 0.5, r: 0.5, stops: [
                    .init(color: "#e3b25262", offset: 0.0),
                    .init(color: "#e3b25222", offset: 0.48),
                    .init(color: "#e3b25200", offset: 1.0),
                ])
            ),
        ])

        let timeline = NativeCompiledTimeline(
            kind: "@foxworth/superimg/native-timeline",
            schemaVersion: 1,
            width: 240,
            height: 240,
            fps: 60,
            duration: 0.20,
            baseFrame: baseFrame,
            channels: [
                NativeTimelineChannel(opId: "grain-halo", property: "opacity", keyframes: [
                    .init(time: 0.0, value: .number(0.70), easing: "easeInOut"),
                    .init(time: 0.10, value: .number(0.95), easing: "easeInOut"),
                    .init(time: 0.20, value: .number(0.70), easing: "easeInOut"),
                ]),
            ],
            initialState: "opening",
            states: [
                .init(name: "opening", overrides: [
                    .init(opId: "grain-halo", opacityScale: 0.85),
                ]),
                .init(name: "connecting", overrides: [
                    .init(opId: "grain-halo", opacityScale: 1.0),
                ]),
                .init(name: "settling", overrides: [
                    .init(opId: "horizon-glow", opacityScale: 0.0),
                    .init(opId: "grain-halo", opacityScale: 0.0),
                ]),
            ],
            transitions: [
                .init(from: "opening", to: "connecting", trigger: "connect", duration: 0.06, easing: "easeInOut"),
                .init(from: "connecting", to: "settling", trigger: "settle", duration: 0.05, easing: "easeOut"),
                .init(from: "opening", to: "settling", trigger: "settle", duration: 0.05, easing: "easeOut"),
            ]
        )

        let source = SuperImgPlaybackSource.timeline(timeline)
        #expect(source.backend == .zeroJsTimeline)
        #expect(source.totalFrames == 12)

        let layer = CAMetalLayer()
        layer.device = device
        layer.pixelFormat = .bgra8Unorm
        layer.framebufferOnly = true
        layer.drawableSize = CGSize(width: 240, height: 240)

        let gpu = try SuperImgGPURenderer(device: device)
        let driver = try SuperImgPreparedPlaybackDriver(
            timeline: timeline,
            layer: layer,
            isLooping: true,
            preferredFramesPerSecond: 60,
            gpuRenderer: gpu
        )
        #expect(driver.backend == .zeroJsTimeline)
        #expect(driver.currentTimelineState == "opening")

        driver.seek(toFrame: 0)
        let firstDeadline = CACurrentMediaTime() + 3.0
        while driver.stats.completedFrames < 1 && CACurrentMediaTime() < firstDeadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        #expect(driver.stats.completedFrames >= 1)
        #expect(driver.stats.fallbackDraws == 0)
        #expect(gpu.statistics.layerDraws == 0)
        #expect(driver.hitTest(CGPoint(x: 120, y: 120), in: CGSize(width: 240, height: 240))?.entity == "halo")

        // Play across multiple loop boundaries while firing a state trigger thread-safely.
        driver.play()
        try await Task.sleep(for: .milliseconds(40))
        #expect(driver.fireTrigger("connect") == true)
        #expect(driver.currentTimelineState == "connecting")

        // Wait past >1 full 200ms loop + 60ms transition.
        try await Task.sleep(for: .milliseconds(300))
        driver.pause()
        let drainDeadline = CACurrentMediaTime() + 2.0
        while driver.stats.inFlight > 0 && CACurrentMediaTime() < drainDeadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        #expect(driver.stats.completedFrames > 5)
        #expect(driver.stats.fallbackDraws == 0)
        #expect(gpu.statistics.layerDraws == 0)
        let connectingFrame = try #require(driver.currentFrame)
        let haloOpacity = try #require(connectingFrame.ops.first(where: { $0.id == "grain-halo" })?.opacity)
        // Connecting state preserves the [0.70, 0.95] breathing channel at scale 1.0 across loops.
        #expect(haloOpacity >= 0.69 && haloOpacity <= 0.96)

        // Immediate trigger while paused snaps cleanly and triggers a redraw.
        let beforeSettle = driver.stats.completedFrames
        #expect(driver.fireTrigger("settle", immediate: true) == true)
        #expect(driver.currentTimelineState == "settling")
        let settleDeadline = CACurrentMediaTime() + 2.0
        while driver.stats.completedFrames <= beforeSettle && CACurrentMediaTime() < settleDeadline {
            try await Task.sleep(for: .milliseconds(10))
        }
        let settledFrame = try #require(driver.currentFrame)
        for op in settledFrame.ops {
            #expect(abs(op.opacity ?? 1) < 1e-4)
        }
        driver.stop()

        // Verify SuperImgMetalPlayerView mounts Zero-JS timelines, preserves driver identity on same timeline,
        // and uses framebufferOnly = true.
        let view = SuperImgMetalPlayerView(frame: CGRect(x: 0, y: 0, width: 240, height: 240))
        #expect(view.metalLayer.framebufferOnly == true)
        try view.mount(timeline: timeline, isPlaying: false, isLooping: true)
        let firstDriver = try #require(view.driver)
        try view.mount(timeline: timeline, isPlaying: false, isLooping: true)
        #expect(view.driver === firstDriver)
        #expect(view.fireTrigger("connect", immediate: true) == true)
        #expect(view.currentTimelineState == "connecting")
        view.unmount()
    }
}
#endif
