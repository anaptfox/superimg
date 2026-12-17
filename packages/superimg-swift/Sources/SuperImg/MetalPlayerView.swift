#if canImport(Metal) && canImport(CoreImage)
import CoreGraphics
import Foundation
import Metal
import QuartzCore
#if canImport(SwiftUI)
import SwiftUI
#endif
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

/// Immutable live override snapshot applied to a `SuperImgPreparedScene` during playback.
/// Push a new snapshot only when user inputs, text, triggers, or layout mode change.
public struct SuperImgPreparedPlayerState: Sendable, Equatable {
    public var variant: String
    public var inputs: [String: Double]
    public var text: [String: String]
    public var events: [SuperImgPreparedScene.Event]
    public var responsiveViewport: Bool

    public init(
        variant: String = "default",
        inputs: [String: Double] = [:],
        text: [String: String] = [:],
        events: [SuperImgPreparedScene.Event] = [],
        responsiveViewport: Bool = false
    ) {
        self.variant = variant
        self.inputs = inputs
        self.text = text
        self.events = events
        self.responsiveViewport = responsiveViewport
    }
}

/// Snapshot of runtime statistics from `SuperImgPreparedPlaybackDriver` / `SuperImgMetalPlayerView`.
public struct SuperImgPreparedPlayerStats: Sendable, Equatable {
    public let submittedFrames: Int
    public let completedFrames: Int
    public let skippedFrames: Int
    public let fallbackDraws: Int
    public let lastFrameIndex: Int
    public let inFlight: Int
}

private final class SendableMetalLayerBox: @unchecked Sendable {
    let layer: CAMetalLayer
    init(_ layer: CAMetalLayer) { self.layer = layer }
}

private struct PlayerTicket: Sendable {
    let frameIndex: Int
    let scheduled: Double?
    let target: Double?
    let immediate: Bool
}

/// Runtime backend selected automatically when loading a `.superimg/` bundle or mounting a timeline.
public enum SuperImgPlaybackBackend: String, Sendable, Equatable {
    case rustPrepared
    case javascriptCore
    case zeroJsTimeline
}

/// Unified playback source selecting the fastest available native evaluator:
/// Rust prepared scene, Zero-JS compiled native timeline, or JavaScriptCore `SuperImgArtifact`.
public enum SuperImgPlaybackSource: Sendable {
    case prepared(SuperImgPreparedScene)
    case artifact(SuperImgArtifact)
    case timeline(NativeCompiledTimeline)

    internal enum Identity: Equatable {
        case object(ObjectIdentifier)
        case timeline(NativeCompiledTimeline)
    }

    public var backend: SuperImgPlaybackBackend {
        switch self {
        case .prepared: return .rustPrepared
        case .artifact: return .javascriptCore
        case .timeline: return .zeroJsTimeline
        }
    }

    public var fps: Double {
        switch self {
        case .prepared(let scene): return scene.fps
        case .artifact(let artifact): return max(1, artifact.info.fps)
        case .timeline(let timeline): return max(1, timeline.fps)
        }
    }

    public var totalFrames: Int {
        switch self {
        case .prepared(let scene): return max(1, Int(scene.totalFrames))
        case .artifact(let artifact): return max(1, artifact.info.totalFrames)
        case .timeline(let timeline): return max(1, Int((timeline.duration * max(1, timeline.fps)).rounded()))
        }
    }

    public var assets: [String: SuperImgImageAsset] {
        switch self {
        case .prepared(let scene): return scene.assets
        case .artifact(let artifact): return artifact.assets
        case .timeline: return [:]
        }
    }

    public var videoAssets: [String: URL] {
        switch self {
        case .prepared(let scene): return scene.videoAssets
        case .artifact(let artifact): return artifact.videoAssets
        case .timeline: return [:]
        }
    }

    internal var identity: Identity {
        switch self {
        case .prepared(let scene): return .object(ObjectIdentifier(scene))
        case .artifact(let artifact): return .object(ObjectIdentifier(artifact))
        case .timeline(let timeline): return .timeline(timeline)
        }
    }

    /// Verify a `.superimg/` directory once and select Rust prepared playback when
    /// `prepared.json` is manifest-verified and Rust symbols load; otherwise fall back to JSC.
    public static func load(directory: URL, libraryURL: URL? = nil) async throws -> SuperImgPlaybackSource {
        let bundle = try SuperImgVerifiedBundle.load(directory: directory)
        if let program = bundle.preparedProgram,
           let prepared = try? SuperImgPreparedScene(
               program: program,
               libraryURL: libraryURL,
               assets: bundle.assets,
               videoAssets: bundle.videoAssets
           ) {
            return .prepared(prepared)
        }
        return .artifact(try await SuperImgArtifact.load(directory: directory))
    }

    public static func load(
        named name: String,
        in bundle: Bundle = .main,
        libraryURL: URL? = nil
    ) async throws -> SuperImgPlaybackSource {
        guard !name.isEmpty, !name.contains("/"), !name.contains("\\"),
              let directory = bundle.url(forResource: name, withExtension: "superimg") else {
            throw SuperImgError.missingProgram("\(name).superimg")
        }
        return try await load(directory: directory, libraryURL: libraryURL)
    }
}

private final class SendableBox<T>: @unchecked Sendable {
    var value: T
    init(_ value: T) { self.value = value }
}

/// Off-main-thread playback driver pairing `SuperImgPlaybackSource` (Rust prepared scene or
/// JavaScriptCore artifact), `SuperImgFramePacer`, `SuperImgRenderGate`, and `SuperImgGPURenderer`
/// directly to a `CAMetalLayer`. Never blocks `@MainActor` on drawable acquisition or Metal encoding.
public final class SuperImgPreparedPlaybackDriver: @unchecked Sendable {
    public let source: SuperImgPlaybackSource
    public let device: MTLDevice

