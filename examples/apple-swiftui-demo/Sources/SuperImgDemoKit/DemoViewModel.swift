import AVFoundation
import CoreGraphics
import Foundation
import Observation
import SuperImg
#if os(iOS)
import QuartzCore

@MainActor
private final class DisplayTicks: NSObject {
    // Let sampling skip to the most recent target if it spans multiple refreshes.
    let channel = AsyncStream<Double>.makeStream(bufferingPolicy: .bufferingNewest(1))

    @objc func tick(_ link: CADisplayLink) {
        channel.continuation.yield(link.targetTimestamp)
    }
}
#endif

/// Synthesizes lightweight local demo B-roll `.mp4` and 48 kHz `.wav` chime assets on-device
/// so the demo showcases real video-texture compositing and AAC audio muxing with zero binary repo bloat.
public enum SuperImgDemoMediaSynth {
    // The two-second clip loops at 60 sample buckets/sec. Retain a full loop
    // so revisiting the start does not evict frames needed later in the loop.
    public static let playbackCacheFrames = 128

    public static func playbackProvider(url: URL, frameCount: Int, preloadMetalBuffers: Bool = false, sample: @Sendable (Int) async throws -> DisplayListFrame) async throws -> SuperImgVideoFrameProvider {
        let key = "clips/broll.mp4"
        var times: [Double] = []
        for index in 0..<frameCount {
            try Task.checkCancellation()
            let frame = try await sample(index)
            if let time = frame.ops.first(where: { $0.asset == key })?.atSeconds { times.append(time) }
        }
        return try await SuperImgVideoFrameProvider(videos: [key: url], preload: [key: times], maxCachedFrames: playbackCacheFrames, preloadMetalBuffers: preloadMetalBuffers)
    }

    public static func ensureDemoBrollClip(in directory: URL) async throws -> URL {
        let url = directory.appendingPathComponent("demo-broll.mp4")
        if FileManager.default.fileExists(atPath: url.path) {
            return url
        }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let options = SuperImgExportOptions(width: 288, height: 176, fps: 30)
        return try await SuperImgExporter.exportMP4(to: url, frameCount: 60, options: options) { index, _ in
            let p = Double(index) / 60.0
            let orbX = 24.0 + (0.5 - 0.5 * cos(p * Double.pi * 2.0)) * 180.0
            let orbY = 38.0 + sin(p * Double.pi * 2.0) * 24.0
            return DisplayListFrame(
                kind: "@foxworth/superimg/display-list",
                schemaVersion: 1,
                width: 288,
                height: 176,
                ops: [
                    DisplayOp(
                        id: "broll-bg",
                        kind: .rect,
                        bounds: DisplayRect(x: 0, y: 0, width: 288, height: 176),
                        opacity: 1,
                        fill: .linearGradient(
                            x1: 0, y1: 0, x2: 1, y2: 1,
                            stops: [
                                DisplayGradientStop(color: "#0f172a", offset: 0),
                                DisplayGradientStop(color: "#312e81", offset: 0.55),
                                DisplayGradientStop(color: "#0ea5e9", offset: 1),
                            ]
                        )
                    ),
                    DisplayOp(
                        id: "broll-orb",
                        kind: .ellipse,
                        bounds: DisplayRect(x: orbX, y: orbY, width: 76, height: 76),
                        opacity: 0.9,
                        fill: .radialGradient(
                            cx: 0.35, cy: 0.35, r: 0.65,
                            stops: [
                                DisplayGradientStop(color: "#fef08aff", offset: 0),
                                DisplayGradientStop(color: "#f97316ff", offset: 0.65),
                                DisplayGradientStop(color: "#f9731600", offset: 1),
                            ]
                        )
                    ),
                    DisplayOp(
                        id: "broll-bar",
                        kind: .rect,
                        bounds: DisplayRect(x: 16, y: 146, width: max(12, 256 * p), height: 10),
                        opacity: 0.85,
                        fill: .solid(color: "#38bdf8"),
                        radius: 5
                    ),
                ],
                anchors: [],
                issues: []
            )
        }
    }

    public static func ensureDemoAudioChime(in directory: URL) throws -> URL {
        let url = directory.appendingPathComponent("demo-chime.wav")
        if FileManager.default.fileExists(atPath: url.path) {
            return url
        }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let sampleRate = 48_000.0
        let durationSeconds = 1.2
        let frameCount = AVAudioFrameCount(sampleRate * durationSeconds)
        guard let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: sampleRate, channels: 1, interleaved: false),
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frameCount) else {
            throw SuperImgError.invalidFrame("Unable to allocate demo audio buffer")
        }
        buffer.frameLength = frameCount
        let samples = buffer.floatChannelData![0]
        // Warm C-major 9th arpeggiated chime
        let freqs: [Double] = [523.25, 659.25, 783.99, 1046.50]
        for i in 0..<Int(frameCount) {
            let t = Double(i) / sampleRate
            var val = 0.0
            for (idx, f) in freqs.enumerated() {
                let onset = Double(idx) * 0.08
                if t >= onset {
                    let dt = t - onset
                    let env = min(1.0, dt / 0.015) * exp(-dt * 4.5)
                    val += sin(2.0 * Double.pi * f * dt) * env * 0.22
                }
            }
            samples[i] = Float(max(-0.95, min(0.95, val)))
        }
        let file = try AVAudioFile(forWriting: url, settings: format.settings)
        try file.write(from: buffer)
        return url
    }
}

