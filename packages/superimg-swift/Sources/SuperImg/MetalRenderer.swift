import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers
#if canImport(Metal) && canImport(CoreImage)
import CoreImage
import Metal
#if canImport(MetalKit)
import MetalKit
#endif
#if canImport(SwiftUI)
import SwiftUI
#endif
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

/// GPU-backed Metal renderer for canonical `DisplayListFrame`s with static-prefix subtree caching
/// designed for 120 Hz ProMotion playback (`p95 < 8.33 ms`) on iOS and macOS.
public final class SuperImgMetalRenderer: @unchecked Sendable {
    public let device: MTLDevice
    private let commandQueue: MTLCommandQueue
    private var _ciContext: CIContext?
    private var _emptyCube: MTLTexture?
    private static let sRGBColorSpace = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()

    private let lock = NSLock()
    private var cachedWidth: Int = 0
    private var cachedHeight: Int = 0
    private var cachedScale: CGFloat = 0
    private var cachedPixelFormat: MTLPixelFormat = .rgba8Unorm
    private var lastOps: [DisplayOp] = []
    // Hold the previous immutable images while comparing their identities. Object
    // identifiers alone can be reused after an image is released.
    private var lastImages: [String: SuperImgImageAsset] = [:]
    private var cachedPrefixCount: Int = 0
    private var cachedPrefixBytes: [UInt8]?
    private var reusableContext: CGContext?
    private var reusableTexture: MTLTexture?

    public struct CacheStats: Sendable, Equatable {
        public let prefixHits: Int
        public let prefixMisses: Int
        public let totalCachedOpsReused: Int
    }
    private var prefixHits = 0
    private var prefixMisses = 0
    private var totalCachedOpsReused = 0
    private var _blitDraws = 0
    private var _quadBlitDraws = 0
    private var _ciDraws = 0

    internal var drawPathStats: (blit: Int, quadBlit: Int, ci: Int) {
        lock.lock()
        defer { lock.unlock() }
        return (_blitDraws, _quadBlitDraws, _ciDraws)
    }

    internal var hasCIContext: Bool {
        lock.lock()
        defer { lock.unlock() }
        return _ciContext != nil
    }

    public init?(device: MTLDevice? = MTLCreateSystemDefaultDevice()) {
        guard let mtlDevice = device,
              let queue = mtlDevice.makeCommandQueue() else {
            return nil
        }
        self.device = mtlDevice
        self.commandQueue = queue
    }

    private func ciContextLocked() -> CIContext {
        if let existing = _ciContext { return existing }
        let created = CIContext(
            mtlDevice: device,
            options: [
                .workingColorSpace: Self.sRGBColorSpace,
                .outputColorSpace: Self.sRGBColorSpace,
                .cacheIntermediates: true,
            ]
        )
        _ciContext = created
        return created
    }

    private func emptyCubeLocked() -> MTLTexture? {
        if let existing = _emptyCube { return existing }
        let created = MetalVideoMapping.cube(device: device, side: 1)
        _emptyCube = created
        return created
    }

    public func cacheStats() -> CacheStats {
        lock.lock()
        defer { lock.unlock() }
        return CacheStats(
            prefixHits: prefixHits,
            prefixMisses: prefixMisses,
            totalCachedOpsReused: totalCachedOpsReused
        )
    }

    public func clearCache() {
        lock.lock()
        defer { lock.unlock() }
        resetPrefix()
    }

    private func resetPrefix() {
        lastOps = []
        lastImages = [:]
        cachedPrefixCount = 0
        cachedPrefixBytes = nil
    }

    /// Render a `DisplayListFrame` into a GPU-resident `MTLTexture` (RGBA8Unorm, top-left origin).
    public func renderTexture(
        _ frame: DisplayListFrame,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        scale: CGFloat = 1
    ) throws -> MTLTexture {
        try renderTexture(
            frame,
            assets: assets,
            videoProvider: videoProvider,
            scale: scale,
            pixelFormat: .rgba8Unorm
        )
    }

