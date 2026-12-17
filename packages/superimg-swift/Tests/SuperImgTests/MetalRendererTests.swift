import CoreGraphics
import Foundation
import Testing
@testable import SuperImg

struct MetalRendererTests {
    @Test func metalMatchesCoreGraphicsPixels() throws {
        guard let metal = SuperImgMetalRenderer() else {
            return // Skip gracefully on headless VMs without a Metal device
        }
        let frame = DisplayListFrame(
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
                    fill: .linearGradient(
                        x1: 0, y1: 0, x2: 1, y2: 1,
                        stops: [
                            DisplayGradientStop(color: "#0f172a", offset: 0),
                            DisplayGradientStop(color: "#1e3a8a", offset: 1),
                        ]
                    )
                ),
                DisplayOp(
                    id: "badge",
                    kind: .rect,
                    bounds: DisplayRect(x: 40, y: 40, width: 120, height: 80),
                    opacity: 0.9,
                    shadow: DisplayShadow(color: "#00000080", offsetX: 0, offsetY: 6, blur: 10),
                    fill: .solid(color: "#f59e0b"),
                    radius: 16
                ),
                DisplayOp(
                    id: "orb",
                    kind: .ellipse,
                    bounds: DisplayRect(x: 190, y: 30, width: 90, height: 90),
                    opacity: 1,
                    fill: .solid(color: "#38bdf8"),
                    stroke: DisplayStroke(color: "#ffffff", width: 3, lineCap: "round", lineJoin: "round", dashArray: nil, dashOffset: nil)
                ),
            ],
            anchors: [],
            issues: []
        )

        let cgImg = try SuperImgGraphicsRenderer.render(frame, scale: 1)
        let mtlImg = try metal.renderImage(frame, scale: 1)
        #expect(cgImg.width == mtlImg.width)
        #expect(cgImg.height == mtlImg.height)

        func rgbaBytes(_ img: CGImage) -> [UInt8] {
            var buf = [UInt8](repeating: 0, count: img.width * img.height * 4)
            let ctx = CGContext(
                data: &buf,
                width: img.width,
                height: img.height,
                bitsPerComponent: 8,
                bytesPerRow: img.width * 4,
                space: CGColorSpace(name: CGColorSpace.sRGB)!,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            )!
            ctx.draw(img, in: CGRect(x: 0, y: 0, width: img.width, height: img.height))
            return buf
        }

        let a = rgbaBytes(cgImg)
        let b = rgbaBytes(mtlImg)
        var totalDiff = 0
        for i in 0..<a.count {
            totalDiff += abs(Int(a[i]) - Int(b[i]))
        }
        let meanDiff = Double(totalDiff) / Double(a.count)
        #expect(meanDiff < 2.0)
    }

    @Test func fiveHundredOpSceneMeets120HzProMotionBudgetOnMetal() throws {
        guard let metal = SuperImgMetalRenderer() else {
            return
        }

        // Build 480 static scene ops (backdrop + vector grid + decorative cards)
        var staticOps: [DisplayOp] = [
            DisplayOp(
                id: "bg",
                kind: .rect,
                bounds: DisplayRect(x: 0, y: 0, width: 640, height: 360),
                opacity: 1,
                fill: .linearGradient(
                    x1: 0, y1: 0, x2: 1, y2: 1,
                    stops: [
                        DisplayGradientStop(color: "#090d16", offset: 0),
                        DisplayGradientStop(color: "#1e1b4b", offset: 1),
                    ]
                )
            )
        ]
        for i in 0..<479 {
            let col = i % 30
            let row = i / 30
            staticOps.append(DisplayOp(
                id: "static-\(i)",
                kind: i % 3 == 0 ? .ellipse : .rect,
                bounds: DisplayRect(x: Double(col * 21 + 4), y: Double(row * 22 + 4), width: 14, height: 14),
                opacity: 0.35,
                fill: .solid(color: i % 2 == 0 ? "#38bdf8" : "#818cf8"),
                radius: i % 3 == 0 ? nil : 3
            ))
        }

        var benchmark = SuperImgBenchmark()
        let frameCount = 120
        for f in 0..<frameCount {
            let t = Double(f) / Double(frameCount)
            var ops = staticOps
            ops.reserveCapacity(500)
            for d in 0..<20 {
                let phase = t * Double.pi * 2.0 + Double(d) * 0.3
                let x = 320.0 + cos(phase) * (60.0 + Double(d) * 10.0)
                let y = 180.0 + sin(phase) * (40.0 + Double(d) * 5.0)
                ops.append(DisplayOp(
                    id: "dyn-\(d)",
                    kind: .ellipse,
                    bounds: DisplayRect(x: x - 12, y: y - 12, width: 24, height: 24),
                    opacity: 0.9,
                    fill: .solid(color: d % 2 == 0 ? "#f43f5e" : "#22d3ee")
                ))
            }
            let frame = DisplayListFrame(
                kind: "@foxworth/superimg/display-list",
                schemaVersion: 1,
                width: 640,
                height: 360,
                ops: ops,
                anchors: [],
                issues: []
            )

            let start = ContinuousClock.now
            let tex = try metal.renderTexture(frame, scale: 1)
            let elapsed = start.duration(to: .now).components
            let ms = Double(elapsed.seconds) * 1000.0 + Double(elapsed.attoseconds) / 1e15
            #expect(tex.width == 640)
            #expect(tex.height == 360)
            // Skip first 2 warmup frames (prefix cache warms on frame 1)
            if f >= 2 {
                benchmark.record(sampleMilliseconds: 0.0, renderMilliseconds: ms)
            }
        }

        let stats = metal.cacheStats()
        print("Metal 500-op 120-frame benchmark: p50=\(String(format: "%.3f", benchmark.p50Milliseconds))ms p95=\(String(format: "%.3f", benchmark.p95Milliseconds))ms hits=\(stats.prefixHits) reusedOps=\(stats.totalCachedOpsReused)")
        #expect(stats.prefixHits >= 115)
        #expect(stats.totalCachedOpsReused >= 50_000)
        #expect(benchmark.p95Milliseconds < 8.33)
    }

    @Test @MainActor func metalCanvasHitTestsEntities() throws {
        let canvas = SuperImgMetalCanvas(frame: CGRect(x: 0, y: 0, width: 320, height: 180), device: nil)
        let frame = DisplayListFrame(
            kind: "@foxworth/superimg/display-list",
            schemaVersion: 1,
            width: 320,
            height: 180,
            ops: [
                DisplayOp(
                    id: "cta-btn",
                    kind: .rect,
                    bounds: DisplayRect(x: 100, y: 60, width: 120, height: 60),
                    opacity: 1,
                    entity: "cta",
                    fill: .solid(color: "#38bdf8"),
                    radius: 12
                )
            ],
            anchors: [],
            issues: []
        )
        canvas.setFrame(frame)
        let hit = canvas.hitTestEntity(at: CGPoint(x: 160, y: 90))
        #expect(hit?.entity == "cta")
        let miss = canvas.hitTestEntity(at: CGPoint(x: 10, y: 10))
        #expect(miss == nil)
    }
}

extension MetalRendererTests {
    @Test func shortFeatheredPrefixInvalidatesWhenPaintChanges() throws {
        guard let metal = SuperImgMetalRenderer() else { return }
        for i in 0..<6 {
            let frame = DisplayListFrame(width: 96, height: 64, ops: [
                DisplayOp(id: "backdrop", kind: .rect, bounds: .init(x: 0, y: 0, width: 96, height: 64),
                          fill: .solid(color: "#102030")),
                DisplayOp(id: "glow", kind: .ellipse, bounds: .init(x: 16, y: 16, width: 32, height: 32),
                          feather: 4, fill: .solid(color: i < 3 ? "#ff0000" : "#00ff00")),
                DisplayOp(id: "marker", kind: .rect, bounds: .init(x: 60 + Double(i), y: 0, width: 6, height: 64),
                          fill: .solid(color: "#ffffff"))
            ])
            let actual = try metal.renderImage(frame)
            let expected = try SuperImgGraphicsRenderer.render(frame)
            let pixels = try #require(actual.dataProvider?.data) as Data
            let reference = try #require(expected.dataProvider?.data) as Data
            #expect(pixels == reference)
        }
        #expect(metal.cacheStats().prefixHits == 2)
    }
}
