import Foundation
import Testing
@testable import SuperImg

struct ZeroJsTimelineTests {
    @Test func evaluatesKeyframesAndStateTransitionsWithZeroJSAndSubHalfMillisecondP95() throws {
        let baseFrame = DisplayListFrame(
            kind: "@foxworth/superimg/display-list",
            schemaVersion: 1,
            width: 640,
            height: 360,
            ops: [
                DisplayOp(
                    id: "bg",
                    kind: .rect,
                    bounds: DisplayRect(x: 0, y: 0, width: 640, height: 360),
                    opacity: 1,
                    fill: .solid(color: "#0f172a")
                ),
                DisplayOp(
                    id: "pill",
                    kind: .rect,
                    bounds: DisplayRect(x: 40, y: 120, width: 140, height: 64),
                    opacity: 1,
                    entity: "cta",
                    fill: .solid(color: "#3b82f6"),
                    radius: 16
                ),
                DisplayOp(
                    id: "ring",
                    kind: .path,
                    bounds: DisplayRect(x: 240, y: 80, width: 160, height: 160),
                    opacity: 1,
                    stroke: DisplayStroke(color: "#38bdf8", width: 6, lineCap: "round", lineJoin: "round", dashArray: nil, dashOffset: nil),
                    d: "M 320 100 A 60 60 0 1 1 319.9 100 Z",
                    trimStart: 0.0,
                    trimEnd: 0.25
                ),
            ],
            anchors: [],
            issues: []
        )

        let timeline = NativeCompiledTimeline(
            kind: "@foxworth/superimg/native-timeline",
            schemaVersion: 1,
            width: 640,
            height: 360,
            fps: 60,
            duration: 2.0,
            baseFrame: baseFrame,
            channels: [
                NativeTimelineChannel(
                    opId: "ring",
                    property: "trimEnd",
                    keyframes: [
                        NativeTimelineKeyframe(time: 0.0, value: .number(0.1), easing: "easeInOut"),
                        NativeTimelineKeyframe(time: 2.0, value: .number(1.0), easing: "linear"),
                    ]
                ),
                NativeTimelineChannel(
                    opId: "pill",
                    property: "opacity",
                    keyframes: [
                        NativeTimelineKeyframe(time: 0.0, value: .number(0.5), easing: "linear"),
                        NativeTimelineKeyframe(time: 1.0, value: .number(1.0), easing: "linear"),
                    ]
                ),
            ],
            initialState: "idle",
            states: [
                NativeTimelineState(name: "idle", overrides: [
                    NativeTimelineStateOverride(opId: "pill", x: 40, fillColor: "#3b82f6")
                ]),
                NativeTimelineState(name: "active", overrides: [
                    NativeTimelineStateOverride(opId: "pill", x: 240, fillColor: "#22c55e")
                ]),
            ],
            transitions: [
                NativeTimelineTransition(from: "idle", to: "active", trigger: "tap:cta", duration: 0.25, easing: "easeOut"),
                NativeTimelineTransition(from: "active", to: "idle", trigger: "reset", duration: 0.25, easing: "easeOut"),
            ]
        )

        var player = SuperImgZeroJsTimelinePlayer(timeline: timeline)

        // Check t=0.0 and t=1.0 channel evaluation
        let f0 = player.sample(at: 0.0)
        #expect(abs((f0.ops[2].trimEnd ?? 0) - 0.1) < 1e-4)
        #expect(abs((f0.ops[1].opacity ?? 0) - 0.5) < 1e-4)
        #expect(abs(f0.ops[1].bounds.x - 40.0) < 1e-4)

        let fMid = player.sample(at: 1.0)
        #expect(abs((fMid.ops[2].trimEnd ?? 0) - 0.55) < 1e-4)
        #expect(abs((fMid.ops[1].opacity ?? 0) - 1.0) < 1e-4)

        // Trigger interactive state transition with ZERO JSContext
        let transitioned = player.fireTrigger("tap:cta", atSeconds: 1.0)
        #expect(transitioned == true)
        #expect(player.currentState == "active")

        let fDuring = player.sample(at: 1.125) // halfway through 0.25s easeOut -> t = 0.75 -> x = 190
        #expect(abs(fDuring.ops[1].bounds.x - 190.0) < 0.5)

        let fAfter = player.sample(at: 1.3)
        #expect(abs(fAfter.ops[1].bounds.x - 240.0) < 1e-4)
        #expect(fAfter.ops[1].fill == .solid(color: "#22c55e"))

        // Benchmark 300 frame evaluations -> verify p95 < 0.5 ms
        var bench = SuperImgBenchmark()
        for i in 0..<300 {
            let t = Double(i) / 150.0
            let start = ContinuousClock.now
            let sampled = player.sample(at: t)
            let elapsed = start.duration(to: .now).components
            let ms = Double(elapsed.seconds) * 1000.0 + Double(elapsed.attoseconds) / 1e15
            #expect(sampled.ops.count == 3)
            bench.record(sampleMilliseconds: ms, renderMilliseconds: 0)
        }
        print("Zero-JS 300-frame benchmark: p50=\(String(format: "%.4f", bench.p50Milliseconds))ms p95=\(String(format: "%.4f", bench.p95Milliseconds))ms")
        #expect(bench.p95Milliseconds < 0.5)
    }
}