    internal func renderTexture(
        _ frame: DisplayListFrame,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        scale: CGFloat = 1,
        pixelFormat: MTLPixelFormat
    ) throws -> MTLTexture {
        try frame.validate()
        let targetFormat: MTLPixelFormat = pixelFormat == .bgra8Unorm ? .bgra8Unorm : .rgba8Unorm
        lock.lock()
        defer { lock.unlock() }

        let (ctx, pixelWidth, pixelHeight) = try renderIntoStagingContextLocked(
            frame,
            assets: assets,
            videoProvider: videoProvider,
            scale: scale,
            pixelFormat: targetFormat
        )
        guard let rawData = ctx.data else {
            throw SuperImgError.invalidFrame("Missing staging bitmap backing store")
        }

        let tex: MTLTexture
        if let existing = reusableTexture,
           existing.width == pixelWidth,
           existing.height == pixelHeight,
           existing.pixelFormat == targetFormat {
            tex = existing
        } else {
            let desc = MTLTextureDescriptor.texture2DDescriptor(
                pixelFormat: targetFormat,
                width: pixelWidth,
                height: pixelHeight,
                mipmapped: false
            )
            desc.usage = [.shaderRead, .shaderWrite, .renderTarget]
            desc.storageMode = .shared
            guard let created = device.makeTexture(descriptor: desc) else {
                throw SuperImgError.invalidFrame("Unable to allocate Metal render target texture")
            }
            reusableTexture = created
            tex = created
        }

        let region = MTLRegionMake2D(0, 0, pixelWidth, pixelHeight)
        tex.replace(region: region, mipmapLevel: 0, withBytes: rawData, bytesPerRow: ctx.bytesPerRow)
        return tex
    }

    /// Render directly to a `CAMetalDrawable` (e.g. `MTKView.currentDrawable`) on the GPU.
    public func draw(
        _ frame: DisplayListFrame,
        into drawable: CAMetalDrawable,
        drawableSize: CGSize,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        scale: CGFloat = 1
    ) throws {
        let preferredFormat: MTLPixelFormat = drawable.texture.pixelFormat == .bgra8Unorm ? .bgra8Unorm : .rgba8Unorm
        let tex = try renderTexture(
            frame,
            assets: assets,
            videoProvider: videoProvider,
            scale: scale,
            pixelFormat: preferredFormat
        )
        guard let cmdBuf = commandQueue.makeCommandBuffer() else {
            throw SuperImgError.invalidFrame("Unable to create Metal command buffer")
        }
        if !drawable.texture.isFramebufferOnly,
           drawable.texture.width == tex.width,
           drawable.texture.height == tex.height,
           drawable.texture.pixelFormat == tex.pixelFormat,
           let blit = cmdBuf.makeBlitCommandEncoder() {
            blit.copy(
                from: tex,
                sourceSlice: 0,
                sourceLevel: 0,
                sourceOrigin: MTLOrigin(x: 0, y: 0, z: 0),
                sourceSize: MTLSize(width: tex.width, height: tex.height, depth: 1),
                to: drawable.texture,
                destinationSlice: 0,
                destinationLevel: 0,
                destinationOrigin: MTLOrigin(x: 0, y: 0, z: 0)
            )
            blit.endEncoding()
            lock.lock()
            _blitDraws += 1
            lock.unlock()
        } else {
            var encodedQuad = false
            lock.lock()
            let cube = emptyCubeLocked()
            lock.unlock()
            if let cube,
               (try? SuperImgGPURenderer.encodeAspectFitBlit(
                   source: tex,
                   into: drawable.texture,
                   commandBuffer: cmdBuf,
                   device: device,
                   emptyCube: cube
               )) == true {
                encodedQuad = true
                lock.lock()
                _quadBlitDraws += 1
                lock.unlock()
            }
            if !encodedQuad,
               drawable.texture.usage.contains(.shaderWrite),
               let ciImage = CIImage(mtlTexture: tex, options: [.colorSpace: Self.sRGBColorSpace]) {
                let oriented = ciImage.transformed(
                    by: CGAffineTransform(translationX: 0, y: CGFloat(tex.height)).scaledBy(x: 1, y: -1)
                )
                guard let fit = DisplayListFrame.aspectFit(
                    CGSize(width: tex.width, height: tex.height), in: drawableSize
                ) else { throw SuperImgError.invalidFrame("Invalid drawable size") }
                let fitted = oriented.transformed(by: fit)
                lock.lock()
                let ctx = ciContextLocked()
                _ciDraws += 1
                lock.unlock()
                ctx.render(
                    fitted,
                    to: drawable.texture,
                    commandBuffer: cmdBuf,
                    bounds: CGRect(origin: .zero, size: drawableSize),
                    colorSpace: Self.sRGBColorSpace
                )
            }
        }
        cmdBuf.present(drawable)
        cmdBuf.commit()
    }