@MainActor
@Observable
public final class DemoViewModel {
    public var inputs = LaunchCardInputs()
    public var currentFrame: DisplayListFrame?
    public var currentSeconds: Double = 0
    public var isPlaying: Bool = true
    public var soundEnabled: Bool = true
    public var useGPUCompositor: Bool = ProcessInfo.processInfo.environment["SUPERIMG_GPU_COMPOSITOR"] == "1"
    public var activeState: String = "idle"
    public var lastTappedEntity: String = "None (tap the cyan CTA card!)"
    public var isExporting: Bool = false
    public var exportedMP4URL: URL?
    public var statusMessage: String = "Loading LaunchCard.superimg…"
    public var sampleP95Ms: Double = 0

    public private(set) var artifact: SuperImgArtifact?
    public private(set) var videoProvider: SuperImgVideoFrameProvider?
    public private(set) var chimeURL: URL?

    private let audioEngine = SuperImgAudioEngine()
    private var playbackTask: Task<Void, Never>?
    private var benchmark = SuperImgBenchmark()
    private let encoder = JSONEncoder()
    private let workDirectory: URL

    public init() {
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        self.workDirectory = caches.appendingPathComponent("SuperImgDemoApp", isDirectory: true)
    }

    public func load() async {
        do {
            guard let artifactURL = Bundle.module.url(forResource: "LaunchCard", withExtension: "superimg") else {
                statusMessage = "Missing bundled LaunchCard.superimg resource"
                return
            }
            let loaded = try await SuperImgArtifact.load(directory: artifactURL)
            self.artifact = loaded

            let brollURL = try await SuperImgDemoMediaSynth.ensureDemoBrollClip(in: workDirectory)
            let provider = try await SuperImgDemoMediaSynth.playbackProvider(url: brollURL, frameCount: loaded.info.totalFrames,
                preloadMetalBuffers: useGPUCompositor) { index in
                try await loaded.sample(.init(seconds: Double(index) / loaded.info.fps, frame: index))
            }
            self.videoProvider = provider

            let audioURL = try SuperImgDemoMediaSynth.ensureDemoAudioChime(in: workDirectory)
            self.chimeURL = audioURL
            try? audioEngine.load(clips: [SuperImgAudioClip(url: audioURL, startSeconds: 0, volume: 0.7)])

            await pushInputsAndSample(at: 0)
            statusMessage = "Live on Metal · 60/120 Hz Ready"
            startPlaybackLoop()
        } catch {
            statusMessage = "Load failed: \(error.localizedDescription)"
        }
    }

    public func stop() {
        playbackTask?.cancel()
        playbackTask = nil
        audioEngine.stop()
    }

    public func togglePlay() {
        isPlaying.toggle()
        if isPlaying {
            startPlaybackLoop()
        } else {
            playbackTask?.cancel()
            playbackTask = nil
        }
    }

    public func scrub(to seconds: Double) {
        currentSeconds = max(0, min(durationSeconds, seconds))
        #if os(iOS)
        if isPlaying, playbackTask != nil { startPlaybackLoop() }
        #endif
        Task { await sampleCurrentFrame() }
    }

    public var durationSeconds: Double {
        artifact?.info.durationSeconds ?? 3.0
    }

    public func applyInputs() {
        Task { await pushInputsAndSample(at: currentSeconds) }
    }

    public func triggerCelebrate() {
        Task {
            guard let artifact else { return }
            do {
                let state = try await artifact.fireTrigger("celebrate", atSeconds: currentSeconds)
                activeState = state.state ?? activeState
                if soundEnabled {
                    try? audioEngine.play(from: 0)
                }
                await sampleCurrentFrame()
            } catch {
                statusMessage = "Trigger error: \(error.localizedDescription)"
            }
        }
    }

    public func handleEntityTap(_ match: DisplayHitMatch) {
        lastTappedEntity = "\(match.entity ?? match.id) (\(match.kind.rawValue))"
        Task {
            guard let artifact else { return }
            do {
                let state = try await artifact.dispatchPointer(
                    SuperImgPointerEvent(
                        kind: .tap,
                        x: Double(match.localPoint.x),
                        y: Double(match.localPoint.y),
                        entity: match.entity,
                        atSeconds: currentSeconds
                    )
                )
                activeState = state.state ?? activeState
                if match.entity == "cta" && soundEnabled {
                    try? audioEngine.play(from: 0)
                }
                await sampleCurrentFrame()
            } catch {
                statusMessage = "Tap error: \(error.localizedDescription)"
            }
        }
    }

