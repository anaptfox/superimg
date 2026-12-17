import Darwin
import Foundation

/// Samples a trusted prepared program through the optional Rust runtime.
/// One actor owns one mutable sampler. Frames are safe to retain across seeks.
public actor SuperImgPreparedScene {
    public struct Event: Codable, Sendable, Equatable {
        public let frame: UInt32
        public let trigger: String

        public init(frame: UInt32, trigger: String) {
            self.frame = frame
            self.trigger = trigger
        }
    }

    public struct Viewport: Codable, Sendable, Equatable {
        public let width: Double
        public let height: Double

        public init(width: Double, height: Double) {
            self.width = width
            self.height = height
        }
    }

    public struct Request: Codable, Sendable, Equatable {
        public var frame: UInt32
        public var variant: String
        public var inputs: [String: Double]
        public var text: [String: String]
        public var events: [Event]
        public var viewport: Viewport?

        public init(from decoder: Decoder) throws {
            let fields = try decoder.container(keyedBy: CodingKeys.self)
            self.init(
                frame: try fields.decode(UInt32.self, forKey: .frame),
                variant: try fields.decode(String.self, forKey: .variant),
                inputs: try fields.decodeIfPresent([String: Double].self, forKey: .inputs) ?? [:],
                text: try fields.decodeIfPresent([String: String].self, forKey: .text) ?? [:],
                events: try fields.decodeIfPresent([Event].self, forKey: .events) ?? [],
                viewport: try fields.decodeIfPresent(Viewport.self, forKey: .viewport)
            )
        }

        /// Include the complete ordered event history on each seek.
        public init(frame: UInt32, variant: String = "default", inputs: [String: Double] = [:],
                    text: [String: String] = [:], events: [Event] = [], viewport: Viewport? = nil) {
            self.frame = frame
            self.variant = variant
            self.inputs = inputs
            self.text = text
            self.events = events
            self.viewport = viewport
        }
    }

    public nonisolated let fps: Double
    public nonisolated let totalFrames: UInt32
    public nonisolated let assets: [String: SuperImgImageAsset]
    public nonisolated let videoAssets: [String: URL]
    private nonisolated let state: LockedPreparedState

    nonisolated public func makeVideoProvider() -> SuperImgVideoFrameProvider? {
        guard !videoAssets.isEmpty else { return nil }
        return SuperImgVideoFrameProvider(videos: videoAssets)
    }

    /// Pass a trusted dylib URL, or omit it to use symbols exported by the app.
    public init(
        program: Data,
        libraryURL: URL? = nil,
        assets: [String: SuperImgImageAsset] = [:],
        videoAssets: [String: URL] = [:]
    ) throws {
        struct Clock: Decodable { let fps: Double; let frames: UInt32 }
        let clock = try JSONDecoder().decode(Clock.self, from: program)
        guard clock.frames > 0, clock.fps.isFinite, clock.fps > 0 else {
            throw SuperImgError.invalidFrame("Invalid prepared scene clock")
        }
        fps = clock.fps
        totalFrames = clock.frames
        self.assets = assets
        self.videoAssets = videoAssets
        state = LockedPreparedState(try PreparedHandle(program: program, libraryURL: libraryURL))
    }

    /// Verify a compiled `.superimg/` directory, register its vendored fonts and assets,
    /// and open manifest-verified `prepared.json` through the Rust runtime with zero JavaScriptCore.
    public static func load(directory: URL, libraryURL: URL? = nil) throws -> SuperImgPreparedScene {
        let bundle = try SuperImgVerifiedBundle.load(directory: directory)
        guard let program = bundle.preparedProgram else {
            throw SuperImgError.missingProgram("prepared.json (not declared in verified artifact.json manifest)")
        }
        return try SuperImgPreparedScene(
            program: program,
            libraryURL: libraryURL,
            assets: bundle.assets,
            videoAssets: bundle.videoAssets
        )
    }

    /// Resolve a bundled `Name.superimg` directory containing `prepared.json` using the same
    /// integrity checks as `load(directory:libraryURL:)`.
    public static func load(
        named name: String,
        in bundle: Bundle = .main,
        libraryURL: URL? = nil
    ) throws -> SuperImgPreparedScene {
        guard !name.isEmpty, !name.contains("/"), !name.contains("\\"),
              let directory = bundle.url(forResource: name, withExtension: "superimg") else {
            throw SuperImgError.missingProgram("\(name).superimg")
        }
        return try load(directory: directory, libraryURL: libraryURL)
    }

    /// Release the Rust scene early. Otherwise the actor releases it on deinit.
    public func close() { state.close() }

    public func sampleBinary(_ request: Request) throws -> Data {
        try Task.checkCancellation()
        return try sampleBinarySynchronously(request)
    }

    public func sample(_ request: Request) throws -> DisplayListFrame {
        try Task.checkCancellation()
        return try sampleSynchronously(request)
    }

    /// Update cached state once so subsequent `sampleFrameSynchronously(_:)` calls skip JSON encoding.
    public nonisolated func setState(
        variant: String = "default",
        inputs: [String: Double] = [:],
        text: [String: String] = [:],
        events: [Event] = [],
        viewport: Viewport? = nil
    ) throws {
        try state.setState(
            variant: variant,
            inputs: inputs,
            text: text,
            events: events,
            viewport: viewport
        )
    }

    /// Evaluate `frame` against the cached state with zero JSON encoding/parsing per frame.
    public nonisolated func sampleFrameSynchronously(_ frame: UInt32) throws -> DisplayListFrame {
        try state.withSampleFrame(frame, DisplayListBinaryDecoder.decodeBorrowed)
    }

    /// Synchronous thread-safe sampling for dedicated render queues without actor hops.
    public nonisolated func sampleBinarySynchronously(_ request: Request) throws -> Data {
        try state.withSample(request) { Data($0) }
    }

    /// Synchronous thread-safe sampling for dedicated render queues without actor hops.
    public nonisolated func sampleSynchronously(_ request: Request) throws -> DisplayListFrame {
        try state.withSample(request, DisplayListBinaryDecoder.decodeBorrowed)
    }

    /// Match the artifact player's nearest-frame clock and clamp both endpoints.
    public func sample(at seconds: Double, variant: String = "default", inputs: [String: Double] = [:],
                       text: [String: String] = [:], events: [Event] = [], viewport: Viewport? = nil) throws -> DisplayListFrame {
        guard seconds.isFinite else { throw SuperImgError.invalidFrame("Non-finite playhead") }
        let index = min(Double(totalFrames - 1), max(0, (seconds * fps).rounded()))
        return try sample(Request(frame: UInt32(index), variant: variant, inputs: inputs, text: text, events: events, viewport: viewport))
    }
}

