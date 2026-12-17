#if canImport(Metal) && canImport(CoreImage)
import Foundation
import Metal
import QuartzCore

private typealias V = SIMD4<Float>
private func box(_ b: CGRect) -> V { V(Float(b.minX), Float(b.minY), Float(b.width), Float(b.height)) }

private func rgba(_ hex: String) -> V {
    let c = SuperImgFrame.rgba(hex) ?? 0
    return V(Float(c >> 24), Float(c >> 16 & 255), Float(c >> 8 & 255), Float(c & 255)) / 255
}

private struct GPUQuad {
    var bounds: V
    var linear = V(1,0,0,1)
    var translationAndSize: V
    var clip = V.zero
    // Primitive (rect, ellipse, linear texture, stroke, nearest texture, glyph), radius, opacity, clip radius.
    var style = V(0,0,1,-1)
    // Texture UV transform (sx, sy, ox, oy) for images; radial gradient flag in z (>0.5) for shape fills.
    var uv = V(1,1,0,0)
    var axis = V.zero
    var stops = V(repeating: -1)
    var colors = (V.zero, V.zero, V.zero, V.zero)

    private mutating func setStops(_ list: [DisplayGradientStop]) {
        let isOrdered = zip(list, list.dropFirst()).allSatisfy { $0.offset <= $1.offset }
        let ordered = isOrdered ? list : list.sorted { $0.offset < $1.offset }
        for (i, stop) in ordered.enumerated() { stops[i] = Float(stop.offset) }
        colors = (rgba(ordered[0].color), rgba(ordered[1].color),
                  ordered.count > 2 ? rgba(ordered[2].color) : .zero,
                  ordered.count > 3 ? rgba(ordered[3].color) : .zero)
    }

    mutating func paint(_ fill: DisplayPaint) -> Bool {
        switch fill {
        case let .solid(color):
            colors.0 = rgba(color)
        case let .linearGradient(x1,y1,x2,y2,list):
            guard (2...4).contains(list.count) else { return false }
            let x = Float(x2-x1)*bounds.z, y = Float(y2-y1)*bounds.w
            let lengthSquared = x*x+y*y
            guard lengthSquared > 0, lengthSquared.isFinite else { return false }
            axis = V(bounds.x + Float(x1)*bounds.z, bounds.y + Float(y1)*bounds.w,
                     x/lengthSquared, y/lengthSquared)
            uv.z = 0
            setStops(list)
        case let .radialGradient(cx,cy,r,list):
            guard (2...4).contains(list.count) else { return false }
            let radius = Float(r) * max(bounds.z, bounds.w)
            guard radius > 0, radius.isFinite else { return false }
            axis = V(bounds.x + Float(cx)*bounds.z, bounds.y + Float(cy)*bounds.w,
                     1 / radius, 0)
            uv.z = 1
            setStops(list)
        }
        return true
    }
}

private final class GPUShaderCache: @unchecked Sendable {
    private final class Entry {
        weak var device: (any MTLDevice)?
        let library: MTLLibrary
        var pipelines: [MTLPixelFormat: MTLRenderPipelineState] = [:]

        init(device: MTLDevice, library: MTLLibrary) {
            self.device = device
            self.library = library
        }
    }

    private let lock = NSLock()
    private var entries: [ObjectIdentifier: Entry] = [:]

    func library(for device: MTLDevice, source: String) throws -> MTLLibrary {
        let key = ObjectIdentifier(device)
        lock.lock()
        if let existing = entries[key], existing.device === device {
            let lib = existing.library
            lock.unlock()
            return lib
        }
        lock.unlock()

        let compiled = try device.makeLibrary(source: source, options: nil)
        lock.lock()
        defer { lock.unlock() }
        if let existing = entries[key], existing.device === device {
            return existing.library
        }
        entries[key] = Entry(device: device, library: compiled)
        return compiled
    }

