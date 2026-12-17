import CoreGraphics
import Foundation
import SuperImg

struct Mismatch: Error, CustomStringConvertible {
    let description: String
    init(_ message: String) { description = message }
}

// Independent analytical oracle. Neither renderer supplies expected pixels or hit targets.
func check(_ frame: DisplayListFrame, left: Int, label: String) throws {
    guard frame.issues.isEmpty, frame.ops.map(\.id) == ["stage", "marker"],
          abs(frame.ops[1].bounds.x - Double(left)) <= 1e-9,
          frame.ops[1].bounds.y == 0, frame.ops[1].bounds.width == 16,
          frame.ops[1].bounds.height == 16 else {
        throw Mismatch("\(label) expected marker at \(left), got \(frame.ops.map(\.bounds))")
    }
    let image = try SuperImgGraphicsRenderer.render(frame)
    guard image.width == 64, image.height == 16, image.bitsPerPixel == 32,
          let data = image.dataProvider?.data, let rgba = CFDataGetBytePtr(data) else {
        throw Mismatch("\(label) expected a 64 × 16 RGBA bitmap")
    }
    for x in 0..<64 {
        let red = (left..<(left + 16)).contains(x)
        let hit = frame.hitTest(CGPoint(x: Double(x) + 0.5, y: 8), entityOnly: true)
        guard hit?.entity == (red ? "game:marker" : nil),
              !red || hit?.origin?.blockId == "marker" else {
            throw Mismatch("\(label) incorrect entity or provenance at x=\(x)")
        }
        for y in 0..<16 {
            let i = y * image.bytesPerRow + x * 4
            guard rgba[i] == (red ? 255 : 0), rgba[i + 1] == 0,
                  rgba[i + 2] == 0, rgba[i + 3] == 255 else {
                throw Mismatch("\(label) incorrect RGBA at (\(x), \(y))")
            }
        }
    }
}

func run(root: URL, directory: URL) async throws {
    let snapshots = try Data(contentsOf: root.appendingPathComponent("frames.json"))
    let refs = try JSONDecoder().decode([DisplayListFrame].self, from: snapshots)
    guard refs.count == 61 else { throw Mismatch("Expected 61 Node frames") }
    let order = Array(0...60) + [60, 0, 30, 1, 59, 30]
    func left(_ index: Int) -> Int {
        Int(round(48 * (1 - pow(1 - Double(index) / 60, 3))))
    }
    for backend in ["bundled", "rebuilt"] {
        let runtime = backend == "rebuilt" ? root.appendingPathComponent("current.js") : nil
        let artifact = try await SuperImgArtifact.load(directory: directory, runtimeScriptURL: runtime)
        do {
            // Seek after patching inputs to check that per-sample overrides do not leak.
            for (p, x) in [(-1.0, 0), (0, 0), (0.5, 42), (1, 48), (2, 48)] {
                let frame = try await artifact.sample(
                    .init(frame: 12, strict: true),
                    dataPatchJSON: #"{"useInput":true,"progress":\#(p)}"#
                )
                try check(frame, left: x, label: "\(backend) input \(p)")
            }
            for index in order {
                let frame = try await artifact.sample(.init(frame: index, strict: true))
                guard frame == refs[index] else {
                    throw Mismatch("\(backend) frame \(index) disagrees with Node")
                }
                try check(frame, left: left(index), label: "\(backend) frame \(index)")
            }
        } catch {
            await artifact.dispose()
            throw error
        }
        await artifact.dispose()
        print("\(backend) JavaScriptCore passed Node parity, pixels, hits, overrides and seeks")
    }

    let timeline = try NativeCompiledTimeline.load(from: directory.appendingPathComponent("timeline.sidl.json"))
    guard timeline.fps == 60, abs(timeline.duration - 61.0 / 60) <= 1e-9 else {
        throw Mismatch("Incorrect timeline clock at \(timeline.fps) fps, duration \(timeline.duration)")
    }
    let player = SuperImgZeroJsTimelinePlayer(timeline: timeline)
    for index in order {
        let frame = player.sample(at: Double(index) / timeline.fps)
        try check(frame, left: left(index), label: "zero-JS frame \(index)")
    }
    print("Zero-JS passed geometry, pixels, hits and seeks")
}

do {
    guard CommandLine.arguments.count == 3 else { throw Mismatch("Expected fixture root and artifact path") }
    try await run(
        root: URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true),
        directory: URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true)
    )
} catch {
    FileHandle.standardError.write(Data("Native pulse failed: \(error)\n".utf8))
    exit(1)
}
