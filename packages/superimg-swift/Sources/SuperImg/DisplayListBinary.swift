import Foundation

/// Compact zero-dependency decoder for `SIDL` v1 binary DisplayList frames.
/// Matches `display-list-binary.ts` and `DisplayListBinary.kt` byte-for-byte.
public enum DisplayListBinaryDecoder {
    private static let magic: [UInt8] = [0x53, 0x49, 0x44, 0x4C] // "SIDL"
    private static let blendModes: [DisplayBlendMode] = [.normal, .multiply, .screen, .overlay]
    private static let lineCaps = ["butt", "round", "square"]
    private static let lineJoins = ["miter", "round", "bevel"]
    private static let imageFits = ["cover", "contain", "fill"]
    private static let textAligns = ["left", "center", "right"]

    public static func decode(_ data: Data) throws -> DisplayListFrame {
        try data.withUnsafeBytes { try decodeBorrowed($0) }
    }

    /// The caller owns the buffer for this synchronous decode. All strings and
    /// collections in the returned frame are independent of the input storage.
    static func decodeBorrowed(_ bytes: UnsafeRawBufferPointer) throws -> DisplayListFrame {
        var reader = Reader(bytes: bytes)
        for expected in magic {
            guard try reader.u8() == expected else {
                throw SuperImgError.invalidFrame("Invalid DisplayList binary magic header (expected SIDL)")
            }
        }
        let version = try reader.u16()
        guard version == 1 else {
            throw SuperImgError.invalidFrame("Unsupported DisplayList binary version: \(version)")
        }
        _ = try reader.u16() // reserved flags
        let width = try reader.f64()
        let height = try reader.f64()

        let stringCount = try reader.varint()
        var strings: [String] = []
        strings.reserveCapacity(stringCount)
        for _ in 0..<stringCount {
            let len = try reader.varint()
            let slice = try reader.slice(len)
            guard let s = String(bytes: slice, encoding: .utf8) else {
                throw SuperImgError.invalidFrame("Invalid UTF-8 in DisplayList binary string table")
            }
            strings.append(s)
        }

        let opCount = try reader.varint()
        var ops: [DisplayOp] = []
        ops.reserveCapacity(opCount)
        for _ in 0..<opCount {
            let kindCode = try reader.u8()
            let baseFlags = try reader.u16()
            let id = try readString(&reader, strings)
            let bounds = DisplayRect(
                x: try reader.f64(),
                y: try reader.f64(),
                width: try reader.f64(),
                height: try reader.f64()
            )
            let matrix: DisplayMatrix? = (baseFlags & (1 << 0)) != 0
                ? DisplayMatrix(
                    a: try reader.f64(), b: try reader.f64(),
                    c: try reader.f64(), d: try reader.f64(),
                    e: try reader.f64(), f: try reader.f64()
                )
                : nil
            let opacity: Double? = (baseFlags & (1 << 1)) != 0 ? try reader.f64() : 1.0
            let blendMode: DisplayBlendMode?
            if (baseFlags & (1 << 2)) != 0 {
                let idx = Int(try reader.u8())
                blendMode = idx < blendModes.count ? blendModes[idx] : .normal
            } else {
                blendMode = nil
            }
            let clips: [DisplayClip]?
            if (baseFlags & (1 << 3)) != 0 {
                let count = try reader.varint()
                var list: [DisplayClip] = []
                list.reserveCapacity(count)
                for _ in 0..<count {
                    let cx = try reader.f64()
                    let cy = try reader.f64()
                    let cw = try reader.f64()
                    let ch = try reader.f64()
                    let hasRadius = try reader.u8() != 0
                    let r = hasRadius ? try reader.f64() : nil
                    list.append(DisplayClip(x: cx, y: cy, width: cw, height: ch, radius: r))
                }
                clips = list
            } else {
                clips = nil
            }
            let entity = (baseFlags & (1 << 4)) != 0 ? try readString(&reader, strings) : nil
            let sourceRef = (baseFlags & (1 << 5)) != 0 ? try readString(&reader, strings) : nil
            let origin: DisplayOriginRef?
            if (baseFlags & (1 << 6)) != 0 {
                let oFlags = try reader.u8()
                let file = try readString(&reader, strings)
                let line = (oFlags & (1 << 0)) != 0 ? Int(try reader.i32()) : nil
                let column = (oFlags & (1 << 1)) != 0 ? Int(try reader.i32()) : nil
                let path = (oFlags & (1 << 2)) != 0 ? try readString(&reader, strings) : nil
                let blockId = (oFlags & (1 << 3)) != 0 ? try readString(&reader, strings) : nil
                origin = DisplayOriginRef(file: file, line: line, column: column, path: path, blockId: blockId)
            } else {
                origin = nil
            }
            let feather: Double? = (baseFlags & (1 << 7)) != 0 ? try reader.f64() : nil
            let mask: DisplayMask?
            if (baseFlags & (1 << 8)) != 0 {
                let mFlags = try reader.u8()
                let d = try readString(&reader, strings)
                let kind = (mFlags & (1 << 0)) != 0 ? "alpha" : "path"
                let fillRule: String? = (mFlags & (1 << 1)) != 0 ? ((mFlags & (1 << 2)) != 0 ? "evenodd" : "nonzero") : nil
                mask = DisplayMask(kind: kind, d: d, fillRule: fillRule)
            } else {
                mask = nil
            }
            let shadow: DisplayShadow?
            if (baseFlags & (1 << 9)) != 0 {
                let sFlags = try reader.u8()
                let color = try readString(&reader, strings)
                let offsetX = try reader.f64()
                let offsetY = try reader.f64()
                let blur = try reader.f64()
                let inset: Bool? = (sFlags & (1 << 0)) != 0 ? true : nil
                shadow = DisplayShadow(color: color, offsetX: offsetX, offsetY: offsetY, blur: blur, inset: inset)
            } else {
                shadow = nil
            }

            switch kindCode {
            case 0: // rect
                let f = try reader.u8()
                let fill = (f & (1 << 0)) != 0 ? try readPaint(&reader, strings) : nil
                let stroke = (f & (1 << 1)) != 0 ? try readStroke(&reader, strings) : nil
                let radius = (f & (1 << 2)) != 0 ? try reader.f64() : nil
                let borderBox: Bool? = (f & (1 << 3)) != 0 ? true : nil
                ops.append(DisplayOp(
                    id: id, kind: .rect, bounds: bounds, matrix: matrix, opacity: opacity,
                    blendMode: blendMode, clips: clips, entity: entity, sourceRef: sourceRef,
                    origin: origin, feather: feather, mask: mask, shadow: shadow, fill: fill, stroke: stroke, radius: radius, borderBox: borderBox
                ))
            case 1: // ellipse
                let f = try reader.u8()
                let fill = (f & (1 << 0)) != 0 ? try readPaint(&reader, strings) : nil
                let stroke = (f & (1 << 1)) != 0 ? try readStroke(&reader, strings) : nil
                ops.append(DisplayOp(
                    id: id, kind: .ellipse, bounds: bounds, matrix: matrix, opacity: opacity,
                    blendMode: blendMode, clips: clips, entity: entity, sourceRef: sourceRef,
                    origin: origin, feather: feather, mask: mask, shadow: shadow, fill: fill, stroke: stroke
                ))
            case 2: // path
                let f = try reader.u8()
                let d = try readString(&reader, strings)
                let fill = (f & (1 << 0)) != 0 ? try readPaint(&reader, strings) : nil
                let fillRule: String? = (f & (1 << 1)) != 0 ? ((f & (1 << 2)) != 0 ? "evenodd" : "nonzero") : nil
                let stroke = (f & (1 << 3)) != 0 ? try readStroke(&reader, strings) : nil
                let trimStart = (f & (1 << 4)) != 0 ? try reader.f64() : nil
                let trimEnd = (f & (1 << 5)) != 0 ? try reader.f64() : nil
                let trimOffset = (f & (1 << 6)) != 0 ? try reader.f64() : nil
                ops.append(DisplayOp(
                    id: id, kind: .path, bounds: bounds, matrix: matrix, opacity: opacity,
                    blendMode: blendMode, clips: clips, entity: entity, sourceRef: sourceRef,
                    origin: origin, feather: feather, mask: mask, shadow: shadow, fill: fill, stroke: stroke,
                    d: d, fillRule: fillRule, trimStart: trimStart, trimEnd: trimEnd, trimOffset: trimOffset
                ))
            case 3: // image
                let f = try reader.u8()
                let fitIdx = Int(f & 0x03)
                let fit = fitIdx < imageFits.count ? imageFits[fitIdx] : "cover"
                let pixelArt: Bool? = (f & (1 << 2)) != 0 ? ((f & (1 << 3)) != 0) : nil
                let asset = try readString(&reader, strings)
                let radius = (f & (1 << 4)) != 0 ? try reader.f64() : nil
                ops.append(DisplayOp(
                    id: id, kind: .image, bounds: bounds, matrix: matrix, opacity: opacity,
                    blendMode: blendMode, clips: clips, entity: entity, sourceRef: sourceRef,
                    origin: origin, feather: feather, mask: mask, shadow: shadow, radius: radius,
                    asset: asset, fit: fit, pixelArt: pixelArt
                ))
            case 4: // text
                let f = try reader.u8()
                let fontStyle = (f & 1) != 0 ? "italic" : "normal"
                let alignIdx = Int((f >> 1) & 0x03)
                let align = alignIdx < textAligns.count ? textAligns[alignIdx] : "left"
                let metricsExact = (f & (1 << 3)) != 0
                let hasLetterSpacing = (f & (1 << 4)) != 0
                let hasRuns = (f & (1 << 5)) != 0
                let fontFamily = try readString(&reader, strings)
                let fontSize = try reader.f64()
                let fontWeight = Double(try reader.i32())
                let letterSpacing = hasLetterSpacing ? try reader.f64() : nil
                let lineHeight = try reader.f64()
                let color = try readString(&reader, strings)
                let lineCount = try reader.varint()
                var lines: [DisplayTextLine] = []
                lines.reserveCapacity(lineCount)
                for _ in 0..<lineCount {
                    let lineText = try readString(&reader, strings)
                    let lx = try reader.f64()
                    let ly = try reader.f64()
                    let baselineY = try reader.f64()
                    let lw = try reader.f64()
                    var runs: [DisplayTextRun]? = nil
                    if hasRuns {
                        let runCount = try reader.varint()
                        if runCount > 0 {
                            var list: [DisplayTextRun] = []
                            list.reserveCapacity(runCount)
                            for _ in 0..<runCount {
                                let rFlags = try reader.u8()
                                let rText = try readString(&reader, strings)
                                let rx = try reader.f64()
                                let rw = try reader.f64()
                                let rColor = (rFlags & (1 << 0)) != 0 ? try readString(&reader, strings) : nil
                                let rWeight = (rFlags & (1 << 1)) != 0 ? Double(try reader.i32()) : nil
                                let rStyle: String? = (rFlags & (1 << 2)) != 0 ? ((rFlags & (1 << 3)) != 0 ? "italic" : "normal") : nil
                                let rSize = (rFlags & (1 << 4)) != 0 ? try reader.f64() : nil
                                list.append(DisplayTextRun(
                                    text: rText, x: rx, width: rw, color: rColor,
                                    fontWeight: rWeight, fontStyle: rStyle, fontSize: rSize
                                ))
                            }
                            runs = list
                        }
                    }
                    lines.append(DisplayTextLine(
                        text: lineText, x: lx, y: ly, baselineY: baselineY, width: lw, runs: runs
                    ))
                }
                ops.append(DisplayOp(
                    id: id, kind: .text, bounds: bounds, matrix: matrix, opacity: opacity,
                    blendMode: blendMode, clips: clips, entity: entity, sourceRef: sourceRef,
                    origin: origin, feather: feather, mask: mask, shadow: shadow, lines: lines, fontFamily: fontFamily,
                    fontSize: fontSize, fontWeight: fontWeight, fontStyle: fontStyle,
                    letterSpacing: letterSpacing, lineHeight: lineHeight, align: align,
                    color: color, metricsExact: metricsExact
                ))
            case 5: // video
                let f = try reader.u8()
                let fitIdx = Int(f & 0x03)
                let fit = fitIdx < imageFits.count ? imageFits[fitIdx] : "cover"
                let asset = try readString(&reader, strings)
                let radius = (f & (1 << 2)) != 0 ? try reader.f64() : nil
                let atSeconds = (f & (1 << 3)) != 0 ? try reader.f64() : nil
                ops.append(DisplayOp(
                    id: id, kind: .video, bounds: bounds, matrix: matrix, opacity: opacity,
                    blendMode: blendMode, clips: clips, entity: entity, sourceRef: sourceRef,
                    origin: origin, feather: feather, mask: mask, shadow: shadow, radius: radius,
                    asset: asset, fit: fit, atSeconds: atSeconds
                ))
            default:
                throw SuperImgError.invalidFrame("Unknown DisplayOp binary kind code: \(kindCode)")
            }
        }

        let anchorCount = try reader.varint()
        var anchors: [DisplayAnchor] = []
        anchors.reserveCapacity(anchorCount)
        for _ in 0..<anchorCount {
            anchors.append(DisplayAnchor(
                entity: try readString(&reader, strings),
                name: try readString(&reader, strings),
                x: try reader.f64(),
                y: try reader.f64()
            ))
        }

        let issueCount = try reader.varint()
        var issues: [DisplayListIssue] = []
        issues.reserveCapacity(issueCount)
        for _ in 0..<issueCount {
            let hasNodeId = try reader.u8() != 0
            let nodeId = hasNodeId ? try readString(&reader, strings) : nil
            let code = try readString(&reader, strings)
            let message = try readString(&reader, strings)
            issues.append(DisplayListIssue(nodeId: nodeId, code: code, message: message))
        }

        let frame = DisplayListFrame(
            kind: "@foxworth/superimg/display-list",
            schemaVersion: 1,
            width: width,
            height: height,
            ops: ops,
            anchors: anchors,
            issues: issues
        )
        try frame.validate()
        return frame
    }

