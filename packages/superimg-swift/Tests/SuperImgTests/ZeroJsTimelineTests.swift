import Foundation
import Testing
@testable import SuperImg

struct ZeroJsTimelineTests {
    @Test func seeksPreserveTextGeometryAndExactColorKeys() throws {
        let base = DisplayListFrame(width: 100, height: 100, ops: [
            DisplayOp(id: "label", kind: .text, bounds: .init(x: 1, y: 2, width: 30, height: 20),
                      lines: [.init(text: "A", x: 3, y: 4, baselineY: 14, width: 12,
                                    runs: [.init(text: "A", x: 3, width: 12, color: "#123456")])]),
            DisplayOp(id: "box", kind: .rect, bounds: .init(x: 0, y: 0, width: 30, height: 20),
                      fill: .solid(color: "#000000"), borderBox: true)
        ])
        func channel(_ id: String, _ property: String, _ values: [NativeTimelineValue]) -> NativeTimelineChannel {
            .init(opId: id, property: property, keyframes: values.enumerated().map {
                .init(time: Double($0.offset) / 60, value: $0.element)
            })
        }
        let player = SuperImgZeroJsTimelinePlayer(timeline: .init(
            kind: "@foxworth/superimg/native-timeline", schemaVersion: 1, width: 100, height: 100,
            fps: 60, duration: 3.0 / 60, baseFrame: base, channels: [
                channel("label", "x", [.number(1), .number(11), .number(21)]),
                channel("label", "y", [.number(2), .number(7), .number(12)]),
                channel("box", "fillColor", [.string("#000000"), .string("#AABBCC"), .string("#ffffff")])
            ], initialState: nil, states: nil, transitions: nil))
        let frame = player.sample(at: 1.0 / 60)
        let line = try #require(frame.ops[0].lines?.first)
        #expect(line.x == 13 && line.y == 9 && line.baselineY == 19)
        #expect(line.runs?.first?.x == 13)
        #expect(frame.ops[1].fill == .solid(color: "#AABBCC"))
        #expect(frame.ops[1].borderBox == true)
        #expect(player.sample(at: 0).ops[0].lines == base.ops[0].lines)
    }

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

    @Test func opacityScalePreservesPeriodicChannelWhileDirectOpacityOverrides() throws {
        let baseFrame = DisplayListFrame(width: 100, height: 100, ops: [
            DisplayOp(id: "glow", kind: .ellipse, bounds: .init(x: 10, y: 10, width: 80, height: 80),
                      opacity: 0.8, fill: .solid(color: "#e3b252")),
        ])
        let timeline = NativeCompiledTimeline(
            kind: "@foxworth/superimg/native-timeline",
            schemaVersion: 1,
            width: 100,
            height: 100,
            fps: 60,
            duration: 1.0,
            baseFrame: baseFrame,
            channels: [
                NativeTimelineChannel(opId: "glow", property: "opacity", keyframes: [
                    .init(time: 0.0, value: .number(0.6), easing: "linear"),
                    .init(time: 0.5, value: .number(1.0), easing: "linear"),
                    .init(time: 1.0, value: .number(0.6), easing: "linear"),
                ]),
            ],
            initialState: "scaled",
            states: [
                .init(name: "scaled", overrides: [
                    .init(opId: "glow", opacityScale: 0.5),
                ]),
                .init(name: "direct", overrides: [
                    .init(opId: "glow", opacity: 0.84),
                ]),
                .init(name: "hidden", overrides: [
                    .init(opId: "glow", opacityScale: 0.0),
                ]),
                .init(name: "unscaled", overrides: []),
            ],
            transitions: [
                .init(from: "*", to: "direct", trigger: "toDirect", duration: 0.2, easing: "linear"),
                .init(from: "*", to: "hidden", trigger: "hide", duration: 0.2, easing: "linear"),
                .init(from: "*", to: "unscaled", trigger: "restore", duration: 0.2, easing: "linear"),
            ]
        )

        var player = SuperImgZeroJsTimelinePlayer(timeline: timeline)
        // opacityScale multiplies the live channel value so breathing continues.
        #expect(abs((player.sample(at: 0.0).ops[0].opacity ?? 0) - 0.30) < 1e-4)
        #expect(abs((player.sample(at: 0.5).ops[0].opacity ?? 0) - 0.50) < 1e-4)

        // Direct opacity retains the tested replacement contract.
        #expect(player.fireTrigger("toDirect", atSeconds: 0.0, immediate: true) == true)
        #expect(abs((player.sample(at: 0.0).ops[0].opacity ?? 0) - 0.84) < 1e-4)
        #expect(abs((player.sample(at: 0.5).ops[0].opacity ?? 0) - 0.84) < 1e-4)

        // Fade smoothly to hidden (0.0) and then smoothly back to the unscaled live channel.
        #expect(player.fireTrigger("hide", atSeconds: 0.5) == true)
        #expect(abs((player.sample(at: 0.6).ops[0].opacity ?? 0) - 0.42) < 1e-4)
        #expect(abs((player.sample(at: 0.7).ops[0].opacity ?? 0) - 0.0) < 1e-4)

        #expect(player.fireTrigger("restore", atSeconds: 0.7) == true)
        // At t=0.8 (halfway through restore): channel is at 0.76 -> halfway between 0.0 and 0.76 = 0.38.
        #expect(abs((player.sample(at: 0.8).ops[0].opacity ?? 0) - 0.38) < 1e-4)
        // At t=0.9 (completed): channel is at 0.68.
        #expect(abs((player.sample(at: 0.9).ops[0].opacity ?? 0) - 0.68) < 1e-4)
    }

