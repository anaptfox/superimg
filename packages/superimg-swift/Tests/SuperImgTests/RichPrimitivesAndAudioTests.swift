import AVFoundation
import CoreGraphics
import CryptoKit
import Foundation
import Testing
@testable import SuperImg

struct RichPrimitivesAndAudioTests {
    private static func pixelRGBA(in image: CGImage, x: Int, y: Int) -> (r: UInt8, g: UInt8, b: UInt8, a: UInt8) {
        var pixel: [UInt8] = [0, 0, 0, 0]
        let ctx = CGContext(
            data: &pixel,
            width: 1,
            height: 1,
            bitsPerComponent: 8,
            bytesPerRow: 4,
            space: CGColorSpace(name: CGColorSpace.sRGB)!,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        )!
        ctx.draw(image, in: CGRect(x: -CGFloat(x), y: -CGFloat(image.height - 1 - y), width: CGFloat(image.width), height: CGFloat(image.height)))
        return (pixel[0], pixel[1], pixel[2], pixel[3])
    }

    @Test func rendersPathAndAlphaMasksShadowsTextRunsAndVideoOp() throws {
        let frame = DisplayListFrame(
            kind: "@foxworth/superimg/display-list",
            schemaVersion: 1,
            width: 400,
            height: 300,
            ops: [
                DisplayOp(
                    id: "bg",
                    kind: .rect,
                    bounds: DisplayRect(x: 0, y: 0, width: 400, height: 300),
                    opacity: 1,
                    fill: .solid(color: "#ffffff")
                ),
                // Diamond path mask on a red square at (20, 20, 100, 100): corner (25, 25) must stay white, center (70, 70) must be red
                DisplayOp(
                    id: "masked-box",
                    kind: .rect,
                    bounds: DisplayRect(x: 20, y: 20, width: 100, height: 100),
                    opacity: 1,
                    mask: DisplayMask(kind: "path", d: "M 50 0 L 100 50 L 50 100 L 0 50 Z"),
                    fill: .solid(color: "#ef4444")
                ),
                // Alpha mask on a blue square at (150, 20, 80, 80)
                DisplayOp(
                    id: "alpha-masked",
                    kind: .rect,
                    bounds: DisplayRect(x: 150, y: 20, width: 80, height: 80),
                    opacity: 1,
                    mask: DisplayMask(kind: "alpha", d: "M 40 0 L 80 40 L 40 80 L 0 40 Z"),
                    fill: .solid(color: "#2563eb")
                ),
                // Shadowed card at (260, 20, 80, 60) with downward shadow (+0, +16, blur 10)
                DisplayOp(
                    id: "shadow-card",
                    kind: .rect,
                    bounds: DisplayRect(x: 260, y: 20, width: 80, height: 60),
                    opacity: 1,
                    shadow: DisplayShadow(color: "#000000cc", offsetX: 0, offsetY: 16, blur: 10),
                    fill: .solid(color: "#10b981"),
                    radius: 8
                ),
                // Multi-style inline runs
                DisplayOp(
                    id: "rich-text",
                    kind: .text,
                    bounds: DisplayRect(x: 20, y: 150, width: 360, height: 50),
                    opacity: 1,
                    lines: [
                        DisplayTextLine(
                            text: "RED GREEN",
                            x: 20,
                            y: 150,
                            baselineY: 184,
                            width: 240,
                            runs: [
                                DisplayTextRun(text: "████", x: 20, width: 100, color: "#ff0000", fontWeight: 700),
                                DisplayTextRun(text: "████", x: 140, width: 100, color: "#00aa00", fontWeight: 700, fontStyle: "italic"),
                            ]
                        )
                    ],
                    fontFamily: "system-ui",
                    fontSize: 32,
                    fontWeight: 400,
                    fontStyle: "normal",
                    lineHeight: 1.2,
                    align: "left",
                    color: "#000000",
                    metricsExact: false
                ),
                // Video slot op
                DisplayOp(
                    id: "video-slot",
                    kind: .video,
                    bounds: DisplayRect(x: 20, y: 220, width: 120, height: 60),
                    opacity: 1,
                    radius: 6,
                    asset: "clips/demo.mp4",
                    fit: "cover",
                    atSeconds: 0.5
                ),
            ],
            anchors: [],
            issues: []
        )

        let image = try SuperImgGraphicsRenderer.render(frame)
        #expect(image.width == 400)
        #expect(image.height == 300)

        // Path mask check
        let maskedCorner = Self.pixelRGBA(in: image, x: 24, y: 24)
        let maskedCenter = Self.pixelRGBA(in: image, x: 70, y: 70)
        #expect(maskedCorner.r > 240 && maskedCorner.g > 240 && maskedCorner.b > 240)
        #expect(maskedCenter.r > 200 && maskedCenter.g < 100)

        // Alpha mask check
        let alphaCorner = Self.pixelRGBA(in: image, x: 153, y: 23)
        let alphaCenter = Self.pixelRGBA(in: image, x: 190, y: 60)
        #expect(alphaCorner.r > 240 && alphaCorner.g > 240 && alphaCorner.b > 240)
        #expect(alphaCenter.b > 200 && alphaCenter.r < 80)

        // Drop shadow check directly below the green card (y = 88 is below card bottom y = 80)
        let belowCard = Self.pixelRGBA(in: image, x: 300, y: 88)
        #expect(belowCard.r < 220 && belowCard.g < 220 && belowCard.b < 220)

        // Video placeholder check
        let videoPixel = Self.pixelRGBA(in: image, x: 60, y: 250)
        #expect(videoPixel.r < 40 && videoPixel.b < 60)
    }

