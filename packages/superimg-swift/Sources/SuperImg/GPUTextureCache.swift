#if canImport(Metal)
import CoreGraphics
import Foundation
import Metal

/// Renderer-owned. All access is serialized by the renderer. Entries are immutable
/// after upload so command buffers can keep using evicted textures in flight.
final class GPUTextureCache {
    private enum Key: Hashable {
        case image(ObjectIdentifier)
        case leaf(DisplayOp, Double, Double, CGFloat, ObjectIdentifier?, Bool)
    }

    private final class Entry {
        let texture: MTLTexture
        let rect: CGRect
        // Prevent address reuse while ObjectIdentifier is a key.
        let source: CGImage?
        let cost: Int
        var lastUse: Int

        init(texture: MTLTexture, rect: CGRect, source: CGImage?, lastUse: Int) {
            self.texture = texture
            self.rect = rect
            self.source = source
            self.lastUse = lastUse
            self.cost = texture.allocatedSize + (source.map { $0.bytesPerRow * $0.height } ?? 0)
        }
    }

    private let device: MTLDevice
    private let byteLimit: Int
    private var entries: [Key: Entry] = [:]
    private(set) var hits = 0
    private(set) var misses = 0
    private(set) var bytes = 0

    init(device: MTLDevice, byteLimit: Int = 64 * 1024 * 1024) {
        self.device = device
        self.byteLimit = byteLimit
    }

    private func lookup(_ key: Key) -> Entry? {
        guard let entry = entries[key] else {
            misses += 1
            return nil
        }
        hits += 1
        entry.lastUse = hits + misses
        return entry
    }

    private func upload(_ key: Key, rect: CGRect, source: CGImage?, width: Int, height: Int,
                        draw: (CGContext) throws -> Void) throws -> MTLTexture {
        guard width > 0, height > 0, width <= 16384, height <= 16384,
              let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                      bytesPerRow: width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
              let data = context.data else {
            throw SuperImgError.invalidFrame("Unable to allocate GPU layer bitmap")
        }
        try draw(context)
        let descriptor = MTLTextureDescriptor.texture2DDescriptor(
            pixelFormat: .rgba8Unorm, width: width, height: height, mipmapped: false)
        descriptor.storageMode = .shared
        descriptor.usage = .shaderRead
        guard let texture = device.makeTexture(descriptor: descriptor) else {
            throw SuperImgError.invalidFrame("Unable to allocate GPU layer texture")
        }
        texture.replace(region: MTLRegionMake2D(0, 0, width, height), mipmapLevel: 0,
                        withBytes: data, bytesPerRow: context.bytesPerRow)

        let entry = Entry(texture: texture, rect: rect, source: source, lastUse: hits + misses)
        if entry.cost <= byteLimit {
            while entries.count >= 256 || bytes + entry.cost > byteLimit {
                guard let oldest = entries.min(by: { $0.value.lastUse < $1.value.lastUse }) else { break }
                bytes -= oldest.value.cost
                entries.removeValue(forKey: oldest.key)
            }
            entries[key] = entry
            bytes += entry.cost
        }
        return texture
    }

    func image(_ image: CGImage) throws -> MTLTexture {
        let key = Key.image(ObjectIdentifier(image))
        if let existing = lookup(key) { return existing.texture }
        let rect = CGRect(x: 0, y: 0, width: image.width, height: image.height)
        return try upload(key, rect: rect, source: image, width: image.width, height: image.height) {
            $0.draw(image, in: rect)
        }
    }

