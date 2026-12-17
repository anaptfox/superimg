import CoreGraphics
import Foundation

/// A live, row-major indexed image for an existing DisplayList image asset.
/// A successful update owns a snapshot. Previously returned assets stay valid.
public struct SuperImgRasterSurface: Sendable {
    public let width: Int
    public let height: Int
    public private(set) var indexRevision: UInt64 = 0
    public private(set) var paletteRevision: UInt64 = 0
    public private(set) var asset: SuperImgImageAsset?

    private var indices = Data()
    private var palette = Data()

    public init(width: Int, height: Int) throws {
        guard width > 0, height > 0, width <= Int.max / 4 / height else {
            throw SuperImgError.invalidFrame("Invalid raster dimensions")
        }
        self.width = width
        self.height = height
    }

    /// Supply one byte per cell and 1...256 straight-alpha sRGB RGBA8 entries.
    /// Stride is the byte distance between row starts. Final padding is optional.
    /// Repeated content reuses the same immutable CGImage. Padding is ignored.
    @discardableResult
    public mutating func update(indices input: Data, stride: Int? = nil, palette colors: Data) throws -> SuperImgImageAsset {
        let pitch = stride ?? width
        guard pitch >= width, input.count >= width, height - 1 <= (input.count - width) / pitch else {
            throw SuperImgError.invalidFrame("Invalid raster stride or truncated index plane")
        }
        guard (4...1024).contains(colors.count), colors.count.isMultiple(of: 4) else {
            throw SuperImgError.invalidFrame("Raster palette needs 1...256 RGBA8 entries")
        }
        let plane: Data
        if pitch == width {
            plane = input.prefix(width * height)
        } else {
            var tight = Data(capacity: width * height)
            for y in 0..<height {
                let start = input.startIndex + y * pitch
                tight.append(input[start..<(start + width)])
            }
            plane = tight
        }
        let newIndices = plane != indices
        let newPalette = colors != palette
        if let asset, !newIndices && !newPalette { return asset }

        // Build first so that a bad palette or index leaves the last good frame intact.
        let image = try makeImage(plane, colors)
        if newIndices {
            indices = plane.withUnsafeBytes { Data($0) }
            indexRevision &+= 1
        }
        if newPalette {
            palette = colors.withUnsafeBytes { Data($0) }
            paletteRevision &+= 1
        }
        let next = SuperImgImageAsset(image: image, pixelArt: true)
        asset = next
        return next
    }

    /// Recolor the last accepted index plane without resubmitting its bytes.
    @discardableResult
    public mutating func updatePalette(_ colors: Data) throws -> SuperImgImageAsset {
        guard asset != nil else { throw SuperImgError.invalidFrame("Raster needs indices before a palette update") }
        return try update(indices: indices, palette: colors)
    }

    private func makeImage(_ plane: Data, _ colors: Data) throws -> CGImage {
        var lookup = [UInt32]()
        lookup.reserveCapacity(colors.count / 4)
        for offset in stride(from: colors.startIndex, to: colors.endIndex, by: 4) {
            let alpha = UInt32(colors[offset + 3])
            func premultiply(_ channel: Int) -> UInt32 {
                (UInt32(colors[offset + channel]) * alpha + 127) / 255
            }
            let rgb = premultiply(0) | (premultiply(1) << 8) | (premultiply(2) << 16)
            lookup.append((rgb | (alpha << 24)).littleEndian)
        }
        var pixels = Data(count: plane.count * 4)
        try pixels.withUnsafeMutableBytes { (raw: UnsafeMutableRawBufferPointer) in
            try plane.withUnsafeBytes { (source: UnsafeRawBufferPointer) in
                for i in 0..<source.count {
                    let entry = Int(source[i])
                    guard entry < lookup.count else {
                        throw SuperImgError.invalidFrame("Raster index \(entry) at (\(i % width), \(i / width)) exceeds palette")
                    }
                    raw.storeBytes(of: lookup[entry], toByteOffset: i * 4, as: UInt32.self)
                }
            }
        }
        guard let provider = CGDataProvider(data: pixels as CFData),
              let space = CGColorSpace(name: CGColorSpace.sRGB),
              let image = CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32,
                                  bytesPerRow: width * 4, space: space,
                                  bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                                  provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent) else {
            throw SuperImgError.invalidFrame("Could not create raster image")
        }
        return image
    }

    /// Center on whole drawable pixels. A viewport smaller than 1× cannot fit.
    public func integerFit(width viewportWidth: Int, height viewportHeight: Int) -> SuperImgRasterPlacement? {
        let scale = min(viewportWidth / width, viewportHeight / height)
        guard scale > 0 else { return nil }
        let w = width * scale, h = height * scale
        return SuperImgRasterPlacement(
            bounds: DisplayRect(x: Double((viewportWidth - w) / 2), y: Double((viewportHeight - h) / 2),
                                width: Double(w), height: Double(h)), scale: scale)
    }
}