    /// Render a `DisplayListFrame` through the Metal texture pipeline and read back a `CGImage`.
    public func renderImage(
        _ frame: DisplayListFrame,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        scale: CGFloat = 1
    ) throws -> CGImage {
        let tex = try renderTexture(frame, assets: assets, videoProvider: videoProvider, scale: scale)
        let w = tex.width
        let h = tex.height
        let bytesPerRow = w * 4
        var bytes = [UInt8](repeating: 0, count: h * bytesPerRow)
        tex.getBytes(&bytes, bytesPerRow: bytesPerRow, from: MTLRegionMake2D(0, 0, w, h), mipmapLevel: 0)
        guard let provider = CGDataProvider(data: Data(bytes) as CFData),
              let image = CGImage(
                  width: w,
                  height: h,
                  bitsPerComponent: 8,
                  bitsPerPixel: 32,
                  bytesPerRow: bytesPerRow,
                  space: Self.sRGBColorSpace,
                  bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
                  provider: provider,
                  decode: nil,
                  shouldInterpolate: false,
                  intent: .defaultIntent
              ) else {
            throw SuperImgError.invalidFrame("Unable to read back Metal texture to CGImage")
        }
        return image
    }

    public func renderPNG(
        _ frame: DisplayListFrame,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        scale: CGFloat = 1
    ) throws -> Data {
        let image = try renderImage(frame, assets: assets, videoProvider: videoProvider, scale: scale)
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else {
            throw SuperImgError.invalidFrame("Unable to encode Metal PNG")
        }
        CGImageDestinationAddImage(dest, image, nil)
        guard CGImageDestinationFinalize(dest) else {
            throw SuperImgError.invalidFrame("Unable to finalize Metal PNG")
        }
        return data as Data
    }

    // MARK: - Static-Prefix Subtree Caching

    private static func shouldCachePrefix(_ ops: ArraySlice<DisplayOp>, totalCount: Int) -> Bool {
        guard !ops.isEmpty else { return false }
        if ops.count >= 4 || ops.count == totalCount { return true }
        return ops.contains(where: isExpensivePrefixOp)
    }

    private static func isExpensivePrefixOp(_ op: DisplayOp) -> Bool {
        if (op.feather ?? 0) > 0 || op.shadow != nil || op.mask != nil { return true }
        if op.kind == .text || op.kind == .image { return true }
        if case .linearGradient = op.fill { return true }
        if case .radialGradient = op.fill { return true }
        return false
    }