    func pipeline(for device: MTLDevice, format: MTLPixelFormat, source: String) throws -> MTLRenderPipelineState {
        let key = ObjectIdentifier(device)
        lock.lock()
        if let existing = entries[key], existing.device === device, let state = existing.pipelines[format] {
            lock.unlock()
            return state
        }
        lock.unlock()

        let lib = try library(for: device, source: source)
        let desc = MTLRenderPipelineDescriptor()
        desc.vertexFunction = lib.makeFunction(name: "quadVertex")
        desc.fragmentFunction = lib.makeFunction(name: "quadFragment")
        let color = desc.colorAttachments[0]!
        color.pixelFormat = format
        color.isBlendingEnabled = true
        color.sourceRGBBlendFactor = .one
        color.sourceAlphaBlendFactor = .one
        color.destinationRGBBlendFactor = .oneMinusSourceAlpha
        color.destinationAlphaBlendFactor = .oneMinusSourceAlpha
        let state = try device.makeRenderPipelineState(descriptor: desc)

        lock.lock()
        defer { lock.unlock() }
        if let existing = entries[key], existing.device === device {
            if let cached = existing.pipelines[format] {
                return cached
            }
            existing.pipelines[format] = state
            return state
        }
        let entry = Entry(device: device, library: lib)
        entry.pipelines[format] = state
        entries[key] = entry
        return state
    }

    func isWarmed(for device: MTLDevice, formats: [MTLPixelFormat]) -> Bool {
        let key = ObjectIdentifier(device)
        lock.lock()
        defer { lock.unlock() }
        guard let existing = entries[key], existing.device === device else { return false }
        return formats.allSatisfy { existing.pipelines[$0] != nil }
    }
}

/// Opt-in Metal compositor with a glyph atlas and cached layers for complex paint.
/// A texture returned by renderTexture is complete and reusable until the next render.
public final class SuperImgGPURenderer: @unchecked Sendable {
    private static let shaderCache = GPUShaderCache()
    public let device: MTLDevice
    private let queue: MTLCommandQueue
    private let library: MTLLibrary
    private let cache: GPUTextureCache
    private let atlas: GPUGlyphAtlas?
    private let videoMapping: MetalVideoMapping?
    private var glyphCount = 0
    private var textDraws = 0
    private var mappedFrames = 0
    public var mediaStatistics: (textDraws: Int, glyphs: Int, glyphMisses: Int, mappedFrames: Int) {
        lock.lock()
        defer { lock.unlock() }
        return (textDraws, glyphCount, atlas?.misses ?? 0, mappedFrames)
    }
    public var videoColorTableCount: Int {
        lock.lock()
        defer { lock.unlock() }
        return videoMapping?.tablesBuilt ?? 0
    }
    private let placeholder: MTLTexture
    private let emptyCube: MTLTexture
    private let lock = NSLock()
    private var pipelines: [MTLPixelFormat: MTLRenderPipelineState] = [:]
    private var target: MTLTexture?
    private var nativeDraws = 0
    private var layerDraws = 0
    private var strokeDraws = 0
    public var statistics: (nativeDraws: Int, strokeDraws: Int, layerDraws: Int, hits: Int, misses: Int, bytes: Int) {
        lock.lock()
        defer { lock.unlock() }
        return (nativeDraws, strokeDraws, layerDraws, cache.hits, cache.misses, cache.bytes)
    }

    public init(device: MTLDevice? = MTLCreateSystemDefaultDevice(),
                useGlyphAtlas: Bool = true, useVideoBuffers: Bool = true) throws {
        guard let device, let queue = device.makeCommandQueue(),
              let emptyCube = MetalVideoMapping.cube(device: device, side: 1),
              let placeholder = device.makeTexture(descriptor: .texture2DDescriptor(
                pixelFormat: .rgba8Unorm, width: 1, height: 1, mipmapped: false))
        else { throw SuperImgError.invalidFrame("Metal unavailable") }
        self.device = device
        self.queue = queue
        self.placeholder = placeholder
        self.emptyCube = emptyCube
        atlas = useGlyphAtlas ? GPUGlyphAtlas(device: device) : nil
        videoMapping = useVideoBuffers ? MetalVideoMapping(device: device) : nil
        cache = GPUTextureCache(device: device)
        library = try Self.shaderCache.library(for: device, source: Self.shaders)
        _ = try pipeline(.rgba8Unorm)
        _ = try pipeline(.bgra8Unorm)
    }