    public var backend: SuperImgPlaybackBackend { source.backend }
    public var scene: SuperImgPreparedScene? {
        if case .prepared(let scene) = source { return scene }
        return nil
    }
    public var timeline: NativeCompiledTimeline? {
        if case .timeline(let timeline) = source { return timeline }
        return nil
    }
    public var currentTimelineState: String? {
        lock.lock()
        defer { lock.unlock() }
        return timelinePlayer?.currentState
    }

    private let layerBox: SendableMetalLayerBox
    private let renderQueue = DispatchQueue(label: "superimg.metal-player.render", qos: .userInteractive)
    private let timerQueue = DispatchQueue(label: "superimg.metal-player.timer", qos: .userInteractive)
    private let gate: SuperImgRenderGate<PlayerTicket>
    private let lock = NSLock()

    private var gpu: SuperImgGPURenderer?
    private var gpuPrepared = false
    private var fallback: SuperImgMetalRenderer?
    private var timelinePlayer: SuperImgZeroJsTimelinePlayer?
    private var assets: [String: SuperImgImageAsset]
    private var videoProvider: SuperImgVideoFrameProvider?
    private var state: SuperImgPreparedPlayerState
    private var isPlaying = false
    private var isLooping = true
    private var preferredHz: Int
    private var baseFrameIndex = 0
    private var lastFrameIndex = 0
    private var boundsSize: CGSize = .zero
    private var pacer: SuperImgFramePacer
    private var lastDisplayedFrame: DisplayListFrame?
    private var submittedFrames = 0
    private var completedFrames = 0
    private var skippedFrames = 0
    private var fallbackDraws = 0
    private var onError: (@Sendable (Error) -> Void)?
    private var lastErrorMessage: String?

    #if canImport(UIKit)
    private var displayThread: SuperImgDisplayLinkThread?
    #else
    private var macTimer: DispatchSourceTimer?
    private var macOrigin: Double?
    private var macIndex = -1
    #endif

    public convenience init(
        scene: SuperImgPreparedScene,
        layer: CAMetalLayer,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        state: SuperImgPreparedPlayerState = .init(),
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil,
        maxInFlight: Int = 2,
        gpuRenderer: SuperImgGPURenderer? = nil,
        onError: (@Sendable (Error) -> Void)? = nil
    ) throws {
        try self.init(
            source: .prepared(scene),
            layer: layer,
            assets: assets,
            videoProvider: videoProvider,
            state: state,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond,
            maxInFlight: maxInFlight,
            gpuRenderer: gpuRenderer,
            onError: onError
        )
    }

    public convenience init(
        timeline: NativeCompiledTimeline,
        layer: CAMetalLayer,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        state: SuperImgPreparedPlayerState = .init(),
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil,
        maxInFlight: Int = 2,
        gpuRenderer: SuperImgGPURenderer? = nil,
        onError: (@Sendable (Error) -> Void)? = nil
    ) throws {
        try self.init(
            source: .timeline(timeline),
            layer: layer,
            assets: assets,
            videoProvider: videoProvider,
            state: state,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond,
            maxInFlight: maxInFlight,
            gpuRenderer: gpuRenderer,
            onError: onError
        )
    }

    public init(
        source: SuperImgPlaybackSource,
        layer: CAMetalLayer,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        state: SuperImgPreparedPlayerState = .init(),
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil,
        maxInFlight: Int = 2,
        gpuRenderer: SuperImgGPURenderer? = nil,
        onError: (@Sendable (Error) -> Void)? = nil
    ) throws {
        guard let dev = layer.device ?? MTLCreateSystemDefaultDevice() else {
            throw SuperImgError.invalidFrame("Metal unavailable")
        }
        self.source = source
        self.device = dev
        self.layerBox = SendableMetalLayerBox(layer)
        self.assets = assets.isEmpty ? source.assets : assets
        self.videoProvider = videoProvider
        self.state = state
        self.isLooping = isLooping
        self.gate = SuperImgRenderGate(maxInFlight: maxInFlight)
        self.preferredHz = max(1, preferredFramesPerSecond ?? Int(source.fps.rounded()))
        self.pacer = SuperImgFramePacer(framesPerSecond: source.fps)
        if case .timeline(let timeline) = source {
            self.timelinePlayer = SuperImgZeroJsTimelinePlayer(timeline: timeline)
        }
        self.onError = onError

        if let gpuRenderer {
            self.gpu = gpuRenderer
            self.gpuPrepared = true
        } else if SuperImgGPURenderer.hasCachedPipelines(for: dev),
                  let cached = try? SuperImgGPURenderer(device: dev) {
            self.gpu = cached
            self.gpuPrepared = true
        } else {
            // Prepare Metal shaders off the main thread so first mount never stalls UI layout.
            let targetDevice = dev
            renderQueue.async { [weak self] in
                let created = try? SuperImgGPURenderer(device: targetDevice)
                guard let self else { return }
                self.lock.lock()
                self.gpu = created
                self.gpuPrepared = true
                self.lock.unlock()
            }
        }
    }

    deinit {
        stopClock()
    }

    public var currentFrame: DisplayListFrame? {
        lock.lock()
        defer { lock.unlock() }
        return lastDisplayedFrame
    }

    public var stats: SuperImgPreparedPlayerStats {
        lock.lock()
        defer { lock.unlock() }
        return SuperImgPreparedPlayerStats(
            submittedFrames: submittedFrames,
            completedFrames: completedFrames,
            skippedFrames: skippedFrames,
            fallbackDraws: fallbackDraws,
            lastFrameIndex: lastFrameIndex,
            inFlight: gate.inFlightCount
        )
    }

