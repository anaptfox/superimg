import Foundation

public enum NativeTimelineValue: Decodable, Equatable, Sendable {
    case number(Double)
    case string(String)

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if let n = try? container.decode(Double.self) {
            self = .number(n)
        } else {
            self = .string(try container.decode(String.self))
        }
    }
}

public struct NativeTimelineKeyframe: Decodable, Equatable, Sendable {
    public let time: Double
    public let value: NativeTimelineValue
    public let easing: String?

    public init(time: Double, value: NativeTimelineValue, easing: String? = nil) {
        self.time = time
        self.value = value
        self.easing = easing
    }
}

public struct NativeTimelineChannel: Decodable, Equatable, Sendable {
    public let opId: String
    public let property: String
    public let keyframes: [NativeTimelineKeyframe]

    public init(opId: String, property: String, keyframes: [NativeTimelineKeyframe]) {
        self.opId = opId
        self.property = property
        self.keyframes = keyframes
    }
}

public struct NativeTimelineStateOverride: Decodable, Equatable, Sendable {
    public let opId: String
    public let x: Double?
    public let y: Double?
    /// Direct replacement opacity in `[0, 1]`. Replaces any `opacity` channel value on this op.
    /// Use `opacityScale` to modulate a running `opacity` channel multiplicatively instead.
    public let opacity: Double?
    /// Multiplicative scale factor applied to the op's evaluated (base or channel) opacity.
    /// Preserves periodic/keyframed `opacity` channels while letting states brighten, dim, or fade to `0`.
    public let opacityScale: Double?
    public let fillColor: String?

    public init(
        opId: String,
        x: Double? = nil,
        y: Double? = nil,
        opacity: Double? = nil,
        opacityScale: Double? = nil,
        fillColor: String? = nil
    ) {
        self.opId = opId
        self.x = x
        self.y = y
        self.opacity = opacity
        self.opacityScale = opacityScale
        self.fillColor = fillColor
    }
}

public struct NativeTimelineState: Decodable, Equatable, Sendable {
    public let name: String
    public let overrides: [NativeTimelineStateOverride]

    public init(name: String, overrides: [NativeTimelineStateOverride]) {
        self.name = name
        self.overrides = overrides
    }
}

public struct NativeTimelineTransition: Decodable, Equatable, Sendable {
    public let from: String
    public let to: String
    public let trigger: String
    public let duration: Double
    public let easing: String?

    public init(from: String, to: String, trigger: String, duration: Double, easing: String? = nil) {
        self.from = from
        self.to = to
        self.trigger = trigger
        self.duration = duration
        self.easing = easing
    }
}

public struct NativeCompiledTimeline: Decodable, Equatable, Sendable {
    public let kind: String
    public let schemaVersion: Int
    public let width: Double
    public let height: Double
    public let fps: Double
    public let duration: Double
    public let baseFrame: DisplayListFrame
    public let channels: [NativeTimelineChannel]
    public let initialState: String?
    public let states: [NativeTimelineState]?
    public let transitions: [NativeTimelineTransition]?

    public static func decode(from data: Data) throws -> NativeCompiledTimeline {
        let decoded = try JSONDecoder().decode(NativeCompiledTimeline.self, from: data)
        guard decoded.kind == "@foxworth/superimg/native-timeline", decoded.schemaVersion == 1 else {
            throw SuperImgError.invalidFrame("Invalid NativeCompiledTimeline header")
        }
        try decoded.baseFrame.validate()
        return decoded
    }

    public static func load(from url: URL) throws -> NativeCompiledTimeline {
        let data = try Data(contentsOf: url)
        return try decode(from: data)
    }
}

/// Zero-JS native timeline & state-machine evaluator.
/// Allocates **0 `JSContext` instances** and evaluates frames in pure Swift (`p95 < 0.5 ms`).
public struct SuperImgZeroJsTimelinePlayer: Sendable {
    public let timeline: NativeCompiledTimeline
    public private(set) var currentState: String?
    private var previousState: String?
    private var transitionStartTime: Double = 0
    private var transitionDuration: Double = 0
    private var transitionEasing: String?

    private let channelsByOp: [String: [NativeTimelineChannel]]
    private let stateMap: [String: [String: NativeTimelineStateOverride]]

