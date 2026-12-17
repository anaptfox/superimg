#if canImport(Metal) && canImport(CoreImage)
import CoreText
import Foundation
import Metal

/// One instance per nonempty CoreText glyph. All vectors match the Metal buffer layout.
struct GPUGlyph {
    let bounds: SIMD4<Float>
    let uv: SIMD4<Float>
    let color: SIMD4<Float>
}

/// Access is serialized by the renderer. A page only grows into unused space. On
/// rollover, command buffers retain the old page until their draws have completed.
final class GPUGlyphAtlas {
    private struct Key: Hashable {
        let font: CTFont
        // Core Graphics adjusts small glyph coverage based on foreground luminance.
        let tint: SIMD4<Float>
        let glyph: CGGlyph
        let scale: CGFloat
        let phaseX, phaseY: CGFloat
    }
    private struct Tile {
        let offset: CGPoint
        let region: MTLRegion
    }
    private struct LayoutKey: Hashable {
        let lines: [DisplayTextLine]
        let family, style, color: String?
        let weight, size, spacing: Double?
        let scale: CGFloat
    }
    private enum AtlasError: Error { case full, unsupported }
    private let device: MTLDevice
    private let side = 2048
    private var page: MTLTexture?
    private var tiles = [Key: Tile]()
    private var layouts = [LayoutKey: [GPUGlyph]]()
    private var x = 0, y = 0, rowHeight = 0
    private(set) var misses = 0

    init(device: MTLDevice) { self.device = device }

    func layout(_ op: DisplayOp, scale: CGFloat) throws -> (MTLTexture, [GPUGlyph])? {
        guard op.kind == .text, let lines = op.lines, scale.isFinite, scale > 0,
              op.mask == nil, op.shadow == nil, (op.feather ?? 0) == 0 else { return nil }
        let key = LayoutKey(lines: lines, family: op.fontFamily, style: op.fontStyle, color: op.color,
                            weight: op.fontWeight, size: op.fontSize, spacing: op.letterSpacing, scale: scale)
        if let page, let glyphs = layouts[key] { return (page, glyphs) }
        for attempt in 0...1 {
            if page == nil {
                let descriptor = MTLTextureDescriptor.texture2DDescriptor(
                    pixelFormat: .r8Unorm, width: side, height: side, mipmapped: false)
                descriptor.storageMode = .shared
                descriptor.usage = .shaderRead
                page = device.makeTexture(descriptor: descriptor)
            }
            guard let page else { return nil }
            do {
                let glyphs = try shape(op, scale, page)
                if layouts.count >= 128 { layouts.removeAll(keepingCapacity: true) }
                layouts[key] = glyphs
                return (page, glyphs)
            } catch AtlasError.full where attempt == 0 {
                self.page = nil
                x = 0
                y = 0
                rowHeight = 0
                layouts.removeAll(keepingCapacity: true)
                tiles.removeAll(keepingCapacity: true)
            } catch is AtlasError {
                return nil
            }
        }
        return nil
    }

    private func shape(_ op: DisplayOp, _ scale: CGFloat, _ page: MTLTexture) throws -> [GPUGlyph] {
        var output: [GPUGlyph] = []
        try SuperImgGraphicsRenderer.forEachTextLine(op) { line, baseline, color in
            guard let c = color.components, c.count == 4 else { throw AtlasError.unsupported }
            let rgba = SIMD4(Float(c[0]), Float(c[1]), Float(c[2]), Float(c[3]))
            for run in CTLineGetGlyphRuns(line) as! [CTRun] {
                let attrs = CTRunGetAttributes(run) as NSDictionary
                let font = attrs[kCTFontAttributeName] as! CTFont
                guard !CTFontGetSymbolicTraits(font).contains(.traitColorGlyphs),
                      CTRunGetTextMatrix(run).isIdentity else { throw AtlasError.unsupported }
                let n = CTRunGetGlyphCount(run)
                guard n > 0 else { continue }
                guard n <= 4096 - output.count else { throw AtlasError.unsupported }
                var glyphs = [CGGlyph](repeating: 0, count: n)
                var positions = [CGPoint](repeating: .zero, count: n)
                CTRunGetGlyphs(run, CFRange(), &glyphs)
                CTRunGetPositions(run, CFRange(), &positions)
                for i in 0..<n {
                    // Keep fractional coverage in the mask, with texels aligned to output pixels.
                    let px = (baseline.x + positions[i].x) * scale
                    let py = (baseline.y - positions[i].y) * scale
                    let key = Key(font: font, tint: rgba, glyph: glyphs[i], scale: scale,
                                  phaseX: px - floor(px), phaseY: py - floor(py))
                    guard let tile = try tile(key, page) else { continue }
                    let r = tile.region
                    let uv = SIMD4(Float(r.origin.x), Float(r.origin.y), Float(r.size.width), Float(r.size.height))
                    let box = SIMD4(Float(floor(px) + tile.offset.x), Float(floor(py) + tile.offset.y), uv.z, uv.w)
                    output.append(GPUGlyph(bounds: box / Float(scale), uv: uv / Float(side), color: rgba))
                }
            }
        }
        return output
    }

    private func tile(_ key: Key, _ page: MTLTexture) throws -> Tile? {
        if let cached = tiles[key] { return cached }
        var glyph = key.glyph
        let ink = CTFontGetBoundingRectsForGlyphs(key.font, .horizontal, &glyph, nil, 1)
        if ink.isEmpty { return nil }
        let transform = CGAffineTransform(a: key.scale, b: 0, c: 0, d: -key.scale,
                                          tx: key.phaseX, ty: key.phaseY)
        let bounds = ink.applying(transform).integral.insetBy(dx: -2, dy: -2)
        guard let w = Int(exactly: bounds.width), let h = Int(exactly: bounds.height),
              (1...side).contains(w), (1...side).contains(h) else { throw AtlasError.unsupported }
        if x + w > side { x = 0; y += rowHeight; rowHeight = 0 }
        guard y + h <= side, tiles.count < 8192 else { throw AtlasError.full }
        guard let context = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                                      space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
              let bytes = context.data else { throw AtlasError.unsupported }
        context.setFillColor(red: CGFloat(key.tint.x), green: CGFloat(key.tint.y),
                             blue: CGFloat(key.tint.z), alpha: 1)
        context.scaleBy(x: key.scale, y: key.scale)
        var position = CGPoint(x: (key.phaseX - bounds.minX) / key.scale,
                               y: (bounds.maxY - key.phaseY) / key.scale)
        CTFontDrawGlyphs(key.font, &glyph, &position, 1, context)
        let region = MTLRegionMake2D(x, y, w, h)
        // Compact the alpha channel in place. The GPU applies the run color and op opacity.
        let p = bytes.assumingMemoryBound(to: UInt8.self)
        for j in 0..<h {
            for i in 0..<w { p[j*w+i] = p[j*context.bytesPerRow+4*i+3] }
        }
        page.replace(region: region, mipmapLevel: 0, withBytes: bytes, bytesPerRow: w)
        x += w
        rowHeight = max(rowHeight, h)
        misses += 1
        let result = Tile(offset: bounds.origin, region: region)
        tiles[key] = result
        return result
    }
}
#endif
