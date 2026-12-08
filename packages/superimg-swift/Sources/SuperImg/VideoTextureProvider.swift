import AVFoundation
import CoreGraphics
import CoreImage
import CoreMedia
import CoreVideo
import Foundation
#if canImport(Metal)
import Metal
#endif

/// Live hardware-accelerated video stream backed by `AVPlayer` + `AVPlayerItemVideoOutput`
/// and zero-copy `CVMetalTextureCache` (`CVPixelBuffer` -> `MTLTexture`).
public final class SuperImgMetalVideoStream: @unchecked Sendable {
    public let url: URL
    public let player: AVPlayer
    private let item: AVPlayerItem
    private let output: AVPlayerItemVideoOutput
    private let lock = NSLock()
    private var lastPixelBuffer: CVPixelBuffer?
    private var endObserver: NSObjectProtocol?
    #if canImport(Metal)
    private var metalTextureCache: CVMetalTextureCache?
    #endif
    private let ciContext = CIContext(options: [.cacheIntermediates: false])

    public var isLooping: Bool = true
    public var isMuted: Bool {
        get { player.isMuted }
        set { player.isMuted = newValue }
    }

    public init(url: URL, muted: Bool = true, looping: Bool = true) {
        self.url = url
        self.isLooping = looping
        let asset = AVURLAsset(url: url)
        self.item = AVPlayerItem(asset: asset)
        let attrs: [String: any Sendable] = [
            kCVPixelBufferPixelFormatTypeKey as String: Int(kCVPixelFormatType_32BGRA),
            kCVPixelBufferMetalCompatibilityKey as String: true,
            kCVPixelBufferCGImageCompatibilityKey as String: true,
        ]
        self.output = AVPlayerItemVideoOutput(pixelBufferAttributes: attrs)
        self.item.add(output)
        self.player = AVPlayer(playerItem: item)
        self.player.isMuted = muted
        self.player.actionAtItemEnd = .none

        self.endObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: item,
            queue: nil
        ) { [weak self] _ in
            guard let self, self.isLooping else { return }
            self.player.seek(to: .zero, toleranceBefore: .zero, toleranceAfter: .zero)
            self.player.play()
        }
    }

    deinit {
        if let endObserver {
            NotificationCenter.default.removeObserver(endObserver)
        }
        player.pause()
    }

    public func play() {
        player.play()
    }

    public func pause() {
        player.pause()
    }

    public func seek(to seconds: Double) async {
        let clamped = max(0, seconds)
        let target = CMTime(seconds: clamped, preferredTimescale: 600)
        await player.seek(to: target, toleranceBefore: .zero, toleranceAfter: .zero)
    }

    /// Pull the latest `CVPixelBuffer` from `AVPlayerItemVideoOutput` (non-blocking, caches last valid frame).
    public func copyCurrentPixelBuffer(at hostTime: CFTimeInterval = CACurrentMediaTime()) -> CVPixelBuffer? {
        let itemTime = output.itemTime(forHostTime: hostTime)
        if itemTime.isValid, output.hasNewPixelBuffer(forItemTime: itemTime),
           let buf = output.copyPixelBuffer(forItemTime: itemTime, itemTimeForDisplay: nil) {
            lock.lock()
            lastPixelBuffer = buf
            lock.unlock()
            return buf
        }
        lock.lock()
        let cached = lastPixelBuffer
        lock.unlock()
        return cached
    }

    /// Snapshot the current live video frame as a `CGImage`.
    public func copyCurrentCGImage(at hostTime: CFTimeInterval = CACurrentMediaTime()) -> CGImage? {
        guard let pb = copyCurrentPixelBuffer(at: hostTime) else { return nil }
        let ci = CIImage(cvPixelBuffer: pb)
        return ciContext.createCGImage(ci, from: ci.extent)
    }

    #if canImport(Metal)
    /// Zero-copy hardware `CVPixelBuffer` -> `MTLTexture` via `CVMetalTextureCache`.
    public func copyCurrentMetalTexture(
        device: MTLDevice,
        at hostTime: CFTimeInterval = CACurrentMediaTime()
    ) -> MTLTexture? {
        guard let pb = copyCurrentPixelBuffer(at: hostTime) else { return nil }
        return makeMetalTexture(from: pb, device: device)
    }

    /// Convert any BGRA `CVPixelBuffer` into a zero-copy `MTLTexture`.
    public func makeMetalTexture(from pixelBuffer: CVPixelBuffer, device: MTLDevice) -> MTLTexture? {
        lock.lock()
        defer { lock.unlock() }
        if metalTextureCache == nil {
            var cache: CVMetalTextureCache?
            if CVMetalTextureCacheCreate(kCFAllocatorDefault, nil, device, nil, &cache) == kCVReturnSuccess {
                metalTextureCache = cache
            }
        }
        guard let cache = metalTextureCache else { return nil }
        let width = CVPixelBufferGetWidth(pixelBuffer)
        let height = CVPixelBufferGetHeight(pixelBuffer)
        guard width > 0, height > 0 else { return nil }
        var cvTexture: CVMetalTexture?
        let status = CVMetalTextureCacheCreateTextureFromImage(
            kCFAllocatorDefault,
            cache,
            pixelBuffer,
            nil,
            .bgra8Unorm,
            width,
            height,
            0,
            &cvTexture
        )
        guard status == kCVReturnSuccess, let cvTex = cvTexture else { return nil }
        return CVMetalTextureGetTexture(cvTex)
    }
    #endif
}

