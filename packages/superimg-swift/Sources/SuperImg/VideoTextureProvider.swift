import AVFoundation
import CoreGraphics
import CoreImage
import CoreMedia
import CoreVideo
import Foundation
import VideoToolbox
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
            kCVPixelBufferIOSurfacePropertiesKey as String: [String: String](),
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
    private enum CachedFrame {
        case image(CGImage)
        case buffer(CVPixelBuffer)

        // Only materialize a CGImage when a non-Metal consumer requests it.
        var image: CGImage? {
            switch self {
            case let .image(image): return image
            case let .buffer(buffer):
                var image: CGImage?
                VTCreateCGImageFromCVPixelBuffer(buffer, options: nil, imageOut: &image)
                return image
            }
        }
    }
    private var frameCache: [CacheKey: CachedFrame] = [:]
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

    /// Batch-decode a bounded set of timestamps before first playback. Visit assets
    /// in key order and keep the first request for each cache bucket, as in a
    /// forward pass. Missing frames fall back to normal on-demand decoding.
    public convenience init(
        videos: [String: URL], preload: [String: [Double]],
        maxCachedFrames: Int = 96, preloadMetalBuffers: Bool = false, quantizationHz: Double = 60
    ) async throws {
        self.init(videos: videos, maxCachedFrames: maxCachedFrames, quantizationHz: quantizationHz)
        for key in preload.keys.sorted() {
            try Task.checkCancellation()
            guard let url = videos[key] else { continue }
            var buckets: [CMTimeValue: CacheKey] = [:]
            var seen = Set<Int>()
            var times: [CMTime] = []
            for seconds in preload[key] ?? [] {
                if frameCache.count + times.count >= self.maxCachedFrames { break }
                let requested = max(0, seconds)
                guard seconds.isFinite, let bucket = Int(exactly: (requested * self.quantizationHz).rounded()),
                      seen.insert(bucket).inserted else { continue }
                let time = CMTime(seconds: requested, preferredTimescale: 600)
                guard time.isNumeric, buckets[time.value] == nil else { continue }
                buckets[time.value] = CacheKey(asset: key, bucket: bucket)
                times.append(time)
            }
            guard !times.isEmpty else { continue }
            var decoded: [CMTimeValue: CachedFrame] = [:]
            if preloadMetalBuffers {
                let buffers = try await Self.decodeBuffers(url: url, times: times)
                decoded = buffers.mapValues { .buffer($0) }
            }
            let generator = Self.generator(url: url)
            // Exact-time requests sharing a source frame can fail in a single
            // AVFoundation batch (e.g. 60 Hz playback of 30 fps video). Retry
            // just the missing timestamps once, with the original tolerances.
            for _ in 0..<2 {
                let pending = times.filter { decoded[$0.value] == nil }
                if pending.isEmpty { break }
                for await result in generator.images(for: pending) {
                    try Task.checkCancellation()
                    if case let .success(requestedTime, image, _) = result {
                        decoded[requestedTime.convertScale(600, method: .default).value] = .image(image)
                    }
                }
            }
            // Completion order may differ from playback order.
            for time in times {
                guard let image = decoded[time.value], let cacheKey = buckets[time.value] else { continue }
                frameCache[cacheKey] = image
                lruOrder.append(cacheKey)
            }
        }
    }

    /// Keep the actual decoded BGRA surface for all requests covered by its presentation
    /// interval. Rotated assets and unmatched requests retain the image generator path.
    private static func decodeBuffers(url: URL, times: [CMTime]) async throws -> [CMTimeValue: CVPixelBuffer] {
        let asset = AVURLAsset(url: url)
        guard let track = try? await asset.loadTracks(withMediaType: .video).first,
              let transform = try? await track.load(.preferredTransform), transform.isIdentity,
              let range = try? await track.load(.timeRange),
              let reader = try? AVAssetReader(asset: asset) else {
            try Task.checkCancellation()
            return [:]
        }
        let settings: [String: Any] = [
            // Leave the decoder's RGB profile intact. Metal samples the same source
            // space as the image generator and converts it to the compositor's sRGB.
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
            kCVPixelBufferMetalCompatibilityKey as String: true,
            kCVPixelBufferIOSurfacePropertiesKey as String: [:] as [String: Any],
        ]
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: settings)
        output.alwaysCopiesSampleData = false
        guard reader.canAdd(output) else { return [:] }
        reader.add(output)
        guard reader.startReading() else { return [:] }
        defer { reader.cancelReading() }

        let sorted = times.sorted()
        var frames: [CMTimeValue: CVPixelBuffer] = [:]
        var next = 0
        // Decoded sample durations can be invalid. Resolve [PTS, next PTS) and
        // use the track end only after the reader has actually reached EOF.
        var previous: CMSampleBuffer?
        func storePrevious(until limit: CMTime) {
            guard let previous, limit.isNumeric else { return }
            let start = CMSampleBufferGetPresentationTimeStamp(previous)
            let duration = CMSampleBufferGetDuration(previous)
            guard start.isNumeric, let buffer = CMSampleBufferGetImageBuffer(previous),
                  CVPixelBufferGetPixelFormatType(buffer) == kCVPixelFormatType_32BGRA,
                  CVPixelBufferGetIOSurface(buffer) != nil else { return }
            let end = duration.isNumeric && duration > .zero ? min(limit, start + duration) : limit
            while next < sorted.count, sorted[next] < end {
                if sorted[next] >= start { frames[sorted[next].value] = buffer }
                next += 1
            }
        }
        // Avoid decoding an entire long file for isolated scrubbing requests.
        for _ in 0..<(max(120, times.count * 4)) {
            try Task.checkCancellation()
            if next == sorted.count { break }
            guard let sample = output.copyNextSampleBuffer() else {
                if reader.status == .completed { storePrevious(until: range.end) }
                break
            }
            storePrevious(until: CMSampleBufferGetPresentationTimeStamp(sample))
            previous = sample
        }
        return frames
    }

    private static func generator(url: URL) -> AVAssetImageGenerator {
        let generator = AVAssetImageGenerator(asset: AVURLAsset(url: url))
        generator.appliesPreferredTrackTransform = true
        generator.requestedTimeToleranceBefore = .zero
        generator.requestedTimeToleranceAfter = .zero
        return generator
    }

    private func invalidate(_ key: String) {
        generators.removeValue(forKey: key)
        durations.removeValue(forKey: key)
        lruOrder.removeAll { $0.asset == key }
        frameCache = frameCache.filter { $0.key.asset != key }
    }

    public func register(url: URL, forKey key: String) {
        lock.lock()
        defer { lock.unlock() }
        videoURLs[key] = url
        liveStreams.removeValue(forKey: key)
        invalidate(key)
    }

    public func registerLiveStream(_ stream: SuperImgMetalVideoStream, forKey key: String) {
        lock.lock()
        defer { lock.unlock() }
        liveStreams[key] = stream
        videoURLs[key] = stream.url
        invalidate(key)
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

    /// A nil timestamp selects a live frame when available. Explicit timestamps never
    /// substitute a live frame for a missing preloaded one.
    func pixelBuffer(forAsset key: String, atSeconds: Double?) -> CVPixelBuffer? {
        guard let bucket = Int(exactly: (max(0, atSeconds ?? 0) * quantizationHz).rounded()) else { return nil }
        lock.lock()
        let stream = atSeconds == nil ? liveStreams[key] : nil
        let cached = frameCache[CacheKey(asset: key, bucket: bucket)]
        lock.unlock()
        if let current = stream?.copyCurrentPixelBuffer() { return current }
        if case let .buffer(buffer) = cached { return buffer }
        return nil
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
        guard let bucket = Int(exactly: (requested * quantizationHz).rounded()) else { return nil }
        let cacheKey = CacheKey(asset: key, bucket: bucket)

        lock.lock()
        if let hit = frameCache[cacheKey] {
            lock.unlock()
            return hit.image
        }
        let generator: AVAssetImageGenerator
        if let existing = generators[key] {
            generator = existing
        } else {
            let gen = Self.generator(url: url)
            generators[key] = gen
            generator = gen
        }
        lock.unlock()

        let cmTime = CMTime(seconds: requested, preferredTimescale: 600)
        guard let cgImage = try? generator.copyCGImage(at: cmTime, actualTime: nil) else {
            return stream?.copyCurrentCGImage()
        }

        lock.lock()
        guard generators[key] === generator, frameCache[cacheKey] == nil else {
            lock.unlock()
            return cgImage
        }
        frameCache[cacheKey] = .image(cgImage)
        lruOrder.append(cacheKey)
        if lruOrder.count > maxCachedFrames {
            let evicted = lruOrder.removeFirst()
            frameCache.removeValue(forKey: evicted)
        }
        lock.unlock()
        return cgImage
    }
}