    /// Pre-compile shaders and `.rgba8Unorm`/`.bgra8Unorm` pipelines for `device` in the shared
    /// device cache so subsequent mounts avoid first-frame pipeline compilation stalls.
    public static func prewarm(device: MTLDevice? = MTLCreateSystemDefaultDevice()) throws {
        guard let device else { throw SuperImgError.invalidFrame("Metal unavailable") }
        _ = try shaderCache.pipeline(for: device, format: .rgba8Unorm, source: shaders)
        _ = try shaderCache.pipeline(for: device, format: .bgra8Unorm, source: shaders)
    }

    internal static func hasCachedPipelines(for device: MTLDevice) -> Bool {
        shaderCache.isWarmed(for: device, formats: [.rgba8Unorm, .bgra8Unorm])
    }

    internal var libraryIdentifier: ObjectIdentifier { ObjectIdentifier(library) }

    internal var warmedPixelFormats: Set<MTLPixelFormat> {
        lock.lock()
        defer { lock.unlock() }
        return Set(pipelines.keys)
    }

    /// Encode a single aspect-fitted texture quad into `target` using the shared cached pipeline.
    /// Supports `framebufferOnly = true` drawables without constructing a `CIContext`.
    internal static func encodeAspectFitBlit(
        source: MTLTexture,
        into target: MTLTexture,
        commandBuffer: MTLCommandBuffer,
        device: MTLDevice,
        emptyCube: MTLTexture
    ) throws -> Bool {
        guard target.pixelFormat == .bgra8Unorm || target.pixelFormat == .rgba8Unorm else {
            return false
        }
        let state = try shaderCache.pipeline(for: device, format: target.pixelFormat, source: shaders)
        let pass = MTLRenderPassDescriptor()
        let color = pass.colorAttachments[0]!
        color.texture = target
        color.loadAction = .clear
        color.clearColor = MTLClearColorMake(0, 0, 0, 0)
        color.storeAction = .store
        guard let encoder = commandBuffer.makeRenderCommandEncoder(descriptor: pass) else {
            throw SuperImgError.invalidFrame("Metal encoding failed")
        }
        defer { encoder.endEncoding() }
        let srcW = Double(source.width), srcH = Double(source.height)
        let dstW = Double(target.width), dstH = Double(target.height)
        let scale = min(dstW / max(1, srcW), dstH / max(1, srcH))
        let vpW = srcW * scale, vpH = srcH * scale
        encoder.setRenderPipelineState(state)
        encoder.setViewport(MTLViewport(
            originX: (dstW - vpW) / 2,
            originY: (dstH - vpH) / 2,
            width: vpW,
            height: vpH,
            znear: 0,
            zfar: 1
        ))
        var q = GPUQuad(
            bounds: V(0, 0, Float(srcW), Float(srcH)),
            translationAndSize: V(0, 0, Float(srcW), Float(srcH))
        )
        q.style = V(2, 0, 1, -1)
        encoder.setVertexBytes(&q, length: MemoryLayout<GPUQuad>.stride, index: 0)
        encoder.setFragmentBytes(&q, length: MemoryLayout<GPUQuad>.stride, index: 0)
        encoder.setFragmentTexture(source, index: 0)
        encoder.setFragmentTexture(emptyCube, index: 1)
        var zero = V.zero
        encoder.setVertexBytes(&zero, length: MemoryLayout<V>.stride, index: 1)
        encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
        return true
    }

    private func pipeline(_ format: MTLPixelFormat) throws -> MTLRenderPipelineState {
        if let existing = pipelines[format] { return existing }
        let state = try Self.shaderCache.pipeline(for: device, format: format, source: Self.shaders)
        pipelines[format] = state
        return state
    }

