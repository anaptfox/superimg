import AVFoundation
import CoreGraphics
import CoreMedia
import CoreVideo
import Foundation

public struct SuperImgExportOptions: Sendable {
    public var width: Int
    public var height: Int
    public var fps: Int
    public var codec: AVVideoCodecType
    public var scale: CGFloat
    public var averageBitRate: Int?
    public var audioSampleRate: Double
    public var audioBitRate: Int

    public init(
        width: Int,
        height: Int,
        fps: Int,
        codec: AVVideoCodecType = .h264,
        scale: CGFloat = 1,
        averageBitRate: Int? = nil,
        audioSampleRate: Double = 48_000,
        audioBitRate: Int = 128_000
    ) {
        self.width = width
        self.height = height
        self.fps = fps
        self.codec = codec
        self.scale = scale
        self.averageBitRate = averageBitRate
        self.audioSampleRate = audioSampleRate
        self.audioBitRate = audioBitRate
    }
}

public enum SuperImgExporter {
    /// Return immutable image snapshots for this frame index and time in seconds.
    /// Keys override the static assets for one frame only. An omitted key always
    /// falls back to the original assets, including after a previous override.
    public typealias AssetProvider = @Sendable (Int, Double) async throws -> [String: SuperImgImageAsset]

    public static func exportMP4(
        to outputURL: URL,
        frameCount: Int,
        options: SuperImgExportOptions,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        audioTracks: [SuperImgAudioClip] = [],
        assetProvider: AssetProvider? = nil,
        frameProvider: @Sendable (Int, Double) async throws -> DisplayListFrame
    ) async throws -> URL {
        try? FileManager.default.removeItem(at: outputURL)
        let writer = try AVAssetWriter(outputURL: outputURL, fileType: .mp4)

        var videoSettings: [String: Any] = [
            AVVideoCodecKey: options.codec,
            AVVideoWidthKey: options.width,
            AVVideoHeightKey: options.height,
        ]
        if let rate = options.averageBitRate {
            videoSettings[AVVideoCompressionPropertiesKey] = [AVVideoAverageBitRateKey: rate]
        }
        let videoInput = AVAssetWriterInput(mediaType: .video, outputSettings: videoSettings)
        videoInput.expectsMediaDataInRealTime = false
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(
            assetWriterInput: videoInput,
            sourcePixelBufferAttributes: [
                kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
                kCVPixelBufferWidthKey as String: options.width,
                kCVPixelBufferHeightKey as String: options.height,
                kCVPixelBufferCGImageCompatibilityKey as String: true,
                kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
            ]
        )
        guard writer.canAdd(videoInput) else {
            throw SuperImgError.invalidFrame("Cannot add video input")
        }
        writer.add(videoInput)

        let durationSeconds = Double(max(1, frameCount)) / Double(max(1, options.fps))
        var audioInput: AVAssetWriterInput?
        var mixedPCM: [Int16]?
        let sampleRate = options.audioSampleRate
        let channels = 2

        if !audioTracks.isEmpty {
            mixedPCM = try mixAudioTracks(audioTracks, durationSeconds: durationSeconds, sampleRate: sampleRate, channels: channels)
            let audioSettings: [String: Any] = [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: sampleRate,
                AVNumberOfChannelsKey: channels,
                AVEncoderBitRateKey: options.audioBitRate,
            ]
            let aInput = AVAssetWriterInput(mediaType: .audio, outputSettings: audioSettings)
            aInput.expectsMediaDataInRealTime = false
            guard writer.canAdd(aInput) else {
                throw SuperImgError.invalidFrame("Cannot add AAC audio input")
            }
            writer.add(aInput)
            audioInput = aInput
        }

        guard writer.startWriting() else {
            throw writer.error ?? SuperImgError.invalidFrame("Could not start MP4 writer")
        }
        writer.startSession(atSourceTime: .zero)
        defer {
            if writer.status == .writing { writer.cancelWriting() }
        }

        let totalAudioFrames = Int(ceil(durationSeconds * sampleRate))
        var nextAudioFrame = 0
        let chunkFrames = 1024

        for i in 0..<frameCount {
            while !videoInput.isReadyForMoreMediaData {
                guard writer.status == .writing else {
                    throw writer.error ?? SuperImgError.invalidFrame("MP4 writer stopped before frame \(i)")
                }
                try await Task.sleep(for: .milliseconds(2))
            }
            let frameSeconds = Double(i) / Double(options.fps)
            let frame = try await frameProvider(i, frameSeconds)
            var frameAssets = assets
            if let assetProvider {
                let updates = try await assetProvider(i, frameSeconds)
                if assets.isEmpty { frameAssets = updates }
                else { frameAssets.merge(updates) { _, replacement in replacement } }
            }
            guard let pool = adaptor.pixelBufferPool else {
                throw SuperImgError.invalidFrame("Missing pixel buffer pool")
            }
            var buffer: CVPixelBuffer?
            guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer) == kCVReturnSuccess,
                  let pixel = buffer else {
                throw SuperImgError.invalidFrame("Could not allocate pixel buffer")
            }
            CVPixelBufferLockBaseAddress(pixel, [])
            defer { CVPixelBufferUnlockBaseAddress(pixel, []) }
            guard let ctx = CGContext(
                data: CVPixelBufferGetBaseAddress(pixel),
                width: options.width,
                height: options.height,
                bitsPerComponent: 8,
                bytesPerRow: CVPixelBufferGetBytesPerRow(pixel),
                space: CGColorSpace(name: CGColorSpace.sRGB)!,
                bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue
            ) else {
                throw SuperImgError.invalidFrame("Could not create video context")
            }
            // The encoder can reuse a buffer whose old pixels would show through transparent cells.
            ctx.clear(CGRect(x: 0, y: 0, width: options.width, height: options.height))
            ctx.scaleBy(x: options.scale, y: options.scale)
            try SuperImgGraphicsRenderer.draw(frame, in: ctx, assets: frameAssets, videoProvider: videoProvider, flipY: true)
            guard adaptor.append(pixel, withPresentationTime: CMTime(value: CMTimeValue(i), timescale: CMTimeScale(options.fps))) else {
                throw writer.error ?? SuperImgError.invalidFrame("Could not append video frame")
            }

            // Interleave audio buffers up to the current video frame timestamp so AVAssetWriter never stalls.
            if let aInput = audioInput, let pcm = mixedPCM {
                let targetFrame = min(totalAudioFrames, Int(ceil((frameSeconds + 1.0 / Double(options.fps)) * sampleRate)))
                while nextAudioFrame < targetFrame {
                    while !aInput.isReadyForMoreMediaData {
                        try await Task.sleep(for: .milliseconds(2))
                    }
                    let count = min(chunkFrames, targetFrame - nextAudioFrame)
                    let sampleBuffer = try makeAudioSampleBuffer(
                        pcm: pcm,
                        startFrame: nextAudioFrame,
                        frameCount: count,
                        sampleRate: sampleRate,
                        channels: channels
                    )
                    guard aInput.append(sampleBuffer) else {
                        throw writer.error ?? SuperImgError.invalidFrame("Could not append audio buffer")
                    }
                    nextAudioFrame += count
                }
            }
        }

