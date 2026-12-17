import CoreGraphics
import Foundation
import ImageIO
import Metal
import SuperImg
import UniformTypeIdentifiers

extension PlaybackBenchmark {
    /// All paths use identical decoded Rust frames and the same video file and timestamps.
    /// Time through completion of a readable texture. Exclude readback and presentation.
    static func compareRenderers(
        _ metal: SuperImgMetalRenderer, frames: [DisplayListFrame],
        provider: SuperImgVideoFrameProvider, buffers: SuperImgVideoFrameProvider, rounds: Int, output: URL
    ) throws {
        try FileManager.default.createDirectory(at: output, withIntermediateDirectories: true)
        for (index, frame) in frames.enumerated() {
            guard let video = frame.ops.first(where: { $0.asset == "clips/broll.mp4" }),
                  provider.frameImage(forAsset: "clips/broll.mp4", atSeconds: video.atSeconds) != nil else {
                throw SuperImgError.evaluation("Missing B-roll at frame \(index)")
            }
        }
        let names = ["Metal", "GPU", "Glyphs", "Video", "Both"]
        var renderers: [SuperImgGPURenderer] = []
        for k in 1..<names.count {
            let start = DispatchTime.now().uptimeNanoseconds
            renderers.append(try SuperImgGPURenderer(device: metal.device,
                useGlyphAtlas: k == 2 || k == 4, useVideoBuffers: k >= 3))
            print(names[k], "initialization ms", Double(DispatchTime.now().uptimeNanoseconds - start) / 1e6)
        }

        func render(_ k: Int, _ frame: DisplayListFrame) throws -> MTLTexture {
            if k == 0 { return try metal.renderTexture(frame, videoProvider: provider) }
            return try renderers[k-1].renderTexture(frame, videoProvider: k >= 3 ? buffers : provider)
        }

        var first = Array(repeating: [Double](), count: names.count)
        var warm = first
        for pass in 0...rounds {
            for (i, frame) in frames.enumerated() {
                for turn in names.indices {
                    let k = (pass + i + turn) % names.count
                    let t0 = DispatchTime.now().uptimeNanoseconds
                    try autoreleasepool { _ = try render(k, frame) }
                    let ms = Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6
                    if pass == 0 { first[k].append(ms) } else { warm[k].append(ms) }
                }
            }
            if pass == 0 { print("Both first pass", renderers[3].mediaStatistics) }
        }
        for (k, name) in names.enumerated() {
            report(name + " first pass", first[k])
            report(name + " warm", warm[k])
        }
        print("Metal timed cache", metal.cacheStats())
        for (i, renderer) in renderers.enumerated() {
            print(names[i+1], renderer.statistics, renderer.mediaStatistics, "color tables", renderer.videoColorTableCount)
        }
        let videoCount = frames.count * (rounds + 1)
        let textCount = frames.reduce(0) { $0 + $1.ops.filter { $0.kind == .text && ($0.opacity ?? 1) > 0 }.count }
        guard [2,3].allSatisfy({ renderers[$0].mediaStatistics.mappedFrames == videoCount }),
              [1,3].allSatisfy({ renderers[$0].mediaStatistics.textDraws == textCount * (rounds+1) }) else {
            throw SuperImgError.evaluation("LaunchCard fell back to image or text layers")
        }
        let raw = ["names": names as Any, "first": first, "warm": warm]
        try JSONSerialization.data(withJSONObject: raw).write(to: output.appendingPathComponent("samples.json"))
        for candidate in [1, 2, 4] {
            try comparePixels(frames, output: output, name: names[candidate]) { frame in
                (try render(0, frame), try render(candidate, frame))
            }
        }
    }

    private static func comparePixels(_ frames: [DisplayListFrame], output: URL, name: String,
        pairFor: (DisplayListFrame) throws -> (MTLTexture, MTLTexture)) throws {

        var total = 0, large = 0, pixels = 0, peak = 0
        var worst = -1.0
        var worstIndex = 0
        var pair = ([UInt8](), [UInt8]())
        var width = 0
        for (index, frame) in frames.enumerated() {
            try autoreleasepool {
                let (a, b) = try pairFor(frame)
                guard a.width == b.width, a.height == b.height,
                      a.pixelFormat == .rgba8Unorm, b.pixelFormat == .rgba8Unorm else {
                    throw SuperImgError.invalidFrame("Texture layout mismatch at \(index)")
                }
                let lhs = readRGBA(a)
                let rhs = readRGBA(b)
                var sum = 0
                for offset in stride(from: 0, to: lhs.count, by: 4) {
                    var delta = 0
                    for channel in offset..<(offset + 4) {
                        let error = abs(Int(lhs[channel]) - Int(rhs[channel]))
                        sum += error
                        delta = max(delta, error)
                    }
                    peak = max(peak, delta)
                    if delta > 8 { large += 1 }
                }
                total += sum
                pixels += a.width * a.height
                let mean = Double(sum) / Double(lhs.count)
                if mean > worst {
                    worst = mean
                    worstIndex = index
                    pair = (lhs, rhs)
                    width = a.width
                }
            }
        }
        print(name, "RGBA8 frames", frames.count, "pixels", pixels, "MAE", Double(total) / Double(4 * pixels),
              "peak", peak, "pixel fraction any channel >8", Double(large) / Double(pixels),
              "worst MAE", worst, "frame", worstIndex)
        try writePNG(pair.0, width: width, to: output.appendingPathComponent("worst-\(name)-metal.png"))
        try writePNG(pair.1, width: width, to: output.appendingPathComponent("worst-\(name).png"))
    }

    private static func readRGBA(_ texture: MTLTexture) -> [UInt8] {
        let row = texture.width * 4
        var bytes = [UInt8](repeating: 0, count: row * texture.height)
        texture.getBytes(&bytes, bytesPerRow: row,
                         from: MTLRegionMake2D(0, 0, texture.width, texture.height), mipmapLevel: 0)
        return bytes
    }

    private static func writePNG(_ bytes: [UInt8], width: Int, to url: URL) throws {
        guard let provider = CGDataProvider(data: Data(bytes) as CFData),
              let colorSpace = CGColorSpace(name: CGColorSpace.sRGB),
              let image = CGImage(width: width, height: bytes.count / (width * 4),
                                  bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
                                  space: colorSpace, bitmapInfo: .init(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                                  provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent),
              let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else {
            throw SuperImgError.invalidFrame("Unable to create \(url.path)")
        }
        CGImageDestinationAddImage(dest, image, nil)
        guard CGImageDestinationFinalize(dest) else {
            throw SuperImgError.invalidFrame("Unable to finalize \(url.path)")
        }
    }
}