    public func update(
        state: SuperImgPreparedPlayerState? = nil,
        assets: [String: SuperImgImageAsset]? = nil,
        videoProvider: SuperImgVideoFrameProvider?? = nil,
        isLooping: Bool? = nil,
        preferredFramesPerSecond: Int? = nil,
        boundsSize: CGSize? = nil,
        onError: (@Sendable (Error) -> Void)?? = nil
    ) {
        var shouldRedraw = false
        var restartClock = false

        lock.lock()
        if let state, state != self.state {
            self.state = state
            shouldRedraw = true
        }
        if let assets {
            self.assets = assets
            shouldRedraw = true
        }
        if let videoProvider {
            self.videoProvider = videoProvider
            shouldRedraw = true
        }
        if let isLooping {
            self.isLooping = isLooping
        }
        if let preferredFramesPerSecond {
            let clamped = max(1, preferredFramesPerSecond)
            if clamped != self.preferredHz {
                self.preferredHz = clamped
                restartClock = isPlaying
            }
        }
        if let boundsSize, boundsSize != self.boundsSize {
            self.boundsSize = boundsSize
            if boundsSize.width > 0 && boundsSize.height > 0 {
                shouldRedraw = true
            }
        }
        if let onError {
            self.onError = onError
        }
        let playing = isPlaying
        let frameIndex = lastFrameIndex
        lock.unlock()

        if restartClock {
            stopClock()
            startClock()
        }
        if shouldRedraw && !playing {
            renderImmediate(frameIndex: frameIndex)
        }
    }

    public func play() {
        lock.lock()
        if isPlaying {
            lock.unlock()
            return
        }
        isPlaying = true
        baseFrameIndex = lastFrameIndex
        pacer = SuperImgFramePacer(framesPerSecond: source.fps)
        lock.unlock()
        startClock()
    }

    public func pause() {
        lock.lock()
        let wasPlaying = isPlaying
        isPlaying = false
        baseFrameIndex = lastFrameIndex
        lock.unlock()
        if wasPlaying { stopClock() }
    }

    public func stop() {
        pause()
        _ = gate.drainPending()
    }

    public func seek(toFrame index: Int) {
        let clamped = clampFrame(index)
        lock.lock()
        baseFrameIndex = clamped
        lastFrameIndex = clamped
        pacer = SuperImgFramePacer(framesPerSecond: source.fps)
        let playing = isPlaying
        lock.unlock()
        if !playing {
            renderImmediate(frameIndex: clamped)
        }
    }

    public func seek(toSeconds seconds: Double) {
        guard seconds.isFinite else { return }
        let idx = Int((seconds * source.fps).rounded())
        seek(toFrame: idx)
    }

    /// Fire a declarative Zero-JS timeline state trigger thread-safely.
    /// Uses a monotonic transition clock so transitions stay smooth across channel loops and seeks.
    @discardableResult
    public func fireTrigger(_ trigger: String, immediate: Bool = false) -> Bool {
        let now = CACurrentMediaTime()
        lock.lock()
        guard timelinePlayer != nil else {
            lock.unlock()
            return false
        }
        let changed = timelinePlayer!.fireTrigger(trigger, atSeconds: now, immediate: immediate)
        let playing = isPlaying
        let frameIndex = lastFrameIndex
        lock.unlock()
        if changed && !playing {
            renderImmediate(frameIndex: frameIndex)
        }
        return changed
    }

    public func renderNow(frameIndex: Int? = nil) {
        lock.lock()
        let idx = frameIndex.map { clampFrame($0) } ?? lastFrameIndex
        lock.unlock()
        renderImmediate(frameIndex: idx)
    }

    /// Hit-test a view-local point against the most recently presented frame.
    public func hitTest(_ point: CGPoint, in viewSize: CGSize, entityOnly: Bool = true) -> DisplayHitMatch? {
        currentFrame?.hitTest(point, in: viewSize, entityOnly: entityOnly)
    }

    private func clampFrame(_ index: Int) -> Int {
        let total = max(1, source.totalFrames)
        return max(0, min(total - 1, index))
    }

    private func startClock() {
        lock.lock()
        let hz = max(preferredHz, Int(source.fps.rounded()))
        lock.unlock()

        #if canImport(UIKit)
        let range = CAFrameRateRange(minimum: 60, maximum: Float(max(60, hz)), preferred: Float(max(60, hz)))
        let thread = SuperImgDisplayLinkThread(preferredFrameRateRange: range, name: "superimg.metal-player.displaylink") { [weak self] link in
            self?.handleClockTick(scheduled: link.timestamp, target: link.targetTimestamp)
        }
        lock.lock()
        let stillPlaying = isPlaying
        if stillPlaying {
            displayThread = thread
        }
        lock.unlock()
        if !stillPlaying { thread.stop() }
        #else
        let timer = DispatchSource.makeTimerSource(flags: .strict, queue: timerQueue)
        lock.lock()
        macOrigin = nil
        macIndex = -1
        let stillPlaying = isPlaying
        if stillPlaying {
            macTimer = timer
        }
        lock.unlock()
        guard stillPlaying else { return }
        let periodNs = max(1_000_000, 1_000_000_000 / max(1, hz))
        timer.setEventHandler { [weak self] in
            self?.handleMacTick(hz: hz)
        }
        timer.schedule(deadline: .now(), repeating: .nanoseconds(periodNs))
        timer.resume()
        #endif
    }

    private func stopClock() {
        #if canImport(UIKit)
        lock.lock()
        let thread = displayThread
        displayThread = nil
        lock.unlock()
        thread?.stop()
        #else
        lock.lock()
        let timer = macTimer
        macTimer = nil
        macOrigin = nil
        macIndex = -1
        lock.unlock()
        timer?.cancel()
        #endif
    }

