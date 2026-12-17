import Foundation
#if canImport(UIKit)
import QuartzCore
#endif

/// Maps display deadlines to monotonically increasing source frame numbers.
/// Create a fresh pacer when starting or resuming playback. The caller owns
/// the loop length and may discard a slot if rendering is already in flight.
public struct SuperImgFramePacer: Sendable {
    public let framesPerSecond: Double
    private var origin: Double?
    private var previous = -1

    public init(framesPerSecond: Double) {
        precondition(framesPerSecond.isFinite && framesPerSecond > 0)
        self.framesPerSecond = framesPerSecond
    }

    /// Pass CADisplayLink.targetTimestamp, in seconds, independently of the
    /// callback's arrival time. Late callbacks skip ahead without catch-up.
    public mutating func nextSlot(targetTimestamp: Double) -> Int? {
        guard targetTimestamp.isFinite else { return nil }
        if origin == nil { origin = targetTimestamp }
        let position = (targetTimestamp - origin!) * framesPerSecond
        // Snap floating-point noise at exact frame boundaries. At twice the
        // source cadence both ticks in a frame must map to the same slot.
        guard let slot = Int(exactly: (position + 1e-6).rounded(.down)), slot > previous else { return nil }
        previous = slot
        return slot
    }
}

/// Lock-protected handoff between a display callback thread and a dedicated render
/// worker. Bounds GPU work in flight and coalesces queued ticks to the newest slot
/// so display callbacks never block on drawable acquisition or Metal encoding.
public final class SuperImgRenderGate<Ticket: Sendable>: @unchecked Sendable {
    public enum SubmitOutcome: Sendable {
        case start(Ticket)
        case coalesced(replaced: Ticket?)
        case inFlight
    }

    public enum NextOutcome: Sendable {
        case next(Ticket)
        case droppedInFlight(Ticket)
        case idle
    }

    public let maxInFlight: Int
    private let lock = NSLock()
    private var inFlight = 0
    private var workerActive = false
    private var pending: Ticket?

    public init(maxInFlight: Int = 2) {
        precondition(maxInFlight > 0)
        self.maxInFlight = maxInFlight
    }

    public var inFlightCount: Int {
        lock.lock()
        defer { lock.unlock() }
        return inFlight
    }

    /// Non-blocking handoff called from the display callback thread.
    public func submit(_ ticket: Ticket) -> SubmitOutcome {
        lock.lock()
        defer { lock.unlock() }
        if workerActive {
            let replaced = pending
            pending = ticket
            return .coalesced(replaced: replaced)
        }
        guard inFlight < maxInFlight else { return .inFlight }
        workerActive = true
        return .start(ticket)
    }

    /// Pops a newer coalesced ticket if one arrived while the worker was waiting
    /// (for example inside `CAMetalLayer.nextDrawable()`).
    public func takePending() -> Ticket? {
        lock.lock()
        defer { lock.unlock() }
        let next = pending
        pending = nil
        return next
    }

    /// Records a committed GPU command buffer whose completion will invoke `endGPUWork()`.
    public func beginGPUWork() {
        lock.lock()
        inFlight += 1
        lock.unlock()
    }

    /// Called from a Metal command buffer completion handler without blocking.
    public func endGPUWork() {
        lock.lock()
        inFlight = max(0, inFlight - 1)
        lock.unlock()
    }

    /// Advances the render worker to the newest queued ticket, or marks it idle.
    public func finishWorkerTurn() -> NextOutcome {
        lock.lock()
        defer { lock.unlock() }
        guard let next = pending else {
            workerActive = false
            return .idle
        }
        pending = nil
        if inFlight < maxInFlight {
            return .next(next)
        }
        workerActive = false
        return .droppedInFlight(next)
    }

    /// Clears any unstarted queued ticket during shutdown.
    public func drainPending() -> Ticket? {
        lock.lock()
        defer { lock.unlock() }
        let next = pending
        pending = nil
        return next
    }
}

#if canImport(UIKit)
private final class SuperImgDisplayLinkProxy: NSObject {
    let handler: @Sendable (CADisplayLink) -> Void
    init(_ handler: @escaping @Sendable (CADisplayLink) -> Void) { self.handler = handler }
    @objc func tick(_ link: CADisplayLink) { handler(link) }
}

/// Runs a `CADisplayLink` on a dedicated user-interactive `RunLoop` thread so
/// main-thread UI work or drawable waits cannot stall display callbacks.
public final class SuperImgDisplayLinkThread: @unchecked Sendable {
    private let lock = NSLock()
    private var runLoop: CFRunLoop?
    private var stopped = false

    public init(
        preferredFrameRateRange: CAFrameRateRange,
        name: String = "superimg.displaylink",
        handler: @escaping @Sendable (CADisplayLink) -> Void
    ) {
        let ready = DispatchSemaphore(value: 0)
        let thread = Thread { [weak self] in
            guard let self else { ready.signal(); return }
            let current = CFRunLoopGetCurrent()
            self.lock.lock()
            let alreadyStopped = self.stopped
            if !alreadyStopped { self.runLoop = current }
            self.lock.unlock()
            ready.signal()
            guard !alreadyStopped else { return }

            let proxy = SuperImgDisplayLinkProxy(handler)
            let link = CADisplayLink(target: proxy, selector: #selector(SuperImgDisplayLinkProxy.tick(_:)))
            link.preferredFrameRateRange = preferredFrameRateRange
            link.add(to: .current, forMode: .common)
            while true {
                self.lock.lock()
                let done = self.stopped
                self.lock.unlock()
                if done { break }
                CFRunLoopRunInMode(.defaultMode, 1.0, true)
            }
            link.invalidate()

            self.lock.lock()
            if self.runLoop === current { self.runLoop = nil }
            self.lock.unlock()
        }
        thread.name = name
        thread.qualityOfService = .userInteractive
        thread.start()
        ready.wait()
    }

    public func stop() {
        lock.lock()
        stopped = true
        let current = runLoop
        runLoop = nil
        lock.unlock()
        if let current {
            CFRunLoopStop(current)
            CFRunLoopWakeUp(current)
        }
    }

    deinit { stop() }
}
#endif