    public init(timeline: NativeCompiledTimeline) {
        self.timeline = timeline
        self.currentState = timeline.initialState
        var grouped: [String: [NativeTimelineChannel]] = [:]
        for ch in timeline.channels {
            grouped[ch.opId, default: []].append(ch)
        }
        self.channelsByOp = grouped

        var sMap: [String: [String: NativeTimelineStateOverride]] = [:]
        for state in timeline.states ?? [] {
            var opMap: [String: NativeTimelineStateOverride] = [:]
            for ov in state.overrides {
                opMap[ov.opId] = ov
            }
            sMap[state.name] = opMap
        }
        self.stateMap = sMap
    }

    /// Fire a declarative state-machine trigger (e.g. `"tap:cta"`, `"toggle"`) with zero JS evaluation.
    /// Pass `immediate: true` to settle into the target state immediately without interpolating.
    @discardableResult
    public mutating func fireTrigger(_ trigger: String, atSeconds: Double, immediate: Bool = false) -> Bool {
        guard let current = currentState, let transitions = timeline.transitions else { return false }
        for tr in transitions where (tr.from == current || tr.from == "*") && tr.trigger == trigger {
            if immediate || tr.duration <= 1e-9 {
                previousState = nil
                currentState = tr.to
                transitionStartTime = atSeconds
                transitionDuration = 0
                transitionEasing = nil
            } else {
                previousState = current
                currentState = tr.to
                transitionStartTime = atSeconds
                transitionDuration = max(0, tr.duration)
                transitionEasing = tr.easing
            }
            return true
        }
        return false
    }

    /// Clear any active state transition once `transitionTime` has passed its end time,
    /// preventing completed transitions from ever replaying if a caller later wraps time.
    public mutating func settleTransitionIfCompleted(at transitionTime: Double) {
        guard previousState != nil else { return }
        if transitionDuration <= 1e-9 || (transitionTime - transitionStartTime) >= transitionDuration {
            previousState = nil
            transitionDuration = 0
            transitionEasing = nil
        }
    }