    private static func readString(_ r: inout Reader, _ strings: [String]) throws -> String {
        let idx = try r.varint()
        guard idx < strings.count else {
            throw SuperImgError.invalidFrame("DisplayList binary string index out of bounds: \(idx)")
        }
        return strings[idx]
    }

    private static func readPaint(_ r: inout Reader, _ strings: [String]) throws -> DisplayPaint {
        switch try r.u8() {
        case 1:
            return .solid(color: try readString(&r, strings))
        case 2:
            let x1 = try r.f64(), y1 = try r.f64(), x2 = try r.f64(), y2 = try r.f64()
            let count = try r.varint()
            var stops: [DisplayGradientStop] = []
            stops.reserveCapacity(count)
            for _ in 0..<count {
                stops.append(DisplayGradientStop(color: try readString(&r, strings), offset: try r.f64()))
            }
            return .linearGradient(x1: x1, y1: y1, x2: x2, y2: y2, stops: stops)
        case 3:
            let cx = try r.f64(), cy = try r.f64(), radius = try r.f64()
            let count = try r.varint()
            var stops: [DisplayGradientStop] = []
            stops.reserveCapacity(count)
            for _ in 0..<count {
                stops.append(DisplayGradientStop(color: try readString(&r, strings), offset: try r.f64()))
            }
            return .radialGradient(cx: cx, cy: cy, r: radius, stops: stops)
        default:
            throw SuperImgError.invalidFrame("Unknown DisplayPaint binary tag")
        }
    }