    public func exportMP4() {
        guard let artifact, !isExporting else { return }
        isExporting = true
        statusMessage = "Exporting H.264 + 48 kHz AAC MP4 on-device…"
        Task {
            do {
                let outURL = workDirectory.appendingPathComponent("SuperImg-LaunchCard.mp4")
                let patchJSON = try encodeInputsJSON()
                let clips: [SuperImgAudioClip] = chimeURL.map { [SuperImgAudioClip(url: $0, startSeconds: 0, volume: 0.85)] } ?? []
                let start = ContinuousClock.now
                let url = try await SuperImgExporter.exportMP4(
                    artifact: artifact,
                    to: outURL,
                    dataPatchJSON: patchJSON,
                    videoProvider: videoProvider,
                    audioTracks: clips
                )
                let elapsed = start.duration(to: .now).components
                let secs = Double(elapsed.seconds) + Double(elapsed.attoseconds) / 1e18
                exportedMP4URL = url
                statusMessage = String(format: "Exported %@ in %.2fs (H.264 + AAC)", url.lastPathComponent, secs)
            } catch {
                statusMessage = "Export failed: \(error.localizedDescription)"
            }
            isExporting = false
        }
    }

    private func encodeInputsJSON() throws -> String {
        let data = try encoder.encode(inputs)
        return String(decoding: data, as: UTF8.self)
    }

    private func pushInputsAndSample(at seconds: Double) async {
        guard let artifact else { return }
        do {
            let json = try encodeInputsJSON()
            let state = try await artifact.setInputs(json, atSeconds: seconds)
            activeState = state.state ?? activeState
            await sampleCurrentFrame()
        } catch {
            statusMessage = "Input update error: \(error.localizedDescription)"
        }
    }

    private func sampleCurrentFrame() async {
        guard let artifact else { return }
        let start = ContinuousClock.now
        let seconds = currentSeconds
        do {
            let info = artifact.info
            let frame = try await artifact.sample(
                .init(seconds: seconds, width: info.width, height: info.height)
            )
            guard !Task.isCancelled, currentSeconds == seconds else { return }
            let elapsed = start.duration(to: .now).components
            let ms = Double(elapsed.seconds) * 1000.0 + Double(elapsed.attoseconds) / 1e15
            benchmark.record(sampleMilliseconds: ms, renderMilliseconds: 0)
            // Bound the diagnostic history and avoid sorting it on every display tick.
            if benchmark.frames.count.isMultiple(of: 15) {
                sampleP95Ms = benchmark.p95Milliseconds
                if benchmark.frames.count >= 180 { benchmark = SuperImgBenchmark() }
            }
            currentFrame = frame
        } catch {
            guard !Task.isCancelled else { return }
            statusMessage = "Sample error: \(error.localizedDescription)"
        }
    }

    private func startPlaybackLoop() {
        playbackTask?.cancel()
        playbackTask = Task { [weak self] in
            #if os(iOS)
            guard !Task.isCancelled, let fps = self?.artifact?.info.fps, fps > 0,
                  let origin = self?.currentSeconds else { return }
            let ticks = DisplayTicks()
            let link = CADisplayLink(target: ticks, selector: #selector(DisplayTicks.tick(_:)))
            link.preferredFramesPerSecond = max(1, Int(fps.rounded()))
            link.add(to: .main, forMode: .common)
            defer { link.invalidate() }
            var pacer = SuperImgFramePacer(framesPerSecond: fps)
            for await target in ticks.channel.stream {
                guard !Task.isCancelled, let self, self.isPlaying else { break }
                // The initial frame was sampled during load, scrub or pause.
                guard let slot = pacer.nextSlot(targetTimestamp: target), slot > 0 else { continue }
                self.currentSeconds = (origin + Double(slot) / fps)
                    .truncatingRemainder(dividingBy: max(0.1, self.durationSeconds))
                await self.sampleCurrentFrame()
            }
            #else
            var lastTick = ContinuousClock.now
            while !Task.isCancelled {
                guard let self, self.isPlaying else { break }
                let now = ContinuousClock.now
                let dt = lastTick.duration(to: now).components
                let delta = Double(dt.seconds) + Double(dt.attoseconds) / 1e18
                lastTick = now
                let dur = max(0.1, self.durationSeconds)
                self.currentSeconds = (self.currentSeconds + delta).truncatingRemainder(dividingBy: dur)
                await self.sampleCurrentFrame()
                let period = Duration.seconds(1 / max(1, self.artifact?.info.fps ?? 60))
                try? await Task.sleep(until: now.advanced(by: period), clock: .continuous)
            }
            #endif
        }
    }
}