    private func renderIntoStagingContextLocked(
        _ frame: DisplayListFrame,
        assets: [String: SuperImgImageAsset],
        videoProvider: SuperImgVideoFrameProvider?,
        scale: CGFloat,
        pixelFormat: MTLPixelFormat
    ) throws -> (CGContext, Int, Int) {
        let rawWidth = frame.width * Double(scale)
        let rawHeight = frame.height * Double(scale)
        let pixelWidth = Int(ceil(max(0, rawWidth - 1e-9)))
        let pixelHeight = Int(ceil(max(0, rawHeight - 1e-9)))
        guard pixelWidth > 0, pixelHeight > 0 else {
            throw SuperImgError.invalidFrame("Invalid Metal frame dimensions")
        }

        if cachedWidth != pixelWidth || cachedHeight != pixelHeight || cachedScale != scale || cachedPixelFormat != pixelFormat {
            cachedWidth = pixelWidth
            cachedHeight = pixelHeight
            cachedScale = scale
            cachedPixelFormat = pixelFormat
            resetPrefix()
            let bitmapInfo: UInt32 = pixelFormat == .bgra8Unorm
                ? (CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue)
                : CGImageAlphaInfo.premultipliedLast.rawValue
            reusableContext = CGContext(
                data: nil,
                width: pixelWidth,
                height: pixelHeight,
                bitsPerComponent: 8,
                bytesPerRow: pixelWidth * 4,
                space: Self.sRGBColorSpace,
                bitmapInfo: bitmapInfo
            )
        }

        guard let ctx = reusableContext, let ctxData = ctx.data else {
            throw SuperImgError.invalidFrame("Unable to allocate staging bitmap context")
        }
        let totalBytes = pixelHeight * ctx.bytesPerRow

        // Compute longest unchanged prefix compared to the previous rendered frame.
        // A stable asset key can refer to new pixels. Video providers can also
        // change independently of the display list (including poster fallback).
        let minLen = min(lastOps.count, frame.ops.count)
        var commonPrefix = 0
        while commonPrefix < minLen && lastOps[commonPrefix] == frame.ops[commonPrefix] {
            let op = frame.ops[commonPrefix]
            if op.kind == .video { break }
            if op.kind == .image {
                guard let key = op.asset, let previous = lastImages[key], let current = assets[key],
                      previous.image === current.image, previous.pixelArt == current.pixelArt else { break }
            }
            commonPrefix += 1
        }

        ctx.saveGState()
        var completed = false
        defer {
            ctx.restoreGState()
            if !completed { resetPrefix() }
        }
        if commonPrefix > 0 && commonPrefix == cachedPrefixCount, let cached = cachedPrefixBytes, cached.count == totalBytes {
            // Fast path: memcpy cached static prefix pixels directly into staging buffer (~0.05 ms)!
            prefixHits += 1
            totalCachedOpsReused += commonPrefix
            cached.withUnsafeBytes { src in
                _ = memcpy(ctxData, src.baseAddress!, totalBytes)
            }
            if commonPrefix < frame.ops.count {
                let tailFrame = DisplayListFrame(
                    kind: frame.kind,
                    schemaVersion: frame.schemaVersion,
                    width: frame.width,
                    height: frame.height,
                    ops: Array(frame.ops[commonPrefix...]),
                    anchors: [],
                    issues: []
                )
                ctx.scaleBy(x: scale, y: scale)
                try SuperImgGraphicsRenderer.draw(tailFrame, in: ctx, assets: assets, videoProvider: videoProvider, flipY: true)
            }
        } else if Self.shouldCachePrefix(frame.ops.prefix(commonPrefix), totalCount: frame.ops.count) {
            // Warm the static prefix cache on the first repeated prefix detection so subsequent frames hit.
            prefixMisses += 1
            memset(ctxData, 0, totalBytes)
            let prefixFrame = DisplayListFrame(
                kind: frame.kind,
                schemaVersion: frame.schemaVersion,
                width: frame.width,
                height: frame.height,
                ops: Array(frame.ops[0..<commonPrefix]),
                anchors: [],
                issues: []
            )
            do {
                ctx.saveGState()
                defer { ctx.restoreGState() }
                ctx.scaleBy(x: scale, y: scale)
                try SuperImgGraphicsRenderer.draw(prefixFrame, in: ctx, assets: assets, videoProvider: videoProvider, flipY: true)
            }

            var snapshot = [UInt8](repeating: 0, count: totalBytes)
            snapshot.withUnsafeMutableBytes { dst in
                _ = memcpy(dst.baseAddress!, ctxData, totalBytes)
            }
            cachedPrefixBytes = snapshot
            cachedPrefixCount = commonPrefix

            if commonPrefix < frame.ops.count {
                let tailFrame = DisplayListFrame(
                    kind: frame.kind,
                    schemaVersion: frame.schemaVersion,
                    width: frame.width,
                    height: frame.height,
                    ops: Array(frame.ops[commonPrefix...]),
                    anchors: [],
                    issues: []
                )
                ctx.scaleBy(x: scale, y: scale)
                try SuperImgGraphicsRenderer.draw(tailFrame, in: ctx, assets: assets, videoProvider: videoProvider, flipY: true)
            }
        } else {
            prefixMisses += 1
            memset(ctxData, 0, totalBytes)
            cachedPrefixBytes = nil
            cachedPrefixCount = 0
            ctx.scaleBy(x: scale, y: scale)
            try SuperImgGraphicsRenderer.draw(frame, in: ctx, assets: assets, videoProvider: videoProvider, flipY: true)
        }

        lastImages.removeAll(keepingCapacity: true)
        if !assets.isEmpty {
            for op in frame.ops where op.kind == .image {
                if let key = op.asset { lastImages[key] = assets[key] }
            }
        }
        lastOps = frame.ops
        completed = true
        return (ctx, pixelWidth, pixelHeight)
    }
}

