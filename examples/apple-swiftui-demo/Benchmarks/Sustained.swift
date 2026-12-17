import SuperImg
import UIKit
import Metal
import QuartzCore

// DemoViewModel normally imports resources through SwiftPM. Here the app is
// compiled directly against the selected iOS SDK and uses its own main bundle.
extension Bundle { static var module: Bundle { .main } }

@main
final class BenchmarkApp: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: nil, sessionRole: session.role)
        config.delegateClass = BenchmarkScene.self
        return config
    }
}

private struct Observation: Encodable {
    let tick: Double
    let target: Double
    let frame: Int
    let slot: Int
    let scheduled: Double
    var callbackEnd: Double?
    var skip: String?
    var acquired: Double?
    var sampled: Double?
    var submitted: Double?
    var completed: Double?
    var rss: UInt64?
    var thermal: String?
    var presented: Double?
}

private struct RenderTicket: Sendable {
    let index: Int
    let frame: Int
    let scheduled: Double
    let target: Double
}

private final class Submitted: @unchecked Sendable {
    let command: MTLCommandBuffer
    init(_ command: MTLCommandBuffer) { self.command = command }
}

private final class SendableMetalLayer: @unchecked Sendable {
    let layer: CAMetalLayer
    init(_ layer: CAMetalLayer) { self.layer = layer }
}

private final class PlaybackStore: @unchecked Sendable {
    private let lock = NSLock()
    private var rows: [Observation] = []
    private var failure: String?
    private var start: Double?
    private var lastRSS = -1
    private var pacer: SuperImgFramePacer
    private var lastSlot = 0
    private var finished = false
    private let hz: Int
    private let legacy: Bool
    private let limit: Double

    init(hz: Int, legacy: Bool, limit: Double) {
        self.hz = hz
        self.legacy = legacy
        self.limit = limit
        self.pacer = SuperImgFramePacer(framesPerSecond: Double(hz))
    }

    enum TickResult {
        case done
        case record(index: Int, frame: Int, duplicate: Bool)
    }

    func beginTick(now: Double, scheduled: Double, target: Double) -> TickResult {
        lock.lock()
        defer { lock.unlock() }
        if finished { return .done }
        if start == nil { start = now }
        let elapsed = now - start!
        if elapsed >= limit {
            finished = true
            return .done
        }
        let index = rows.count
        let next = legacy ? Int((elapsed * Double(hz)).rounded()) : pacer.nextSlot(targetTimestamp: target)
        let slot = next ?? lastSlot
        lastSlot = slot
        let frame = slot % (hz * 3)
        var obs = Observation(tick: now, target: target, frame: frame, slot: slot, scheduled: scheduled)
        if Int(elapsed) != lastRSS {
            lastRSS = Int(elapsed)
            obs.rss = Self.residentBytes()
            switch ProcessInfo.processInfo.thermalState {
            case .nominal: obs.thermal = "nominal"
            case .fair: obs.thermal = "fair"
            case .serious: obs.thermal = "serious"
            case .critical: obs.thermal = "critical"
            @unknown default: obs.thermal = "unknown"
            }
        }
        if next == nil { obs.skip = "duplicate" }
        rows.append(obs)
        return .record(index: index, frame: frame, duplicate: next == nil)
    }

    func setCallbackEnd(_ index: Int, _ time: Double) {
        lock.lock()
        rows[index].callbackEnd = time
        lock.unlock()
    }

    func markSkip(_ index: Int, _ reason: String) {
        lock.lock()
        rows[index].skip = reason
        lock.unlock()
    }

    func setSampled(_ index: Int, _ time: Double) {
        lock.lock()
        rows[index].sampled = time
        lock.unlock()
    }

    func setAcquired(_ index: Int, _ time: Double) {
        lock.lock()
        rows[index].acquired = time
        lock.unlock()
    }

    func setSubmitted(_ index: Int, _ time: Double) {
        lock.lock()
        rows[index].submitted = time
        lock.unlock()
    }

    func setCompleted(_ index: Int, time: Double, ok: Bool) {
        lock.lock()
        if ok {
            rows[index].completed = time
        } else if failure == nil {
            failure = "Metal command failed"
        }
        lock.unlock()
    }

    func setPresented(_ index: Int, _ time: Double) {
        lock.lock()
        rows[index].presented = time
        lock.unlock()
    }

    func setFailure(_ message: String) {
        lock.lock()
        finished = true
        if failure == nil { failure = message }
        lock.unlock()
    }

