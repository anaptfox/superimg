import AVFoundation
import CoreGraphics
import CoreVideo
import Foundation
import Testing
@testable import SuperImg

struct VideoTextureTests {
    private static func pixelRGBA(in image: CGImage, x: Int, y: Int) -> (r: UInt8, g: UInt8, b: UInt8, a: UInt8) {
        var pixel: [UInt8] = [0, 0, 0, 0]
        let ctx = CGContext(
            data: &pixel,
            width: 1,
            height: 1,
            bitsPerComponent: 8,
            bytesPerRow: 4,
            space: CGColorSpace(name: CGColorSpace.sRGB)!,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        )!
        ctx.draw(
            image,
            in: CGRect(
                x: -CGFloat(x),
                y: -CGFloat(image.height - 1 - y),
                width: CGFloat(image.width),
                height: CGFloat(image.height)
            )
        )
        return (pixel[0], pixel[1], pixel[2], pixel[3])
    }

    /// Synthesize a 1-second 30fps H.264 `.mp4` that is pure red for t < 0.5s and pure blue for t >= 0.5s.
    private static func makeRedToBlueClip(at url: URL) async throws -> URL {
        let options = SuperImgExportOptions(width: 160, height: 120, fps: 30)
        return try await SuperImgExporter.exportMP4(to: url, frameCount: 30, options: options) { index, _ in
            let color = index < 15 ? "#ef4444" : "#2563eb"
            return DisplayListFrame(
                kind: "@foxworth/superimg/display-list",
                schemaVersion: 1,
                width: 160,
                height: 120,
                ops: [
                    DisplayOp(
                        id: "solid",
                        kind: .rect,
                        bounds: DisplayRect(x: 0, y: 0, width: 160, height: 120),
                        opacity: 1,
                        fill: .solid(color: color)
                    )
                ],
                anchors: [],
                issues: []
            )
        }
    }

