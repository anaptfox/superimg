import CoreGraphics
#if canImport(CoreImage)
import CoreImage
#endif
import CoreText
import Foundation
import ImageIO
import UniformTypeIdentifiers

public struct SuperImgImageAsset: Sendable {
    public let image: CGImage
    public let pixelArt: Bool

    public init(image: CGImage, pixelArt: Bool = false) {
        self.image = image
        self.pixelArt = pixelArt
    }
}

public struct SuperImgGraphicsRenderer: Sendable {
    private static let sRGBColorSpace = CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB()

    public static func render(
        _ frame: DisplayListFrame,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        scale: CGFloat = 1
    ) throws -> CGImage {
        try frame.validate()
        let pixelWidth = Int(ceil(frame.width * Double(scale)))
        let pixelHeight = Int(ceil(frame.height * Double(scale)))
        guard pixelWidth > 0, pixelHeight > 0,
              let context = CGContext(
                  data: nil,
                  width: pixelWidth,
                  height: pixelHeight,
                  bitsPerComponent: 8,
                  bytesPerRow: pixelWidth * 4,
                  space: sRGBColorSpace,
                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              ) else {
            throw SuperImgError.invalidFrame("Unable to create bitmap context")
        }
        context.scaleBy(x: scale, y: scale)
        try draw(frame, in: context, assets: assets, videoProvider: videoProvider, flipY: true)
        guard let image = context.makeImage() else {
            throw SuperImgError.invalidFrame("Unable to create image from context")
        }
        return image
    }

    public static func renderPNG(
        _ frame: DisplayListFrame,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        scale: CGFloat = 1
    ) throws -> Data {
        let image = try render(frame, assets: assets, videoProvider: videoProvider, scale: scale)
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else {
            throw SuperImgError.invalidFrame("Unable to encode PNG")
        }
        CGImageDestinationAddImage(dest, image, nil)
        guard CGImageDestinationFinalize(dest) else {
            throw SuperImgError.invalidFrame("Unable to finalize PNG")
        }
        return data as Data
    }