    func snapshot() -> (rows: [Observation], failure: String?) {
        lock.lock()
        defer { lock.unlock() }
        return (rows, failure)
    }

    private static func residentBytes() -> UInt64? {
        var info = mach_task_basic_info()
        var count = mach_msg_type_number_t(MemoryLayout.size(ofValue: info) / MemoryLayout<integer_t>.size)
        let result = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(MACH_TASK_BASIC_INFO), $0, &count)
            }
        }
        return result == KERN_SUCCESS ? info.resident_size : nil
    }
}

private final class OffMainRunner: @unchecked Sendable {
    let store: PlaybackStore
    let gate: SuperImgRenderGate<RenderTicket>
    private let sampler: SuperImgPreparedScene
    private let provider: SuperImgVideoFrameProvider
    private let gpu: SuperImgGPURenderer
    private let metalLayer: SendableMetalLayer
    private let events: [SuperImgPreparedScene.Event]
    private let hz: Int
    private let height: Int
    private let stress: Bool
    private let renderQueue = DispatchQueue(label: "superimg.benchmark.render", qos: .userInteractive)
    private let timerQueue = DispatchQueue(label: "superimg.benchmark.stress-timer", qos: .userInteractive)
    private let lock = NSLock()
    private var displayThread: SuperImgDisplayLinkThread?
    private var stressTimer: DispatchSourceTimer?
    private var timerOrigin: Double?
    private var timerIndex = -1
    private var finishing = false
    private let onFinish: @Sendable () -> Void

    init(
        store: PlaybackStore,
        sampler: SuperImgPreparedScene,
        provider: SuperImgVideoFrameProvider,
        gpu: SuperImgGPURenderer,
        layer: CAMetalLayer,
        events: [SuperImgPreparedScene.Event],
        hz: Int,
        height: Int,
        stress: Bool,
        onFinish: @escaping @Sendable () -> Void
    ) {
        self.store = store
        self.gate = SuperImgRenderGate(maxInFlight: stress ? 1 : 2)
        self.sampler = sampler
        self.provider = provider
        self.gpu = gpu
        self.metalLayer = SendableMetalLayer(layer)
        self.events = events
        self.hz = hz
        self.height = height
        self.stress = stress
        self.onFinish = onFinish
    }

    func start() {
        if stress {
            let timer = DispatchSource.makeTimerSource(flags: .strict, queue: timerQueue)
            timer.setEventHandler { [weak self] in self?.stressTick() }
            timer.schedule(deadline: .now(), repeating: .nanoseconds(1_000_000_000 / hz))
            lock.lock()
            stressTimer = timer
            lock.unlock()
            timer.resume()
        } else {
            let range = CAFrameRateRange(minimum: 60, maximum: Float(hz), preferred: Float(hz))
            let thread = SuperImgDisplayLinkThread(preferredFrameRateRange: range) { [weak self] link in
                self?.observe(now: CACurrentMediaTime(), scheduled: link.timestamp, target: link.targetTimestamp)
            }
            lock.lock()
            displayThread = thread
            lock.unlock()
        }
    }

    func stop() {
        lock.lock()
        let thread = displayThread
        displayThread = nil
        let timer = stressTimer
        stressTimer = nil
        lock.unlock()
        thread?.stop()
        timer?.cancel()
        if let dropped = gate.drainPending() {
            store.markSkip(dropped.index, "stopped")
        }
    }

    private func stressTick() {
        let now = CACurrentMediaTime()
        if timerOrigin == nil { timerOrigin = now }
        let count = Int(stressTimer?.data ?? 1)
        timerIndex += timerIndex < 0 ? 1 : max(1, count)
        let scheduled = timerOrigin! + Double(timerIndex) / Double(hz)
        observe(now: now, scheduled: scheduled, target: scheduled + 1 / Double(hz))
    }

    private func observe(now: Double, scheduled: Double, target: Double) {
        switch store.beginTick(now: now, scheduled: scheduled, target: target) {
        case .done:
            triggerFinish()
            return
        case .record(let index, let frame, let duplicate):
            if duplicate {
                store.setCallbackEnd(index, CACurrentMediaTime())
                return
            }
            let ticket = RenderTicket(index: index, frame: frame, scheduled: scheduled, target: target)
            switch gate.submit(ticket) {
            case .start(let startTicket):
                store.setCallbackEnd(index, CACurrentMediaTime())
                renderQueue.async { [weak self] in
                    self?.drainRenderLoop(startingWith: startTicket)
                }
            case .coalesced(let replaced):
                if let replaced {
                    store.markSkip(replaced.index, "busy")
                }
                store.setCallbackEnd(index, CACurrentMediaTime())
            case .inFlight:
                store.markSkip(index, "inFlight")
                store.setCallbackEnd(index, CACurrentMediaTime())
            }
        }
    }

