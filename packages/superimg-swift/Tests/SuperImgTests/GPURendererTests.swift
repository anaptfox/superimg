#if canImport(Metal) && canImport(CoreImage)
import Metal
import QuartzCore
import Testing
@testable import SuperImg

struct GPURendererTests {
    private func pixels(_ texture: MTLTexture) -> [UInt8] {
        var bytes = [UInt8](repeating: 0, count: texture.width * texture.height * 4)
        texture.getBytes(&bytes, bytesPerRow: texture.width * 4,
                         from: MTLRegionMake2D(0, 0, texture.width, texture.height), mipmapLevel: 0)
        return bytes
    }

    @Test func completedTextureMatchesReferenceAndReusesLayers() throws {
        guard let reference = SuperImgMetalRenderer() else { return }
        let gpu = try SuperImgGPURenderer(device: reference.device)
        let bounds = DisplayRect(x: 0, y: 0, width: 200, height: 120)
        let frame = DisplayListFrame(width: 200, height: 120, ops: [
            DisplayOp(id: "bg", kind: .rect, bounds: bounds, fill: .linearGradient(
                x1: 0, y1: 0, x2: 1, y2: 1, stops: [
                    .init(color: "#020617", offset: 0), .init(color: "#cc4422", offset: 0.55),
                    .init(color: "#172554", offset: 1)])),
            DisplayOp(id: "shape", kind: .ellipse, bounds: .init(x: 0, y: 0, width: 70, height: 40),
                      matrix: .init(a: 1, b: 0, c: 0, d: 1, e: 20, f: 10), opacity: 0.6,
                      clips: [.init(x: 42, y: 10, width: 50, height: 60, radius: 8)], fill: .solid(color: "#00ff00")),
            DisplayOp(id: "shadow", kind: .rect, bounds: .init(x: 110, y: 30, width: 65, height: 55),
                      shadow: .init(color: "#00112288", offsetY: 4, blur: 7), fill: .solid(color: "#336699"), radius: 6),
            DisplayOp(id: "arc", kind: .path, bounds: bounds,
                      stroke: .init(color: "#38bdf8", width: 5, lineCap: "round", lineJoin: "round"),
                      d: "M 60 54 A 26 26 0 1 1 59.9 54 Z", trimStart: 0.1, trimEnd: 0.78)
        ])
        for scale: CGFloat in [1, 2] {
            let expected = pixels(try reference.renderTexture(frame, scale: scale))
            let actual = pixels(try gpu.renderTexture(frame, scale: scale))
            #expect(expected.count == actual.count)
            let error = zip(expected, actual).reduce(0) { $0 + abs(Int($1.0) - Int($1.1)) }
            #expect(Double(error) / Double(expected.count) < 1)
            #expect(try pixels(gpu.renderTexture(frame, scale: scale)) == actual)
        }
        #expect(gpu.statistics.strokeDraws == 4)
        #expect(gpu.statistics.nativeDraws == 12)
        #expect(gpu.statistics.hits == 2)
        #expect(gpu.statistics.misses == 2)
    }

    @MainActor @Test func submitsToBGRADrawable() throws {
        guard let device = MTLCreateSystemDefaultDevice() else { return }
        let layer = CAMetalLayer()
        layer.device = device
        layer.pixelFormat = .bgra8Unorm
        layer.drawableSize = CGSize(width: 128, height: 128)
        let drawable = try #require(layer.nextDrawable())
        let gpu = try SuperImgGPURenderer(device: device)
        let frame = DisplayListFrame(width: 64, height: 32, ops: [
            DisplayOp(id: "bg", kind: .rect, bounds: .init(x: 0, y: 0, width: 64, height: 32),
                      fill: .solid(color: "#abcdef"))
        ])
        let completed = DispatchSemaphore(value: 0)
        let command = try gpu.draw(frame, into: drawable) { _ in
            completed.signal()
        }
        #expect(completed.wait(timeout: .now() + 5) == .success)
        #expect(command.status == .completed)
    }

    @Test func rejectsUnsupportedBlendsAndClearsTargetAfterFailure() throws {
        guard let device = MTLCreateSystemDefaultDevice() else { return }
        let gpu = try SuperImgGPURenderer(device: device)
        let rect = DisplayRect(x: 0, y: 0, width: 16, height: 16)
        func frame(_ blend: DisplayBlendMode) -> DisplayListFrame {
            DisplayListFrame(width: 16, height: 16, ops: [
                DisplayOp(id: "a", kind: .rect, bounds: rect, opacity: 0.5, blendMode: blend, fill: .solid(color: "#ff0000"))
            ])
        }
        let bytes = try pixels(gpu.renderTexture(frame(.normal)))
        #expect(bytes[0] == bytes[3] && abs(Int(bytes[0])-128) <= 1)
        #expect(throws: SuperImgError.self) { try gpu.renderTexture(frame(.multiply)) }
        #expect(throws: SuperImgError.self) { try gpu.renderTexture(frame(.normal), scale: .infinity) }
        let cleared = try pixels(gpu.renderTexture(.init(width: 16, height: 16, ops: [])))
        #expect(cleared.allSatisfy { $0 == 0 })
    }
}
#endif

#if canImport(Metal) && canImport(CoreImage)
extension GPURendererTests {
    @Test func glyphInstancesMatchRichTextAndReuseMasksAcrossMotion() throws {
        guard let reference = SuperImgMetalRenderer() else { return }
        let gpu = try SuperImgGPURenderer(device: reference.device)
        func frame(_ color: String, _ offset: Double) -> DisplayListFrame {
            let op = DisplayOp(id: "rich", kind: .text, bounds: .init(x: 0, y: 0, width: 280, height: 58),
                matrix: .init(a: 1, b: 0, c: 0, d: 1, e: offset, f: 2), opacity: 0.8,
                clips: [.init(x: 10, y: 0, width: 248, height: 52)],
                lines: [.init(text: "Office café", x: 7, y: 3, baselineY: 38.25, width: 250,
                    runs: [.init(text: "Office", x: 7.25, width: 102, color: color, fontWeight: 700),
                           .init(text: "café", x: 119.5, width: 100, color: "#40ddff", fontStyle: "italic")])],
                fontFamily: "Helvetica", fontSize: 20, letterSpacing: 0.5)
            return .init(width: 280, height: 58, ops: [op])
        }
        for scale: CGFloat in [1, 2] {
            var misses = 0
            for (color, x) in [("#ee1100", 0.0), ("#ee1100", 11.0)] {
                let f = frame(color, x)
                let a = pixels(try reference.renderTexture(f, scale: scale))
                let b = pixels(try gpu.renderTexture(f, scale: scale))
                let error = zip(a, b).reduce(0) { $0 + abs(Int($1.0) - Int($1.1)) }
                #expect(Double(error) / Double(a.count) < 0.15)
                if x == 0 { misses = gpu.mediaStatistics.glyphMisses }
                #expect(misses > 0 && gpu.mediaStatistics.glyphMisses == misses)
            }
        }
        #expect(gpu.mediaStatistics.textDraws == 4)
        #expect(gpu.statistics.layerDraws == 0)
    }
}
#endif
