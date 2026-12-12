import CoreGraphics
import Foundation

public struct DisplayMatrix: Decodable, Equatable, Hashable, Sendable {
    public let a,b,c,d,e,f: Double
    public var affine: CGAffineTransform { .init(a:a,b:b,c:c,d:d,tx:e,ty:f) }
    public init(a: Double, b: Double, c: Double, d: Double, e: Double, f: Double) {
        self.a = a; self.b = b; self.c = c; self.d = d; self.e = e; self.f = f
    }
}
public struct DisplayRect: Decodable, Equatable, Hashable, Sendable {
    public let x,y,width,height: Double
    public var cgRect: CGRect { CGRect(x:x,y:y,width:width,height:height) }
    public init(x: Double, y: Double, width: Double, height: Double) {
        self.x = x; self.y = y; self.width = width; self.height = height
    }
}
public struct DisplayGradientStop: Decodable, Equatable, Hashable, Sendable {
    public let color: String
    public let offset: Double
    public init(color: String, offset: Double) {
        self.color = color; self.offset = offset
    }
}
public enum DisplayPaint: Decodable, Equatable, Hashable, Sendable {
    case solid(color:String), linearGradient(x1:Double,y1:Double,x2:Double,y2:Double,stops:[DisplayGradientStop]), radialGradient(cx:Double,cy:Double,r:Double,stops:[DisplayGradientStop])
    private enum K:String,CodingKey { case kind,color,x1,y1,x2,y2,stops,cx,cy,r }
    public init(from decoder: Decoder) throws { let c=try decoder.container(keyedBy:K.self); switch try c.decode(String.self,forKey:.kind) { case "solid": self = .solid(color:try c.decode(String.self,forKey:.color)); case "linearGradient": self = .linearGradient(x1:try c.decode(Double.self,forKey:.x1),y1:try c.decode(Double.self,forKey:.y1),x2:try c.decode(Double.self,forKey:.x2),y2:try c.decode(Double.self,forKey:.y2),stops:try c.decode([DisplayGradientStop].self,forKey:.stops)); case "radialGradient": self = .radialGradient(cx:try c.decode(Double.self,forKey:.cx),cy:try c.decode(Double.self,forKey:.cy),r:try c.decode(Double.self,forKey:.r),stops:try c.decode([DisplayGradientStop].self,forKey:.stops)); default: throw DecodingError.dataCorruptedError(forKey:.kind,in:c,debugDescription:"Unknown paint") } }
}
public struct DisplayStroke: Decodable, Equatable, Hashable, Sendable {
    public let color:String; public let width:Double; public let lineCap:String?; public let lineJoin:String?; public let dashArray:[Double]?; public let dashOffset:Double?
    public init(color: String, width: Double, lineCap: String? = nil, lineJoin: String? = nil, dashArray: [Double]? = nil, dashOffset: Double? = nil) {
        self.color = color; self.width = width; self.lineCap = lineCap; self.lineJoin = lineJoin; self.dashArray = dashArray; self.dashOffset = dashOffset
    }
}
public enum DisplayBlendMode:String,Decodable,Equatable,Hashable,Sendable { case normal,multiply,screen,overlay }
public struct DisplayClip:Decodable,Equatable,Hashable,Sendable {
    public let x,y,width,height:Double; public let radius:Double?; var rect:CGRect { .init(x:x,y:y,width:width,height:height) }
    public init(x: Double, y: Double, width: Double, height: Double, radius: Double? = nil) {
        self.x = x; self.y = y; self.width = width; self.height = height; self.radius = radius
    }
}
public struct DisplayMask: Decodable, Equatable, Hashable, Sendable {
    public let kind: String // "path" | "alpha"
    public let d: String
    public let fillRule: String?
    public init(kind: String = "path", d: String, fillRule: String? = nil) {
        self.kind = kind
        self.d = d
        self.fillRule = fillRule
    }
}
public struct DisplayShadow: Decodable, Equatable, Hashable, Sendable {
    public let color: String
    public let offsetX: Double
    public let offsetY: Double
    public let blur: Double
    public let inset: Bool?
    public init(color: String, offsetX: Double = 0, offsetY: Double = 0, blur: Double, inset: Bool? = nil) {
        self.color = color
        self.offsetX = offsetX
        self.offsetY = offsetY
        self.blur = blur
        self.inset = inset
    }
}
public struct DisplayTextRun: Decodable, Equatable, Hashable, Sendable {
    public let text: String
    public let x: Double
    public let width: Double
    public let color: String?
    public let fontWeight: Double?
    public let fontStyle: String?
    public let fontSize: Double?
    public init(
        text: String,
        x: Double,
        width: Double,
        color: String? = nil,
        fontWeight: Double? = nil,
        fontStyle: String? = nil,
        fontSize: Double? = nil
    ) {
        self.text = text
        self.x = x
        self.width = width
        self.color = color
        self.fontWeight = fontWeight
        self.fontStyle = fontStyle
        self.fontSize = fontSize
    }
}
public struct DisplayTextLine:Decodable,Equatable,Hashable,Sendable {
    public let text:String
    public let x,y,baselineY,width:Double
    public let runs:[DisplayTextRun]?
    public init(text:String,x:Double,y:Double,baselineY:Double,width:Double,runs:[DisplayTextRun]?=nil) {
        self.text = text; self.x = x; self.y = y; self.baselineY = baselineY; self.width = width; self.runs = runs
    }
}
public struct DisplayOriginRef: Decodable, Equatable, Hashable, Sendable {
    public let file: String; public let line: Int?; public let column: Int?; public let path: String?; public let blockId: String?
    public init(file: String, line: Int? = nil, column: Int? = nil, path: String? = nil, blockId: String? = nil) {
        self.file = file; self.line = line; self.column = column; self.path = path; self.blockId = blockId
    }
}
public struct DisplayOp:Decodable,Equatable,Hashable,Sendable {
 public enum Kind:String,Decodable,Hashable,Sendable { case rect,ellipse,path,image,text,video }
 public let id:String; public let kind:Kind; public let bounds:DisplayRect; public let matrix:DisplayMatrix?; public let opacity:Double?; public let blendMode:DisplayBlendMode?; public let clips:[DisplayClip]?
 public let entity:String?; public let sourceRef:String?; public let origin:DisplayOriginRef?; public let feather:Double?; public let mask:DisplayMask?; public let shadow:DisplayShadow?
 public let fill:DisplayPaint?; public let stroke:DisplayStroke?; public let radius:Double?; public let borderBox:Bool?; public let d:String?; public let fillRule:String?; public let trimStart:Double?; public let trimEnd:Double?; public let trimOffset:Double?; public let asset:String?; public let fit:String?; public let pixelArt:Bool?; public let atSeconds:Double?; public let lines:[DisplayTextLine]?; public let fontFamily:String?; public let fontSize:Double?; public let fontWeight:Double?; public let fontStyle:String?; public let letterSpacing:Double?; public let lineHeight:Double?; public let align:String?; public let color:String?; public let metricsExact:Bool?
 public init(
     id: String,
     kind: Kind,
     bounds: DisplayRect,
     matrix: DisplayMatrix? = nil,
     opacity: Double? = nil,
     blendMode: DisplayBlendMode? = nil,
     clips: [DisplayClip]? = nil,
     entity: String? = nil,
     sourceRef: String? = nil,
     origin: DisplayOriginRef? = nil,
     feather: Double? = nil,
     mask: DisplayMask? = nil,
     shadow: DisplayShadow? = nil,
     fill: DisplayPaint? = nil,
     stroke: DisplayStroke? = nil,
     radius: Double? = nil,
     borderBox: Bool? = nil,
     d: String? = nil,
     fillRule: String? = nil,
     trimStart: Double? = nil,
     trimEnd: Double? = nil,
     trimOffset: Double? = nil,
     asset: String? = nil,
     fit: String? = nil,
     pixelArt: Bool? = nil,
     atSeconds: Double? = nil,
     lines: [DisplayTextLine]? = nil,
     fontFamily: String? = nil,
     fontSize: Double? = nil,
     fontWeight: Double? = nil,
     fontStyle: String? = nil,
     letterSpacing: Double? = nil,
     lineHeight: Double? = nil,
     align: String? = nil,
     color: String? = nil,
     metricsExact: Bool? = nil
 ) {
     self.id = id; self.kind = kind; self.bounds = bounds; self.matrix = matrix; self.opacity = opacity
     self.blendMode = blendMode; self.clips = clips; self.entity = entity; self.sourceRef = sourceRef
     self.origin = origin; self.feather = feather; self.mask = mask; self.shadow = shadow; self.fill = fill; self.stroke = stroke; self.radius = radius; self.borderBox = borderBox
     self.d = d; self.fillRule = fillRule; self.trimStart = trimStart; self.trimEnd = trimEnd; self.trimOffset = trimOffset
     self.asset = asset; self.fit = fit; self.pixelArt = pixelArt; self.atSeconds = atSeconds; self.lines = lines; self.fontFamily = fontFamily
     self.fontSize = fontSize; self.fontWeight = fontWeight; self.fontStyle = fontStyle
     self.letterSpacing = letterSpacing; self.lineHeight = lineHeight; self.align = align
     self.color = color; self.metricsExact = metricsExact
 }
}
public struct DisplayAnchor:Decodable,Equatable,Sendable {
    public let entity,name:String; public let x,y:Double
    public init(entity: String, name: String, x: Double, y: Double) {
        self.entity = entity; self.name = name; self.x = x; self.y = y
    }
}
public struct DisplayListIssue:Decodable,Equatable,Sendable {
    public let nodeId:String?; public let code,message:String
    public init(nodeId: String? = nil, code: String, message: String) {
        self.nodeId = nodeId; self.code = code; self.message = message
    }
}