    public static func draw(
        _ frame: DisplayListFrame,
        in context: CGContext,
        assets: [String: SuperImgImageAsset] = [:],
        videoProvider: SuperImgVideoFrameProvider? = nil,
        flipY: Bool = true
    ) throws {
        try frame.validate()
        context.saveGState()
        defer { context.restoreGState() }

        if flipY {
            context.translateBy(x: 0, y: CGFloat(frame.height))
            context.scaleBy(x: 1, y: -1)
        }

        for op in frame.ops {
            let opacity = op.opacity ?? 1
            if opacity <= 0 { continue }

            context.saveGState()
            defer { context.restoreGState() }

            for clip in op.clips ?? [] {
                let rect = clip.rect
                if let radius = clip.radius, radius > 0 {
                    let r = min(CGFloat(radius), min(rect.width, rect.height) / 2)
                    context.addPath(CGPath(roundedRect: rect, cornerWidth: r, cornerHeight: r, transform: nil))
                } else {
                    context.addRect(rect)
                }
                context.clip()
            }

            if let matrix = op.matrix {
                context.concatenate(matrix.affine)
            }

            let bounds = op.bounds.cgRect

            if let mask = op.mask, let parsedMask = try? SVGPathParser.parse(mask.d) {
                var maskTranslate = CGAffineTransform(translationX: bounds.minX, y: bounds.minY)
                let positionedMask = parsedMask.copy(using: &maskTranslate) ?? parsedMask
                let rule: CGPathFillRule = mask.fillRule == "evenodd" ? .evenOdd : .winding
                if mask.kind == "alpha",
                   let alphaMask = renderAlphaMask(path: positionedMask, bounds: bounds, fillRule: rule) {
                    context.clip(to: bounds, mask: alphaMask)
                } else {
                    context.addPath(positionedMask)
                    context.clip(using: rule)
                }
            }

            if let shadow = op.shadow, shadow.inset != true {
                let sy = flipY ? -CGFloat(shadow.offsetY) : CGFloat(shadow.offsetY)
                context.setShadow(
                    offset: CGSize(width: CGFloat(shadow.offsetX), height: sy),
                    blur: CGFloat(shadow.blur),
                    color: cgColor(shadow.color)
                )
            }

            context.setAlpha(CGFloat(opacity))
            switch op.blendMode ?? .normal {
            case .normal: context.setBlendMode(.normal)
            case .multiply: context.setBlendMode(.multiply)
            case .screen: context.setBlendMode(.screen)
            case .overlay: context.setBlendMode(.overlay)
            }

            switch op.kind {
            case .rect, .ellipse, .path:
                let path: CGPath
                if op.kind == .ellipse {
                    path = CGPath(ellipseIn: bounds, transform: nil)
                } else if op.kind == .path, let d = op.d {
                    path = try SVGPathParser.parse(d)
                } else if let radius = op.radius, radius > 0 {
                    let r = min(CGFloat(radius), min(bounds.width, bounds.height) / 2)
                    path = CGPath(roundedRect: bounds, cornerWidth: r, cornerHeight: r, transform: nil)
                } else {
                    path = CGPath(rect: bounds, transform: nil)
                }

                if let feather = op.feather, feather > 0,
                   drawFeatheredVector(
                       path: path,
                       bounds: bounds,
                       fill: op.fill,
                       fillRule: op.fillRule,
                       stroke: op.stroke,
                       trimStart: op.trimStart,
                       trimEnd: op.trimEnd,
                       trimOffset: op.trimOffset,
                       feather: feather,
                       in: context
                   ) {
                    // Rendered via offscreen CoreImage Gaussian blur
                } else {
                    if let fill = op.fill {
                        fillPaint(fill, in: context, bounds: bounds, path: path, fillRule: op.fillRule)
                    }
                    if let stroke = op.stroke {
                        let strokeTargetPath: CGPath
                        if op.kind == .rect, op.borderBox == true, stroke.width > 0 {
                            let half = CGFloat(stroke.width) / 2.0
                            let insetBounds = bounds.insetBy(dx: half, dy: half)
                            if insetBounds.width > 0, insetBounds.height > 0 {
                                if let radius = op.radius, radius > 0 {
                                    let r = max(0, min(CGFloat(radius) - half, min(insetBounds.width, insetBounds.height) / 2))
                                    strokeTargetPath = r > 0
                                        ? CGPath(roundedRect: insetBounds, cornerWidth: r, cornerHeight: r, transform: nil)
                                        : CGPath(rect: insetBounds, transform: nil)
                                } else {
                                    strokeTargetPath = CGPath(rect: insetBounds, transform: nil)
                                }
                            } else {
                                strokeTargetPath = path
                            }
                        } else {
                            strokeTargetPath = path
                        }
                        strokePath(
                            strokeTargetPath,
                            stroke: stroke,
                            trimStart: op.trimStart,
                            trimEnd: op.trimEnd,
                            trimOffset: op.trimOffset,
                            in: context
                        )
                    }
                }

            case .image:
                guard let name = op.asset, let asset = assets[name] else {
                    throw SuperImgError.missingAsset(op.asset ?? op.id)
                }
                drawImage(asset.image, pixelArt: asset.pixelArt || op.pixelArt == true, in: bounds, fit: op.fit ?? "fill", radius: op.radius, context: context)

            case .video:
                if let name = op.asset,
                   let videoFrame = videoProvider?.frameImage(forAsset: name, atSeconds: op.atSeconds, preferLiveStream: true) {
                    drawImage(videoFrame, pixelArt: op.pixelArt == true, in: bounds, fit: op.fit ?? "cover", radius: op.radius, context: context)
                } else if let name = op.asset, let asset = assets[name] {
                    drawImage(asset.image, pixelArt: asset.pixelArt || op.pixelArt == true, in: bounds, fit: op.fit ?? "cover", radius: op.radius, context: context)
                } else {
                    // Graceful posterless video frame slot when no video asset/stream is bound.
                    let rectPath: CGPath
                    if let radius = op.radius, radius > 0 {
                        let r = min(CGFloat(radius), min(bounds.width, bounds.height) / 2)
                        rectPath = CGPath(roundedRect: bounds, cornerWidth: r, cornerHeight: r, transform: nil)
                    } else {
                        rectPath = CGPath(rect: bounds, transform: nil)
                    }
                    context.setFillColor(cgColor("#0f172a"))
                    context.addPath(rectPath)
                    context.fillPath()
                }

            case .text:
                let baseFont = fontFor(op)
                let baseColor = cgColor(op.color ?? "#000000")
                let kern = CGFloat(op.letterSpacing ?? 0)
                context.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
                for line in op.lines ?? [] {
                    if let runs = line.runs, !runs.isEmpty {
                        for run in runs {
                            let runFont = fontFor(
                                family: op.fontFamily ?? "",
                                size: CGFloat(run.fontSize ?? op.fontSize ?? 16),
                                weight: run.fontWeight ?? op.fontWeight ?? 400,
                                italic: (run.fontStyle ?? op.fontStyle) == "italic"
                            )
                            let runColor = run.color.map(cgColor) ?? baseColor
                            let runAttrs: [CFString: Any] = [
                                kCTFontAttributeName: runFont,
                                kCTForegroundColorAttributeName: runColor,
                                kCTKernAttributeName: kern,
                            ]
                            let attrStr = CFAttributedStringCreate(nil, run.text as CFString, runAttrs as CFDictionary)!
                            let ctLine = CTLineCreateWithAttributedString(attrStr)
                            context.textPosition = CGPoint(x: run.x, y: line.baselineY)
                            CTLineDraw(ctLine, context)
                        }
                    } else {
                        let attrs: [CFString: Any] = [
                            kCTFontAttributeName: baseFont,
                            kCTForegroundColorAttributeName: baseColor,
                            kCTKernAttributeName: kern,
                        ]
                        let attrStr = CFAttributedStringCreate(nil, line.text as CFString, attrs as CFDictionary)!
                        let ctLine = CTLineCreateWithAttributedString(attrStr)
                        context.textPosition = CGPoint(x: line.x, y: line.baselineY)
                        CTLineDraw(ctLine, context)
                    }
                }
            }
        }
    }