    #if !canImport(UIKit)
    private func handleMacTick(hz: Int) {
        let now = CACurrentMediaTime()
        lock.lock()
        if macOrigin == nil { macOrigin = now }
        let count = Int(macTimer?.data ?? 1)
        macIndex += macIndex < 0 ? 1 : max(1, count)
        let scheduled = macOrigin! + Double(macIndex) / Double(hz)
        lock.unlock()
        handleClockTick(scheduled: scheduled, target: scheduled + 1.0 / Double(hz))
    }
    #endif

    private func handleClockTick(scheduled: Double, target: Double) {
        lock.lock()
        guard isPlaying else {
            lock.unlock()
            return
        }
        guard let slot = pacer.nextSlot(targetTimestamp: target) else {
            lock.unlock()
            return
        }
        let total = max(1, source.totalFrames)
        let raw = baseFrameIndex + slot
        let frameIndex: Int
        var reachedEnd = false
        if isLooping {
            frameIndex = ((raw % total) + total) % total
        } else {
            frameIndex = min(total - 1, max(0, raw))
            reachedEnd = raw >= total - 1
        }
        lastFrameIndex = frameIndex
        if reachedEnd { isPlaying = false }
        lock.unlock()

        if reachedEnd { stopClock() }

        let ticket = PlayerTicket(frameIndex: frameIndex, scheduled: scheduled, target: target, immediate: false)
        enqueueTicket(ticket)
    }

    private func renderImmediate(frameIndex: Int) {
        let ticket = PlayerTicket(frameIndex: frameIndex, scheduled: nil, target: nil, immediate: true)
        enqueueTicket(ticket)
    }

    private func enqueueTicket(_ ticket: PlayerTicket) {
        switch gate.submit(ticket) {
        case .start(let initial):
            renderQueue.async { [weak self] in
                self?.drainRenderLoop(startingWith: initial)
            }
        case .coalesced(let replaced):
            if replaced != nil {
                lock.lock()
                skippedFrames += 1
                lock.unlock()
            }
        case .inFlight:
            lock.lock()
            skippedFrames += 1
            lock.unlock()
        }
    }

    private func drainRenderLoop(startingWith initial: PlayerTicket) {
        var current: PlayerTicket? = initial
        while let ticket = current {
            renderTicket(ticket)
            switch gate.finishWorkerTurn() {
            case .next(let next):
                current = next
            case .droppedInFlight:
                lock.lock()
                skippedFrames += 1
                lock.unlock()
                current = nil
            case .idle:
                current = nil
            }
        }
    }

    private func isExpired(_ ticket: PlayerTicket, at now: Double) -> Bool {
        guard !ticket.immediate, let scheduled = ticket.scheduled, let target = ticket.target else {
            return false
        }
        let period = max(1e-4, target - scheduled)
        return now >= target + period
    }

    private func snapshotInputs() -> (
        state: SuperImgPreparedPlayerState,
        assets: [String: SuperImgImageAsset],
        videoProvider: SuperImgVideoFrameProvider?,
        bounds: CGSize,
        gpu: SuperImgGPURenderer?,
        fallback: SuperImgMetalRenderer?
    ) {
        lock.lock()
        defer { lock.unlock() }
        return (state, assets, videoProvider, boundsSize, gpu, fallback)
    }

    private func makeRequest(frameIndex: Int, state: SuperImgPreparedPlayerState, bounds: CGSize) -> SuperImgPreparedScene.Request {
        let viewport: SuperImgPreparedScene.Viewport? =
            state.responsiveViewport && bounds.width > 0 && bounds.height > 0
                ? .init(width: Double(bounds.width), height: Double(bounds.height))
                : nil
        return SuperImgPreparedScene.Request(
            frame: UInt32(frameIndex),
            variant: state.variant,
            inputs: state.inputs,
            text: state.text,
            events: state.events,
            viewport: viewport
        )
    }

    private func sampleSource(frameIndex: Int, state: SuperImgPreparedPlayerState, bounds: CGSize) throws -> DisplayListFrame {
        switch source {
        case .prepared(let scene):
            return try scene.sampleSynchronously(makeRequest(frameIndex: frameIndex, state: state, bounds: bounds))
        case .artifact(let artifact):
            let info = artifact.info
            let seconds = Double(frameIndex) / max(1, info.fps)
            let width = state.responsiveViewport && bounds.width > 0 ? Double(bounds.width) : info.width
            let height = state.responsiveViewport && bounds.height > 0 ? Double(bounds.height) : info.height
            var patch: [String: Any] = [:]
            for (k, v) in state.inputs { patch[k] = v }
            for (k, v) in state.text { patch[k] = v }
            let patchJSON: String? = patch.isEmpty
                ? nil
                : (try? JSONSerialization.data(withJSONObject: patch)).flatMap { String(data: $0, encoding: .utf8) }
            let req = SuperImgSampleRequest(
                seconds: seconds,
                frame: frameIndex,
                width: width,
                height: height
            )
            let box = SendableBox<Result<DisplayListFrame, Error>?>(nil)
            let sem = DispatchSemaphore(value: 0)
            Task.detached(priority: .userInitiated) {
                do {
                    let frame = try await artifact.sample(req, dataPatchJSON: patchJSON)
                    box.value = .success(frame)
                } catch {
                    box.value = .failure(error)
                }
                sem.signal()
            }
            sem.wait()
            guard let result = box.value else {
                throw SuperImgError.evaluation("Artifact sample aborted")
            }
            return try result.get()
        case .timeline:
            let channelSeconds = Double(frameIndex) / max(1, source.fps)
            let transitionSeconds = CACurrentMediaTime()
            lock.lock()
            let looping = isLooping
            let frame = timelinePlayer?.sample(
                at: channelSeconds,
                transitionTime: transitionSeconds,
                loopChannels: looping
            )
            timelinePlayer?.settleTransitionIfCompleted(at: transitionSeconds)
            lock.unlock()
            guard let frame else {
                throw SuperImgError.invalidFrame("Zero-JS timeline player unavailable")
            }
            return frame
        }
    }