    private static func readStroke(_ r: inout Reader, _ strings: [String]) throws -> DisplayStroke {
        let color = try readString(&r, strings)
        let width = try r.f64()
        let flags = try r.u8()
        let capCode = Int(flags & 0x03)
        let joinCode = Int((flags >> 2) & 0x03)
        let lineCap = (1...3).contains(capCode) ? lineCaps[capCode - 1] : nil
        let lineJoin = (1...3).contains(joinCode) ? lineJoins[joinCode - 1] : nil
        var dashArray: [Double]?
        if (flags & (1 << 4)) != 0 {
            let len = try r.varint()
            var list: [Double] = []
            list.reserveCapacity(len)
            for _ in 0..<len { list.append(try r.f64()) }
            dashArray = list
        }
        let dashOffset = (flags & (1 << 5)) != 0 ? try r.f64() : nil
        return DisplayStroke(
            color: color,
            width: width,
            lineCap: lineCap,
            lineJoin: lineJoin,
            dashArray: dashArray,
            dashOffset: dashOffset
        )
    }

    private struct Reader {
        let bytes: UnsafeRawBufferPointer
        var pos: Int = 0

        mutating func u8() throws -> UInt8 {
            guard pos < bytes.count else { throw SuperImgError.invalidFrame("Unexpected EOF in SIDL") }
            defer { pos += 1 }
            return bytes[pos]
        }