    private static func drawImage(
        _ image: CGImage,
        pixelArt: Bool,
        in bounds: CGRect,
        fit: String,
        radius: Double?,
        context: CGContext
    ) {
        context.saveGState()
        defer { context.restoreGState() }
        if let radius, radius > 0 {
            let r = min(CGFloat(radius), min(bounds.width, bounds.height) / 2)
            context.addPath(CGPath(roundedRect: bounds, cornerWidth: r, cornerHeight: r, transform: nil))
            context.clip()
        } else {
            context.clip(to: bounds)
        }
        context.interpolationQuality = pixelArt ? .none : .high

        let iw = CGFloat(image.width)
        let ih = CGFloat(image.height)
        var dest = bounds
        if fit != "fill", iw > 0, ih > 0 {
            let sx = bounds.width / iw
            let sy = bounds.height / ih
            let s = fit == "cover" ? max(sx, sy) : min(sx, sy)
            dest = CGRect(
                x: bounds.midX - (iw * s) / 2,
                y: bounds.midY - (ih * s) / 2,
                width: iw * s,
                height: ih * s
            )
        }
        context.translateBy(x: 0, y: dest.minY + dest.maxY)
        context.scaleBy(x: 1, y: -1)
        context.draw(image, in: dest)
    }

    private static func renderAlphaMask(path: CGPath, bounds: CGRect, fillRule: CGPathFillRule) -> CGImage? {
        let w = Int(ceil(bounds.width))
        let h = Int(ceil(bounds.height))
        guard w > 0, h > 0, w <= 4096, h <= 4096,
              let maskCtx = CGContext(
                  data: nil,
                  width: w,
                  height: h,
                  bitsPerComponent: 8,
                  bytesPerRow: w,
                  space: CGColorSpaceCreateDeviceGray(),
                  bitmapInfo: CGImageAlphaInfo.none.rawValue
              ) else {
            return nil
        }
        maskCtx.setFillColor(gray: 0, alpha: 1)
        maskCtx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        maskCtx.translateBy(x: -bounds.minX, y: CGFloat(h) + bounds.minY)
        maskCtx.scaleBy(x: 1, y: -1)
        maskCtx.setFillColor(gray: 1, alpha: 1)
        maskCtx.addPath(path)
        maskCtx.fillPath(using: fillRule)
        return maskCtx.makeImage()
    }

