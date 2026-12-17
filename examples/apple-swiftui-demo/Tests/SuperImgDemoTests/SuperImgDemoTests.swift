import AVFoundation
import CoreGraphics
import Foundation
import SuperImg
import Testing
@testable import SuperImgDemoKit

struct SuperImgDemoTests {
    @Test @MainActor func demoViewModelLoadsInteractsRendersMetalAndExportsMuxedMP4() async throws {
        let vm = DemoViewModel()
        await vm.load()
        defer { vm.stop() }

        let artifact = try #require(vm.artifact)
        let frame0 = try #require(vm.currentFrame)
        let provider = try #require(vm.videoProvider)
        #expect(vm.activeState == "idle")
        #expect(frame0.ops.contains(where: { $0.entity == "cta" }))
        #expect(frame0.ops.contains(where: { $0.kind == .video && $0.asset == "clips/broll.mp4" }))

        let headline = try #require(frame0.ops.first { $0.id == "headline" })
        let caption = try #require(frame0.ops.first { $0.id == "runs-caption" })
        #expect(headline.bounds.y + headline.bounds.height <= caption.bounds.y)
        #expect(caption.lines?.first?.text.hasPrefix("LIVE") == true)
        #expect(frame0.ops.first { $0.id == "cta-label" }?.lines?.first?.text == "Tap Card to Animate")

        // 1. Update typed generated LaunchCardInputs struct
        vm.inputs.headline = "Shipped Native"
        vm.inputs.theme = .sunset
        vm.inputs.accent = "#f59e0b"
        let jsonData = try JSONEncoder().encode(vm.inputs)
        let stateAfterInputs = try await artifact.setInputs(String(decoding: jsonData, as: UTF8.self), atSeconds: 0.2)
        #expect(stateAfterInputs.state == "idle")

        // 2. Tap the "cta" entity -> state machine transitions idle -> celebrate
        let hit = try #require(frame0.hitTest(CGPoint(x: 120, y: 300), entityOnly: true))
        #expect(hit.entity == "cta")
        let afterTap = try await artifact.dispatchPointer(
            SuperImgPointerEvent(kind: .tap, x: Double(hit.localPoint.x), y: Double(hit.localPoint.y), entity: hit.entity, atSeconds: 0.2)
        )
        #expect(afterTap.state == "celebrate")

        // 3. Render updated scene with live video texture through Metal
        let celebratedFrame = try await artifact.sample(.init(seconds: 0.7, width: 960, height: 540))
        let activeCaption = try #require(celebratedFrame.ops.first { $0.id == "runs-caption" })
        #expect(activeCaption.lines?.first?.text.hasPrefix("ACTIVE") == true)
        #expect(celebratedFrame.ops.first { $0.id == "cta-label" }?.lines?.first?.text == "State: Celebrate!")
        if let metal = SuperImgMetalRenderer() {
            let tex = try metal.renderTexture(celebratedFrame, assets: artifact.assets, videoProvider: provider, scale: 1)
            #expect(tex.width == 960)
            #expect(tex.height == 540)
            let gpu = try SuperImgGPURenderer(device: metal.device)
            let gpuTex = try gpu.renderTexture(celebratedFrame, assets: artifact.assets, videoProvider: provider, scale: 1)
            #expect(gpuTex.width == 960)
            #expect(gpuTex.height == 540)
            #expect(gpu.mediaStatistics.textDraws > 0)
        }

        // 4. Export full H.264 + AAC MP4 on-device (with composited video texture + chime audio)
        let outDir = FileManager.default.temporaryDirectory.appendingPathComponent("demo-export-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: outDir) }

        let chime = try #require(vm.chimeURL)
        let outMP4 = outDir.appendingPathComponent("launch-card-demo.mp4")
        let exported = try await SuperImgExporter.exportMP4(
            to: outMP4,
            frameCount: 20,
            options: SuperImgExportOptions(width: 480, height: 270, fps: 20, scale: 0.5),
            assets: artifact.assets,
            videoProvider: provider,
            audioTracks: [SuperImgAudioClip(url: chime, startSeconds: 0, volume: 0.8)]
        ) { idx, sec in
            try await artifact.sample(.init(seconds: sec, frame: idx, width: 960, height: 540))
        }

        let avAsset = AVURLAsset(url: exported)
        let videoTracks = try await avAsset.loadTracks(withMediaType: .video)
        let audioTracks = try await avAsset.loadTracks(withMediaType: .audio)
        #expect(videoTracks.count == 1)
        #expect(audioTracks.count == 1)
    }
}