    private func renderTicket(_ initial: PlayerTicket) {
        var active = initial
        if isExpired(active, at: CACurrentMediaTime()) {
            recordSkip()
            return
        }
        let snap = snapshotInputs()
        do {
            var frame = try sampleSource(frameIndex: active.frameIndex, state: snap.state, bounds: snap.bounds)
            if isExpired(active, at: CACurrentMediaTime()) {
                recordSkip()
                return
            }
            guard let drawable = layerBox.layer.nextDrawable() else {
                recordSkip()
                return
            }
            let acquiredAt = CACurrentMediaTime()
            if let newer = gate.takePending() {
                if !isExpired(newer, at: acquiredAt) {
                    recordSkip()
                    active = newer
                    let freshSnap = snapshotInputs()
                    frame = try sampleSource(frameIndex: active.frameIndex, state: freshSnap.state, bounds: freshSnap.bounds)
                } else {
                    recordSkip()
                }
            }
            if isExpired(active, at: CACurrentMediaTime()) {
                recordSkip()
                return
            }

            let committedFrame = frame
            if let gpu = snap.gpu {
                gate.beginGPUWork()
                do {
                    _ = try gpu.draw(
                        committedFrame,
                        into: drawable,
                        assets: snap.assets,
                        videoProvider: snap.videoProvider
                    ) { [weak self] _ in
                        guard let self else { return }
                        self.lock.lock()
                        self.completedFrames += 1
                        self.lock.unlock()
                        self.gate.endGPUWork()
                    }
                    lock.lock()
                    submittedFrames += 1
                    lastDisplayedFrame = committedFrame
                    lastErrorMessage = nil
                    lock.unlock()
                    return
                } catch {
                    gate.endGPUWork()
                    // Fall through to CoreGraphics-backed Metal renderer for unsupported blends/features.
                }
            }

            let fallbackRenderer: SuperImgMetalRenderer?
            if let existing = snap.fallback {
                fallbackRenderer = existing
            } else {
                let created = SuperImgMetalRenderer(device: device)
                lock.lock()
                if fallback == nil { fallback = created }
                fallbackRenderer = fallback
                lock.unlock()
            }

            if let fallback = fallbackRenderer {
                let drawableSize = CGSize(width: drawable.texture.width, height: drawable.texture.height)
                let scale = max(1, drawableSize.width / max(1, CGFloat(committedFrame.width)))
                try fallback.draw(
                    committedFrame,
                    into: drawable,
                    drawableSize: drawableSize,
                    assets: snap.assets,
                    videoProvider: snap.videoProvider,
                    scale: min(scale, 3)
                )
                lock.lock()
                submittedFrames += 1
                completedFrames += 1
                fallbackDraws += 1
                lastDisplayedFrame = committedFrame
                lastErrorMessage = nil
                lock.unlock()
            }
        } catch {
            reportError(error)
        }
    }

    private func recordSkip() {
        lock.lock()
        skippedFrames += 1
        lock.unlock()
    }

    private func reportError(_ error: Error) {
        let message = String(describing: error)
        lock.lock()
        let handler = lastErrorMessage == message ? nil : onError
        lastErrorMessage = message
        lock.unlock()
        handler?(error)
    }
}

#if canImport(UIKit)
/// Hardware-backed `CAMetalLayer` view that drives a `SuperImgPreparedScene` off the main thread
/// at up to 120 Hz ProMotion without SwiftUI per-frame re-renders or main-thread drawable stalls.
@MainActor
public final class SuperImgMetalPlayerView: UIView {
    public override class var layerClass: AnyClass { CAMetalLayer.self }

    public var metalLayer: CAMetalLayer { layer as! CAMetalLayer }
    public var onEntityTap: ((DisplayHitMatch) -> Void)?
    public var onError: (@Sendable (Error) -> Void)? {
        didSet { driver?.update(onError: .some(onError)) }
    }

    public private(set) var driver: SuperImgPreparedPlaybackDriver?
    private var desiredPlaying = false
    private var mountedSceneId: SuperImgPlaybackSource.Identity?
    private var lastAppliedTrigger: String?

    public override init(frame: CGRect) {
        super.init(frame: frame)
        configureMetalLayer()
    }

    public required init?(coder: NSCoder) {
        super.init(coder: coder)
        configureMetalLayer()
    }

    private func configureMetalLayer() {
        backgroundColor = .clear
        isOpaque = false
        let m = metalLayer
        m.device = MTLCreateSystemDefaultDevice()
        m.pixelFormat = .bgra8Unorm
        m.colorspace = CGColorSpace(name: CGColorSpace.sRGB)
        m.framebufferOnly = true
        m.contentsScale = traitCollection.displayScale > 0 ? traitCollection.displayScale : 1
    }

    public func mount(
        scene: SuperImgPreparedScene,
        state: SuperImgPreparedPlayerState = .init(),
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        isPlaying: Bool = true,
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil
    ) throws {
        try mount(
            source: .prepared(scene),
            state: state,
            assets: assets,
            videoProvider: videoProvider,
            isPlaying: isPlaying,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond
        )
    }

    public func mount(
        timeline: NativeCompiledTimeline,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        isPlaying: Bool = true,
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil
    ) throws {
        try mount(
            source: .timeline(timeline),
            assets: assets,
            videoProvider: videoProvider,
            isPlaying: isPlaying,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond
        )
    }