/// Serializes mutable Rust sampler access so dedicated render queues can sample
/// synchronously without Swift concurrency executor hops or per-frame JSON overhead.
private final class LockedPreparedState: @unchecked Sendable {
    private struct StatePayload: Codable, Equatable {
        let variant: String
        let inputs: [String: Double]
        let text: [String: String]
        let events: [SuperImgPreparedScene.Event]
        let viewport: SuperImgPreparedScene.Viewport?
    }

    private let lock = NSLock()
    private var handle: PreparedHandle?
    private let encoder = JSONEncoder()
    private var cachedState: StatePayload?

    init(_ handle: PreparedHandle) {
        self.handle = handle
    }

    func close() {
        lock.lock()
        handle = nil
        cachedState = nil
        lock.unlock()
    }

    func setState(
        variant: String,
        inputs: [String: Double],
        text: [String: String],
        events: [SuperImgPreparedScene.Event],
        viewport: SuperImgPreparedScene.Viewport?
    ) throws {
        lock.lock()
        defer { lock.unlock() }
        guard let handle else { throw SuperImgError.evaluation("Prepared scene is closed") }
        let payload = StatePayload(
            variant: variant,
            inputs: inputs,
            text: text,
            events: events,
            viewport: viewport
        )
        if payload == cachedState { return }
        if handle.supportsStatefulSampling {
            try handle.setState(encoder.encode(payload))
        }
        cachedState = payload
    }

    func withSampleFrame<T>(_ frame: UInt32, _ consume: (UnsafeRawBufferPointer) throws -> T) throws -> T {
        lock.lock()
        defer { lock.unlock() }
        guard let handle else { throw SuperImgError.evaluation("Prepared scene is closed") }
        if handle.supportsStatefulSampling {
            return try handle.withSampleFrame(frame, consume)
        }
        let state = cachedState ?? StatePayload(variant: "default", inputs: [:], text: [:], events: [], viewport: nil)
        let req = SuperImgPreparedScene.Request(
            frame: frame,
            variant: state.variant,
            inputs: state.inputs,
            text: state.text,
            events: state.events,
            viewport: state.viewport
        )
        return try handle.withSample(encoder.encode(req), consume)
    }

    func withSample<T>(_ request: SuperImgPreparedScene.Request,
                       _ consume: (UnsafeRawBufferPointer) throws -> T) throws -> T {
        lock.lock()
        defer { lock.unlock() }
        guard let handle else { throw SuperImgError.evaluation("Prepared scene is closed") }
        if handle.supportsStatefulSampling {
            let payload = StatePayload(
                variant: request.variant,
                inputs: request.inputs,
                text: request.text,
                events: request.events,
                viewport: request.viewport
            )
            if payload != cachedState {
                try handle.setState(encoder.encode(payload))
                cachedState = payload
            }
            return try handle.withSampleFrame(request.frame, consume)
        }
        return try handle.withSample(encoder.encode(request), consume)
    }
}

