import CoreGraphics
import Foundation

/// Each instance is a local-space capsule. Their union implements round caps
/// and joins, provided the overlapping interiors are opaque.
enum GPUStroke {
    static func segments(_ op: DisplayOp) throws -> [SIMD4<Float>]? {
        guard op.kind == .path, let d = op.d, op.fill == nil,
              op.mask == nil, op.shadow == nil, (op.feather ?? 0) == 0,
              (op.opacity ?? 1) == 1, let stroke = op.stroke,
              stroke.width > 0, stroke.lineCap == "round",
              stroke.dashArray?.isEmpty != false,
              let color = SuperImgFrame.rgba(stroke.color), color & 255 == 255
        else { return nil }

        var path = try SVGPathParser.parse(d)
        let start = max(0, min(1, op.trimStart ?? 0))
        let end = max(0, min(1, op.trimEnd ?? 1))
        let visible = abs(end - start)
        guard visible > 1e-6 else { return [] }
        if visible < 1 - 1e-6 {
            // Dash the original curves before tessellation so the cap tracks
            // the same path length and phase as GraphicsRenderer.strokePath.
            let length = SuperImgGraphicsRenderer.approximatePathLength(path)
            guard length > 0 else { return [] }
            let offset = min(start, end) + (op.trimOffset ?? 0)
            let s = offset - floor(offset)
            let gap = s + visible <= 1 + 1e-9 ? 2 : 1 - visible
            let phase = s <= 1e-9 ? 0 : visible + gap - s
            path = path.copy(dashingWithPhase: phase * length, lengths: [visible * length, gap * length])
        }

        var instances: [SIMD4<Float>] = []
        var first = CGPoint.zero
        var current = CGPoint.zero
        var firstDirection: CGVector?
        var previous: CGVector?
        var supported = true
        func checkJoin(_ incoming: CGVector?, _ outgoing: CGVector?) {
            guard stroke.lineJoin != "round", let a = incoming, let b = outgoing else { return }
            // Allow smooth curves with implicit miter joins. Sharp corners
            // require a different join mesh, so preserve their CG rendering.
            if a.dx * b.dx + a.dy * b.dy < 0.995 { supported = false }
        }
        func line(to p: CGPoint) {
            let dx = p.x - current.x, dy = p.y - current.y
            let length = hypot(dx, dy)
            guard length > 0 else { return }
            let direction = CGVector(dx: dx / length, dy: dy / length)
            checkJoin(previous, direction)
            if firstDirection == nil { firstDirection = direction }
            previous = direction
            let segment = SIMD4(Float(current.x), Float(current.y), Float(p.x), Float(p.y))
            // A very short segment can collapse at GPU precision.
            if segment.x != segment.z || segment.y != segment.w {
                instances.append(segment)
            }
            current = p
        }
        path.flattened(threshold: 0.05).applyWithBlock { pointer in
            let element = pointer.pointee
            switch element.type {
            case .moveToPoint:
                first = element.points[0]
                current = first
                firstDirection = nil
                previous = nil
            case .addLineToPoint:
                line(to: element.points[0])
            case .closeSubpath:
                line(to: first)
                checkJoin(previous, firstDirection)
            default:
                supported = false
            }
        }
        return supported && !instances.isEmpty ? instances : nil
    }
}