    public func mount(
        source: SuperImgPlaybackSource,
        state: SuperImgPreparedPlayerState = .init(),
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        isPlaying: Bool = true,
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil
    ) throws {
        let id = source.identity
        if mountedSceneId != id || driver == nil {
            driver?.stop()
            let newDriver = try SuperImgPreparedPlaybackDriver(
                source: source,
                layer: metalLayer,
                assets: assets,
                videoProvider: videoProvider,
                state: state,
                isLooping: isLooping,
                preferredFramesPerSecond: preferredFramesPerSecond,
                onError: onError
            )
            driver = newDriver
            mountedSceneId = id
            lastAppliedTrigger = nil
        } else {
            driver?.update(
                state: state,
                assets: assets.isEmpty ? source.assets : assets,
                videoProvider: .some(videoProvider),
                isLooping: isLooping,
                preferredFramesPerSecond: preferredFramesPerSecond
            )
        }
        desiredPlaying = isPlaying
        syncDrawableGeometry()
        syncPlaybackVisibility()
        if !desiredPlaying {
            driver?.renderNow()
        }
    }

    public func unmount() {
        desiredPlaying = false
        driver?.stop()
        driver = nil
        mountedSceneId = nil
        lastAppliedTrigger = nil
    }

    @discardableResult
    public func fireTrigger(_ trigger: String, immediate: Bool = false) -> Bool {
        driver?.fireTrigger(trigger, immediate: immediate) ?? false
    }

    public var currentTimelineState: String? {
        driver?.currentTimelineState
    }

    internal func applyTriggerIfNeeded(_ trigger: String?, immediate: Bool) {
        guard let trigger, trigger != lastAppliedTrigger else { return }
        lastAppliedTrigger = trigger
        _ = fireTrigger(trigger, immediate: immediate)
    }

    public func play() {
        desiredPlaying = true
        syncPlaybackVisibility()
    }

    public func pause() {
        desiredPlaying = false
        driver?.pause()
    }

    public func seek(toFrame index: Int) {
        driver?.seek(toFrame: index)
    }

    public func seek(toSeconds seconds: Double) {
        driver?.seek(toSeconds: seconds)
    }

    public func hitTestEntity(at point: CGPoint, entityOnly: Bool = true) -> DisplayHitMatch? {
        driver?.hitTest(point, in: bounds.size, entityOnly: entityOnly)
    }

    public override var isHidden: Bool {
        didSet { syncPlaybackVisibility() }
    }

    public override func didMoveToWindow() {
        super.didMoveToWindow()
        syncDrawableGeometry()
        syncPlaybackVisibility()
    }

    public override func layoutSubviews() {
        super.layoutSubviews()
        syncDrawableGeometry()
    }

    private func syncDrawableGeometry() {
        let scale = window?.windowScene?.screen.scale ?? (traitCollection.displayScale > 0 ? traitCollection.displayScale : 1)
        let width = max(1, Int((bounds.width * scale).rounded()))
        let height = max(1, Int((bounds.height * scale).rounded()))
        let m = metalLayer
        m.contentsScale = scale
        let target = CGSize(width: width, height: height)
        if m.drawableSize != target {
            m.drawableSize = target
        }
        driver?.update(boundsSize: bounds.size)
    }

    private func syncPlaybackVisibility() {
        guard let driver else { return }
        if desiredPlaying && window != nil && !isHidden {
            driver.play()
        } else {
            driver.pause()
        }
    }

    public override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
        super.touchesEnded(touches, with: event)
        guard let touch = touches.first else { return }
        let pt = touch.location(in: self)
        if let match = hitTestEntity(at: pt, entityOnly: true) ?? hitTestEntity(at: pt, entityOnly: false) {
            onEntityTap?(match)
        }
    }
}
#elseif canImport(AppKit)
/// Hardware-backed `CAMetalLayer` view for macOS driving a `SuperImgPreparedScene` off the main thread.
@MainActor
public final class SuperImgMetalPlayerView: NSView {
    public var metalLayer: CAMetalLayer { layer as! CAMetalLayer }
    public var onEntityTap: ((DisplayHitMatch) -> Void)?
    public var onError: (@Sendable (Error) -> Void)? {
        didSet { driver?.update(onError: .some(onError)) }
    }

    public private(set) var driver: SuperImgPreparedPlaybackDriver?
    private var desiredPlaying = false
    private var mountedSceneId: SuperImgPlaybackSource.Identity?
    private var lastAppliedTrigger: String?

