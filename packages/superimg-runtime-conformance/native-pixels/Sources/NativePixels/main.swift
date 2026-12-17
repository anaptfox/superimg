import CoreGraphics
import Foundation
import SuperImg

struct Mismatch: Error, CustomStringConvertible {
    let description: String
    init(_ description: String) { self.description = description }
}

// Compare the full readback to a direct lookup on the original bytes. Both
// Apple renderers expose premultiplied RGBA, while the input palette is straight.
func check(_ image: CGImage, indices: Data, stride: Int, palette: Data, name: String) throws {
    guard image.width == 384, image.height == 289, image.bitsPerPixel == 32,
          let bytes = image.dataProvider?.data, let p = CFDataGetBytePtr(bytes) else {
        throw Mismatch("\(name) expected a 384 × 289 RGBA image")
    }
    let colors = Swift.stride(from: 0, to: palette.count, by: 4).map { offset in
        let alpha = Int(palette[offset + 3])
        return (0..<3).map { UInt8((Int(palette[offset + $0]) * alpha + 127) / 255) } + [UInt8(alpha)]
    }
    for y in 0..<288 {
        for x in 0..<384 {
            let color = colors[Int(indices[(y / 16) * stride + x / 16])]
            let i = y * image.bytesPerRow + x * 4
            guard p[i] == color[0], p[i+1] == color[1], p[i+2] == color[2], p[i+3] == color[3] else {
                throw Mismatch("\(name) wrong color at (\(x), \(y))")
            }
        }
    }
    for x in 0..<384 {
        let expected: UInt8 = x < 4 ? 255 : 0
        let i = 288 * image.bytesPerRow + x * 4
        guard p[i] == expected, p[i+1] == expected, p[i+2] == expected, p[i+3] == expected else {
            throw Mismatch("\(name) static background or image boundary changed at x=\(x)")
        }
    }
}

func run(_ frameData: Data, traces: [String: [Data]]) async throws {
    let frame = try DisplayListBinaryDecoder.decode(frameData)
    guard frame.ops.last?.pixelArt == true,
          frame.hitTest(CGPoint(x: 383.5, y: 287.5), entityOnly: true)?.entity == "screen",
          frame.hitTest(CGPoint(x: 0.5, y: 288.5), entityOnly: true) == nil else {
        throw Mismatch("Pixel surface lost nearest sampling or its hit bounds")
    }
    let metal = SuperImgMetalRenderer()
    print(metal == nil ? "CoreGraphics only (Metal unavailable)" : "CoreGraphics and Metal")
    func verify(_ asset: SuperImgImageAsset, _ indices: Data, _ stride: Int, _ palette: Data, _ label: String) throws {
        let assets = ["game-screen": asset]
        try check(SuperImgGraphicsRenderer.render(frame, assets: assets),
                  indices: indices, stride: stride, palette: palette, name: "CG \(label)")
        if let metal {
            try check(metal.renderImage(frame, assets: assets),
                      indices: indices, stride: stride, palette: palette, name: "Metal \(label)")
        }
    }

    var surface = try SuperImgRasterSurface(width: 24, height: 18)
    let palette = Data([0,0,0,0, 255,0,0,128, 0,255,0,255, 0,0,255,255, 255,255,0,255])
    var cells = Data(repeating: 0, count: 26 * 18)
    for y in 0..<18 {
        cells[26*y+24] = 255
        cells[26*y+25] = 255
    }
    cells[0] = 1
    cells[23] = 2
    cells[17*26] = 3
    cells[17*26+23] = 4
    let first = try surface.update(indices: cells, stride: 26, palette: palette)
    // Warm the prefix before changing just the palette, then just one cell.
    for _ in 0..<3 { try verify(first, cells, 26, palette, "warmup") }
    var next = palette
    next[5] = 255
    let recolored = try surface.updatePalette(next)
    try verify(recolored, cells, 26, next, "palette")
    try verify(recolored, cells, 26, next, "repeat")
    cells[26+1] = 4
    let moved = try surface.update(indices: cells, stride: 26, palette: next)
    try verify(moved, cells, 26, next, "changed cell")
    cells[26+1] = 0
    try verify(first, cells, 26, palette, "prior snapshot")
    print("Native pixels passed padded rows, corners, alpha, palette and cell changes, and snapshot reuse")

    let gamePalette = Data([16,32,53,255, 86,223,188,255, 255,241,189,255, 255,118,91,255, 85,112,161,255])
    for game in traces.keys.sorted() {
        guard let samples = traces[game], !samples.isEmpty else { throw Mismatch("Missing \(game) frames") }
        for (index, sample) in samples.enumerated() {
            let asset = try surface.update(indices: sample, palette: gamePalette)
            try verify(asset, sample, 24, gamePalette, "\(game) frame \(index)")
        }
        print("\(game) passed \(samples.count) replay frames")
        #if os(macOS)
        try await exportReplay(game, frame: frame, samples: samples, palette: gamePalette)
        #endif
    }
}

do {
    guard CommandLine.arguments.count == 3 else { throw Mismatch("Expected screen and trace paths") }
    #if os(macOS)
    if CommandLine.arguments[1] == "--studies" {
        try await exportStudies(in: URL(fileURLWithPath: CommandLine.arguments[2], isDirectory: true))
        exit(0)
    }
    #endif
    let frame = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))
    let json = try Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[2]))
    try await run(frame, traces: JSONDecoder().decode([String: [Data]].self, from: json))
} catch {
    FileHandle.standardError.write(Data("Native pixel conformance failed: \(error)\n".utf8))
    exit(1)
}
