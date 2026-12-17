import CoreGraphics
import Foundation
import Testing
import SuperImg

private func bytes(_ image: CGImage) throws -> Data {
    let provider = try #require(image.dataProvider)
    return try #require(provider.data) as Data
}

private func scene(prefix: Int, width: Int, height: Int) -> DisplayListFrame {
    let bounds = DisplayRect(x: 0, y: 0, width: Double(width), height: Double(height))
    var ops = (0..<prefix).map { index in
        DisplayOp(id: "bg-\(index)", kind: .rect, bounds: bounds, fill: .solid(color: "#000000"))
    }
    ops.append(DisplayOp(id: "screen", kind: .image, bounds: bounds, asset: "live", fit: "fill", pixelArt: true))
    return DisplayListFrame(width: bounds.width, height: bounds.height, ops: ops)
}

struct RasterSurfaceTests {
    @Test func changedAssetUnderStableNameInvalidatesOnlyImageAndFollowingOps() throws {
        guard let metal = SuperImgMetalRenderer() else { return }
        let frame = scene(prefix: 4, width: 1, height: 1)
        func asset(_ color: String) throws -> SuperImgImageAsset {
            let op = DisplayOp(id: "color", kind: .rect, bounds: .init(x: 0, y: 0, width: 1, height: 1),
                               fill: .solid(color: color))
            let image = try SuperImgGraphicsRenderer.render(.init(width: 1, height: 1, ops: [op]))
            return SuperImgImageAsset(image: image)
        }

        let red = try asset("#ff0000"), blue = try asset("#0000ff")
        for current in [red, red, red, blue, red, blue] {
            let image = try metal.renderImage(frame, assets: ["live": current])
            #expect(try bytes(image) == bytes(current.image))
        }
        // One full-prefix hit, then two hits on the four static operations.
        let stats = metal.cacheStats()
        #expect(stats.prefixHits == 3)
        #expect(stats.totalCachedOpsReused == 13)
        #expect(throws: SuperImgError.self) { try metal.renderImage(frame) }
        let recovered = try metal.renderImage(frame, assets: ["live": blue])
        #expect(try bytes(recovered) == bytes(blue.image))
    }
}

extension RasterSurfaceTests {
    @Test func paddedRowsPremultiplyAlphaAndIntegerMagnification() throws {
        var surface = try SuperImgRasterSurface(width: 3, height: 2)
        // Nonzero Data slice origins, invalid palette indices in padding, and no final padding.
        var plane = Data([255, 0, 1, 2, 255, 255, 2, 3, 0]).dropFirst()
        var palette = Data([1, 12, 34, 56, 255, 255, 99, 12, 0,
                            255, 0, 0, 128, 0, 255, 0, 255]).dropFirst()
        let asset = try surface.update(indices: plane, stride: 5, palette: palette)
        #expect(asset.pixelArt)
        plane[plane.startIndex] = 3
        palette[palette.startIndex] = 33
        let expected: [[UInt8]] = [
            [12, 34, 56, 255], [0, 0, 0, 0], [128, 0, 0, 128],
            [128, 0, 0, 128], [0, 255, 0, 255], [12, 34, 56, 255]
        ]
        let target = scene(prefix: 0, width: 9, height: 6)
        var enlarged = Data()
        for y in 0..<6 {
            for x in 0..<9 { enlarged.append(contentsOf: expected[(y / 3) * 3 + x / 3]) }
        }
        let image = try SuperImgGraphicsRenderer.render(target, assets: ["live": asset])
        #expect(try bytes(image) == enlarged)
        if let metal = SuperImgMetalRenderer() {
            let result = try metal.renderImage(target, assets: ["live": asset])
            #expect(try bytes(result) == enlarged)
        }
        let changed = try surface.updatePalette(palette)
        #expect(try bytes(changed.image).first == 33)
        #expect(try bytes(asset.image) == Data(expected.flatMap { $0 }))
    }

    @Test func independentRevisionsPreserveUnchangedImagesAndInvalidatePaletteInMetal() throws {
        var surface = try SuperImgRasterSurface(width: 2, height: 1)
        let palette = Data([0, 0, 0, 255, 255, 0, 0, 255])
        let first = try surface.update(indices: Data([0, 1]), palette: palette)
        let repeated = try surface.update(indices: Data([0, 1, 255]), stride: 3, palette: palette)
        #expect(first.image === repeated.image)
        #expect(surface.indexRevision == 1)
        #expect(surface.paletteRevision == 1)
        let second = try surface.update(indices: Data([1, 0]), palette: palette)
        #expect(first.image !== second.image)
        #expect(surface.indexRevision == 2)
        #expect(surface.paletteRevision == 1)
        let third = try surface.updatePalette(Data([0, 0, 0, 255, 0, 255, 0, 255]))
        #expect(surface.indexRevision == 2)
        #expect(surface.paletteRevision == 2)
        #expect(second.image !== third.image)
        #expect(try bytes(third.image) == Data([0, 255, 0, 255, 0, 0, 0, 255]))
        guard let metal = SuperImgMetalRenderer() else { return }
        let frame = scene(prefix: 3, width: 2, height: 1)
        for asset in [first, repeated, second, second, third] {
            let image = try metal.renderImage(frame, assets: ["live": asset])
            #expect(try bytes(image) == bytes(asset.image))
        }
    }