/// Geometry in physical drawable pixels, with a top-left origin.
public struct SuperImgRasterPlacement: Sendable, Equatable {
    public let bounds: DisplayRect
    public let scale: Int

    /// Returns a zero-based cell, excluding letterbox pixels and the right and bottom edges.
    public func cell(at point: CGPoint) -> (x: Int, y: Int)? {
        let x = point.x - bounds.x, y = point.y - bounds.y
        guard x >= 0, y >= 0, x < bounds.width, y < bounds.height else { return nil }
        return (Int(x) / scale, Int(y) / scale)
    }
}

extension SuperImgRasterSurface {
    /// Center the entire raster in a top-left viewport, allowing fractional scales below 1.
    /// Use the same units (e.g. local SwiftUI points) for the viewport and hit points.
    public func aspectFit(in viewport: CGSize) -> SuperImgRasterFit? {
        SuperImgRasterFit(width: width, height: height, in: viewport)
    }
}

/// Continuous placement for drawing and inverse mapping. Unlike integerFit, no pixels are snapped.
public struct SuperImgRasterFit: Equatable, Sendable {
    public let bounds: CGRect
    public let scale: CGFloat
    private let columns: Int
    private let rows: Int

    public init?(width: Int, height: Int, in viewport: CGSize) {
        guard width > 0, height > 0, viewport.width.isFinite, viewport.height.isFinite,
              viewport.width > 0, viewport.height > 0 else { return nil }
        let sx = viewport.width / CGFloat(width), sy = viewport.height / CGFloat(height)
        scale = min(sx, sy)
        guard scale > 0 else { return nil }
        columns = width
        rows = height
        let w = sx <= sy ? viewport.width : min(viewport.width, CGFloat(width) * scale)
        let h = sy <= sx ? viewport.height : min(viewport.height, CGFloat(height) * scale)
        bounds = CGRect(x: (viewport.width - w) / 2, y: (viewport.height - h) / 2, width: w, height: h)
    }

    /// Half-open bounds. A point outside the displayed image never selects an edge cell.
    public func cell(at point: CGPoint) -> (x: Int, y: Int)? {
        guard point.x >= bounds.minX, point.x < bounds.maxX,
              point.y >= bounds.minY, point.y < bounds.maxY else { return nil }
        func index(_ value: CGFloat, _ origin: CGFloat, _ count: Int) -> Int {
            let coordinate = (value - origin) / scale
            let i = coordinate >= CGFloat(count) ? count - 1 : Int(coordinate)
            // Subtracting an inset can move an exact cell edge one ulp either way.
            if i > 0 && value < origin + CGFloat(i) * scale { return i - 1 }
            if i + 1 < count && value >= origin + CGFloat(i + 1) * scale { return i + 1 }
            return i
        }
        return (index(point.x, bounds.minX, columns), index(point.y, bounds.minY, rows))
    }
}