    @Test func roundTripsV11ArtifactThroughJSCSIDLToSwift() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("superimg-v11-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }

        let programCode = """
        var __template = (function() {
          function el(type, props) {
            var children = [];
            for (var i = 2; i < arguments.length; i++) children.push(arguments[i]);
            return { $$typeof: "@foxworth/superimg/element", type: type, props: props || {}, children: children };
          }
          var media = {
            kind: "media",
            media: "video",
            medium: "html",
            animated: true,
            config: { width: 640, height: 360, fps: 30, duration: 1 },
            render: function() {
              return el("Frame", {
                id: "root-card",
                width: 640,
                height: 360,
                fill: "#111827",
                shadow: { color: "#00000080", offsetX: 4, offsetY: 8, blur: 16 },
                mask: { kind: "path", d: "M 0 0 L 640 0 L 640 360 L 0 360 Z" }
              },
                el("Text", {
                  id: "multi-run",
                  x: 24,
                  y: 24,
                  width: 400,
                  size: 28,
                  color: "#ffffff",
                  runs: ["Hello ", { text: "Apple", color: "#38bdf8", weight: 800, italic: true }]
                }),
                el("Video", {
                  id: "clip",
                  x: 24,
                  y: 100,
                  width: 240,
                  height: 135,
                  src: "clips/hero.mp4",
                  fit: "contain",
                  radius: 10,
                  at: 0.25
                })
              );
            }
          };
          return { default: media };
        })();
        """
        let mediaObj: [String: Any] = [
            "kind": "@foxworth/superimg/media",
            "schemaVersion": 0,
            "id": "v11-test",
            "name": "v11-test",
            "medium": "video",
            "width": 640,
            "height": 360,
            "fps": 30,
            "duration": 1.0,
            "totalFrames": 30,
            "editions": [],
            "assets": [],
        ]
        let jobObj: [String: Any] = [
            "kind": "@foxworth/superimg/job",
            "schemaVersion": 0,
            "width": 640,
            "height": 360,
            "fps": 30,
            "duration": 1.0,
            "totalFrames": 30,
        ]
        let programData = Data(programCode.utf8)
        let mediaData = try JSONSerialization.data(withJSONObject: mediaObj, options: [.sortedKeys])
        let jobData = try JSONSerialization.data(withJSONObject: jobObj, options: [.sortedKeys])
        try programData.write(to: dir.appendingPathComponent("program.mjs"))
        try mediaData.write(to: dir.appendingPathComponent("media.json"))
        try jobData.write(to: dir.appendingPathComponent("job.json"))

        func sha256Hex(_ data: Data) -> String {
            SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        }
        let files: [(String, Data)] = [
            ("job.json", jobData),
            ("media.json", mediaData),
            ("program.mjs", programData),
        ]
        let hashManifest = files.map { "\($0.0):\(sha256Hex($0.1))" }.sorted().joined(separator: "\n")
        let artifactManifest: [String: Any] = [
            "kind": "@foxworth/superimg/artifact",
            "schemaVersion": 0,
            "artifactHash": sha256Hex(Data(hashManifest.utf8)),
            "files": files.map { ["path": $0.0, "bytes": $0.1.count, "sha256": sha256Hex($0.1)] },
        ]
        try JSONSerialization.data(withJSONObject: artifactManifest, options: [.sortedKeys])
            .write(to: dir.appendingPathComponent("artifact.json"))

        let artifact = try await SuperImgArtifact.load(directory: dir)
        defer { Task { await artifact.dispose() } }
        let frame = try await artifact.sample(.init(seconds: 0.25, width: 640, height: 360))

        let card = frame.ops.first(where: { $0.id == "root-card" })
        #expect(card?.shadow?.blur == 16)
        #expect(card?.shadow?.offsetY == 8)
        #expect(card?.mask?.kind == "path")

        let text = frame.ops.first(where: { $0.id == "multi-run" })
        #expect(text?.lines?.first?.runs?.count == 2)
        #expect(text?.lines?.first?.runs?.last?.color == "#38bdf8")
        #expect(text?.lines?.first?.runs?.last?.fontStyle == "italic")

        let vid = frame.ops.first(where: { $0.id == "clip" })
        #expect(vid?.kind == DisplayOp.Kind.video)
        #expect(vid?.asset == "clips/hero.mp4")
        #expect(vid?.atSeconds == 0.25)

        let png = try SuperImgGraphicsRenderer.renderPNG(frame)
        #expect(png.count > 200)
    }

