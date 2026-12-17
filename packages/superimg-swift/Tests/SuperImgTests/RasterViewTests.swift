#if canImport(SwiftUI)
import SwiftUI
import SuperImg
import Testing

struct RasterViewTests {
    @MainActor @Test func liveIndexedPresentation() async throws {
        for (width, height) in [(300, 220), (240, 135)] {
            var surface = try SuperImgRasterSurface(width: width, height: height)
            var palette = Data()
            for i in 0..<62 { palette.append(contentsOf: [UInt8(i*4), 0, 0, 255]) }
            var plane = Data((0..<(width * height)).map { UInt8($0 % 62) })
            let clock = ContinuousClock()
            var timings = [Double]()
            var prior: CGImage?
            let start = clock.now
            for tick in 0..<40 {
                try await clock.sleep(until: start.advanced(by: .milliseconds(tick * 50)))
                let recolor = tick % 10 == 5
                let repeatFrame = tick % 10 == 6
                if recolor { palette[0] ^= 255 }
                else if !repeatFrame { plane[width + 1] = UInt8(tick) }
                let before = clock.now
                let asset = try recolor ? surface.updatePalette(palette) : surface.update(indices: plane, palette: palette)
                let view = SuperImgRasterView(image: asset.image)
                if let prior {
                    #expect((view == SuperImgRasterView(image: prior)) == repeatFrame)
                }
                prior = asset.image
                if repeatFrame { continue }
                let renderer = ImageRenderer(content: view.equatable().frame(width: CGFloat(width), height: CGFloat(height)))
                let image = try #require(renderer.cgImage)
                let duration = before.duration(to: clock.now).components
                timings.append(Double(duration.seconds)*1000 + Double(duration.attoseconds)/1e15)
                #expect(image.width == width && image.height == height)
                // Normalize the platform's native pixel format to RGBA before comparison.
                let ctx = try #require(CGContext(data: nil, width: width, height: height,
                    bitsPerComponent: 8, bytesPerRow: width * 4,
                    space: CGColorSpace(name: CGColorSpace.sRGB)!,
                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
                ctx.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
                let raw = try #require(ctx.data).assumingMemoryBound(to: UInt8.self)
                for i in plane.indices {
                    if raw[i*4] != palette[Int(plane[i])*4] || raw[i*4+1] != 0 ||
                       raw[i*4+2] != 0 || raw[i*4+3] != 255 {
                        Issue.record("Incorrect RGBA at \(i), frame \(tick), \(width)×\(height)")
                        return
                    }
                }
            }
            #expect(surface.indexRevision == 32)
            #expect(surface.paletteRevision == 5)
            print("SwiftUI \(width)×\(height) 40 ticks at 20 Hz, \(timings.count) draws, p95 ms \(timings.sorted()[34]), elapsed \(start.duration(to: clock.now))")
        }
    }
}

extension RasterViewTests {
    @MainActor @Test func downsampledViewAndCellMappingAgree() throws {
        var surface = try SuperImgRasterSurface(width: 240, height: 135)
        var indices = Data(count: 240 * 135)
        for i in indices.indices { indices[i] = UInt8((i % 240 + i / 240) % 2) }
        let image = try surface.update(indices: indices, palette: Data([255,0,0,255, 0,255,0,255])).image
        let fit = try #require(surface.aspectFit(in: CGSize(width: 86, height: 45)))
        let renderer = ImageRenderer(content: SuperImgRasterView(image: image).frame(width: 86, height: 45))
        let shrunk = try #require(renderer.cgImage)
        let ctx = try #require(CGContext(data: nil, width: 86, height: 45, bitsPerComponent: 8,
            bytesPerRow: 86 * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        ctx.draw(shrunk, in: CGRect(x: 0, y: 0, width: 86, height: 45))
        let raw = try #require(ctx.data).assumingMemoryBound(to: UInt8.self)
        for y in 0..<45 {
            for x in 0..<86 {
                let offset = 4 * (y * 86 + x)
                if let cell = fit.cell(at: CGPoint(x: CGFloat(x)+0.5, y: CGFloat(y)+0.5)) {
                    let channel = Int(indices[cell.y * 240 + cell.x])
                    guard raw[offset + channel] == 255 && raw[offset + 1 - channel] == 0 else {
                        Issue.record("Wrong source cell at \(x),\(y)"); return
                    }
                } else if raw[offset + 3] != 0 {
                    Issue.record("Expected transparent letterbox at \(x),\(y)"); return
                }
            }
        }
    }
}
#endif