    @Test func compositesFrameAccurateVideoFramesInCoreGraphicsMetalAndNestedMP4Export() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("superimg-vidtex-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }

        let brollURL = try await Self.makeRedToBlueClip(at: dir.appendingPathComponent("broll.mp4"))
        let provider = SuperImgVideoFrameProvider(videos: ["clips/broll.mp4": brollURL])

        @Sendable func makeSceneFrame(at seconds: Double) -> DisplayListFrame {
            DisplayListFrame(
                kind: "@foxworth/superimg/display-list",
                schemaVersion: 1,
                width: 320,
                height: 180,
                ops: [
                    DisplayOp(
                        id: "bg",
                        kind: .rect,
                        bounds: DisplayRect(x: 0, y: 0, width: 320, height: 180),
                        opacity: 1,
                        fill: .solid(color: "#0f172a")
                    ),
                    DisplayOp(
                        id: "broll-slot",
                        kind: .video,
                        bounds: DisplayRect(x: 40, y: 30, width: 240, height: 120),
                        opacity: 1,
                        shadow: DisplayShadow(color: "#00000080", offsetX: 0, offsetY: 8, blur: 12),
                        radius: 16,
                        asset: "clips/broll.mp4",
                        fit: "cover",
                        atSeconds: seconds
                    ),
                    DisplayOp(
                        id: "badge",
                        kind: .rect,
                        bounds: DisplayRect(x: 56, y: 46, width: 48, height: 20),
                        opacity: 1,
                        fill: .solid(color: "#22c55e"),
                        radius: 6
                    ),
                ],
                anchors: [],
                issues: []
            )
        }

        // 1. CoreGraphics frame-accurate compositing: t=0.1s -> red, t=0.8s -> blue
        let cgEarly = try SuperImgGraphicsRenderer.render(makeSceneFrame(at: 0.1), videoProvider: provider)
        let cgLate = try SuperImgGraphicsRenderer.render(makeSceneFrame(at: 0.8), videoProvider: provider)

        let earlyCenter = Self.pixelRGBA(in: cgEarly, x: 160, y: 90)
        let lateCenter = Self.pixelRGBA(in: cgLate, x: 160, y: 90)
        let badgePixel = Self.pixelRGBA(in: cgLate, x: 80, y: 56)

        #expect(earlyCenter.r > 180 && earlyCenter.b < 100)
        #expect(lateCenter.b > 180 && lateCenter.r < 100)
        #expect(badgePixel.g > 160 && badgePixel.r < 90)

        // 2. Metal GPU texture compositing matches CoreGraphics
        if let metal = SuperImgMetalRenderer() {
            let mtlEarly = try metal.renderImage(makeSceneFrame(at: 0.1), videoProvider: provider)
            let mtlLate = try metal.renderImage(makeSceneFrame(at: 0.8), videoProvider: provider)
            let mEarlyPx = Self.pixelRGBA(in: mtlEarly, x: 160, y: 90)
            let mLatePx = Self.pixelRGBA(in: mtlLate, x: 160, y: 90)
            #expect(mEarlyPx.r > 180 && mEarlyPx.b < 100)
            #expect(mLatePx.b > 180 && mLatePx.r < 100)
        }

        // 3. Nested composite MP4 export (video-inside-video + 48 kHz AAC audio)
        let wavURL = dir.appendingPathComponent("chime.wav")
        let fmt = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 48_000, channels: 1, interleaved: false)!
        let wav = try AVAudioFile(forWriting: wavURL, settings: fmt.settings)
        let buf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: 24_000)!
        buf.frameLength = 24_000
        for i in 0..<24_000 {
            buf.floatChannelData![0][i] = sin(Float(2.0 * Double.pi * 523.25 * Double(i) / 48_000.0)) * 0.35
        }
        try wav.write(from: buf)

        let compositeURL = dir.appendingPathComponent("composite.mp4")
        _ = try await SuperImgExporter.exportMP4(
            to: compositeURL,
            frameCount: 15,
            options: SuperImgExportOptions(width: 320, height: 180, fps: 30),
            videoProvider: provider,
            audioTracks: [SuperImgAudioClip(url: wavURL, startSeconds: 0, volume: 0.8)]
        ) { index, _ in
            makeSceneFrame(at: Double(index) / 15.0)
        }

        let exportedAsset = AVURLAsset(url: compositeURL)
        let vTracks = try await exportedAsset.loadTracks(withMediaType: .video)
        let aTracks = try await exportedAsset.loadTracks(withMediaType: .audio)
        #expect(vTracks.count == 1)
        #expect(aTracks.count == 1)
    }

    @Test func metalVideoStreamConvertsCVPixelBufferToZeroCopyMTLTexture() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("superimg-stream-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }

        let clipURL = try await Self.makeRedToBlueClip(at: dir.appendingPathComponent("stream.mp4"))
        let stream = SuperImgMetalVideoStream(url: clipURL, muted: true, looping: true)
        await stream.seek(to: 0.1)

        // Verify zero-copy CVPixelBuffer -> MTLTexture via CVMetalTextureCache
        if let metal = SuperImgMetalRenderer() {
            var pb: CVPixelBuffer?
            let attrs: [String: Any] = [
                kCVPixelBufferMetalCompatibilityKey as String: true,
                kCVPixelBufferIOSurfacePropertiesKey as String: [:],
            ]
            let status = CVPixelBufferCreate(
                kCFAllocatorDefault,
                160,
                120,
                kCVPixelFormatType_32BGRA,
                attrs as CFDictionary,
                &pb
            )
            #expect(status == kCVReturnSuccess)
            let pixelBuffer = try #require(pb)
            let tex = stream.makeMetalTexture(from: pixelBuffer, device: metal.device)
            #expect(tex != nil)
            #expect(tex?.width == 160)
            #expect(tex?.height == 120)
        }

        // Verify provider can register a live stream cleanly
        let provider = SuperImgVideoFrameProvider()
        provider.registerLiveStream(stream, forKey: "hero")
        #expect(provider.liveStream(forKey: "hero") != nil)
        let img = provider.frameImage(forAsset: "hero", atSeconds: 0.8)
        #expect(img != nil)
        #expect(img?.width == 160)
        #expect(img?.height == 120)
    }
}