    @Test func exportsMP4WithMuxedAACAudioTrack() async throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("superimg-av-export-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }

        // Synthesize a 1-second 48 kHz mono 440 Hz sine wave WAV file
        let wavURL = dir.appendingPathComponent("tone.wav")
        let sampleRate = 48_000.0
        let frameCount: AVAudioFrameCount = 48_000
        let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: sampleRate, channels: 1, interleaved: false)!
        let audioFile = try AVAudioFile(forWriting: wavURL, settings: format.settings)
        let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frameCount)!
        buffer.frameLength = frameCount
        let channelData = buffer.floatChannelData![0]
        for i in 0..<Int(frameCount) {
            channelData[i] = sin(Float(2.0 * Double.pi * 440.0 * Double(i) / sampleRate)) * 0.4
        }
        try audioFile.write(from: buffer)

        let mp4URL = dir.appendingPathComponent("with-audio.mp4")
        let options = SuperImgExportOptions(width: 320, height: 180, fps: 30)
        _ = try await SuperImgExporter.exportMP4(
            to: mp4URL,
            frameCount: 30,
            options: options,
            audioTracks: [
                SuperImgAudioClip(url: wavURL, startSeconds: 0, volume: 0.9, fadeInSeconds: 0.05, fadeOutSeconds: 0.05)
            ]
        ) { index, _ in
            DisplayListFrame(
                kind: "@foxworth/superimg/display-list",
                schemaVersion: 1,
                width: 320,
                height: 180,
                ops: [
                    DisplayOp(
                        id: "bg",
                        kind: .rect,
                        bounds: DisplayRect(x: 0, y: 0, width: 320, height: 180),
                        opacity: 1,
                        fill: .solid(color: "#0f172a")
                    ),
                    DisplayOp(
                        id: "bar",
                        kind: .rect,
                        bounds: DisplayRect(x: Double(index) * 8.0, y: 70, width: 40, height: 40),
                        opacity: 1,
                        fill: .solid(color: "#38bdf8"),
                        radius: 8
                    ),
                ],
                anchors: [],
                issues: []
            )
        }

        let asset = AVURLAsset(url: mp4URL)
        let videoTracks = try await asset.loadTracks(withMediaType: .video)
        let audioTracks = try await asset.loadTracks(withMediaType: .audio)
        let duration = try await asset.load(.duration)

        #expect(videoTracks.count == 1)
        #expect(audioTracks.count == 1)
        #expect(duration.seconds >= 0.95 && duration.seconds <= 1.2)
    }
}