        if let aInput = audioInput, let pcm = mixedPCM {
            while nextAudioFrame < totalAudioFrames {
                while !aInput.isReadyForMoreMediaData {
                    try await Task.sleep(for: .milliseconds(2))
                }
                let count = min(chunkFrames, totalAudioFrames - nextAudioFrame)
                let sampleBuffer = try makeAudioSampleBuffer(
                    pcm: pcm,
                    startFrame: nextAudioFrame,
                    frameCount: count,
                    sampleRate: sampleRate,
                    channels: channels
                )
                guard aInput.append(sampleBuffer) else {
                    throw writer.error ?? SuperImgError.invalidFrame("Could not append trailing audio buffer")
                }
                nextAudioFrame += count
            }
            aInput.markAsFinished()
        }

        videoInput.markAsFinished()
        await writer.finishWriting()
        guard writer.status == .completed else {
            throw writer.error ?? SuperImgError.invalidFrame("MP4 export failed")
        }
        return outputURL
    }

    public static func exportMP4(
        artifact: SuperImgArtifact,
        to outputURL: URL,
        dataPatchJSON: String? = nil,
        edition: String? = nil,
        scale: CGFloat = 1,
        videoProvider: SuperImgVideoFrameProvider? = nil,
        audioTracks: [SuperImgAudioClip] = [],
        assetProvider: AssetProvider? = nil
    ) async throws -> URL {
        let info = artifact.info
        let resolvedVideoProvider = videoProvider ?? artifact.makeVideoProvider()
        // An edition can have a different canvas than the root. Sample once
        // and reuse that exact frame when writing the first video buffer.
        let first = try await artifact.sample(.init(seconds: 0, frame: 0, edition: edition), dataPatchJSON: dataPatchJSON)
        let width = (first.width * scale).rounded()
        let height = (first.height * scale).rounded()
        guard let pixelWidth = Int(exactly: width), let pixelHeight = Int(exactly: height),
              pixelWidth > 0, pixelHeight > 0 else {
            throw SuperImgError.invalidFrame("Invalid export dimensions or scale")
        }
        let options = SuperImgExportOptions(
            width: pixelWidth,
            height: pixelHeight,
            fps: Int(info.fps),
            scale: scale
        )
        return try await exportMP4(
            to: outputURL,
            frameCount: info.totalFrames,
            options: options,
            assets: artifact.assets,
            videoProvider: resolvedVideoProvider,
            audioTracks: audioTracks,
            assetProvider: assetProvider
        ) { index, seconds in
            if index == 0 { return first }
            return try await artifact.sample(.init(seconds: seconds, frame: index, edition: edition), dataPatchJSON: dataPatchJSON)
        }
    }

    // MARK: - Offline PCM Mixer & SampleBuffer Builder

    private static func mixAudioTracks(
        _ tracks: [SuperImgAudioClip],
        durationSeconds: Double,
        sampleRate: Double,
        channels: Int
    ) throws -> [Int16] {
        let totalFrames = max(1, Int(ceil(durationSeconds * sampleRate)))
        var mix = [Float](repeating: 0, count: totalFrames * channels)
        guard let targetFormat = AVAudioFormat(
            commonFormat: .pcmFormatFloat32,
            sampleRate: sampleRate,
            channels: AVAudioChannelCount(channels),
            interleaved: true
        ) else {
            throw SuperImgError.invalidFrame("Unable to create target audio format")
        }

        for clip in tracks {
            let file = try AVAudioFile(forReading: clip.url)
            let srcFormat = file.processingFormat
            let srcFrameCount = AVAudioFrameCount(file.length)
            guard srcFrameCount > 0,
                  let srcBuffer = AVAudioPCMBuffer(pcmFormat: srcFormat, frameCapacity: srcFrameCount) else {
                continue
            }
            try file.read(into: srcBuffer)

            let ratio = sampleRate / srcFormat.sampleRate
            let dstCapacity = max(1, AVAudioFrameCount(ceil(Double(srcBuffer.frameLength) * ratio)) + 64)
            guard let dstBuffer = AVAudioPCMBuffer(pcmFormat: targetFormat, frameCapacity: dstCapacity),
                  let converter = AVAudioConverter(from: srcFormat, to: targetFormat) else {
                throw SuperImgError.invalidFrame("Unable to initialize AVAudioConverter for \(clip.url.lastPathComponent)")
            }

            var consumed = false
            var convError: NSError?
            let inputBlock: AVAudioConverterInputBlock = { _, outStatus in
                if consumed {
                    outStatus.pointee = .endOfStream
                    return nil
                }
                consumed = true
                outStatus.pointee = .haveData
                return srcBuffer
            }
            converter.convert(to: dstBuffer, error: &convError, withInputFrom: inputBlock)
            if let convError {
                throw convError
            }

            let dstFrames = Int(dstBuffer.frameLength)
            guard dstFrames > 0, let floatPtr = dstBuffer.floatChannelData?[0] else { continue }
            let startFrame = Int(round(clip.startSeconds * sampleRate))
            let fadeInFrames = max(0.0, clip.fadeInSeconds * sampleRate)
            let fadeOutFrames = max(0.0, clip.fadeOutSeconds * sampleRate)

            for i in 0..<dstFrames {
                let outIdx = startFrame + i
                if outIdx < 0 || outIdx >= totalFrames { continue }
                var gain = clip.volume
                if fadeInFrames > 0, Double(i) < fadeInFrames {
                    gain *= Float(Double(i) / fadeInFrames)
                }
                if fadeOutFrames > 0, Double(dstFrames - 1 - i) < fadeOutFrames {
                    gain *= Float(Double(dstFrames - 1 - i) / fadeOutFrames)
                }
                let srcBase = i * channels
                let dstBase = outIdx * channels
                for c in 0..<channels {
                    mix[dstBase + c] += floatPtr[srcBase + c] * gain
                }
            }
        }

        var pcm16 = [Int16](repeating: 0, count: mix.count)
        for i in 0..<mix.count {
            let clamped = max(-1.0, min(1.0, mix[i]))
            pcm16[i] = Int16(clamped * Float(Int16.max))
        }
        return pcm16
    }

    private static func makeAudioSampleBuffer(
        pcm: [Int16],
        startFrame: Int,
        frameCount: Int,
        sampleRate: Double,
        channels: Int
    ) throws -> CMSampleBuffer {
        let bytesPerSample = MemoryLayout<Int16>.size
        let bytesPerFrame = bytesPerSample * channels
        let byteCount = frameCount * bytesPerFrame

        var asbd = AudioStreamBasicDescription(
            mSampleRate: sampleRate,
            mFormatID: kAudioFormatLinearPCM,
            mFormatFlags: kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked,
            mBytesPerPacket: UInt32(bytesPerFrame),
            mFramesPerPacket: 1,
            mBytesPerFrame: UInt32(bytesPerFrame),
            mChannelsPerFrame: UInt32(channels),
            mBitsPerChannel: UInt32(bytesPerSample * 8),
            mReserved: 0
        )

        var formatDesc: CMAudioFormatDescription?
        let fmtStatus = CMAudioFormatDescriptionCreate(
            allocator: kCFAllocatorDefault,
            asbd: &asbd,
            layoutSize: 0,
            layout: nil,
            magicCookieSize: 0,
            magicCookie: nil,
            extensions: nil,
            formatDescriptionOut: &formatDesc
        )
        guard fmtStatus == noErr, let formatDescription = formatDesc else {
            throw SuperImgError.invalidFrame("Failed to create audio format description (\(fmtStatus))")
        }

        var blockBuffer: CMBlockBuffer?
        let allocStatus = CMBlockBufferCreateWithMemoryBlock(
            allocator: kCFAllocatorDefault,
            memoryBlock: nil,
            blockLength: byteCount,
            blockAllocator: kCFAllocatorDefault,
            customBlockSource: nil,
            offsetToData: 0,
            dataLength: byteCount,
            flags: 0,
            blockBufferOut: &blockBuffer
        )
        guard allocStatus == noErr, let block = blockBuffer else {
            throw SuperImgError.invalidFrame("Failed to allocate audio block buffer (\(allocStatus))")
        }

        let startSample = startFrame * channels
        let replaceStatus: OSStatus = pcm.withUnsafeBytes { rawBuf in
            let ptr = rawBuf.baseAddress!.advanced(by: startSample * bytesPerSample)
            return CMBlockBufferReplaceDataBytes(
                with: ptr,
                blockBuffer: block,
                offsetIntoDestination: 0,
                dataLength: byteCount
            )
        }
        guard replaceStatus == noErr else {
            throw SuperImgError.invalidFrame("Failed to copy audio PCM data (\(replaceStatus))")
        }

        var sampleBuffer: CMSampleBuffer?
        var timing = CMSampleTimingInfo(
            duration: CMTime(value: 1, timescale: CMTimeScale(sampleRate)),
            presentationTimeStamp: CMTime(value: CMTimeValue(startFrame), timescale: CMTimeScale(sampleRate)),
            decodeTimeStamp: .invalid
        )
        let sbStatus = CMSampleBufferCreate(
            allocator: kCFAllocatorDefault,
            dataBuffer: block,
            dataReady: true,
            makeDataReadyCallback: nil,
            refcon: nil,
            formatDescription: formatDescription,
            sampleCount: frameCount,
            sampleTimingEntryCount: 1,
            sampleTimingArray: &timing,
            sampleSizeEntryCount: 0,
            sampleSizeArray: nil,
            sampleBufferOut: &sampleBuffer
        )
        guard sbStatus == noErr, let out = sampleBuffer else {
            throw SuperImgError.invalidFrame("Failed to create audio CMSampleBuffer (\(sbStatus))")
        }
        return out
    }
}