extension VideoTextureTests {
    @Test func preloadedFramesAreBoundedAndInvalidatedOnReplacement() async throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID()).mp4")
        defer { try? FileManager.default.removeItem(at: url) }
        _ = try await Self.makeRedToBlueClip(at: url)
        let provider = try await SuperImgVideoFrameProvider(
            videos: ["slot": url],
            preload: ["slot": [0.8, 0.1, 0.1, .nan, 7.0 / 60, 0.3, 0.4, 0.5, 0.6, 0.7, 0.9]],
            maxCachedFrames: 8
        )
        // With the source gone, only valid, preloaded requests can succeed.
        try FileManager.default.removeItem(at: url)
        let early = try #require(provider.frameImage(forAsset: "slot", atSeconds: 0.1))
        let late = try #require(provider.frameImage(forAsset: "slot", atSeconds: 0.8))
        #expect(Self.pixelRGBA(in: early, x: 80, y: 60).r > 180)
        #expect(Self.pixelRGBA(in: late, x: 80, y: 60).b > 180)
        #expect(provider.frameImage(forAsset: "slot", atSeconds: 7.0 / 60) != nil)
        #expect(provider.frameImage(forAsset: "slot", atSeconds: 0.7) != nil)
        #expect(provider.frameImage(forAsset: "slot", atSeconds: 0.9) == nil)
        provider.register(url: url.deletingPathExtension(), forKey: "slot")
        #expect(provider.frameImage(forAsset: "slot", atSeconds: 0.1) == nil)
    }
}

extension VideoTextureTests {
    @Test func preloadedMetalFramesShareSurfacesAndRespectPresentationBoundaries() async throws {
        guard #available(macOS 15, iOS 18, *) else { return }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID()).mp4")
        defer { try? FileManager.default.removeItem(at: url) }
        _ = try await Self.makeRedToBlueClip(at: url)
        let times = [0.5, 29.0 / 60, 0.0, 1.0 / 60, 59.0 / 60, 0.2, 0.3, 0.4, 0.6]
        let provider = try await SuperImgVideoFrameProvider(
            videos: ["video": url], preload: ["video": times],
            maxCachedFrames: 8, preloadMetalBuffers: true
        )
        try FileManager.default.removeItem(at: url)
        let zero = try #require(provider.pixelBuffer(forAsset: "video", atSeconds: 0))
        let repeated = try #require(provider.pixelBuffer(forAsset: "video", atSeconds: 1.0 / 60))
        #expect(zero === repeated)
        #expect(CVPixelBufferGetIOSurface(zero) != nil)
        #expect(CVPixelBufferGetPixelFormatType(zero) == kCVPixelFormatType_32BGRA)
        #expect(provider.pixelBuffer(forAsset: "video", atSeconds: 59.0 / 60) != nil)
        #expect(provider.pixelBuffer(forAsset: "video", atSeconds: 0.6) == nil)

        let red = try #require(provider.frameImage(forAsset: "video", atSeconds: 29.0 / 60))
        let blue = try #require(provider.frameImage(forAsset: "video", atSeconds: 0.5))
        #expect(Self.pixelRGBA(in: red, x: 80, y: 60).r > 180)
        #expect(Self.pixelRGBA(in: blue, x: 80, y: 60).b > 180)
        provider.register(url: url.deletingPathExtension(), forKey: "video")
        #expect(provider.pixelBuffer(forAsset: "video", atSeconds: 0.5) == nil)
    }
}

#if canImport(Metal)
import Metal

