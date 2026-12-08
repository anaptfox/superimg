import AVFoundation
import Foundation

/// A single timeline-aligned audio cue (WAV, M4A, MP3, CAF, AIFF) for native playback and MP4 export muxing.
public struct SuperImgAudioClip: Sendable, Equatable {
    public let url: URL
    public let startSeconds: Double
    public let volume: Float
    public let fadeInSeconds: Double
    public let fadeOutSeconds: Double

    public init(
        url: URL,
        startSeconds: Double = 0,
        volume: Float = 1.0,
        fadeInSeconds: Double = 0,
        fadeOutSeconds: Double = 0
    ) {
        self.url = url
        self.startSeconds = max(0, startSeconds)
        self.volume = max(0, min(2.0, volume))
        self.fadeInSeconds = max(0, fadeInSeconds)
        self.fadeOutSeconds = max(0, fadeOutSeconds)
    }
}

/// Clock-locked native `AVAudioEngine` playback engine for live SuperImg scenes on iOS and macOS.
@MainActor
public final class SuperImgAudioEngine {
    private let engine = AVAudioEngine()
    private var entries: [(clip: SuperImgAudioClip, file: AVAudioFile, player: AVAudioPlayerNode)] = []
    public private(set) var isPlaying = false
    public var masterVolume: Float = 1.0 {
        didSet {
            engine.mainMixerNode.outputVolume = max(0, min(2.0, masterVolume))
        }
    }

    public init() {}

    public func load(clips: [SuperImgAudioClip]) throws {
        stop()
        for entry in entries {
            engine.detach(entry.player)
        }
        entries.removeAll()

        for clip in clips {
            let file = try AVAudioFile(forReading: clip.url)
            let player = AVAudioPlayerNode()
            player.volume = clip.volume
            engine.attach(player)
            engine.connect(player, to: engine.mainMixerNode, format: file.processingFormat)
            entries.append((clip, file, player))
        }
        engine.prepare()
    }

    public func play(from timelineSeconds: Double = 0) throws {
        guard !entries.isEmpty else { return }
        if !engine.isRunning {
            try engine.start()
        }
        let sampleRate = engine.outputNode.outputFormat(forBus: 0).sampleRate
        let validRate = sampleRate > 0 ? sampleRate : 48_000
        let nowSample = engine.outputNode.lastRenderTime?.sampleTime ?? 0

        for entry in entries {
            entry.player.stop()
            let clip = entry.clip
            let file = entry.file
            let fileRate = file.processingFormat.sampleRate
            let totalFrames = file.length
            let clipDuration = Double(totalFrames) / fileRate

            if timelineSeconds <= clip.startSeconds {
                let delaySeconds = clip.startSeconds - timelineSeconds
                let startTime = AVAudioTime(
                    sampleTime: nowSample + AVAudioFramePosition(delaySeconds * validRate),
                    atRate: validRate
                )
                entry.player.scheduleFile(file, at: startTime, completionHandler: nil)
                entry.player.play()
            } else {
                let offsetSeconds = timelineSeconds - clip.startSeconds
                guard offsetSeconds < clipDuration else { continue }
                let startFrame = AVAudioFramePosition(offsetSeconds * fileRate)
                let remaining = AVAudioFrameCount(max(0, totalFrames - startFrame))
                guard remaining > 0 else { continue }
                entry.player.scheduleSegment(
                    file,
                    startingFrame: startFrame,
                    frameCount: remaining,
                    at: nil,
                    completionHandler: nil
                )
                entry.player.play()
            }
        }
        isPlaying = true
    }

    public func seek(to timelineSeconds: Double) throws {
        let wasPlaying = isPlaying
        pause()
        if wasPlaying {
            try play(from: timelineSeconds)
        }
    }

    public func pause() {
        for entry in entries {
            entry.player.pause()
        }
        isPlaying = false
    }

    public func stop() {
        for entry in entries {
            entry.player.stop()
        }
        if engine.isRunning {
            engine.stop()
        }
        isPlaying = false
    }
}