    public func renderTexture(_ frame: DisplayListFrame, assets: [String: SuperImgImageAsset] = [:],
                              videoProvider: SuperImgVideoFrameProvider? = nil, scale: CGFloat = 1) throws -> MTLTexture {
        lock.lock()
        defer { lock.unlock() }
        try frame.validate()
        guard scale > 0, let width = Int(exactly: ceil(frame.width * scale)),
              let height = Int(exactly: ceil(frame.height * scale)),
              (1...16384).contains(width), (1...16384).contains(height)
        else { throw SuperImgError.invalidFrame("Invalid Metal target size") }
        if target?.width != width || target?.height != height {
            let desc = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .rgba8Unorm,
                width: width, height: height, mipmapped: false)
            desc.storageMode = .shared
            desc.usage = [.renderTarget, .shaderRead]
            target = device.makeTexture(descriptor: desc)
        }
        guard let target else { throw SuperImgError.invalidFrame("Metal target allocation failed") }
        let command = try encode(frame, target, assets, videoProvider, scale, fit: false)
        command.commit()
        command.waitUntilCompleted()
        if let error = command.error { throw error }
        return target
    }

    /// Submit directly to an unorm drawable. The command buffer retains textures until completion.
    /// `onComplete`, when supplied, is registered before `commit()` so callers can track GPU completion
    /// without blocking a thread on `waitUntilCompleted()`.
    @discardableResult
    public func draw(_ frame: DisplayListFrame, into drawable: CAMetalDrawable,
                     assets: [String: SuperImgImageAsset] = [:],
                     videoProvider: SuperImgVideoFrameProvider? = nil,
                     onComplete: (@Sendable (MTLCommandBuffer) -> Void)? = nil) throws -> MTLCommandBuffer {
        lock.lock()
        defer { lock.unlock() }
        try frame.validate()
        let texture = drawable.texture
        guard texture.pixelFormat == .bgra8Unorm || texture.pixelFormat == .rgba8Unorm,
              texture.device === device else { throw SuperImgError.invalidFrame("Incompatible drawable") }
        let scale = min(Double(texture.width)/frame.width, Double(texture.height)/frame.height)
        let command = try encode(frame, texture, assets, videoProvider, scale, fit: true)
        if let onComplete {
            command.addCompletedHandler(onComplete)
        }
        command.present(drawable)
        command.commit()
        return command
    }

    // setVertexBytes is limited to 4 KiB. Split long text without changing paint order.
    private func drawInstances<T>(_ instances: [T], _ encoder: MTLRenderCommandEncoder) {
        let size = MemoryLayout<T>.stride
        let batch = 4095 / size
        instances.withUnsafeBufferPointer { buffer in
            for i in stride(from: 0, to: buffer.count, by: batch) {
                let count = min(batch, buffer.count-i)
                encoder.setVertexBytes(buffer.baseAddress!+i, length: count*size, index: 1)
                encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4, instanceCount: count)
            }
        }
    }

    private func encode(_ frame: DisplayListFrame, _ texture: MTLTexture,
                        _ assets: [String: SuperImgImageAsset], _ video: SuperImgVideoFrameProvider?,
                        _ scale: CGFloat, fit: Bool) throws -> MTLCommandBuffer {
        let pass = MTLRenderPassDescriptor()
        let color = pass.colorAttachments[0]!
        color.texture = texture
        color.loadAction = .clear
        color.clearColor = MTLClearColorMake(0,0,0,0)
        color.storeAction = .store
        let state = try pipeline(texture.pixelFormat)
        guard let command = queue.makeCommandBuffer(), let encoder = command.makeRenderCommandEncoder(descriptor: pass)
        else { throw SuperImgError.invalidFrame("Metal encoding failed") }
        defer { encoder.endEncoding() }
        encoder.setRenderPipelineState(state)
        let w = frame.width*scale, h = frame.height*scale
        encoder.setViewport(MTLViewport(originX: fit ? (Double(texture.width)-w)/2 : 0,
                                        originY: fit ? (Double(texture.height)-h)/2 : 0,
                                        width: w, height: h, znear: 0, zfar: 1))
        for op in frame.ops where (op.opacity ?? 1) > 0 {
            guard (op.blendMode ?? .normal) == .normal else {
                throw SuperImgError.invalidFrame("GPU compositor requires normal blending")
            }
            var q = GPUQuad(bounds: box(op.bounds.cgRect), translationAndSize: V(0,0,Float(frame.width),Float(frame.height)))
            q.style.z = Float(op.opacity ?? 1)
            q.style.y = Float(op.radius ?? 0)
            var source = placeholder
            var cube = emptyCube
            var lines: [V]?
            var glyphs: [GPUGlyph]?
            var raster = op.mask != nil || op.shadow != nil || (op.feather ?? 0) > 0 || (op.clips?.count ?? 0) > 1
            var asset: SuperImgImageAsset?
            if op.kind == .image || op.kind == .video {
                var mapped: MetalVideoMapping.Binding?
                if !raster, op.kind == .video, let name = op.asset, let videoMapping,
                   let buffer = video?.pixelBuffer(forAsset: name, atSeconds: op.atSeconds) {
                    mapped = videoMapping.bind(buffer, until: command)
                }
                if mapped == nil, let name = op.asset {
                    if op.kind == .video, let image = video?.frameImage(forAsset: name, atSeconds: op.atSeconds, preferLiveStream: true) {
                        asset = SuperImgImageAsset(image: image)
                    } else { asset = assets[name] }
                }
                if op.kind == .image && asset == nil { throw SuperImgError.missingAsset(op.asset ?? op.id) }
                if !raster, mapped != nil || asset != nil {
                    if let mapped {
                        source = mapped.texture
                        cube = mapped.conversion ?? emptyCube
                        mappedFrames += 1
                    } else if let asset {
                        source = try cache.image(asset.image)
                    }
                    q.style.x = asset?.pixelArt == true || op.pixelArt == true ? 4 : 2
                    let fit = op.fit ?? (op.kind == .video ? "cover" : "fill")
                    if fit != "fill" {
                        let x = q.bounds.z / Float(source.width), y = q.bounds.w / Float(source.height)
                        let s = fit == "cover" ? max(x,y) : min(x,y)
                        guard s > 0 else { continue }
                        q.uv = V(x/s,y/s,(1-x/s)/2,(1-y/s)/2)
                    }
                } else { q.colors.0 = rgba("#0f172a") }
            } else if !raster, op.kind == .text, let (texture, instances) = try atlas?.layout(op, scale: scale) {
                guard !instances.isEmpty else { continue }
                source = texture
                q.style.x = 5
                glyphs = instances
                glyphCount += instances.count
                textDraws += 1
            } else if !raster, op.kind == .path, let stroke = op.stroke,
                      let segments = try GPUStroke.segments(op) {
                guard !segments.isEmpty else { continue }
                lines = segments
                q.style.x = 3
                q.style.y = Float(stroke.width/2)
                q.colors.0 = rgba(stroke.color)
                strokeDraws += 1
            } else if !raster, op.kind == .rect || op.kind == .ellipse, op.stroke == nil, let fill = op.fill {
                q.style.x = op.kind == .ellipse ? 1 : 0
                raster = !q.paint(fill)
            } else { raster = true }

            if raster {
                let (layer, rect, opacity) = try cache.leaf(op, frame: frame, scale: scale, asset: asset)
                source = layer
                q.bounds = box(rect)
                q.style = V(2,0,Float(opacity),-1)
                layerDraws += 1
            } else {
                if let m = op.matrix {
                    q.linear = V(Float(m.a),Float(m.b),Float(m.c),Float(m.d))
                    q.translationAndSize.x = Float(m.e)
                    q.translationAndSize.y = Float(m.f)
                }
                if let clip = op.clips?.first {
                    q.clip = box(clip.rect)
                    q.style.w = Float(clip.radius ?? 0)
                }
                nativeDraws += 1
            }
            encoder.setVertexBytes(&q, length: MemoryLayout<GPUQuad>.stride, index: 0)
            encoder.setFragmentBytes(&q, length: MemoryLayout<GPUQuad>.stride, index: 0)
            encoder.setFragmentTexture(source, index: 0)
            encoder.setFragmentTexture(cube, index: 1)
            if let glyphs {
                drawInstances(glyphs, encoder)
            } else if let lines {
                drawInstances(lines, encoder)
            } else {
                var zero = V.zero
                encoder.setVertexBytes(&zero, length: MemoryLayout<V>.stride, index: 1)
                encoder.drawPrimitives(type: .triangleStrip, vertexStart: 0, vertexCount: 4)
            }
        }
        return command
    }
}
#endif