/// Thread-safe frame-accurate and live-streaming video texture provider for `.video` DisplayList ops.
///
/// - For scrubbing, headless snapshots, and deterministic `SuperImgExporter` MP4 export: uses exact-time
///   `AVAssetImageGenerator` (`requestedTimeTolerance = .zero`) with a bounded LRU frame cache.
/// - For real-time 60/120 Hz Metal playback: optionally pulls zero-copy frames from a registered
///   `SuperImgMetalVideoStream` (`AVPlayerItemVideoOutput` + `CVMetalTextureCache`).
public final class SuperImgVideoFrameProvider: @unchecked Sendable {
    private struct CacheKey: Hashable {
        let asset: String
        let bucket: Int
    }

    private let lock = NSLock()
    private var videoURLs: [String: URL]
    private var generators: [String: AVAssetImageGenerator] = [:]
    private var durations: [String: Double] = [:]
    private var liveStreams: [String: SuperImgMetalVideoStream] = [:]
    private var frameCache: [CacheKey: CGImage] = [:]
    private var lruOrder: [CacheKey] = []
    private let maxCachedFrames: Int
    private let quantizationHz: Double

    public init(
        videos: [String: URL] = [:],
        maxCachedFrames: Int = 96,
        quantizationHz: Double = 60.0
    ) {
        self.videoURLs = videos
        self.maxCachedFrames = max(8, maxCachedFrames)
        self.quantizationHz = max(1.0, quantizationHz)
    }

    public func register(url: URL, forKey key: String) {
        lock.lock()
        defer { lock.unlock() }
        videoURLs[key] = url
        generators.removeValue(forKey: key)
        durations.removeValue(forKey: key)
    }

    public func registerLiveStream(_ stream: SuperImgMetalVideoStream, forKey key: String) {
        lock.lock()
        defer { lock.unlock() }
        liveStreams[key] = stream
        videoURLs[key] = stream.url
    }

    public func liveStream(forKey key: String) -> SuperImgMetalVideoStream? {
        lock.lock()
        defer { lock.unlock() }
        return liveStreams[key]
    }

    public func clearCache() {
        lock.lock()
        defer { lock.unlock() }
        frameCache.removeAll()
        lruOrder.removeAll()
    }

    /// Resolve a frame-accurate `CGImage` for a `.video` DisplayList op at `atSeconds`.
    /// Prefers an active playing `SuperImgMetalVideoStream` when `preferLiveStream == true` and `atSeconds == nil`.
    public func frameImage(
        forAsset key: String,
        atSeconds: Double?,
        preferLiveStream: Bool = false
    ) -> CGImage? {
        lock.lock()
        let stream = liveStreams[key]
        let url = videoURLs[key]
        lock.unlock()

        if preferLiveStream, atSeconds == nil, let stream, let liveImg = stream.copyCurrentCGImage() {
            return liveImg
        }

        guard let url else {
            return stream?.copyCurrentCGImage()
        }

        let requested = max(0.0, atSeconds ?? 0.0)
        let bucket = Int(round(requested * quantizationHz))
        let cacheKey = CacheKey(asset: key, bucket: bucket)

        lock.lock()
        if let hit = frameCache[cacheKey] {
            lock.unlock()
            return hit
        }
        let generator: AVAssetImageGenerator
        if let existing = generators[key] {
            generator = existing
        } else {
            let asset = AVURLAsset(url: url)
            let gen = AVAssetImageGenerator(asset: asset)
            gen.appliesPreferredTrackTransform = true
            gen.requestedTimeToleranceBefore = .zero
            gen.requestedTimeToleranceAfter = .zero
            generators[key] = gen
            generator = gen
        }
        lock.unlock()

        let cmTime = CMTime(seconds: requested, preferredTimescale: 600)
        guard let cgImage = try? generator.copyCGImage(at: cmTime, actualTime: nil) else {
            return stream?.copyCurrentCGImage()
        }

        lock.lock()
        frameCache[cacheKey] = cgImage
        lruOrder.append(cacheKey)
        if lruOrder.count > maxCachedFrames {
            let evicted = lruOrder.removeFirst()
            frameCache.removeValue(forKey: evicted)
        }
        lock.unlock()
        return cgImage
    }
}