    @Test func invalidUpdatesLeavePublishedContentIntact() throws {
        for n in [0, -1, Int.max] {
            #expect(throws: SuperImgError.self) { try SuperImgRasterSurface(width: n, height: 2) }
            #expect(throws: SuperImgError.self) { try SuperImgRasterSurface(width: 2, height: n) }
        }
        var surface = try SuperImgRasterSurface(width: 2, height: 2)
        let palette = Data(repeating: 255, count: 1024)
        let plane = Data([0, 1, 2, 255])
        #expect(throws: SuperImgError.self) { try surface.updatePalette(palette) }
        let original = try surface.update(indices: plane, palette: palette)
        for stride in [Int.min, 0, 1, 3, Int.max] {
            #expect(throws: SuperImgError.self) {
                try surface.update(indices: plane, stride: stride, palette: palette)
            }
        }
        for size in [0, 3, 4, 1023, 1025, 1028] {
            #expect(throws: SuperImgError.self) { try surface.updatePalette(Data(count: size)) }
        }
        #expect(throws: SuperImgError.self) {
            try surface.update(indices: plane.dropLast(), palette: palette)
        }
        #expect(surface.indexRevision == 1)
        #expect(surface.paletteRevision == 1)
        #expect(surface.asset?.image === original.image)
    }

    @Test func integerFitAndInverseUseHalfOpenDrawableBounds() throws {
        let s = try SuperImgRasterSurface(width: 3, height: 2)
        #expect(s.integerFit(width: 2, height: 9) == nil)
        #expect(s.integerFit(width: 20, height: 1) == nil)
        let p = try #require(s.integerFit(width: 12, height: 9))
        #expect(p.scale == 4)
        #expect(p.bounds == DisplayRect(x: 0, y: 0, width: 12, height: 8))
        let fit = try #require(s.integerFit(width: 14, height: 11))
        #expect(fit.bounds == DisplayRect(x: 1, y: 1, width: 12, height: 8))
        #expect(fit.cell(at: .init(x: 1, y: 1))?.x == 0)
        #expect(fit.cell(at: .init(x: 5, y: 5))?.x == 1)
        #expect(fit.cell(at: .init(x: 12.99, y: 8.99))?.y == 1)
        for pt in [CGPoint.zero, CGPoint(x: 13, y: 1), CGPoint(x: 1, y: 9), CGPoint(x: CGFloat.nan, y: 4)] {
            #expect(fit.cell(at: pt) == nil)
        }
    }
}

extension RasterSurfaceTests {
    @Test func fractionalFitSharesTheViewportWithInput() throws {
        let surface = try SuperImgRasterSurface(width: 300, height: 220)
        let fit = try #require(surface.aspectFit(in: CGSize(width: 220, height: 110)))
        #expect(fit.scale == 0.5)
        #expect(fit.bounds == CGRect(x: 35, y: 0, width: 150, height: 110))
        #expect(fit.cell(at: CGPoint(x: 35, y: 0))?.x == 0)
        #expect(fit.cell(at: CGPoint(x: 35.5, y: 0.5))?.y == 1)
        #expect(fit.cell(at: CGPoint(x: fit.bounds.maxX.nextDown, y: 109.9))?.x == 299)
        for pt in [CGPoint.zero, CGPoint(x: 185, y: 0), CGPoint(x: 50, y: 110),
                   CGPoint(x: CGFloat.nan, y: 1), CGPoint(x: 40, y: CGFloat.infinity)] {
            #expect(fit.cell(at: pt) == nil)
        }
        for n in [CGFloat.zero, -1, .infinity, .nan] {
            #expect(surface.aspectFit(in: CGSize(width: n, height: 100)) == nil)
            #expect(surface.aspectFit(in: CGSize(width: 100, height: n)) == nil)
        }
        let wide = try SuperImgRasterSurface(width: 240, height: 135)
        for w: CGFloat in [109.25, 377.5] {
            let p = try #require(wide.aspectFit(in: CGSize(width: w, height: 500)))
            #expect(p.bounds.width == w)
            #expect(p.cell(at: CGPoint(x: 0, y: p.bounds.minY.nextDown)) == nil)
            let edge = p.bounds.minY + 13 * p.scale
            #expect(p.cell(at: CGPoint(x: 0, y: edge))?.y == 13)
            #expect(p.cell(at: CGPoint(x: 0, y: edge.nextDown))?.y == 12)
            for y in 0..<135 {
                for x in 0..<240 {
                    let hit = p.cell(at: CGPoint(x: (CGFloat(x) + 0.5) * p.scale,
                                                y: p.bounds.minY + (CGFloat(y) + 0.5) * p.scale))
                    if hit?.x != x || hit?.y != y { Issue.record("Wrong cell at \(x),\(y)"); return }
                }
            }
        }
    }
}