#if canImport(MetalKit)
/// `MTKView`-backed 120 Hz ProMotion live canvas for iOS and macOS with interactive `hitTest()` support.
@MainActor
public final class SuperImgMetalCanvas: MTKView, MTKViewDelegate {
    private var renderer: SuperImgMetalRenderer?
    private var compositor: SuperImgGPURenderer?
    /// Opt in to direct drawable rendering. Unsupported frames retain the original renderer.
    public var useGPUCompositor = false {
        didSet {
            self.framebufferOnly = useGPUCompositor
            guard useGPUCompositor, !oldValue, compositor == nil, let dev = self.device else { return }
            if SuperImgGPURenderer.hasCachedPipelines(for: dev) {
                self.compositor = try? SuperImgGPURenderer(device: dev)
                return
            }
            // Keep drawing through the existing renderer during first-use shader compilation.
            Task { [weak self] in
                let prepared = await Task.detached(priority: .userInitiated) {
                    try? SuperImgGPURenderer(device: dev)
                }.value
                guard let self else { return }
                self.compositor = prepared
                if self.currentFrame != nil {
                    #if canImport(UIKit)
                    self.setNeedsDisplay()
                    #elseif canImport(AppKit)
                    self.needsDisplay = true
                    #endif
                }
            }
        }
    }
    private var currentFrame: DisplayListFrame?
    private var currentAssets: [String: SuperImgImageAsset] = [:]
    private var currentVideoProvider: SuperImgVideoFrameProvider?
    public var onEntityTap: ((DisplayHitMatch) -> Void)?
    private weak var boundPlayer: SuperImgTimelinePlayer?

    public override init(frame frameRect: CGRect, device: MTLDevice?) {
        let dev = device ?? MTLCreateSystemDefaultDevice()
        super.init(frame: frameRect, device: dev)
        commonInit(device: dev)
    }

    public required init(coder: NSCoder) {
        super.init(coder: coder)
        let dev = device ?? MTLCreateSystemDefaultDevice()
        self.device = dev
        commonInit(device: dev)
    }

    private func commonInit(device: MTLDevice?) {
        self.delegate = self
        // Both compositors emit sRGB-encoded values into unorm drawables.
        (self.layer as? CAMetalLayer)?.colorspace = CGColorSpace(name: CGColorSpace.sRGB)
        self.framebufferOnly = false
        self.preferredFramesPerSecond = 120
        self.enableSetNeedsDisplay = true
        self.isPaused = true
        self.clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)
    }

    private func ensureFallbackRenderer() -> SuperImgMetalRenderer? {
        if let renderer { return renderer }
        let created = SuperImgMetalRenderer(device: self.device)
        self.renderer = created
        return created
    }

    public func setFrame(
        _ frame: DisplayListFrame,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil
    ) {
        self.currentFrame = frame
        self.currentAssets = assets
        self.currentVideoProvider = videoProvider
        #if canImport(UIKit)
        setNeedsDisplay()
        #elseif canImport(AppKit)
        needsDisplay = true
        #endif
    }

    public func mount(_ player: SuperImgTimelinePlayer) {
        self.boundPlayer = player
    }

    public func hitTestEntity(at point: CGPoint, entityOnly: Bool = true) -> DisplayHitMatch? {
        currentFrame?.hitTest(point, in: bounds.size, entityOnly: entityOnly)
    }

    public func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {}

    public func draw(in view: MTKView) {
        guard let frame = currentFrame,
              let drawable = view.currentDrawable else {
            return
        }
        if useGPUCompositor, let compositor {
            do {
                try compositor.draw(frame, into: drawable, assets: currentAssets, videoProvider: currentVideoProvider)
                return
            } catch {
                // The compositor never submits a partially encoded frame.
            }
        }
        guard let renderer = ensureFallbackRenderer() else { return }
        let scale = max(
            1,
            min(
                drawableSize.width / max(1, CGFloat(frame.width)),
                drawableSize.height / max(1, CGFloat(frame.height))
            )
        )
        try? renderer.draw(
            frame,
            into: drawable,
            drawableSize: drawableSize,
            assets: currentAssets,
            videoProvider: currentVideoProvider,
            scale: min(scale, 3)
        )
    }

    #if canImport(UIKit)
    public override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
        super.touchesEnded(touches, with: event)
        guard let touch = touches.first else { return }
        let pt = touch.location(in: self)
        handleTap(at: pt)
    }
    #elseif canImport(AppKit)
    public override func mouseDown(with event: NSEvent) {
        super.mouseDown(with: event)
        let loc = convert(event.locationInWindow, from: nil)
        let flipped = CGPoint(x: loc.x, y: bounds.height - loc.y)
        handleTap(at: flipped)
    }
    #endif

    private func handleTap(at point: CGPoint) {
        let match = hitTestEntity(at: point, entityOnly: true) ?? hitTestEntity(at: point, entityOnly: false)
        if let match {
            onEntityTap?(match)
        }
        if let player = boundPlayer {
            let local = match?.localPoint ?? point
            Task { @MainActor in
                _ = try? await player.dispatchPointer(
                    SuperImgPointerEvent(
                        kind: .tap,
                        x: Double(local.x),
                        y: Double(local.y),
                        entity: match?.entity
                    )
                )
            }
        }
    }
}