    public override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        configureMetalLayer()
    }

    public required init?(coder: NSCoder) {
        super.init(coder: coder)
        configureMetalLayer()
    }

    public override func makeBackingLayer() -> CALayer {
        CAMetalLayer()
    }

    private func configureMetalLayer() {
        wantsLayer = true
        let m = metalLayer
        m.device = MTLCreateSystemDefaultDevice()
        m.pixelFormat = .bgra8Unorm
        m.colorspace = CGColorSpace(name: CGColorSpace.sRGB)
        m.framebufferOnly = true
    }

    public func mount(
        scene: SuperImgPreparedScene,
        state: SuperImgPreparedPlayerState = .init(),
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        isPlaying: Bool = true,
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil
    ) throws {
        try mount(
            source: .prepared(scene),
            state: state,
            assets: assets,
            videoProvider: videoProvider,
            isPlaying: isPlaying,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond
        )
    }

    public func mount(
        timeline: NativeCompiledTimeline,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        isPlaying: Bool = true,
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil
    ) throws {
        try mount(
            source: .timeline(timeline),
            assets: assets,
            videoProvider: videoProvider,
            isPlaying: isPlaying,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond
        )
    }

    public func mount(
        source: SuperImgPlaybackSource,
        state: SuperImgPreparedPlayerState = .init(),
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        isPlaying: Bool = true,
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil
    ) throws {
        let id = source.identity
        if mountedSceneId != id || driver == nil {
            driver?.stop()
            let newDriver = try SuperImgPreparedPlaybackDriver(
                source: source,
                layer: metalLayer,
                assets: assets,
                videoProvider: videoProvider,
                state: state,
                isLooping: isLooping,
                preferredFramesPerSecond: preferredFramesPerSecond,
                onError: onError
            )
            driver = newDriver
            mountedSceneId = id
            lastAppliedTrigger = nil
        } else {
            driver?.update(
                state: state,
                assets: assets.isEmpty ? source.assets : assets,
                videoProvider: .some(videoProvider),
                isLooping: isLooping,
                preferredFramesPerSecond: preferredFramesPerSecond
            )
        }
        desiredPlaying = isPlaying
        syncDrawableGeometry()
        syncPlaybackVisibility()
        if !desiredPlaying {
            driver?.renderNow()
        }
    }

    public func unmount() {
        desiredPlaying = false
        driver?.stop()
        driver = nil
        mountedSceneId = nil
        lastAppliedTrigger = nil
    }

    @discardableResult
    public func fireTrigger(_ trigger: String, immediate: Bool = false) -> Bool {
        driver?.fireTrigger(trigger, immediate: immediate) ?? false
    }

    public var currentTimelineState: String? {
        driver?.currentTimelineState
    }

    internal func applyTriggerIfNeeded(_ trigger: String?, immediate: Bool) {
        guard let trigger, trigger != lastAppliedTrigger else { return }
        lastAppliedTrigger = trigger
        _ = fireTrigger(trigger, immediate: immediate)
    }

    public func play() {
        desiredPlaying = true
        syncPlaybackVisibility()
    }

    public func pause() {
        desiredPlaying = false
        driver?.pause()
    }

    public func seek(toFrame index: Int) {
        driver?.seek(toFrame: index)
    }

    public func seek(toSeconds seconds: Double) {
        driver?.seek(toSeconds: seconds)
    }

    public func hitTestEntity(at point: CGPoint, entityOnly: Bool = true) -> DisplayHitMatch? {
        driver?.hitTest(point, in: bounds.size, entityOnly: entityOnly)
    }

    public override var isHidden: Bool {
        didSet { syncPlaybackVisibility() }
    }

    public override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        syncDrawableGeometry()
        syncPlaybackVisibility()
    }

    public override func viewDidChangeBackingProperties() {
        super.viewDidChangeBackingProperties()
        syncDrawableGeometry()
    }

    public override func layout() {
        super.layout()
        syncDrawableGeometry()
    }

    private func syncDrawableGeometry() {
        let scale = window?.backingScaleFactor ?? 1
        let width = max(1, Int((bounds.width * scale).rounded()))
        let height = max(1, Int((bounds.height * scale).rounded()))
        let m = metalLayer
        m.contentsScale = scale
        let target = CGSize(width: width, height: height)
        if m.drawableSize != target {
            m.drawableSize = target
        }
        driver?.update(boundsSize: bounds.size)
    }

    private func syncPlaybackVisibility() {
        guard let driver else { return }
        if desiredPlaying && window != nil && !isHidden {
            driver.play()
        } else {
            driver.pause()
        }
    }

    public override func mouseDown(with event: NSEvent) {
        super.mouseDown(with: event)
        let loc = convert(event.locationInWindow, from: nil)
        let flipped = CGPoint(x: loc.x, y: bounds.height - loc.y)
        if let match = hitTestEntity(at: flipped, entityOnly: true) ?? hitTestEntity(at: flipped, entityOnly: false) {
            onEntityTap?(match)
        }
    }
}
#endif

#if canImport(SwiftUI)
#if canImport(UIKit)
/// SwiftUI wrapper over `SuperImgMetalPlayerView` for zero-re-render 60/120 Hz native playback.
public struct SuperImgMetalPlayer: UIViewRepresentable {
    public let source: SuperImgPlaybackSource
    public let state: SuperImgPreparedPlayerState
    public let assets: [String: SuperImgImageAsset]
    public let videoProvider: SuperImgVideoFrameProvider?
    public let isPlaying: Bool
    public let isLooping: Bool
    public let preferredFramesPerSecond: Int?
    public let seekFrame: Int?
    public let timelineTrigger: String?
    public let onEntityTap: ((DisplayHitMatch) -> Void)?
    public let onError: (@Sendable (Error) -> Void)?

    public init(
        scene: SuperImgPreparedScene,
        state: SuperImgPreparedPlayerState = .init(),
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        isPlaying: Bool = true,
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil,
        seekFrame: Int? = nil,
        onEntityTap: ((DisplayHitMatch) -> Void)? = nil,
        onError: (@Sendable (Error) -> Void)? = nil
    ) {
        self.init(
            source: .prepared(scene),
            state: state,
            assets: assets,
            videoProvider: videoProvider,
            isPlaying: isPlaying,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond,
            seekFrame: seekFrame,
            timelineTrigger: nil,
            onEntityTap: onEntityTap,
            onError: onError
        )
    }

    public init(
        timeline: NativeCompiledTimeline,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        isPlaying: Bool = true,
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil,
        seekFrame: Int? = nil,
        timelineTrigger: String? = nil,
        onEntityTap: ((DisplayHitMatch) -> Void)? = nil,
        onError: (@Sendable (Error) -> Void)? = nil
    ) {
        self.init(
            source: .timeline(timeline),
            state: .init(),
            assets: assets,
            videoProvider: videoProvider,
            isPlaying: isPlaying,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond,
            seekFrame: seekFrame,
            timelineTrigger: timelineTrigger,
            onEntityTap: onEntityTap,
            onError: onError
        )
    }

    public init(
        source: SuperImgPlaybackSource,
        state: SuperImgPreparedPlayerState = .init(),
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        isPlaying: Bool = true,
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil,
        seekFrame: Int? = nil,
        timelineTrigger: String? = nil,
        onEntityTap: ((DisplayHitMatch) -> Void)? = nil,
        onError: (@Sendable (Error) -> Void)? = nil
    ) {
        self.source = source
        self.state = state
        self.assets = assets
        self.videoProvider = videoProvider
        self.isPlaying = isPlaying
        self.isLooping = isLooping
        self.preferredFramesPerSecond = preferredFramesPerSecond
        self.seekFrame = seekFrame
        self.timelineTrigger = timelineTrigger
        self.onEntityTap = onEntityTap
        self.onError = onError
    }