public struct DisplayHitMatch: Equatable, Sendable {
    public let id: String
    public let kind: DisplayOp.Kind
    public let entity: String?
    public let sourceRef: String?
    public let origin: DisplayOriginRef?
    public let localPoint: CGPoint
    public let bounds: DisplayRect

    public init(
        id: String,
        kind: DisplayOp.Kind,
        entity: String?,
        sourceRef: String?,
        origin: DisplayOriginRef?,
        localPoint: CGPoint,
        bounds: DisplayRect
    ) {
        self.id = id
        self.kind = kind
        self.entity = entity
        self.sourceRef = sourceRef
        self.origin = origin
        self.localPoint = localPoint
        self.bounds = bounds
    }
}

public struct DisplayListFrame:Decodable,Equatable,Sendable {
 public let kind:String; public let schemaVersion:Int; public let width,height:Double; public let ops:[DisplayOp]; public let anchors:[DisplayAnchor]; public let issues:[DisplayListIssue]
 public init(kind: String = "@foxworth/superimg/display-list", schemaVersion: Int = 1, width: Double, height: Double, ops: [DisplayOp], anchors: [DisplayAnchor] = [], issues: [DisplayListIssue] = []) {
     self.kind = kind; self.schemaVersion = schemaVersion; self.width = width; self.height = height
     self.ops = ops; self.anchors = anchors; self.issues = issues
 }

