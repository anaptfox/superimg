import Foundation
import Metal
import SuperImg
import SuperImgDemoKit

@main
struct PlaybackBenchmark {
    static func main() async throws {
        let args = CommandLine.arguments
        guard args.count == 4, let rounds = Int(args[3]), rounds > 0 else {
            throw SuperImgError.evaluation("Usage: PlaybackBenchmark card.json libsuperimg_rust.dylib rounds")
        }
        let artifactURL = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent().appendingPathComponent("SuperImgDemoKit/Resources/LaunchCard.superimg")
        let program = try Data(contentsOf: URL(fileURLWithPath: args[1]))
        let library = URL(fileURLWithPath: args[2])
        let native = try SuperImgPreparedScene(program: program, libraryURL: library)
        let js = try await SuperImgArtifact.load(directory: artifactURL)
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: dir) }
        let broll = try await SuperImgDemoMediaSynth.ensureDemoBrollClip(in: dir)
        let events: [SuperImgPreparedScene.Event] = [
            .init(frame: 30, trigger: "tap:cta"), .init(frame: 108, trigger: "celebrate"),
        ]
        for event in events { _ = try await js.fireTrigger(event.trigger, atSeconds: Double(event.frame) / 60) }
        guard let metal = SuperImgMetalRenderer() else {
            throw SuperImgError.evaluation("Metal device required")
        }
        let count = 180
        let requests = (0..<count).map { SuperImgPreparedScene.Request(frame: UInt32($0), events: events) }
        let jsRequests = (0..<count).map { SuperImgSampleRequest(seconds: Double($0) / 60, frame: $0) }
        var buffers: [Data] = []
        for i in 0..<count {
            let a = try await js.sample(jsRequests[i])
            let b = try await native.sample(requests[i])
            guard a == b else {
                let mismatches = zip(a.ops, b.ops).filter { $0 != $1 }.map { $0.0.id }
                throw SuperImgError.evaluation("Different frames at \(i): \(mismatches)")
            }
            buffers.append(try await native.sampleBinary(requests[i]))
        }
        print("Verified \(count) equal frames on \(metal.device.name)")
        if let path = ProcessInfo.processInfo.environment["GPU_BENCHMARK_DIR"], !path.isEmpty {
            let frames = try buffers.map(DisplayListBinaryDecoder.decode)
            await native.close()
            let start = DispatchTime.now().uptimeNanoseconds
            let provider = try await SuperImgDemoMediaSynth.playbackProvider(url: broll, frameCount: count) { frames[$0] }
            let middle = DispatchTime.now().uptimeNanoseconds
            let buffers = try await SuperImgDemoMediaSynth.playbackProvider(
                url: broll, frameCount: count, preloadMetalBuffers: true
            ) { frames[$0] }
            print("Video preload ms CG", Double(middle-start)/1e6,
                  "buffers", Double(DispatchTime.now().uptimeNanoseconds-middle)/1e6)
            try compareRenderers(metal, frames: frames, provider: provider, buffers: buffers, rounds: rounds,
                                 output: URL(fileURLWithPath: path, isDirectory: true))
            return
        }
        guard let other = SuperImgMetalRenderer() else {
            throw SuperImgError.evaluation("Metal device required")
        }
        let capacity = SuperImgDemoMediaSynth.playbackCacheFrames
        let renderers = [metal, other]
        var providers: [SuperImgVideoFrameProvider] = []
        for k in 0...1 {
            let start = DispatchTime.now().uptimeNanoseconds
            let provider: SuperImgVideoFrameProvider
            if ProcessInfo.processInfo.environment["PLAYBACK_PRELOAD"] == "0" {
                provider = SuperImgVideoFrameProvider(
                    videos: ["clips/broll.mp4": broll], maxCachedFrames: capacity)
            } else {
                provider = try await SuperImgDemoMediaSynth.playbackProvider(url: broll, frameCount: count) { i in
                    k == 0 ? try await js.sample(jsRequests[i]) : try await native.sample(requests[i])
                }
            }
            print(
                k == 0 ? "JS" : "Rust", "provider setup ms",
                Double(DispatchTime.now().uptimeNanoseconds - start) / 1e6)
            providers.append(provider)
        }
        var cold = [[Double](), [Double]()]
        var metrics = [SuperImgBenchmark(), SuperImgBenchmark()]
        // Match frames and alternate who goes first. Each path owns its texture,
        // static prefix and decoder cache, including on the initial video pass.
        for pass in 0...rounds {
            for i in 0..<count {
                for turn in 0...1 {
                    let k = (pass + i + turn) % 2
                    let t0 = DispatchTime.now().uptimeNanoseconds
                    let frame = k == 0 ? try await js.sample(jsRequests[i]) : try await native.sample(requests[i])
                    let t1 = DispatchTime.now().uptimeNanoseconds
                    try autoreleasepool {
                        _ = try renderers[k].renderTexture(frame, videoProvider: providers[k])
                    }
                    let t2 = DispatchTime.now().uptimeNanoseconds
                    if pass == 0 {
                        cold[k].append(Double(t2 - t0) / 1e6)
                    } else {
                        metrics[k].record(
                            sampleMilliseconds: Double(t1 - t0) / 1e6,
                            renderMilliseconds: Double(t2 - t1) / 1e6)
                    }
                }
            }
        }
        for (k, mode) in ["JS", "Rust"].enumerated() {
            let stats = renderers[k].cacheStats()
            print(mode, "cache hits", stats.prefixHits, "misses", stats.prefixMisses)
            report(mode + " first pass", cold[k])
            report(mode + " sample", metrics[k].frames.map(\.sampleMilliseconds))
            report(mode + " render", metrics[k].frames.map(\.renderMilliseconds))
            report(mode + " total", metrics[k].frames.map(\.totalMilliseconds))
        }
        var decode: [Double] = []
        var binary: [Double] = []
        for _ in 0..<rounds {
            for i in 0..<count {
                let t0 = DispatchTime.now().uptimeNanoseconds
                let data = try await native.sampleBinary(requests[i])
                let t1 = DispatchTime.now().uptimeNanoseconds
                let frame = try DisplayListBinaryDecoder.decode(buffers[i])
                let t2 = DispatchTime.now().uptimeNanoseconds
                guard data == buffers[i], !frame.ops.isEmpty else {
                    throw SuperImgError.invalidFrame("Replay changed")
                }
                binary.append(Double(t1 - t0) / 1e6)
                decode.append(Double(t2 - t1) / 1e6)
            }
        }
        report("Rust owned bytes", binary)
        report("Swift decode", decode)
        await native.close()
    }

    static func report(_ label: String, _ times: [Double]) {
        let s = times.sorted()
        func p(_ q: Double) -> Double { s[Int(ceil(Double(s.count - 1) * q))] }
        print(
            label,
            String(
                format: "n=%d p50=%.4f p95=%.4f p99=%.4f max=%.4f over60=%d over120=%d", s.count, p(0.5), p(0.95),
                p(0.99), s.last!, s.filter { $0 > 1000.0 / 60 }.count, s.filter { $0 > 1000.0 / 120 }.count))
    }
}
