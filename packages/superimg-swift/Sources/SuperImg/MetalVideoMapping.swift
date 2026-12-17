#if canImport(Metal)
import CoreGraphics
import CoreVideo
import Foundation
import Metal

/// The CV wrapper and decoder buffer must outlive GPU sampling, even if the
/// provider evicts the frame or a live stream advances before presentation.
private final class VideoLease: @unchecked Sendable {
    let buffer: CVPixelBuffer
    let wrapper: CVMetalTexture
    init(_ buffer: CVPixelBuffer, _ wrapper: CVMetalTexture) {
        self.buffer = buffer
        self.wrapper = wrapper
    }
}

final class MetalVideoMapping {
    struct Binding {
        let texture: MTLTexture
        let conversion: MTLTexture?
    }

    private let device: MTLDevice
    private let destination = CGColorSpace(name: CGColorSpace.sRGB)!
    private var tables: [(space: CGColorSpace, texture: MTLTexture)] = []
    private(set) var tablesBuilt = 0
    private let cache: CVMetalTextureCache?

    init(device: MTLDevice) {
        self.device = device
        var result: CVMetalTextureCache?
        CVMetalTextureCacheCreate(nil, nil, device, nil, &result)
        cache = result
    }

    func bind(_ buffer: CVPixelBuffer, until command: MTLCommandBuffer) -> Binding? {
        guard let cache, CVPixelBufferGetPixelFormatType(buffer) == kCVPixelFormatType_32BGRA,
              CVPixelBufferGetIOSurface(buffer) != nil else { return nil }
        var result: CVMetalTexture?
        guard CVMetalTextureCacheCreateTextureFromImage(nil, cache, buffer, nil, .bgra8Unorm,
            CVPixelBufferGetWidth(buffer), CVPixelBufferGetHeight(buffer), 0, &result) == kCVReturnSuccess,
            let result, let texture = CVMetalTextureGetTexture(result) else { return nil }
        // Some iOS decoders only attach primaries, transfer function and matrix.
        // Reconstruct the profile before falling back to a color-managed image.
        let profile = CVImageBufferGetColorSpace(buffer)?.takeUnretainedValue()
            ?? CVBufferCopyAttachments(buffer, .shouldPropagate).flatMap {
                CVImageBufferCreateColorSpaceFromAttachments($0)?.takeRetainedValue()
            }
        guard let space = profile, space.model == .rgb else { return nil }
        var conversion: MTLTexture?
        if !CFEqual(space, destination) {
            guard let table = colorTable(for: space) else { return nil }
            conversion = table
        }
        let lease = VideoLease(buffer, result)
        command.addCompletedHandler { _ in withExtendedLifetime(lease) {} }
        return Binding(texture: texture, conversion: conversion)
    }

    // Build a small RGB cube once per source profile using the same conversion as
    // the reference renderer. No video pixels are read or uploaded here.
    private func colorTable(for space: CGColorSpace) -> MTLTexture? {
        if let entry = tables.first(where: { CFEqual($0.space, space) }) { return entry.texture }
        let n = 52 // 0, 5, ... 255 are exactly representable in RGBA8.
        let row = n * 4
        let info = CGImageAlphaInfo.premultipliedLast.rawValue
        guard let input = CGContext(data: nil, width: n, height: n*n, bitsPerComponent: 8,
                                    bytesPerRow: row, space: space, bitmapInfo: info),
              let rgb = input.data?.assumingMemoryBound(to: UInt8.self),
              let output = CGContext(data: nil, width: n, height: n*n, bitsPerComponent: 8,
                                     bytesPerRow: row, space: destination, bitmapInfo: info),
              let bytes = output.data else { return nil }
        for i in 0..<(n*n*n) {
            rgb[4*i] = UInt8((i % n) * 5)
            rgb[4*i+1] = UInt8((i / n % n) * 5)
            rgb[4*i+2] = UInt8((i / (n*n)) * 5)
            rgb[4*i+3] = 255
        }
        guard let image = input.makeImage() else { return nil }
        output.draw(image, in: CGRect(x: 0, y: 0, width: n, height: n*n))
        guard let table = Self.cube(device: device, side: n) else { return nil }
        table.replace(region: MTLRegionMake3D(0, 0, 0, n, n, n), mipmapLevel: 0, slice: 0,
                      withBytes: bytes, bytesPerRow: row, bytesPerImage: row*n)
        if tables.count >= 4 { tables.removeFirst() }
        tables.append((space, table))
        tablesBuilt += 1
        return table
    }

    static func cube(device: MTLDevice, side: Int) -> MTLTexture? {
        let desc = MTLTextureDescriptor()
        desc.textureType = .type3D
        desc.pixelFormat = .rgba8Unorm
        desc.width = side
        desc.height = side
        desc.depth = side
        desc.storageMode = .shared
        desc.usage = .shaderRead
        return device.makeTexture(descriptor: desc)
    }
}
#endif