    private func drainRenderLoop(startingWith initial: RenderTicket) {
        var current: RenderTicket? = initial
        while let ticket = current {
            if stress {
                processStress(ticket)
            } else {
                processDisplay(ticket)
            }
            switch gate.finishWorkerTurn() {
            case .next(let next):
                current = next
            case .droppedInFlight(let dropped):
                store.markSkip(dropped.index, "inFlight")
                current = nil
            case .idle:
                current = nil
            }
        }
    }

    private func processStress(_ ticket: RenderTicket) {
        do {
            let display = try sampler.sampleSynchronously(.init(frame: UInt32(ticket.frame), events: events))
            store.setSampled(ticket.index, CACurrentMediaTime())
            let scale = CGFloat(height) / 540
            store.setSubmitted(ticket.index, CACurrentMediaTime())
            let texture = try gpu.renderTexture(display, videoProvider: provider, scale: scale)
            guard texture.height == Int(540 * scale), texture.width == Int(960 * scale) else {
                throw SuperImgError.invalidFrame("Unexpected stress target dimensions")
            }
            store.setCompleted(ticket.index, time: CACurrentMediaTime(), ok: true)
        } catch {
            fail(error)
        }
    }

    private func isExpired(_ ticket: RenderTicket, at now: Double) -> Bool {
        let period = max(1e-4, ticket.target - ticket.scheduled)
        return now >= ticket.target + period
    }

    private func processDisplay(_ initial: RenderTicket) {
        do {
            var active = initial
            // Check expiration before touching Rust or CAMetalLayer so stale frames never block on a drawable.
            if isExpired(active, at: CACurrentMediaTime()) {
                store.markSkip(active.index, "expired")
                return
            }
            var display = try sampler.sampleSynchronously(.init(frame: UInt32(active.frame), events: events))
            store.setSampled(active.index, CACurrentMediaTime())
            if isExpired(active, at: CACurrentMediaTime()) {
                store.markSkip(active.index, "expired")
                return
            }
            guard let drawable = metalLayer.layer.nextDrawable() else {
                store.markSkip(active.index, "noDrawable")
                return
            }
            let acquiredAt = CACurrentMediaTime()
            // If nextDrawable() waited across a display tick, upgrade to the newest slot
            // instead of presenting a stale frame or discarding the acquired drawable.
            if let newer = gate.takePending() {
                if !isExpired(newer, at: acquiredAt) {
                    store.markSkip(active.index, "busy")
                    active = newer
                    display = try sampler.sampleSynchronously(.init(frame: UInt32(active.frame), events: events))
                    let resampledAt = CACurrentMediaTime()
                    store.setSampled(active.index, resampledAt)
                    store.setAcquired(active.index, resampledAt)
                } else {
                    store.markSkip(newer.index, "expired")
                    store.setAcquired(active.index, acquiredAt)
                }
            } else {
                store.setAcquired(active.index, acquiredAt)
            }
            guard drawable.texture.height == height, drawable.texture.width == height * 16 / 9 else {
                throw SuperImgError.invalidFrame("Unexpected drawable dimensions")
            }
            if isExpired(active, at: CACurrentMediaTime()) {
                store.markSkip(active.index, "expired")
                return
            }
            let rowIndex = active.index
            #if !targetEnvironment(simulator)
            drawable.addPresentedHandler { [store] presentedDrawable in
                store.setPresented(rowIndex, presentedDrawable.presentedTime)
            }
            #endif
            gate.beginGPUWork()
            do {
                _ = try gpu.draw(display, into: drawable, videoProvider: provider) { [store, gate] command in
                    let done = CACurrentMediaTime()
                    let ok = command.status == .completed
                    store.setCompleted(rowIndex, time: done, ok: ok)
                    gate.endGPUWork()
                }
                store.setSubmitted(rowIndex, CACurrentMediaTime())
            } catch {
                gate.endGPUWork()
                throw error
            }
        } catch {
            fail(error)
        }
    }

    private func fail(_ error: Error) {
        store.setFailure(String(describing: error))
        triggerFinish()
    }