extension VideoTextureTests {
    @Test func videoProfilesSelectAndReuseColorTables() throws {
        guard let device = MTLCreateSystemDefaultDevice() else { return }
        let mapping = MetalVideoMapping(device: device)
        let command = try #require(device.makeCommandQueue()?.makeCommandBuffer())
        func binding(_ name: CFString?) throws -> MetalVideoMapping.Binding {
            var buffer: CVPixelBuffer?
            let attrs: [String: Any] = [
                kCVPixelBufferMetalCompatibilityKey as String: true,
                kCVPixelBufferIOSurfacePropertiesKey as String: [:],
            ]
            let result = CVPixelBufferCreate(nil, 16, 16, kCVPixelFormatType_32BGRA,
                                             attrs as CFDictionary, &buffer)
            #expect(result == kCVReturnSuccess)
            let source = try #require(buffer)
            if let name {
                let space = try #require(CGColorSpace(name: name))
                CVBufferSetAttachment(source, kCVImageBufferCGColorSpaceKey, space, .shouldPropagate)
            } else {
                CVBufferSetAttachment(source, kCVImageBufferColorPrimariesKey,
                                      kCVImageBufferColorPrimaries_SMPTE_C, .shouldPropagate)
                CVBufferSetAttachment(source, kCVImageBufferTransferFunctionKey,
                                      kCVImageBufferTransferFunction_ITU_R_709_2, .shouldPropagate)
                CVBufferSetAttachment(source, kCVImageBufferYCbCrMatrixKey,
                                      kCVImageBufferYCbCrMatrix_ITU_R_601_4, .shouldPropagate)
            }
            return try #require(mapping.bind(source, until: command))
        }
        let identity = try binding(CGColorSpace.sRGB)
        #expect(identity.conversion == nil)
        let first = try #require(binding(CGColorSpace.displayP3).conversion)
        let second = try #require(binding(CGColorSpace.displayP3).conversion)
        #expect(first === second)
        let linear = try #require(binding(CGColorSpace.linearSRGB).conversion)
        #expect(linear !== first)
        let ntsc = try #require(binding(nil).conversion)
        let repeated = try #require(binding(nil).conversion)
        #expect(ntsc === repeated)
        #expect(mapping.tablesBuilt == 3)
        command.commit()
        command.waitUntilCompleted()
    }

    @Test func metalVideoMatchesColorManagedImageAcrossSeeks() async throws {
        guard let device = MTLCreateSystemDefaultDevice() else { return }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("colors-\(UUID()).mp4")
        defer { try? FileManager.default.removeItem(at: url) }
        _ = try await Self.makeRedToBlueClip(at: url)
        let times = [0.1, 0.8, 0.1]
        let provider = try await SuperImgVideoFrameProvider(
            videos: ["v": url], preload: ["v": times], preloadMetalBuffers: true)
        let images = try await SuperImgVideoFrameProvider(videos: ["v": url], preload: ["v": times])
        let gpu = try SuperImgGPURenderer(device: device)
        func center(_ frame: DisplayListFrame, _ source: SuperImgVideoFrameProvider) throws -> [UInt8] {
            let tex = try gpu.renderTexture(frame, videoProvider: source)
            var pixel = [UInt8](repeating: 0, count: 4)
            tex.getBytes(&pixel, bytesPerRow: 4, from: MTLRegionMake2D(80, 60, 1, 1), mipmapLevel: 0)
            return pixel
        }
        for time in times {
            let frame = DisplayListFrame(width: 160, height: 120, ops: [
                .init(id: "slot", kind: .video, bounds: .init(x: 0, y: 0, width: 160, height: 120),
                      asset: "v", atSeconds: time)
            ])
            let actual = try center(frame, provider)
            let expected = try center(frame, images)
            for i in 0..<4 { #expect(abs(Int(actual[i]) - Int(expected[i])) <= 2) }
        }
        #expect(gpu.mediaStatistics.mappedFrames == times.count)
        #expect(gpu.videoColorTableCount <= 1)
    }
}
#endif