    private static func cgColor(_ hex: String) -> CGColor {
        let value = SuperImgFrame.rgba(hex) ?? 0
        return CGColor(
            colorSpace: sRGBColorSpace,
            components: [
                CGFloat((value >> 24) & 255) / 255,
                CGFloat((value >> 16) & 255) / 255,
                CGFloat((value >> 8) & 255) / 255,
                CGFloat(value & 255) / 255,
            ]
        )!
    }

    private static func fillPaint(
        _ paint: DisplayPaint,
        in context: CGContext,
        bounds: CGRect,
        path: CGPath,
        fillRule: String?
    ) {
        let rule: CGPathFillRule = fillRule == "evenodd" ? .evenOdd : .winding
        context.saveGState()
        defer { context.restoreGState() }
        switch paint {
        case .solid(let hex):
            context.setFillColor(cgColor(hex))
            context.addPath(path)
            context.fillPath(using: rule)
        case .linearGradient(let x1, let y1, let x2, let y2, let stops):
            context.addPath(path)
            context.clip(using: rule)
            let start = CGPoint(x: bounds.minX + bounds.width * x1, y: bounds.minY + bounds.height * y1)
            let end = CGPoint(x: bounds.minX + bounds.width * x2, y: bounds.minY + bounds.height * y2)
            drawGradient(stops: stops, in: context, start: start, end: end, radius: 0)
        case .radialGradient(let cx, let cy, let r, let stops):
            context.addPath(path)
            context.clip(using: rule)
            let center = CGPoint(x: bounds.minX + bounds.width * cx, y: bounds.minY + bounds.height * cy)
            drawGradient(stops: stops, in: context, start: center, end: center, radius: CGFloat(r) * max(bounds.width, bounds.height))
        }
    }