    /// Returns premultiplied pixels, world-space placement and remaining GPU opacity.
    /// Overlapping paints must retain per-draw opacity in Core Graphics.
    func leaf(_ op: DisplayOp, frame: DisplayListFrame, scale: CGFloat,
              asset: SuperImgImageAsset? = nil) throws -> (MTLTexture, CGRect, CGFloat) {
        let vector = op.kind == .rect || op.kind == .ellipse || op.kind == .path
        let separateAlpha = vector && op.shadow == nil && (op.fill == nil || op.stroke == nil)
        let alpha = separateAlpha ? CGFloat(op.opacity ?? 1) : 1
        let paint = separateAlpha
            ? DisplayOp(id: op.id, kind: op.kind, bounds: op.bounds, matrix: op.matrix,
                        blendMode: op.blendMode, clips: op.clips, feather: op.feather, mask: op.mask,
                        fill: op.fill, stroke: op.stroke, radius: op.radius, borderBox: op.borderBox,
                        d: op.d, fillRule: op.fillRule, trimStart: op.trimStart,
                        trimEnd: op.trimEnd, trimOffset: op.trimOffset)
            : op
        let key = Key.leaf(paint, frame.width, frame.height, scale, asset.map { ObjectIdentifier($0.image) },
                           asset?.pixelArt ?? false)
        if let existing = lookup(key) { return (existing.texture, existing.rect, alpha) }

        let crop = try Self.crop(paint, frame: frame, scale: scale)
        let rect = crop.applying(CGAffineTransform(scaleX: 1 / scale, y: 1 / scale))
        let texture = try upload(key, rect: rect, source: asset?.image,
                                 width: Int(crop.width), height: Int(crop.height)) { context in
            context.scaleBy(x: scale, y: scale)
            context.translateBy(x: -rect.minX, y: rect.maxY - frame.height)
            let layer = DisplayListFrame(width: frame.width, height: frame.height, ops: [paint])
            var assets: [String: SuperImgImageAsset] = [:]
            if let asset, let name = paint.asset { assets[name] = asset }
            try SuperImgGraphicsRenderer.draw(layer, in: context, assets: assets)
        }
        return (texture, rect, alpha)
    }

    private static func crop(_ op: DisplayOp, frame: DisplayListFrame, scale: CGFloat) throws -> CGRect {
        var bounds = op.bounds.cgRect
        if op.kind == .path, let d = op.d {
            let path = try SVGPathParser.parse(d)
            if !path.isEmpty { bounds = path.boundingBoxOfPath }
        }
        if op.kind == .text {
            // Glyphs can overhang the layout box, and run positions are absolute.
            for line in op.lines ?? [] {
                func include(_ x: Double, _ width: Double, _ size: Double) {
                    bounds = bounds.union(CGRect(x: x - size, y: line.baselineY - 1.5 * size,
                                                 width: width + 2 * size, height: 2.5 * size))
                }
                include(line.x, line.width, op.fontSize ?? 16)
                for run in line.runs ?? [] { include(run.x, run.width, run.fontSize ?? op.fontSize ?? 16) }
            }
        }
        let stroke = (op.stroke?.width ?? 0) * (op.kind == .path ? 5 : 1)
        let pad = stroke + ceil(3 * (op.feather ?? 0))
        bounds = bounds.insetBy(dx: -pad, dy: -pad)
        if let matrix = op.matrix { bounds = bounds.applying(matrix.affine) }
        var pixels = bounds.applying(CGAffineTransform(scaleX: scale, y: scale))
        // CG shadows use device units independently of the current transform.
        if let shadow = op.shadow, shadow.inset != true {
            let blur = ceil(shadow.blur * 3)
            pixels = pixels.union(pixels.offsetBy(dx: shadow.offsetX, dy: shadow.offsetY)
                .insetBy(dx: -blur, dy: -blur))
        }
        let canvas = CGRect(x: 0, y: 0, width: ceil(frame.width * scale), height: ceil(frame.height * scale))
        let crop = pixels.insetBy(dx: -2, dy: -2).integral.intersection(canvas)
        if crop.isEmpty { return CGRect(x: 0, y: 0, width: 1, height: 1) }
        guard crop.width <= 16384, crop.height <= 16384 else {
            throw SuperImgError.invalidFrame("GPU layer exceeds texture dimensions")
        }
        return crop
    }
}
#endif