    public func makeUIView(context: Context) -> SuperImgMetalPlayerView {
        let view = SuperImgMetalPlayerView(frame: .zero)
        view.onEntityTap = onEntityTap
        view.onError = onError
        try? view.mount(
            source: source,
            state: state,
            assets: assets,
            videoProvider: videoProvider,
            isPlaying: isPlaying,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond
        )
        view.applyTriggerIfNeeded(timelineTrigger, immediate: true)
        if let seekFrame { view.seek(toFrame: seekFrame) }
        return view
    }

    public func updateUIView(_ uiView: SuperImgMetalPlayerView, context: Context) {
        uiView.onEntityTap = onEntityTap
        uiView.onError = onError
        let previousDriver = uiView.driver
        try? uiView.mount(
            source: source,
            state: state,
            assets: assets,
            videoProvider: videoProvider,
            isPlaying: isPlaying,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond
        )
        let replaced = uiView.driver !== previousDriver
        uiView.applyTriggerIfNeeded(timelineTrigger, immediate: replaced || !isPlaying)
        if let seekFrame, !isPlaying { uiView.seek(toFrame: seekFrame) }
    }

    public static func dismantleUIView(_ uiView: SuperImgMetalPlayerView, coordinator: ()) {
        uiView.unmount()
    }
}
#elseif canImport(AppKit)
/// SwiftUI wrapper over `SuperImgMetalPlayerView` for zero-re-render 60/120 Hz native playback.
public struct SuperImgMetalPlayer: NSViewRepresentable {
    public let source: SuperImgPlaybackSource
    public let state: SuperImgPreparedPlayerState
    public let assets: [String: SuperImgImageAsset]
    public let videoProvider: SuperImgVideoFrameProvider?
    public let isPlaying: Bool
    public let isLooping: Bool
    public let preferredFramesPerSecond: Int?
    public let seekFrame: Int?
    public let timelineTrigger: String?
    public let onEntityTap: ((DisplayHitMatch) -> Void)?
    public let onError: (@Sendable (Error) -> Void)?

    public init(
        scene: SuperImgPreparedScene,
        state: SuperImgPreparedPlayerState = .init(),
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        isPlaying: Bool = true,
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil,
        seekFrame: Int? = nil,
        onEntityTap: ((DisplayHitMatch) -> Void)? = nil,
        onError: (@Sendable (Error) -> Void)? = nil
    ) {
        self.init(
            source: .prepared(scene),
            state: state,
            assets: assets,
            videoProvider: videoProvider,
            isPlaying: isPlaying,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond,
            seekFrame: seekFrame,
            timelineTrigger: nil,
            onEntityTap: onEntityTap,
            onError: onError
        )
    }

    public init(
        timeline: NativeCompiledTimeline,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        isPlaying: Bool = true,
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil,
        seekFrame: Int? = nil,
        timelineTrigger: String? = nil,
        onEntityTap: ((DisplayHitMatch) -> Void)? = nil,
        onError: (@Sendable (Error) -> Void)? = nil
    ) {
        self.init(
            source: .timeline(timeline),
            state: .init(),
            assets: assets,
            videoProvider: videoProvider,
            isPlaying: isPlaying,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond,
            seekFrame: seekFrame,
            timelineTrigger: timelineTrigger,
            onEntityTap: onEntityTap,
            onError: onError
        )
    }

    public init(
        source: SuperImgPlaybackSource,
        state: SuperImgPreparedPlayerState = .init(),
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        isPlaying: Bool = true,
        isLooping: Bool = true,
        preferredFramesPerSecond: Int? = nil,
        seekFrame: Int? = nil,
        timelineTrigger: String? = nil,
        onEntityTap: ((DisplayHitMatch) -> Void)? = nil,
        onError: (@Sendable (Error) -> Void)? = nil
    ) {
        self.source = source
        self.state = state
        self.assets = assets
        self.videoProvider = videoProvider
        self.isPlaying = isPlaying
        self.isLooping = isLooping
        self.preferredFramesPerSecond = preferredFramesPerSecond
        self.seekFrame = seekFrame
        self.timelineTrigger = timelineTrigger
        self.onEntityTap = onEntityTap
        self.onError = onError
    }

    public func makeNSView(context: Context) -> SuperImgMetalPlayerView {
        let view = SuperImgMetalPlayerView(frame: .zero)
        view.onEntityTap = onEntityTap
        view.onError = onError
        try? view.mount(
            source: source,
            state: state,
            assets: assets,
            videoProvider: videoProvider,
            isPlaying: isPlaying,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond
        )
        view.applyTriggerIfNeeded(timelineTrigger, immediate: true)
        if let seekFrame { view.seek(toFrame: seekFrame) }
        return view
    }

    public func updateNSView(_ nsView: SuperImgMetalPlayerView, context: Context) {
        nsView.onEntityTap = onEntityTap
        nsView.onError = onError
        let previousDriver = nsView.driver
        try? nsView.mount(
            source: source,
            state: state,
            assets: assets,
            videoProvider: videoProvider,
            isPlaying: isPlaying,
            isLooping: isLooping,
            preferredFramesPerSecond: preferredFramesPerSecond
        )
        let replaced = nsView.driver !== previousDriver
        nsView.applyTriggerIfNeeded(timelineTrigger, immediate: replaced || !isPlaying)
        if let seekFrame, !isPlaying { nsView.seek(toFrame: seekFrame) }
    }

    public static func dismantleNSView(_ nsView: SuperImgMetalPlayerView, coordinator: ()) {
        nsView.unmount()
    }
}
#endif
#endif
#endif