    private func triggerFinish() {
        lock.lock()
        if finishing {
            lock.unlock()
            return
        }
        finishing = true
        lock.unlock()
        stop()
        // Wait briefly for in-flight Metal completion handlers before reporting.
        renderQueue.async { [weak self] in
            guard let self else { return }
            let deadline = CACurrentMediaTime() + 1.0
            while self.gate.inFlightCount > 0 && CACurrentMediaTime() < deadline {
                usleep(5_000)
            }
            self.onFinish()
        }
    }
}

final class BenchmarkScene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let layer = CAMetalLayer()
    private var sampler: SuperImgPreparedScene!
    private var provider: SuperImgVideoFrameProvider!
    private var gpu: SuperImgGPURenderer!
    private var store: PlaybackStore!
    private var runner: OffMainRunner?
    private let completion = DispatchQueue(label: "superimg.benchmark.command")
    private var busy = false
    private let hz = Int(ProcessInfo.processInfo.environment["PLAY_HZ"] ?? "60") ?? 60
    private let height = Int(ProcessInfo.processInfo.environment["PLAY_HEIGHT"] ?? "540") ?? 540
    private let stress = ProcessInfo.processInfo.environment["PLAY_MODE"] == "stress"
    private let legacy = ProcessInfo.processInfo.environment["PLAY_PACING"] == "legacy"
    private let mainStallMs = Int(ProcessInfo.processInfo.environment["PLAY_MAIN_STALL_MS"] ?? "0") ?? 0
    private var mainStallTimer: DispatchSourceTimer?
    private var legacyPending = 0
    private var link: CADisplayLink?
    private let warmup = 3.0
    private let duration = Double(ProcessInfo.processInfo.environment["PLAY_SECONDS"] ?? "60") ?? 60
    private let output = URL.documentsDirectory.appendingPathComponent(
        ProcessInfo.processInfo.environment["PLAY_RESULT"] ?? "playback.json")
    private lazy var events = [
        SuperImgPreparedScene.Event(frame: UInt32(hz / 2), trigger: "tap:cta"),
        SuperImgPreparedScene.Event(frame: UInt32(hz * 9 / 5), trigger: "celebrate")
    ]

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let w = UIWindow(windowScene: scene)
        window = w
        let root = UIViewController()
        root.view.backgroundColor = .black
        w.rootViewController = root
        w.makeKeyAndVisible()
        layer.device = MTLCreateSystemDefaultDevice()
        layer.pixelFormat = .bgra8Unorm
        layer.colorspace = CGColorSpace(name: CGColorSpace.sRGB)
        let width = min(w.bounds.width, w.bounds.height * 16 / 9)
        layer.frame = CGRect(x: (w.bounds.width-width)/2, y: (w.bounds.height-width*9/16)/2,
                             width: width, height: width*9/16)
        layer.drawableSize = CGSize(width: height * 16 / 9, height: height)
        root.view.layer.addSublayer(layer)
        store = PlaybackStore(hz: hz, legacy: legacy, limit: duration + warmup)
        Task { [self] in
            do {
                let card = Bundle.main.bundleURL.appendingPathComponent(hz == 120 ? "card120.json" : "card.json")
                let scene = try SuperImgPreparedScene(program: Data(contentsOf: card))
                guard scene.fps == Double(hz), scene.totalFrames == UInt32(hz * 3) else {
                    throw SuperImgError.evaluation("Unexpected LaunchCard clock")
                }
                sampler = scene
                gpu = try SuperImgGPURenderer(device: layer.device)
                let url = try await SuperImgDemoMediaSynth.ensureDemoBrollClip(in: URL.temporaryDirectory)
                provider = try await SuperImgDemoMediaSynth.playbackProvider(
                    url: url, frameCount: hz * 3, preloadMetalBuffers: true
                ) { [events] i in try await scene.sample(.init(frame: UInt32(i), events: events)) }
                UIApplication.shared.isIdleTimerDisabled = true
                if mainStallMs > 0 {
                    let stallMicros = useconds_t(mainStallMs * 1000)
                    let stall = DispatchSource.makeTimerSource(queue: .main)
                    stall.setEventHandler { usleep(stallMicros) }
                    stall.schedule(deadline: .now() + .milliseconds(250), repeating: .milliseconds(250))
                    mainStallTimer = stall
                    stall.resume()
                }
                if legacy {
                    let timer = CADisplayLink(target: self, selector: #selector(legacyTick(_:)))
                    timer.preferredFrameRateRange = CAFrameRateRange(
                        minimum: 60, maximum: Float(hz), preferred: Float(hz))
                    link = timer
                    timer.add(to: .main, forMode: .common)
                } else {
                    let offMain = OffMainRunner(
                        store: store,
                        sampler: sampler,
                        provider: provider,
                        gpu: gpu,
                        layer: layer,
                        events: events,
                        hz: hz,
                        height: height,
                        stress: stress
                    ) { [weak self] in
                        DispatchQueue.main.async { [weak self] in
                            self?.save()
                        }
                    }
                    runner = offMain
                    offMain.start()
                }
            } catch { fail(error) }
        }
    }

    @objc private func legacyTick(_ timer: CADisplayLink) {
        let now = CACurrentMediaTime()
        let scheduled = timer.timestamp
        let target = timer.targetTimestamp
        switch store.beginTick(now: now, scheduled: scheduled, target: target) {
        case .done:
            link?.invalidate()
            mainStallTimer?.cancel()
            Task {
                try? await Task.sleep(for: .seconds(1))
                save()
            }
            return
        case .record(let i, let frame, let duplicate):
            if duplicate {
                store.setCallbackEnd(i, CACurrentMediaTime())
                return
            }
            guard !busy else {
                store.markSkip(i, "busy")
                store.setCallbackEnd(i, CACurrentMediaTime())
                return
            }
            busy = true
            store.setCallbackEnd(i, CACurrentMediaTime())
            Task { [self] in
                defer { busy = false }
                do {
                    let display = try await sampler.sample(.init(frame: UInt32(frame), events: events))
                    store.setSampled(i, CACurrentMediaTime())
                    guard let drawable = layer.nextDrawable() else { store.markSkip(i, "noDrawable"); return }
                    store.setAcquired(i, CACurrentMediaTime())
                    guard drawable.texture.height == height, drawable.texture.width == height * 16 / 9 else {
                        throw SuperImgError.invalidFrame("Unexpected drawable dimensions")
                    }
                    #if !targetEnvironment(simulator)
                    drawable.addPresentedHandler { [store] presentedDrawable in
                        store.setPresented(i, presentedDrawable.presentedTime)
                    }
                    #endif
                    let submitted = Submitted(try gpu.draw(display, into: drawable, videoProvider: provider))
                    store.setSubmitted(i, CACurrentMediaTime())
                    legacyPending += 1
                    completion.async { [self] in
                        submitted.command.waitUntilCompleted()
                        let time = CACurrentMediaTime()
                        let success = submitted.command.status == .completed
                        DispatchQueue.main.async {
                            self.legacyPending -= 1
                            self.store.setCompleted(i, time: time, ok: success)
                        }
                    }
                } catch { fail(error) }
            }
        }
    }

    private func fail(_ error: Error) {
        link?.invalidate()
        runner?.stop()
        mainStallTimer?.cancel()
        store.setFailure(String(describing: error))
        save()
    }

    private func save() {
        mainStallTimer?.cancel()
        mainStallTimer = nil
        UIApplication.shared.isIdleTimerDisabled = false
        let snap = store.snapshot()
        let pendingCount = legacy ? legacyPending : (runner?.gate.inFlightCount ?? 0)
        do {
            var info: [String: Any] = [
                "seconds": duration, "warmup": warmup, "pending": pendingCount, "failure": snap.failure ?? "",
                "mode": stress ? "stress" : "display", "pacing": legacy ? "legacy" : "paced",
                "width": height * 16 / 9, "height": height, "sourceFPS": hz, "requestedHz": hz,
                "mainStallMs": mainStallMs,
                "lowPower": ProcessInfo.processInfo.isLowPowerModeEnabled,
                "maxFPS": window?.windowScene?.screen.maximumFramesPerSecond ?? 0,
                "device": layer.device?.name ?? "", "os": UIDevice.current.systemVersion,
                "mapped": gpu?.mediaStatistics.mappedFrames ?? 0, "text": gpu?.mediaStatistics.textDraws ?? 0,
                "glyphMisses": gpu?.mediaStatistics.glyphMisses ?? 0,
                "rows": try JSONSerialization.jsonObject(with: JSONEncoder().encode(snap.rows))
            ]
            #if !BASELINE
            info["colorTables"] = gpu?.videoColorTableCount ?? 0
            #endif
            try JSONSerialization.data(withJSONObject: info).write(to: output, options: .atomic)
        } catch { print(error) }
    }
}