    @Test func loopSafeTransitionTimingNeverSnapsBackOrReplaysAcrossLoopWrap() throws {
        let baseFrame = DisplayListFrame(width: 100, height: 100, ops: [
            DisplayOp(id: "glow", kind: .ellipse, bounds: .init(x: 10, y: 10, width: 80, height: 80),
                      opacity: 1.0, fill: .solid(color: "#e3b252")),
        ])
        let timeline = NativeCompiledTimeline(
            kind: "@foxworth/superimg/native-timeline",
            schemaVersion: 1,
            width: 100,
            height: 100,
            fps: 60,
            duration: 1.0,
            baseFrame: baseFrame,
            channels: [
                NativeTimelineChannel(opId: "glow", property: "x", keyframes: [
                    .init(time: 0.0, value: .number(10), easing: "linear"),
                    .init(time: 1.0, value: .number(50), easing: "linear"),
                ]),
            ],
            initialState: "opening",
            states: [
                .init(name: "opening", overrides: [.init(opId: "glow", opacity: 0.2)]),
                .init(name: "connecting", overrides: [.init(opId: "glow", opacity: 1.0)]),
            ],
            transitions: [
                .init(from: "opening", to: "connecting", trigger: "connect", duration: 0.20, easing: "linear"),
            ]
        )

        // 1) Monotonic time with loopChannels: true crosses the 1.0s loop boundary seamlessly.
        var player = SuperImgZeroJsTimelinePlayer(timeline: timeline)
        #expect(player.fireTrigger("connect", atSeconds: 0.95) == true)

        let acrossLoop = player.sample(at: 1.05, loopChannels: true)
        // Channel wrapped to 0.05 -> x = 10 + 40 * 0.05 = 12.
        #expect(abs(acrossLoop.ops[0].bounds.x - 12.0) < 1e-4)
        // Transition elapsed = 1.05 - 0.95 = 0.10 (50%) -> opacity = 0.6.
        #expect(abs((acrossLoop.ops[0].opacity ?? 0) - 0.6) < 1e-4)

        let settledLoop2 = player.sample(at: 2.0, loopChannels: true)
        #expect(abs(settledLoop2.ops[0].bounds.x - 10.0) < 1e-4)
        #expect(abs((settledLoop2.ops[0].opacity ?? 0) - 1.0) < 1e-4)

        let loop3AtTriggerTime = player.sample(at: 2.95, loopChannels: true)
        #expect(abs((loop3AtTriggerTime.ops[0].opacity ?? 0) - 1.0) < 1e-4)

        // 2) Separate monotonic transitionTime preserves state across channel seeks to 0.
        let afterSeek = player.sample(at: 0.0, transitionTime: 1.25)
        #expect(abs(afterSeek.ops[0].bounds.x - 10.0) < 1e-4)
        #expect(abs((afterSeek.ops[0].opacity ?? 0) - 1.0) < 1e-4)

        // 3) Wrapped 1-arg sample(at:) does not snap back to previousState when wrapping past duration.
        let wrappedMid = player.sample(at: 0.05)
        #expect(abs((wrappedMid.ops[0].opacity ?? 0) - 0.6) < 1e-4)

        // 4) settleTransitionIfCompleted prevents replay even if a caller later reuses earlier timestamps.
        player.settleTransitionIfCompleted(at: 1.20)
        #expect(abs((player.sample(at: 0.95).ops[0].opacity ?? 0) - 1.0) < 1e-4)
    }
}