#if canImport(SwiftUI)
#if canImport(UIKit)
public struct SuperImgMetalSurface: UIViewRepresentable {
    public let useGPUCompositor: Bool
    public let frame: DisplayListFrame
    public let assets: [String: SuperImgImageAsset]
    public let videoProvider: SuperImgVideoFrameProvider?
    public let onEntityTap: ((DisplayHitMatch) -> Void)?

    public init(
        frame: DisplayListFrame,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        useGPUCompositor: Bool = false,
        onEntityTap: ((DisplayHitMatch) -> Void)? = nil
    ) {
        self.useGPUCompositor = useGPUCompositor
        self.frame = frame
        self.assets = assets
        self.videoProvider = videoProvider
        self.onEntityTap = onEntityTap
    }

    public func makeUIView(context: Context) -> SuperImgMetalCanvas {
        let view = SuperImgMetalCanvas(frame: .zero, device: MTLCreateSystemDefaultDevice())
        view.useGPUCompositor = useGPUCompositor
        view.onEntityTap = onEntityTap
        view.setFrame(frame, assets: assets, videoProvider: videoProvider)
        return view
    }

    public func updateUIView(_ uiView: SuperImgMetalCanvas, context: Context) {
        uiView.useGPUCompositor = useGPUCompositor
        uiView.onEntityTap = onEntityTap
        uiView.setFrame(frame, assets: assets, videoProvider: videoProvider)
    }
}
#elseif canImport(AppKit)
public struct SuperImgMetalSurface: NSViewRepresentable {
    public let useGPUCompositor: Bool
    public let frame: DisplayListFrame
    public let assets: [String: SuperImgImageAsset]
    public let videoProvider: SuperImgVideoFrameProvider?
    public let onEntityTap: ((DisplayHitMatch) -> Void)?

    public init(
        frame: DisplayListFrame,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        useGPUCompositor: Bool = false,
        onEntityTap: ((DisplayHitMatch) -> Void)? = nil
    ) {
        self.useGPUCompositor = useGPUCompositor
        self.frame = frame
        self.assets = assets
        self.videoProvider = videoProvider
        self.onEntityTap = onEntityTap
    }

    public func makeNSView(context: Context) -> SuperImgMetalCanvas {
        let view = SuperImgMetalCanvas(frame: .zero, device: MTLCreateSystemDefaultDevice())
        view.useGPUCompositor = useGPUCompositor
        view.onEntityTap = onEntityTap
        view.setFrame(frame, assets: assets, videoProvider: videoProvider)
        return view
    }

    public func updateNSView(_ nsView: SuperImgMetalCanvas, context: Context) {
        nsView.useGPUCompositor = useGPUCompositor
        nsView.onEntityTap = onEntityTap
        nsView.setFrame(frame, assets: assets, videoProvider: videoProvider)
    }
}
#endif
#endif
#endif
#endif