    /// Sample the compiled timeline at `timeSeconds` in pure Swift (0 JSContext overhead).
    ///
    /// - Parameters:
    ///   - timeSeconds: Channel evaluation time in seconds. When `loopChannels` is `true` and
    ///     `timeline.duration > 0`, channel sampling wraps modulo `timeline.duration` while state
    ///     transitions continue advancing against monotonic `transitionTime` (or `timeSeconds`).
    ///   - transitionTime: Optional monotonic clock in seconds for evaluating active state
    ///     transitions independently of channel looping or seeks. Defaults to `timeSeconds`.
    ///   - loopChannels: When `true`, wraps channel sampling modulo `timeline.duration`.
    public func sample(
        at timeSeconds: Double,
        transitionTime: Double? = nil,
        loopChannels: Bool = false
    ) -> DisplayListFrame {
        let channelTime: Double
        if loopChannels, timeline.duration > 1e-9 {
            let wrapped = timeSeconds.truncatingRemainder(dividingBy: timeline.duration)
            channelTime = wrapped < 0 ? wrapped + timeline.duration : wrapped
        } else {
            channelTime = timeSeconds
        }

        let activeStateOverrides = currentState.flatMap { stateMap[$0] }
        let prevStateOverrides = previousState.flatMap { stateMap[$0] }
        let transitionClock = transitionTime ?? timeSeconds
        let transitionT: Double
        if transitionDuration > 1e-9, previousState != nil {
            var elapsed = transitionClock - transitionStartTime
            // Guard callers that wrap timeSeconds back to 0 at timeline.duration without
            // supplying a separate monotonic transitionTime.
            if transitionTime == nil, !loopChannels, elapsed < 0,
               transitionClock >= 0, transitionStartTime >= 0, timeline.duration > 1e-9 {
                elapsed += timeline.duration
            }
            transitionT = Self.applyEasing(elapsed / transitionDuration, easing: transitionEasing)
        } else {
            transitionT = 1.0
        }

        var ops: [DisplayOp] = []
        ops.reserveCapacity(timeline.baseFrame.ops.count)

        for op in timeline.baseFrame.ops {
            let opChannels = channelsByOp[op.id]
            let targetOverride = activeStateOverrides?[op.id]
            let fromOverride = prevStateOverrides?[op.id]

            if opChannels == nil && targetOverride == nil && fromOverride == nil {
                ops.append(op)
                continue
            }

            var x = op.bounds.x
            var y = op.bounds.y
            var width = op.bounds.width
            var height = op.bounds.height
            var opacity = op.opacity ?? 1.0
            var radius = op.radius
            var feather = op.feather
            var trimStart = op.trimStart
            var trimEnd = op.trimEnd
            var trimOffset = op.trimOffset
            var fill = op.fill
            var stroke = op.stroke
            var ma = op.matrix?.a ?? 1.0
            var mb = op.matrix?.b ?? 0.0
            var mc = op.matrix?.c ?? 0.0
            var md = op.matrix?.d ?? 1.0
            var me = op.matrix?.e ?? 0.0
            var mf = op.matrix?.f ?? 0.0
            var matrixTouched = false

            if let list = opChannels {
                for ch in list {
                    let val = Self.evalChannel(ch, at: channelTime)
                    switch (ch.property, val) {
                    case ("x", .number(let n)): x = n
                    case ("y", .number(let n)): y = n
                    case ("width", .number(let n)): width = n
                    case ("height", .number(let n)): height = n
                    case ("opacity", .number(let n)): opacity = max(0, min(1, n))
                    case ("radius", .number(let n)): radius = n
                    case ("feather", .number(let n)): feather = n
                    case ("trimStart", .number(let n)): trimStart = max(0, min(1, n))
                    case ("trimEnd", .number(let n)): trimEnd = max(0, min(1, n))
                    case ("trimOffset", .number(let n)): trimOffset = n
                    case ("fillColor", .string(let s)): fill = .solid(color: s)
                    case ("strokeColor", .string(let s)):
                        if let st = stroke {
                            stroke = DisplayStroke(
                                color: s, width: st.width, lineCap: st.lineCap,
                                lineJoin: st.lineJoin, dashArray: st.dashArray, dashOffset: st.dashOffset
                            )
                        }
                    case ("m_a", .number(let n)): ma = n; matrixTouched = true
                    case ("m_b", .number(let n)): mb = n; matrixTouched = true
                    case ("m_c", .number(let n)): mc = n; matrixTouched = true
                    case ("m_d", .number(let n)): md = n; matrixTouched = true
                    case ("m_e", .number(let n)): me = n; matrixTouched = true
                    case ("m_f", .number(let n)): mf = n; matrixTouched = true
                    default: break
                    }
                }
            }

            let hasActiveTransition = previousState != nil && transitionT < 1.0
            if targetOverride?.x != nil || (hasActiveTransition && fromOverride?.x != nil) {
                let fx = fromOverride?.x ?? x
                let tx = targetOverride?.x ?? x
                x = fx + (tx - fx) * transitionT
            }
            if targetOverride?.y != nil || (hasActiveTransition && fromOverride?.y != nil) {
                let fy = fromOverride?.y ?? y
                let ty = targetOverride?.y ?? y
                y = fy + (ty - fy) * transitionT
            }
            let targetAffectsOpacity = targetOverride?.opacity != nil || targetOverride?.opacityScale != nil
            let fromAffectsOpacity = hasActiveTransition && (fromOverride?.opacity != nil || fromOverride?.opacityScale != nil)
            if targetAffectsOpacity || fromAffectsOpacity {
                func resolveOpacity(_ ov: NativeTimelineStateOverride?, base: Double) -> Double {
                    var resolved = ov?.opacity ?? base
                    if let scale = ov?.opacityScale {
                        resolved *= scale
                    }
                    return max(0, min(1, resolved))
                }
                let fo = resolveOpacity(fromOverride, base: opacity)
                let to = resolveOpacity(targetOverride, base: opacity)
                opacity = max(0, min(1, fo + (to - fo) * transitionT))
            }
            if targetOverride?.fillColor != nil || (hasActiveTransition && fromOverride?.fillColor != nil) {
                let baseColor: String?
                if case .solid(let c) = fill {
                    baseColor = c
                } else {
                    baseColor = nil
                }
                let fromColor = fromOverride?.fillColor ?? baseColor
                let targetColor = targetOverride?.fillColor ?? baseColor
                if let tc = targetColor {
                    fill = .solid(color: fromColor.map { Self.lerpColor($0, tc, transitionT) } ?? tc)
                }
            }

            let matrix = matrixTouched
                ? DisplayMatrix(a: ma, b: mb, c: mc, d: md, e: me, f: mf)
                : op.matrix

            ops.append(DisplayOp(
                id: op.id,
                kind: op.kind,
                bounds: DisplayRect(x: x, y: y, width: width, height: height),
                matrix: matrix,
                opacity: opacity,
                blendMode: op.blendMode,
                clips: op.clips,
                entity: op.entity,
                sourceRef: op.sourceRef,
                origin: op.origin,
                feather: feather,
                mask: op.mask,
                shadow: op.shadow,
                fill: fill,
                stroke: stroke,
                radius: radius,
                borderBox: op.borderBox,
                d: op.d,
                fillRule: op.fillRule,
                trimStart: trimStart,
                trimEnd: trimEnd,
                trimOffset: trimOffset,
                asset: op.asset,
                fit: op.fit,
                pixelArt: op.pixelArt,
                atSeconds: op.atSeconds,
                lines: Self.translate(op.lines, dx: x - op.bounds.x, dy: y - op.bounds.y),
                fontFamily: op.fontFamily,
                fontSize: op.fontSize,
                fontWeight: op.fontWeight,
                fontStyle: op.fontStyle,
                letterSpacing: op.letterSpacing,
                lineHeight: op.lineHeight,
                align: op.align,
                color: op.color,
                metricsExact: op.metricsExact
            ))
        }

        return DisplayListFrame(
            kind: timeline.baseFrame.kind,
            schemaVersion: timeline.baseFrame.schemaVersion,
            width: timeline.baseFrame.width,
            height: timeline.baseFrame.height,
            ops: ops,
            anchors: timeline.baseFrame.anchors,
            issues: timeline.baseFrame.issues
        )
    }