 /// Centered aspect-fit transform shared with the Metal renderer.
 public func viewportTransform(in size: CGSize) -> CGAffineTransform? {
     Self.aspectFit(CGSize(width: width, height: height), in: size)
 }

 internal static func aspectFit(_ canvas: CGSize, in size: CGSize) -> CGAffineTransform? {
     guard canvas.width.isFinite, canvas.height.isFinite, canvas.width > 0, canvas.height > 0,
           size.width.isFinite, size.height.isFinite, size.width > 0, size.height > 0 else { return nil }
     let scale = min(size.width / canvas.width, size.height / canvas.height)
     guard scale.isFinite, scale > 0 else { return nil }
     return CGAffineTransform(
         a: scale, b: 0, c: 0, d: scale,
         tx: (size.width - canvas.width * scale) / 2,
         ty: (size.height - canvas.height * scale) / 2
     )
 }

 /// Point and viewport size are in the same units. Letterbox margins never hit.
 public func hitTest(_ point: CGPoint, in size: CGSize, entityOnly: Bool = false) -> DisplayHitMatch? {
     hitTestAll(point, in: size, entityOnly: entityOnly).first
 }

 public func hitTestAll(_ point: CGPoint, in size: CGSize, entityOnly: Bool = false) -> [DisplayHitMatch] {
     guard let viewport = viewportTransform(in: size),
           CGRect(x: 0, y: 0, width: width, height: height).applying(viewport).contains(point) else { return [] }
     return hitTestAll(point, viewportTransform: viewport, entityOnly: entityOnly)
 }

 /// Hit-test a point in viewport coordinates (or authored coordinates when `viewportTransform == .identity`),
 /// walking draw operations in reverse paint order (topmost visual element first) and honoring clips,
 /// 2D affine transforms, corner radii, ellipses, and SVG path fill/stroke geometry.
 public func hitTest(
     _ point: CGPoint,
     viewportTransform: CGAffineTransform = .identity,
     entityOnly: Bool = false
 ) -> DisplayHitMatch? {
     hitTestAll(point, viewportTransform: viewportTransform, entityOnly: entityOnly).first
 }