    private static func drawGradient(
        stops: [DisplayGradientStop],
        in context: CGContext,
        start: CGPoint,
        end: CGPoint,
        radius: CGFloat
    ) {
        let colors = stops.map { cgColor($0.color) } as CFArray
        let locations = stops.map { CGFloat($0.offset) }
        guard let gradient = CGGradient(
            colorsSpace: sRGBColorSpace,
            colors: colors,
            locations: locations
        ) else { return }
        if radius > 0 {
            context.drawRadialGradient(
                gradient,
                startCenter: start,
                startRadius: 0,
                endCenter: end,
                endRadius: radius,
                options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]
            )
        } else {
            context.drawLinearGradient(
                gradient,
                start: start,
                end: end,
                options: [.drawsBeforeStartLocation, .drawsAfterEndLocation]
            )
        }
    }

    private static func drawFeatheredVector(
        path: CGPath,
        bounds: CGRect,
        fill: DisplayPaint?,
        fillRule: String?,
        stroke: DisplayStroke?,
        trimStart: Double?,
        trimEnd: Double?,
        trimOffset: Double?,
        feather: Double,
        in context: CGContext
    ) -> Bool {
        #if canImport(CoreImage)
        let pad = ceil(CGFloat(feather) * 3.0) + CGFloat(stroke?.width ?? 0)
        let shapeBox = path.boundingBoxOfPath.union(bounds)
        let expanded = shapeBox.insetBy(dx: -pad, dy: -pad).integral
        let w = Int(expanded.width)
        let h = Int(expanded.height)
        guard w > 0, h > 0, w <= 4096, h <= 4096,
              let offscreen = CGContext(
                  data: nil,
                  width: w,
                  height: h,
                  bitsPerComponent: 8,
                  bytesPerRow: w * 4,
                  space: sRGBColorSpace,
                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
              ) else {
            return false
        }
        offscreen.translateBy(x: -expanded.minX, y: -expanded.minY)
        if let fill {
            fillPaint(fill, in: offscreen, bounds: bounds, path: path, fillRule: fillRule)
        }
        if let stroke {
            strokePath(path, stroke: stroke, trimStart: trimStart, trimEnd: trimEnd, trimOffset: trimOffset, in: offscreen)
        }
        guard let rawImage = offscreen.makeImage() else { return false }
        let ciInput = CIImage(cgImage: rawImage)
        guard let blur = CIFilter(name: "CIGaussianBlur") else { return false }
        blur.setValue(ciInput, forKey: kCIInputImageKey)
        blur.setValue(feather, forKey: kCIInputRadiusKey)
        guard let output = blur.outputImage else { return false }
        let ciCtx = CIContext(options: [.workingColorSpace: sRGBColorSpace])
        let cropRect = CGRect(x: 0, y: 0, width: w, height: h)
        guard let blurred = ciCtx.createCGImage(output, from: cropRect) else { return false }
        context.saveGState()
        context.translateBy(x: 0, y: expanded.minY + expanded.maxY)
        context.scaleBy(x: 1, y: -1)
        context.draw(blurred, in: expanded)
        context.restoreGState()
        return true
        #else
        return false
        #endif
    }

    private static func strokePath(
        _ path: CGPath,
        stroke: DisplayStroke,
        trimStart: Double? = nil,
        trimEnd: Double? = nil,
        trimOffset: Double? = nil,
        in context: CGContext
    ) {
        context.addPath(path)
        context.setStrokeColor(cgColor(stroke.color))
        context.setLineWidth(CGFloat(stroke.width))
        context.setLineCap(stroke.lineCap == "round" ? .round : stroke.lineCap == "square" ? .square : .butt)
        context.setLineJoin(stroke.lineJoin == "round" ? .round : stroke.lineJoin == "bevel" ? .bevel : .miter)
        if let dashes = stroke.dashArray, !dashes.isEmpty {
            context.setLineDash(phase: CGFloat(stroke.dashOffset ?? 0), lengths: dashes.map { CGFloat($0) })
        } else if trimStart != nil || trimEnd != nil || trimOffset != nil {
            let start = max(0.0, min(1.0, trimStart ?? 0.0))
            let end = max(0.0, min(1.0, trimEnd ?? 1.0))
            let lo = min(start, end)
            let hi = max(start, end)
            let visible = max(0.0, hi - lo)
            if visible <= 1e-6 {
                return
            }
            if visible < 1.0 - 1e-6 {
                let totalLen = approximatePathLength(path)
                if totalLen > 0 {
                    let offset = trimOffset ?? 0.0
                    let s = ((lo + offset).truncatingRemainder(dividingBy: 1.0) + 1.0).truncatingRemainder(dividingBy: 1.0)
                    if s + visible <= 1.0 + 1e-9 {
                        let gap = 2.0
                        let period = visible + gap
                        let dashOffset = s <= 1e-9 ? 0.0 : period - s
                        context.setLineDash(
                            phase: CGFloat(dashOffset * totalLen),
                            lengths: [CGFloat(visible * totalLen), CGFloat(gap * totalLen)]
                        )
                    } else {
                        let gap = max(0.0, 1.0 - visible)
                        let dashOffset = ((1.0 - s).truncatingRemainder(dividingBy: 1.0) + 1.0).truncatingRemainder(dividingBy: 1.0)
                        context.setLineDash(
                            phase: CGFloat(dashOffset * totalLen),
                            lengths: [CGFloat(visible * totalLen), CGFloat(gap * totalLen)]
                        )
                    }
                }
            }
        }
        context.strokePath()
    }

    private static func approximatePathLength(_ path: CGPath) -> Double {
        var total = 0.0
        var current = CGPoint.zero
        var start = CGPoint.zero
        path.applyWithBlock { elementPtr in
            let el = elementPtr.pointee
            switch el.type {
            case .moveToPoint:
                current = el.points[0]
                start = current
            case .addLineToPoint:
                let p = el.points[0]
                total += hypot(Double(p.x - current.x), Double(p.y - current.y))
                current = p
            case .addQuadCurveToPoint:
                let ctrl = el.points[0]
                let end = el.points[1]
                var prev = current
                for i in 1...16 {
                    let t = CGFloat(i) / 16.0
                    let mt = 1.0 - t
                    let x = mt * mt * current.x + 2 * mt * t * ctrl.x + t * t * end.x
                    let y = mt * mt * current.y + 2 * mt * t * ctrl.y + t * t * end.y
                    total += hypot(Double(x - prev.x), Double(y - prev.y))
                    prev = CGPoint(x: x, y: y)
                }
                current = end
            case .addCurveToPoint:
                let c1 = el.points[0]
                let c2 = el.points[1]
                let end = el.points[2]
                var prev = current
                for i in 1...24 {
                    let t = CGFloat(i) / 24.0
                    let mt = 1.0 - t
                    let x = mt * mt * mt * current.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * end.x
                    let y = mt * mt * mt * current.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * end.y
                    total += hypot(Double(x - prev.x), Double(y - prev.y))
                    prev = CGPoint(x: x, y: y)
                }
                current = end
            case .closeSubpath:
                total += hypot(Double(start.x - current.x), Double(start.y - current.y))
                current = start
            @unknown default:
                break
            }
        }
        return total
    }

    private static func fontFor(_ op: DisplayOp) -> CTFont {
        fontFor(
            family: op.fontFamily ?? "",
            size: CGFloat(op.fontSize ?? 16),
            weight: op.fontWeight ?? 400,
            italic: op.fontStyle == "italic"
        )
    }

    private static func fontFor(family: String, size: CGFloat, weight weightValue: Double, italic isItalic: Bool) -> CTFont {
        let names = family
            .split(separator: ",")
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines).trimmingCharacters(in: CharacterSet(charactersIn: "\"'")) }
            .filter { !$0.isEmpty }

        for name in names {
            if ["system-ui", "sans-serif", "ui-sans-serif"].contains(name.lowercased()) {
                return systemFont(size: size, weight: weightValue, italic: isItalic, monospace: false)
            }
            if ["ui-monospace", "monospace"].contains(name.lowercased()) {
                return systemFont(size: size, weight: weightValue, italic: isItalic, monospace: true)
            }
            let traits: [CFString: Any] = [
                kCTFontWeightTrait: ctFontWeight(from: weightValue),
            ]
            let desc = CTFontDescriptorCreateWithAttributes([
                kCTFontFamilyNameAttribute: name as CFString,
                kCTFontTraitsAttribute: traits as CFDictionary,
            ] as CFDictionary)
            let candidate = CTFontCreateWithFontDescriptor(desc, size, nil)
            let resolvedFamily = (CTFontCopyFamilyName(candidate) as String).lowercased()
            if resolvedFamily == name.lowercased() {
                var resolved = candidate
                var desiredTraits: CTFontSymbolicTraits = []
                if weightValue >= 600 { desiredTraits.insert(.traitBold) }
                if isItalic { desiredTraits.insert(.traitItalic) }
                if !desiredTraits.isEmpty,
                   let styled = CTFontCreateCopyWithSymbolicTraits(resolved, size, nil, desiredTraits, desiredTraits) {
                    resolved = styled
                }
                return resolved
            }
        }
        return systemFont(size: size, weight: weightValue, italic: isItalic, monospace: false)
    }

    private static func systemFont(size: CGFloat, weight: Double, italic: Bool, monospace: Bool) -> CTFont {
        let base: CTFont
        if monospace {
            base = CTFontCreateWithName("Menlo" as CFString, size, nil)
        } else {
            let uiFont = CTFontCreateUIFontForLanguage(.system, size, nil)
                ?? CTFontCreateWithName("Helvetica" as CFString, size, nil)
            let traits: [CFString: Any] = [kCTFontWeightTrait: ctFontWeight(from: weight)]
            let desc = CTFontDescriptorCreateCopyWithAttributes(
                CTFontCopyFontDescriptor(uiFont),
                [kCTFontTraitsAttribute: traits as CFDictionary] as CFDictionary
            )
            base = CTFontCreateWithFontDescriptor(desc, size, nil)
        }
        if italic, let italicFont = CTFontCreateCopyWithSymbolicTraits(base, size, nil, .traitItalic, .traitItalic) {
            return italicFont
        }
        return base
    }

    private static func ctFontWeight(from cssWeight: Double) -> CGFloat {
        switch cssWeight {
        case ..<250: return -0.6
        case ..<350: return -0.4
        case ..<450: return 0.0
        case ..<550: return 0.23
        case ..<650: return 0.3
        case ..<750: return 0.4
        case ..<850: return 0.56
        default: return 0.62
        }
    }
}