    // DisplayList text geometry uses absolute coordinates, including styled runs.
    private static func translate(_ lines: [DisplayTextLine]?, dx: Double, dy: Double) -> [DisplayTextLine]? {
        guard dx != 0 || dy != 0 else { return lines }
        return lines?.map { line in
            DisplayTextLine(
                text: line.text, x: line.x + dx, y: line.y + dy,
                baselineY: line.baselineY + dy, width: line.width,
                runs: line.runs?.map { run in
                    DisplayTextRun(text: run.text, x: run.x + dx, width: run.width,
                                   color: run.color, fontWeight: run.fontWeight,
                                   fontStyle: run.fontStyle, fontSize: run.fontSize)
                }
            )
        }
    }

    private static func evalChannel(_ ch: NativeTimelineChannel, at time: Double) -> NativeTimelineValue {
        let kfs = ch.keyframes
        guard let first = kfs.first, let last = kfs.last else { return .number(0) }
        if time <= first.time { return first.value }
        if time >= last.time { return last.value }
        // Long timelines may retain a key for every frame. Seek without scanning.
        var lo = 0, hi = kfs.count - 1
        while hi - lo > 1 {
            let mid = lo + (hi - lo) / 2
            if kfs[mid].time == time { return kfs[mid].value }
            if kfs[mid].time < time { lo = mid } else { hi = mid }
        }
        let k0 = kfs[lo], k1 = kfs[hi]
        let dt = k1.time - k0.time
        let t = applyEasing(dt > 0 ? (time - k0.time) / dt : 1, easing: k0.easing)
        switch (k0.value, k1.value) {
        case (.number(let a), .number(let b)):
            return .number(a + (b - a) * t)
        case (.string(let a), .string(let b)):
            return .string(lerpColor(a, b, t))
        default:
            return t < 0.5 ? k0.value : k1.value
        }
    }

    private static func applyEasing(_ raw: Double, easing: String?) -> Double {
        let c = max(0.0, min(1.0, raw))
        switch easing {
        case "easeIn": return c * c
        case "easeOut": return 1.0 - (1.0 - c) * (1.0 - c)
        case "easeInOut": return c < 0.5 ? 2.0 * c * c : 1.0 - pow(-2.0 * c + 2.0, 2.0) / 2.0
        case "step": return c >= 1.0 ? 1.0 : 0.0
        default: return c
        }
    }

    private static func lerpColor(_ a: String, _ b: String, _ t: Double) -> String {
        guard let pa = SuperImgFrame.rgba(a), let pb = SuperImgFrame.rgba(b) else {
            return t < 0.5 ? a : b
        }
        func mix(_ shift: UInt32) -> UInt32 {
            let ca = Double((pa >> shift) & 255)
            let cb = Double((pb >> shift) & 255)
            return UInt32(max(0, min(255, round(ca + (cb - ca) * t))))
        }
        let r = mix(24), g = mix(16), bl = mix(8), al = mix(0)
        if al >= 255 {
            return String(format: "#%02x%02x%02x", r, g, bl)
        }
        return String(format: "#%02x%02x%02x%02x", r, g, bl, al)
    }
}