 public func hitTestAll(
     _ point: CGPoint,
     viewportTransform: CGAffineTransform = .identity,
     entityOnly: Bool = false
 ) -> [DisplayHitMatch] {
     let invViewport = Self.safeInvert(viewportTransform)
     guard let invViewport else { return [] }
     let authored = point.applying(invViewport)
     guard authored.x.isFinite, authored.y.isFinite else { return [] }

     var matches: [DisplayHitMatch] = []
     for op in ops.reversed() {
         if let opacity = op.opacity, opacity <= 0 { continue }
         if entityOnly && op.entity == nil { continue }

         // Verify point lies inside all active clips (evaluated in authored coordinates).
         var clippedOut = false
         for clip in op.clips ?? [] {
             let rect = clip.rect
             if let r = clip.radius, r > 0 {
                 let cr = min(CGFloat(r), min(rect.width, rect.height) / 2)
                 let path = CGPath(roundedRect: rect, cornerWidth: cr, cornerHeight: cr, transform: nil)
                 if !path.contains(authored) {
                     clippedOut = true
                     break
                 }
             } else if !rect.contains(authored) {
                 clippedOut = true
                 break
             }
         }
         if clippedOut { continue }

         // Transform point into op-local space when a matrix is present.
         let local: CGPoint
         if let m = op.matrix {
             guard let inv = Self.safeInvert(m.affine) else { continue }
             local = authored.applying(inv)
         } else {
             local = authored
         }
         guard local.x.isFinite, local.y.isFinite else { continue }

         if Self.opContains(op, point: local) {
             matches.append(DisplayHitMatch(
                 id: op.id,
                 kind: op.kind,
                 entity: op.entity,
                 sourceRef: op.sourceRef,
                 origin: op.origin,
                 localPoint: local,
                 bounds: op.bounds
             ))
         }
     }
     return matches
 }

 private static func safeInvert(_ transform: CGAffineTransform) -> CGAffineTransform? {
     let det = transform.a * transform.d - transform.b * transform.c
     guard det.isFinite, abs(det) > 1e-9 else { return nil }
     return transform.inverted()
 }

