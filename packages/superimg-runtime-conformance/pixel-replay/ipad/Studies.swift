import SwiftUI
import SuperImg
import JavaScriptCore

private let names = ["Headland", "Spiral arms", "Trefoil"]
private let keys = ["headland", "spiral", "trefoil"]
private let cells = 320 * 180
private struct Failure: Error, CustomStringConvertible {
    let description: String
    init(_ text: String) { description = text }
}

private func resource(_ name: String, _ ext: String) throws -> Data {
    guard let url = Bundle.main.url(forResource: name, withExtension: ext) else {
        throw Failure("Missing \(name).\(ext)")
    }
    return try Data(contentsOf: url, options: .mappedIfSafe)
}

private final class Study {
    let js: JSContext
    let display: DisplayListFrame
    let metal: SuperImgMetalRenderer
    var surface = try! SuperImgRasterSurface(width: 320, height: 180)
    var palette = Data()

    init() throws {
        guard let ctx = JSContext(), let renderer = SuperImgMetalRenderer() else {
            throw Failure("JavaScriptCore and Metal are required")
        }
        js = ctx
        metal = renderer
        display = try DisplayListBinaryDecoder.decode(resource("study", "sidl"))
        ctx.evaluateScript(String(decoding: try resource("studies", "js"), as: UTF8.self))
        if let e = ctx.exception { throw Failure(e.toString()) }
    }

    func bytes(_ key: String, _ argument: Int, _ count: Int) throws -> Data {
        guard let api = js.objectForKeyedSubscript("PixelStudies"),
              let value = api.invokeMethod(key, withArguments: [argument]),
              js.exception == nil, value.isObject else {
            throw Failure(js.exception?.toString() ?? "Missing \(key)")
        }
        return try withExtendedLifetime(value) {
            guard let obj = JSValueToObject(js.jsGlobalContextRef, value.jsValueRef, nil),
                  JSObjectGetTypedArrayByteLength(js.jsGlobalContextRef, obj, nil) == count,
                  let ptr = JSObjectGetTypedArrayBytesPtr(js.jsGlobalContextRef, obj, nil)
            else { throw Failure("Invalid buffer for \(key)") }
            return Data(bytes: ptr, count: count)
        }
    }

    func select(_ id: Int) throws { palette = try bytes("select", id, 1024) }

    func render(_ data: Data) throws -> CGImage {
        let asset = try surface.update(indices: data, palette: palette)
        return try metal.renderImage(display, assets: ["study": asset])
    }

    func verify(_ id: Int) throws {
        let reference = try resource(keys[id], "bin")
        try select(id)
        guard reference.count == 1024 + 240 * cells, palette == reference.prefix(1024)
        else { throw Failure("Bad reference or palette \(id)") }
        var times = [Double]()
        var differences = 0
        for f in 0..<240 {
            try autoreleasepool {
                let start = CACurrentMediaTime()
                let indices = try bytes("sample", f, cells)
                let image = try render(indices)
                times.append((CACurrentMediaTime() - start) * 1000)
                let offset = 1024 + cells * f
                let expected = reference.subdata(in: offset..<(offset + cells))
                if indices != expected {
                    for i in 0..<cells where indices[i] != expected[i] {
                        if differences < 3 { print("DIFF \(keys[id]) frame=\(f) i=\(i) \(indices[i]) vs \(expected[i])") }
                        differences += 1
                    }
                }
                guard image.width == 960, image.height == 540, image.bitsPerPixel == 32,
                      let pixels = image.dataProvider?.data, let raw = CFDataGetBytePtr(pixels)
                else { throw Failure("Invalid native image") }
                try palette.withUnsafeBytes { (colors: UnsafeRawBufferPointer) in
                    try indices.withUnsafeBytes { (input: UnsafeRawBufferPointer) in
                        for y in 0..<540 {
                            let row = raw.advanced(by: image.bytesPerRow * y)
                            for x in 0..<960 {
                                let i = Int(input[(y / 3) * 320 + x / 3]) * 4
                                let p = row.advanced(by: x * 4)
                                guard p[0] == colors[i], p[1] == colors[i+1], p[2] == colors[i+2], p[3] == colors[i+3]
                                else { throw Failure("Metal mismatch \(keys[id]) frame=\(f) x=\(x) y=\(y)") }
                            }
                        }
                    }
                }
            }
        }
        times.sort()
        print("STUDY \(keys[id]) frames=240 indexDifferences=\(differences) metalPixels=124416000 medianMs=\(times[119]) p95Ms=\(times[227])")
        fflush(stdout)
        guard differences == 0 else { throw Failure("Index drift \(differences)") }
    }
}

@main struct PixelStudies: App {
    var body: some SwiftUI.Scene { WindowGroup { Gallery() } }
}

private struct Gallery: View {
    @State private var study: Study?
    @State private var selected = 0
    @State private var message = "Preparing SuperImg…"
    @State private var image: CGImage?
    @State private var playing = true
    @State private var frame = 0

    var body: some View {
        VStack(spacing: 20) {
            Text("SuperImg  /  Pixel studies").font(.title2.bold())
            if let image {
                Image(decorative: image, scale: 1).interpolation(.none).resizable().aspectRatio(contentMode: .fit)
                Picker("Study", selection: $selected) {
                    ForEach(names.indices, id: \.self) { i in Text(names[i]).tag(i) }
                }.pickerStyle(.segmented)
                HStack {
                    Button(playing ? "Pause" : "Play") { playing.toggle() }
                    Slider(value: Binding(get: { Double(frame) }, set: { playing = false; frame = Int($0) }),
                           in: 0...239, step: 1)
                    Text("\(frame+1) / 240").monospacedDigit()
                }
            }
            if !message.isEmpty { Text(message) }
        }
        .padding(28).preferredColorScheme(.dark)
        .task {
            do {
                if CommandLine.arguments.contains("--verify") {
                    UIApplication.shared.isIdleTimerDisabled = true
                    try await Task.detached {
                        let engine = try Study()
                        for i in keys.indices { try engine.verify(i) }
                    }.value
                    print("STUDIES PASS"); fflush(stdout); exit(0)
                }
                study = try Study()
                try study?.select(0)
                message = ""
                draw()
                while !Task.isCancelled {
                    try await Task.sleep(for: .seconds(1.0 / 24))
                    if playing { frame = (frame + 1) % 240 }
                }
            } catch is CancellationError {} catch { fail(error) }
        }
        .onChange(of: selected) {
            do { try study?.select(selected); frame = 0; draw() } catch { fail(error) }
        }
        .onChange(of: frame) { draw() }
    }

    func draw() {
        guard let study else { return }
        do { image = try study.render(study.bytes("sample", frame, cells)) }
        catch { fail(error) }
    }

    func fail(_ error: Error) {
        message = String(describing: error)
        playing = false
        print("STUDIES ERROR \(message)"); fflush(stdout)
        if CommandLine.arguments.contains("--verify") { exit(1) }
    }
}