        // SIDL packs numbers directly after variable-length fields.
        mutating func integer<T: FixedWidthInteger & BitwiseCopyable>(_ type: T.Type) throws -> T {
            let size = MemoryLayout<T>.size
            guard size <= bytes.count - pos else { throw SuperImgError.invalidFrame("Unexpected EOF in SIDL") }
            defer { pos += size }
            return T(littleEndian: bytes.loadUnaligned(fromByteOffset: pos, as: type))
        }

        mutating func u16() throws -> UInt16 { try integer(UInt16.self) }
        mutating func i32() throws -> Int32 { try integer(Int32.self) }
        mutating func f64() throws -> Double { Double(bitPattern: try integer(UInt64.self)) }

        mutating func varint() throws -> Int {
            var result: UInt64 = 0
            var shift: UInt64 = 0
            while true {
                let b = try u8()
                result |= UInt64(b & 0x7F) << shift
                if (b & 0x80) == 0 { return Int(result) }
                shift += 7
                if shift > 35 { throw SuperImgError.invalidFrame("SIDL varint overflow") }
            }
        }

        mutating func slice(_ count: Int) throws -> UnsafeRawBufferPointer {
            guard count >= 0, count <= bytes.count - pos else {
                throw SuperImgError.invalidFrame("Unexpected EOF in SIDL slice")
            }
            let out = UnsafeRawBufferPointer(rebasing: bytes[pos..<(pos + count)])
            pos += count
            return out
        }
    }
}
