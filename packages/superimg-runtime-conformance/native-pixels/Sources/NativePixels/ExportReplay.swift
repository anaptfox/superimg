#if os(macOS)
import AVFoundation
import Foundation
import SuperImg

// Reuse one raster across samples without retaining an image for every frame.
private actor Screen {
    private var surface: SuperImgRasterSurface
    init(width: Int, height: Int) throws { surface = try SuperImgRasterSurface(width: width, height: height) }

    func image(indices: Data, palette: Data) throws -> SuperImgImageAsset {
        try surface.update(indices: indices, palette: palette)
    }
}

func exportReplay(_ name: String, frame: DisplayListFrame, samples: [Data], palette: Data) async throws {
    // Crop off the extra row of cache sentinels, preserving the authored image op.
    let picture = DisplayListFrame(width: 384, height: 288, ops: Array(frame.ops.suffix(1)))
    let options = SuperImgExportOptions(width: 384, height: 288, fps: 12, averageBitRate: 2_000_000)
    let output = ProcessInfo.processInfo.environment["SUPERIMG_PIXEL_OUTPUT"]
    let directory = output.map { URL(fileURLWithPath: $0, isDirectory: true) }
        ?? FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { if output == nil { try? FileManager.default.removeItem(at: directory) } }
    guard !name.isEmpty, name.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" }) else {
        throw Mismatch("Invalid replay name")
    }
    try await exportAndVerify(name, directory: directory, frame: picture, options: options,
                              key: "game-screen", cell: 16, samples: samples, palette: palette)
}

func exportStudies(in directory: URL) async throws {
    let frame = try DisplayListBinaryDecoder.decode(Data(contentsOf: directory.appendingPathComponent("study.sidl")))
    let options = SuperImgExportOptions(width: 960, height: 540, fps: 24, averageBitRate: 24_000_000)
    guard frame.width == 960, frame.height == 540, frame.ops.count == 1,
          frame.ops[0].asset == "study", frame.ops[0].pixelArt == true else {
        throw Mismatch("Expected one 960 × 540 authored pixel study")
    }
    let cells = 320 * 180
    for name in ["headland", "spiral", "trefoil"] {
        let bytes = try Data(contentsOf: directory.appendingPathComponent("\(name).bin"), options: .mappedIfSafe)
        guard bytes.count == 1024 + 240 * cells else { throw Mismatch("Invalid \(name) byte count") }
        let samples = (0..<240).map { index in
            bytes[(1024 + index * cells)..<(1024 + (index + 1) * cells)]
        }
        try await exportAndVerify(name, directory: directory, frame: frame, options: options,
                                  key: "study", cell: 3, samples: samples, palette: bytes.prefix(1024))
    }
}

private func exportAndVerify(_ name: String, directory: URL, frame: DisplayListFrame,
                             options: SuperImgExportOptions, key: String, cell: Int,
                             samples: [Data], palette: Data) async throws {
    let width = options.width / cell, height = options.height / cell
    guard samples.allSatisfy({ $0.count == width * height }) else { throw Mismatch("Malformed \(name) plane") }
    let screen = try Screen(width: width, height: height)
    let file = try await SuperImgExporter.exportMP4(
        to: directory.appendingPathComponent("\(name).mp4"), frameCount: samples.count, options: options,
        assetProvider: { index, _ in
            [key: try await screen.image(indices: samples[index], palette: palette)]
        }
    ) { _, _ in frame }

    let asset = AVURLAsset(url: file)
    guard let track = try await asset.loadTracks(withMediaType: .video).first else {
        throw Mismatch("\(name) MP4 has no video track")
    }
    let duration = try await asset.load(.duration)
    guard duration == CMTime(value: Int64(samples.count), timescale: Int32(options.fps)) else {
        throw Mismatch("\(name) has incorrect MP4 duration \(duration.seconds)")
    }
    let reader = try AVAssetReader(asset: asset)
    let frames = AVAssetReaderTrackOutput(track: track, outputSettings: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
    ])
    guard reader.canAdd(frames) else { throw Mismatch("Can't read \(name) MP4") }
    reader.add(frames)
    guard reader.startReading() else { throw reader.error ?? Mismatch("Can't start \(name) MP4 reader") }
    // H.264 chroma subsampling can bleed across neighboring 3 × 3 cells.
    // Compare every center to the source and require better agreement than
    // either adjacent frame, so repeated or swapped content cannot pass by PTS.
    let colors = [UInt8](palette)
    let planes = samples.map { [UInt8]($0) }
    let dense = cell == 3
    var worstMAE = 0.0, worstOutlierFraction = 0.0
    var index = 0
    while let sample = frames.copyNextSampleBuffer() {
        let time = CMTime(value: Int64(index), timescale: Int32(options.fps))
        guard index < samples.count, CMSampleBufferGetPresentationTimeStamp(sample) == time,
              let buffer = CMSampleBufferGetImageBuffer(sample),
              CVPixelBufferGetWidth(buffer) == options.width,
              CVPixelBufferGetHeight(buffer) == options.height,
              CVPixelBufferLockBaseAddress(buffer, .readOnly) == kCVReturnSuccess else {
            throw Mismatch("\(name) MP4 invalid frame or timestamp at \(index)")
        }
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard let data = CVPixelBufferGetBaseAddress(buffer)?.assumingMemoryBound(to: UInt8.self) else {
            throw Mismatch("\(name) MP4 missing pixels at \(index)")
        }
        let pitch = CVPixelBufferGetBytesPerRow(buffer)
        let current = planes[index], preceding = planes[(index + planes.count - 1) % planes.count]
        let following = planes[(index + 1) % planes.count]
        var error = 0, before = 0, after = 0, outliers = 0
        for pos in current.indices {
            let offset = (pos / width * cell + cell / 2) * pitch + (pos % width * cell + cell / 2) * 4
            for channel in 0..<3 {
                let actual = Int(data[offset + 2 - channel])
                let delta = abs(actual - Int(colors[Int(current[pos]) * 4 + channel]))
                if !dense && delta > 28 {
                    throw Mismatch("\(name) MP4 frame \(index) cell \(pos) channel \(channel) error \(delta)")
                }
                error += delta
                if dense {
                    if delta > 32 { outliers += 1 }
                    before += abs(actual - Int(colors[Int(preceding[pos]) * 4 + channel]))
                    after += abs(actual - Int(colors[Int(following[pos]) * 4 + channel]))
                }
            }
        }
        let count = Double(current.count * 3)
        let mae = Double(error) / count, fraction = Double(outliers) / count
        if dense && (mae > 8 || fraction > 0.02 || error >= min(before, after)) {
            throw Mismatch("\(name) MP4 frame \(index) MAE \(mae), outlier fraction \(fraction), adjacent errors \(Double(before)/count) and \(Double(after)/count)")
        }
        worstMAE = max(worstMAE, mae)
        worstOutlierFraction = max(worstOutlierFraction, fraction)
        index += 1
    }
    guard reader.status == .completed, index == samples.count else {
        throw reader.error ?? Mismatch("\(name) decoded \(index) of \(samples.count) frames")
    }
    print("\(name) MP4 verified \(index) frames, timestamps and \(index * width * height) cell centers; max frame RGB MAE \(worstMAE), max fraction over 32 \(worstOutlierFraction)")
}
#endif