// Keep the dynamic library alive until after the Rust scene has been freed.
// All calls, including the thread-local error lookup, are synchronous.
private final class PreparedHandle {
    typealias Create = @convention(c) (UnsafePointer<UInt8>?, Int) -> OpaquePointer?
    typealias Sample = @convention(c) (OpaquePointer, UnsafePointer<UInt8>?, Int,
        UnsafeMutablePointer<UnsafePointer<UInt8>?>, UnsafeMutablePointer<Int>) -> Int32
    typealias SetState = @convention(c) (OpaquePointer, UnsafePointer<UInt8>?, Int) -> Int32
    typealias SampleFrame = @convention(c) (OpaquePointer, UInt32,
        UnsafeMutablePointer<UnsafePointer<UInt8>?>, UnsafeMutablePointer<Int>) -> Int32
    typealias ErrorMessage = @convention(c) () -> UnsafePointer<CChar>?
    typealias Free = @convention(c) (OpaquePointer) -> Void

    private let library: UnsafeMutableRawPointer
    private let scene: OpaquePointer
    private let sampleFn: Sample
    private let setStateFn: SetState?
    private let sampleFrameFn: SampleFrame?
    private let lastError: ErrorMessage
    private let freeScene: Free

    var supportsStatefulSampling: Bool {
        setStateFn != nil && sampleFrameFn != nil
    }

    init(program: Data, libraryURL: URL?) throws {
        if let libraryURL, !libraryURL.isFileURL {
            throw SuperImgError.evaluation("Expected a local Rust library URL")
        }
        guard let library = dlopen(libraryURL?.path, RTLD_NOW | RTLD_LOCAL) else {
            throw SuperImgError.evaluation(dlerror().map { String(cString: $0) } ?? "Cannot load Rust runtime")
        }
        self.library = library
        do {
            func symbol<T>(_ name: String, _: T.Type) throws -> T {
                guard let address = dlsym(library, name) else {
                    throw SuperImgError.evaluation("Rust runtime missing symbol: \(name)")
                }
                return unsafeBitCast(address, to: T.self)
            }
            func optionalSymbol<T>(_ name: String, _: T.Type) -> T? {
                guard let address = dlsym(library, name) else { return nil }
                return unsafeBitCast(address, to: T.self)
            }
            let create = try symbol("si_scene_new", Create.self)
            sampleFn = try symbol("si_scene_sample", Sample.self)
            setStateFn = optionalSymbol("si_scene_set_state", SetState.self)
            sampleFrameFn = optionalSymbol("si_scene_sample_frame", SampleFrame.self)
            lastError = try symbol("si_scene_error", ErrorMessage.self)
            freeScene = try symbol("si_scene_free", Free.self)
            guard let scene = program.withUnsafeBytes({ create($0.bindMemory(to: UInt8.self).baseAddress, $0.count) }) else {
                throw SuperImgError.evaluation(lastError().map { String(cString: $0) } ?? "Invalid prepared program")
            }
            self.scene = scene
        } catch {
            dlclose(library)
            throw error
        }
    }

    func setState(_ request: Data) throws {
        guard let setStateFn else { return }
        let status = request.withUnsafeBytes {
            setStateFn(scene, $0.bindMemory(to: UInt8.self).baseAddress, $0.count)
        }
        guard status == 0 else {
            throw SuperImgError.evaluation(lastError().map { String(cString: $0) } ?? "Rust setState failed")
        }
    }

    func withSampleFrame<T>(_ frame: UInt32, _ consume: (UnsafeRawBufferPointer) throws -> T) throws -> T {
        guard let sampleFrameFn else {
            throw SuperImgError.evaluation("Rust runtime missing si_scene_sample_frame")
        }
        var bytes: UnsafePointer<UInt8>?
        var size = 0
        let status = sampleFrameFn(scene, frame, &bytes, &size)
        guard status == 0, let bytes, size > 0 else {
            throw SuperImgError.evaluation(lastError().map { String(cString: $0) } ?? "Rust sampleFrame failed")
        }
        return try consume(UnsafeRawBufferPointer(start: bytes, count: size))
    }

    func withSample<T>(_ request: Data, _ consume: (UnsafeRawBufferPointer) throws -> T) throws -> T {
        var bytes: UnsafePointer<UInt8>?
        var size = 0
        let status = request.withUnsafeBytes {
            sampleFn(scene, $0.bindMemory(to: UInt8.self).baseAddress, $0.count, &bytes, &size)
        }
        guard status == 0, let bytes, size > 0 else {
            throw SuperImgError.evaluation(lastError().map { String(cString: $0) } ?? "Rust sample failed")
        }
        return try consume(UnsafeRawBufferPointer(start: bytes, count: size))
    }

    deinit {
        freeScene(scene)
        dlclose(library)
    }
}