 private static func opContains(_ op: DisplayOp, point: CGPoint) -> Bool {
     let rect = op.bounds.cgRect
     switch op.kind {
     case .rect:
         if let r = op.radius, r > 0 {
             let cr = min(CGFloat(r), min(rect.width, rect.height) / 2)
             let path = CGPath(roundedRect: rect, cornerWidth: cr, cornerHeight: cr, transform: nil)
             return path.contains(point)
         }
         return rect.contains(point)
     case .ellipse:
         let rx = rect.width / 2
         let ry = rect.height / 2
         guard rx > 0, ry > 0 else { return false }
         let dx = (point.x - rect.midX) / rx
         let dy = (point.y - rect.midY) / ry
         return (dx * dx + dy * dy) <= 1.0
     case .path:
         guard let d = op.d, let cgPath = try? SVGPathParser.parse(d) else {
             return rect.contains(point)
         }
         let rule: CGPathFillRule = (op.fillRule == "evenodd") ? .evenOdd : .winding
         if op.fill != nil, cgPath.contains(point, using: rule) {
             return true
         }
         if let stroke = op.stroke, stroke.width > 0 {
             let hitWidth = max(CGFloat(stroke.width), 4.0)
             let stroked = cgPath.copy(
                 strokingWithWidth: hitWidth,
                 lineCap: .round,
                 lineJoin: .round,
                 miterLimit: 10
             )
             if stroked.contains(point) { return true }
         }
         return op.fill == nil && op.stroke == nil && rect.contains(point)
     case .image, .text, .video:
         return rect.contains(point)
     }
 }
 public func validate() throws {
     guard kind == "@foxworth/superimg/display-list", schemaVersion == 1, width.isFinite, height.isFinite, width > 0, height > 0 else {
         throw SuperImgError.invalidFrame("Invalid DisplayList header")
     }
     var ids = Set<String>()
     for op in ops {
         let b = op.bounds
         guard !op.id.isEmpty, ids.insert(op.id).inserted,
               [b.x, b.y, b.width, b.height, op.opacity ?? 1].allSatisfy(\.isFinite),
               b.width >= 0, b.height >= 0, (0...1).contains(op.opacity ?? 1) else {
             throw SuperImgError.invalidFrame("Invalid operation \(op.id)")
         }
         if let m = op.matrix, ![m.a, m.b, m.c, m.d, m.e, m.f].allSatisfy(\.isFinite) {
             throw SuperImgError.invalidFrame("Invalid matrix for \(op.id)")
         }
         for clip in op.clips ?? [] {
             guard [clip.x, clip.y, clip.width, clip.height, clip.radius ?? 0].allSatisfy(\.isFinite),
                   clip.width >= 0, clip.height >= 0, (clip.radius ?? 0) >= 0 else {
                 throw SuperImgError.invalidFrame("Invalid clip for \(op.id)")
             }
         }
         if let fill = op.fill {
             switch fill {
             case .solid(let hex):
                 guard SuperImgFrame.rgba(hex) != nil else { throw SuperImgError.invalidFrame("Invalid fill color for \(op.id)") }
             case .linearGradient(let x1, let y1, let x2, let y2, let stops):
                 guard [x1, y1, x2, y2].allSatisfy(\.isFinite), !stops.isEmpty,
                       stops.allSatisfy({ $0.offset.isFinite && (0...1).contains($0.offset) && SuperImgFrame.rgba($0.color) != nil }) else {
                     throw SuperImgError.invalidFrame("Invalid linearGradient for \(op.id)")
                 }
             case .radialGradient(let cx, let cy, let r, let stops):
                 guard [cx, cy, r].allSatisfy(\.isFinite), r >= 0, !stops.isEmpty,
                       stops.allSatisfy({ $0.offset.isFinite && (0...1).contains($0.offset) && SuperImgFrame.rgba($0.color) != nil }) else {
                     throw SuperImgError.invalidFrame("Invalid radialGradient for \(op.id)")
                 }
             }
         }
         if let c = op.color, SuperImgFrame.rgba(c) == nil { throw SuperImgError.invalidFrame("Invalid color for \(op.id)") }
         if let s = op.stroke, SuperImgFrame.rgba(s.color) == nil || !s.width.isFinite || s.width < 0 {
             throw SuperImgError.invalidFrame("Invalid stroke for \(op.id)")
         }
         if let f = op.feather, (!f.isFinite || f < 0) {
             throw SuperImgError.invalidFrame("Invalid feather for \(op.id)")
         }
         if let ts = op.trimStart, (!ts.isFinite || !(0...1).contains(ts)) {
             throw SuperImgError.invalidFrame("Invalid trimStart for \(op.id)")
         }
         if let te = op.trimEnd, (!te.isFinite || !(0...1).contains(te)) {
             throw SuperImgError.invalidFrame("Invalid trimEnd for \(op.id)")
         }
         if let to = op.trimOffset, !to.isFinite {
             throw SuperImgError.invalidFrame("Invalid trimOffset for \(op.id)")
         }
         if let sh = op.shadow {
             guard SuperImgFrame.rgba(sh.color) != nil,
                   sh.offsetX.isFinite, sh.offsetY.isFinite, sh.blur.isFinite, sh.blur >= 0 else {
                 throw SuperImgError.invalidFrame("Invalid shadow for \(op.id)")
             }
         }
         if let m = op.mask, m.d.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
             throw SuperImgError.invalidFrame("Invalid mask path for \(op.id)")
         }
         for line in op.lines ?? [] {
             for run in line.runs ?? [] {
                 if let rc = run.color, SuperImgFrame.rgba(rc) == nil {
                     throw SuperImgError.invalidFrame("Invalid text run color for \(op.id)")
                 }
             }
         }
     }
     var anchorKeys: [String: Set<String>] = [:]
     for anchor in anchors {
         guard !anchor.entity.isEmpty, !anchor.name.isEmpty, anchor.x.isFinite, anchor.y.isFinite,
               anchorKeys[anchor.entity, default: []].insert(anchor.name).inserted else {
             throw SuperImgError.invalidFrame("Invalid or duplicate anchor")
         }
     }
 }
}

public extension SuperImgFrame {
 func asDisplayListFrame() throws -> DisplayListFrame { let ops=draw.map { d in DisplayOp(id:d.id,kind:d.kind == .ellipse ? .ellipse : (d.kind == .sprite ? .image : .rect),bounds:.init(x:d.x,y:d.y,width:d.width,height:d.height),matrix:d.matrix.map{.init(a:$0.a,b:$0.b,c:$0.c,d:$0.d,e:$0.e,f:$0.f)},opacity:d.opacity,blendMode:nil,clips:nil,entity:nil,sourceRef:nil,origin:nil,feather:nil,fill:d.color.map{.solid(color:$0)},stroke:nil,radius:nil,d:nil,fillRule:nil,trimStart:nil,trimEnd:nil,trimOffset:nil,asset:d.asset,fit:"fill",pixelArt:nil,lines:nil,fontFamily:nil,fontSize:nil,fontWeight:nil,fontStyle:nil,letterSpacing:nil,lineHeight:nil,align:nil,color:nil,metricsExact:nil) }; let f=DisplayListFrame(kind:"@foxworth/superimg/display-list",schemaVersion:1,width:width,height:height,ops:ops,anchors:anchors.map{.init(entity:$0.entity,name:$0.name,x:$0.x,y:$0.y)},issues:[]); try f.validate(); return f }
}
