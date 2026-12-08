import Foundation
import SuperImg

struct CLIError: Error, CustomStringConvertible {
    let description: String
}

@main
struct SuperImgNativeRenderCLI {
    static func main() async {
        do {
            try await run()
        } catch {
            fputs("SuperImgNativeRenderCLI error: \(error)\n", stderr)
            exit(1)
        }
    }

    static func run() async throws {
        let args = Array(CommandLine.arguments.dropFirst())
        var artifactPath: String?
        var outDir: String?
        var timesRaw = "0"
        var backend = "both" // cg | metal | both
        var zeroJs = false
        var tapRaw: String?
        var inputsJSON: String?

        var i = 0
        while i < args.count {
            let a = args[i]
            func nextVal() throws -> String {
                guard i + 1 < args.count else { throw CLIError(description: "Missing value for \(a)") }
                i += 1
                return args[i]
            }
            switch a {
            case "--artifact": artifactPath = try nextVal()
            case "--out": outDir = try nextVal()
            case "--times": timesRaw = try nextVal()
            case "--backend": backend = try nextVal()
            case "--zero-js": zeroJs = true
            case "--tap": tapRaw = try nextVal()
            case "--inputs": inputsJSON = try nextVal()
            default:
                throw CLIError(description: "Unknown flag: \(a)")
            }
            i += 1
        }

        guard let artifactPath, let outDir else {
            throw CLIError(description: "Usage: SuperImgNativeRenderCLI --artifact <dir> --out <dir> [--times 0,0.5] [--backend cg|metal|both] [--zero-js] [--tap x,y,entity,at] [--inputs <json>]")
        }

        let artifactURL = URL(fileURLWithPath: artifactPath, isDirectory: true)
        let outURL = URL(fileURLWithPath: outDir, isDirectory: true)
        try FileManager.default.createDirectory(at: outURL, withIntermediateDirectories: true)

        let times = timesRaw
            .split(separator: ",")
            .compactMap { Double($0.trimmingCharacters(in: .whitespaces)) }
        let sampleTimes = times.isEmpty ? [0.0] : times

        let metal = (backend == "metal" || backend == "both") ? SuperImgMetalRenderer() : nil
        var results: [[String: Any]] = []

        if zeroJs {
            let timelineURL = artifactURL.appendingPathComponent("timeline.sidl.json")
            let timeline = try NativeCompiledTimeline.load(from: timelineURL)
            let player = SuperImgZeroJsTimelinePlayer(timeline: timeline)
            for (idx, t) in sampleTimes.enumerated() {
                let start = ContinuousClock.now
                let frame = player.sample(at: t)
                let sampleElapsed = start.duration(to: .now).components
                let sampleMs = Double(sampleElapsed.seconds) * 1000.0 + Double(sampleElapsed.attoseconds) / 1e15

                var entry: [String: Any] = [
                    "index": idx,
                    "time": t,
                    "mode": "zero-js",
                    "ops": frame.ops.count,
                    "sampleMs": sampleMs,
                ]
                if backend == "cg" || backend == "both" {
                    let png = try SuperImgGraphicsRenderer.renderPNG(frame, scale: 1)
                    let file = outURL.appendingPathComponent("frame-\(idx)-cg.png")
                    try png.write(to: file)
                    entry["cgPng"] = file.path
                }
                if let metal {
                    let png = try metal.renderPNG(frame, scale: 1)
                    let file = outURL.appendingPathComponent("frame-\(idx)-metal.png")
                    try png.write(to: file)
                    entry["metalPng"] = file.path
                }
                results.append(entry)
            }
        } else {
            let artifact = try await SuperImgArtifact.load(directory: artifactURL)
            defer { Task { await artifact.dispose() } }

            if let inputsJSON {
                _ = try await artifact.setInputs(inputsJSON, atSeconds: 0)
            }
            if let tapRaw {
                let parts = tapRaw.split(separator: ",").map(String.init)
                if parts.count >= 2, let tx = Double(parts[0]), let ty = Double(parts[1]) {
                    let entity = parts.count >= 3 && !parts[2].isEmpty ? parts[2] : nil
                    let at = parts.count >= 4 ? (Double(parts[3]) ?? 0) : 0
                    _ = try await artifact.dispatchPointer(
                        SuperImgPointerEvent(kind: .tap, x: tx, y: ty, entity: entity, atSeconds: at)
                    )
                }
            }

            let info = artifact.info
            let assets = artifact.assets
            for (idx, t) in sampleTimes.enumerated() {
                let start = ContinuousClock.now
                let frame = try await artifact.sample(.init(seconds: t, width: info.width, height: info.height))
                let sampleElapsed = start.duration(to: .now).components
                let sampleMs = Double(sampleElapsed.seconds) * 1000.0 + Double(sampleElapsed.attoseconds) / 1e15

                var entry: [String: Any] = [
                    "index": idx,
                    "time": t,
                    "mode": "jsc",
                    "ops": frame.ops.count,
                    "sampleMs": sampleMs,
                ]
                if backend == "cg" || backend == "both" {
                    let png = try SuperImgGraphicsRenderer.renderPNG(frame, assets: assets, scale: 1)
                    let file = outURL.appendingPathComponent("frame-\(idx)-cg.png")
                    try png.write(to: file)
                    entry["cgPng"] = file.path
                }
                if let metal {
                    let png = try metal.renderPNG(frame, assets: assets, scale: 1)
                    let file = outURL.appendingPathComponent("frame-\(idx)-metal.png")
                    try png.write(to: file)
                    entry["metalPng"] = file.path
                }
                results.append(entry)
            }
        }

        let summary: [String: Any] = [
            "ok": true,
            "artifact": artifactPath,
            "frames": results,
        ]
        let jsonData = try JSONSerialization.data(withJSONObject: summary, options: [.sortedKeys])
        if let str = String(data: jsonData, encoding: .utf8) {
            print(str)
        }
    }
}
