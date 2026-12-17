import CoreGraphics
import CoreText
import CryptoKit
import Foundation
import ImageIO
import JavaScriptCore

public struct SuperImgArtifactInfo: Equatable, Sendable {
    public let id: String
    public let width: Double
    public let height: Double
    public let fps: Double
    public let durationSeconds: Double
    public let totalFrames: Int
    public let animated: Bool
    public let editions: [String]

    public init(
        id: String,
        width: Double,
        height: Double,
        fps: Double,
        durationSeconds: Double,
        totalFrames: Int,
        animated: Bool,
        editions: [String]
    ) {
        self.id = id
        self.width = width
        self.height = height
        self.fps = fps
        self.durationSeconds = durationSeconds
        self.totalFrames = totalFrames
        self.animated = animated
        self.editions = editions
    }
}

public struct SuperImgSampleRequest: Encodable, Equatable, Sendable {
    public var seconds: Double?
    public var frame: Int?
    public var width: Double?
    public var height: Double?
    public var scale: Double?
    public var safeArea: SuperImgViewport.Insets?
    public var reduceMotion: Bool?
    public var edition: String?
    public var strict: Bool?

    public init(
        seconds: Double? = nil,
        frame: Int? = nil,
        width: Double? = nil,
        height: Double? = nil,
        scale: Double? = nil,
        safeArea: SuperImgViewport.Insets? = nil,
        reduceMotion: Bool? = nil,
        edition: String? = nil,
        strict: Bool? = nil
    ) {
        self.seconds = seconds
        self.frame = frame
        self.width = width
        self.height = height
        self.scale = scale
        self.safeArea = safeArea
        self.reduceMotion = reduceMotion
        self.edition = edition
        self.strict = strict
    }
}

public struct SuperImgPointerEvent: Encodable, Equatable, Sendable {
    public enum Kind: String, Encodable, Equatable, Sendable {
        case down, move, up, hover, leave, tap
    }

    public let kind: Kind
    public let x: Double
    public let y: Double
    public let entity: String?
    public let pointerId: Int
    public let atSeconds: Double

    public init(
        kind: Kind,
        x: Double,
        y: Double,
        entity: String? = nil,
        pointerId: Int = 0,
        atSeconds: Double = 0
    ) {
        self.kind = kind
        self.x = x
        self.y = y
        self.entity = entity
        self.pointerId = pointerId
        self.atSeconds = atSeconds
    }
}

public struct SuperImgInteractiveState: Equatable, Sendable {
    public let revision: Int
    public let state: String?
    public let transitioning: Bool
    public let progress: Double
    public let inputsJSON: String

    public init(
        revision: Int,
        state: String?,
        transitioning: Bool,
        progress: Double,
        inputsJSON: String
    ) {
        self.revision = revision
        self.state = state
        self.transitioning = transitioning
        self.progress = progress
        self.inputsJSON = inputsJSON
    }
}

internal struct SuperImgVerifiedBundle {
    let directory: URL
    let media: [String: Any]
    let job: [String: Any]
    let program: String
    let preparedProgram: Data?
    let assets: [String: SuperImgImageAsset]
    let videoAssets: [String: URL]
    let fonts: [[String: Any]]

    static func readFile(_ name: String, in dir: URL) throws -> Data {
        guard !name.isEmpty,
              !name.hasPrefix("/"),
              !name.contains(".."),
              !name.contains("\\") else {
            throw SuperImgError.invalidFrame("Invalid artifact path: \(name)")
        }
        let candidate = dir.appendingPathComponent(name).standardizedFileURL
        guard candidate.path.hasPrefix(dir.path + "/") else {
            throw SuperImgError.invalidFrame("Invalid artifact path: \(name)")
        }
        guard FileManager.default.fileExists(atPath: candidate.path) else {
            throw SuperImgError.invalidFrame("Missing artifact file: \(name)")
        }
        let resolved = candidate.resolvingSymlinksInPath().standardizedFileURL
        guard resolved.path.hasPrefix(dir.path + "/") else {
            throw SuperImgError.invalidFrame("Artifact path escapes directory: \(name)")
        }
        return try Data(contentsOf: resolved)
    }

    func readSidecar(_ name: String) throws -> Data {
        try Self.readFile(name, in: directory)
    }

    static func load(directory: URL) throws -> SuperImgVerifiedBundle {
        let dir = directory.resolvingSymlinksInPath().standardizedFileURL
        func read(_ name: String) throws -> Data {
            try Self.readFile(name, in: dir)
        }

        let manifestData = try read("artifact.json")
        guard let manifest = try JSONSerialization.jsonObject(with: manifestData) as? [String: Any],
              manifest["kind"] as? String == "@foxworth/superimg/artifact",
              let schema = manifest["schemaVersion"] as? Int,
              schema == 0 || schema == 1 else {
            throw SuperImgError.invalidFrame("Invalid artifact manifest")
        }

        guard let filesArray = manifest["files"] as? [[String: Any]] else {
            throw SuperImgError.invalidFrame("artifact.json.files must be an array")
        }

        var seenPaths = Set<String>()
        var filePaths: [String] = []
        var verifiedEntries: [(path: String, sha256: String)] = []
        var preparedProgram: Data?
        for entry in filesArray {
            guard let path = entry["path"] as? String, !path.isEmpty,
                  let expectedSha = entry["sha256"] as? String,
                  !(entry["bytes"] is Bool),
                  let expectedBytes = entry["bytes"] as? Int,
                  expectedBytes >= 0 else {
                throw SuperImgError.invalidFrame("Invalid artifact file entry")
            }
            guard seenPaths.insert(path).inserted else {
                throw SuperImgError.invalidFrame("Duplicate artifact path: \(path)")
            }
            let bytes = try read(path)
            guard bytes.count == expectedBytes else {
                throw SuperImgError.invalidFrame("Byte count mismatch: \(path)")
            }
            let actualSha = SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
            guard actualSha == expectedSha.lowercased() else {
                throw SuperImgError.invalidFrame("Integrity mismatch: \(path)")
            }
            filePaths.append(path)
            verifiedEntries.append((path: path, sha256: actualSha))
            if path == "prepared.json" {
                preparedProgram = bytes
            }
        }

        if let declaredHash = manifest["artifactHash"] as? String, !declaredHash.isEmpty {
            let canonical = verifiedEntries
                .sorted { $0.path < $1.path }
                .map { "\($0.path):\($0.sha256)" }
                .joined(separator: "\n")
            let computedHash = SHA256.hash(data: Data(canonical.utf8)).map { String(format: "%02x", $0) }.joined()
            guard computedHash == declaredHash.lowercased() else {
                throw SuperImgError.invalidFrame("Artifact hash mismatch")
            }
        }

        for required in ["media.json", "program.mjs", "job.json"] {
            guard seenPaths.contains(required) else {
                throw SuperImgError.invalidFrame("Missing artifact file \(required)")
            }
        }

        let mediaData = try read("media.json")
        let jobData = try read("job.json")
        let programData = try read("program.mjs")
        guard let program = String(data: programData, encoding: .utf8) else {
            throw SuperImgError.invalidFrame("Invalid program encoding")
        }

        let media = (try JSONSerialization.jsonObject(with: mediaData)) as? [String: Any] ?? [:]
        let job = (try JSONSerialization.jsonObject(with: jobData)) as? [String: Any] ?? [:]

        var pathAssets: [String: SuperImgImageAsset] = [:]
        var assets: [String: SuperImgImageAsset] = [:]
        var pathVideos: [String: URL] = [:]
        var videoAssets: [String: URL] = [:]
        for path in filePaths where ["png", "jpg", "jpeg", "webp", "gif"].contains(
            URL(fileURLWithPath: path).pathExtension.lowercased()
        ) {
            let fileURL = dir.appendingPathComponent(path).standardizedFileURL
            if let src = CGImageSourceCreateWithURL(fileURL as CFURL, nil),
               let image = CGImageSourceCreateImageAtIndex(src, 0, nil) {
                let asset = SuperImgImageAsset(image: image)
                pathAssets[path] = asset
                assets[path] = asset
            }
        }
        for path in filePaths where ["mp4", "mov", "m4v"].contains(
            URL(fileURLWithPath: path).pathExtension.lowercased()
        ) {
            let fileURL = dir.appendingPathComponent(path).standardizedFileURL
            pathVideos[path] = fileURL
            videoAssets[path] = fileURL
        }

        if let assetMap = job["assetMap"] as? [String: String] {
            for (alias, relPath) in assetMap {
                if let asset = pathAssets[relPath] {
                    assets[alias] = asset
                }
                if let videoURL = pathVideos[relPath] {
                    videoAssets[alias] = videoURL
                }
            }
        }
        if let resolvedAssets = job["resolvedAssets"] as? [[String: Any]] {
            for entry in resolvedAssets {
                guard let key = entry["key"] as? String,
                      let src = entry["src"] as? String else { continue }
                if let asset = pathAssets[src] ?? assets[src] {
                    assets[key] = asset
                    assets[src] = asset
                }
                if let videoURL = pathVideos[src] ?? videoAssets[src] {
                    videoAssets[key] = videoURL
                    videoAssets[src] = videoURL
                }
            }
        }

        var fonts: [[String: Any]] = []
        for path in filePaths where ["ttf", "otf"].contains(
            URL(fileURLWithPath: path).pathExtension.lowercased()
        ) {
            let fileURL = dir.appendingPathComponent(path).standardizedFileURL
            guard let data = try? Data(contentsOf: fileURL),
                  let provider = CGDataProvider(data: data as CFData),
                  let cgFont = CGFont(provider) else { continue }
            CTFontManagerRegisterFontsForURL(fileURL as CFURL, .process, nil)
            let ctFont = CTFontCreateWithGraphicsFont(cgFont, 12, nil, nil)
            let family = CTFontCopyFamilyName(ctFont) as String
            let weight = SuperImgArtifact.cssWeight(from: ctFont)
            let style = CTFontGetSymbolicTraits(ctFont).contains(.traitItalic) ? "italic" : "normal"
            fonts.append([
                "family": family,
                "weight": weight,
                "style": style,
                "base64": data.base64EncodedString(),
            ])
        }

        return SuperImgVerifiedBundle(
            directory: dir,
            media: media,
            job: job,
            program: program,
            preparedProgram: preparedProgram,
            assets: assets,
            videoAssets: videoAssets,
            fonts: fonts
        )
    }
}

public actor SuperImgArtifact {
    nonisolated public let info: SuperImgArtifactInfo
    nonisolated public let assets: [String: SuperImgImageAsset]
    nonisolated public let videoAssets: [String: URL]
    private let context: JSContext
    private let root: JSValue
    private let parse: JSValue
    private let stringify: JSValue
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    private init(
        info: SuperImgArtifactInfo,
        assets: [String: SuperImgImageAsset],
        videoAssets: [String: URL],
        context: JSContext,
        root: JSValue,
        parse: JSValue,
        stringify: JSValue
    ) {
        self.info = info
        self.assets = assets
        self.videoAssets = videoAssets
        self.context = context
        self.root = root
        self.parse = parse
        self.stringify = stringify
    }

    nonisolated public func makeVideoProvider() -> SuperImgVideoFrameProvider? {
        guard !videoAssets.isEmpty else { return nil }
        return SuperImgVideoFrameProvider(videos: videoAssets)
    }

    /// Resolve a bundled Name.superimg directory using the same integrity
    /// checks as load(directory:). Pass just the resource name, without extension.
    public static func load(named name: String, in bundle: Bundle = .main) async throws -> SuperImgArtifact {
        guard !name.isEmpty, !name.contains("/"), !name.contains("\\"),
              let directory = bundle.url(forResource: name, withExtension: "superimg") else {
            throw SuperImgError.missingProgram("\(name).superimg")
        }
        return try await load(directory: directory)
    }

    public static func load(
        directory: URL,
        runtimeScriptURL: URL? = nil,
        runtimeSource: String? = nil
    ) async throws -> SuperImgArtifact {
        let bundle = try SuperImgVerifiedBundle.load(directory: directory)
        let media = bundle.media
        let job = bundle.job
        let program = bundle.program
        let assets = bundle.assets
        let videoAssets = bundle.videoAssets
        let fonts = bundle.fonts

        let src: String?
        if let runtimeSource {
            src = runtimeSource
        } else if let runtimeScriptURL {
            src = try String(contentsOf: runtimeScriptURL, encoding: .utf8)
        } else {
            #if SWIFT_PACKAGE
            let moduleURL = Bundle.module.url(forResource: "superimg-jsc-runtime", withExtension: "js")
            #else
            let moduleURL: URL? = nil
            #endif
            if let url = moduleURL ?? Bundle.main.url(forResource: "superimg-jsc-runtime", withExtension: "js") {
                src = try String(contentsOf: url, encoding: .utf8)
            } else {
                src = nil
            }
        }

        guard let src, let ctx = JSContext() else {
            throw SuperImgError.missingProgram("superimg-jsc-runtime.js")
        }

        ctx.exception = nil
        guard let parse = ctx.evaluateScript("JSON.parse"), !parse.isUndefined, ctx.exception == nil,
              let stringify = ctx.evaluateScript("JSON.stringify"), !stringify.isUndefined, ctx.exception == nil else {
            throw SuperImgError.evaluation(ctx.exception?.toString() ?? "Could not initialize JavaScriptCore JSON helpers")
        }

        ctx.exception = nil
        if let runtimeScriptURL {
            ctx.evaluateScript(src, withSourceURL: runtimeScriptURL)
        } else {
            ctx.evaluateScript(src)
        }
        if let exception = ctx.exception {
            throw SuperImgError.evaluation(exception.toString() ?? "Failed to evaluate native runtime")
        }

        ctx.exception = nil
        guard let api = ctx.evaluateScript("globalThis.__superimgNative"),
              !api.isUndefined, !api.isNull, ctx.exception == nil else {
            throw SuperImgError.evaluation(ctx.exception?.toString() ?? "Missing native runtime")
        }

        let payload: [String: Any] = [
            "programCode": program,
            "media": media,
            "job": job,
            "fonts": fonts,
        ]
        let payloadData = try JSONSerialization.data(withJSONObject: payload)
        let payloadJSON = String(decoding: payloadData, as: UTF8.self)

        ctx.exception = nil
        guard let payloadValue = parse.call(withArguments: [payloadJSON]), ctx.exception == nil else {
            throw SuperImgError.evaluation(ctx.exception?.toString() ?? "Failed to parse loadArtifact payload")
        }

        ctx.exception = nil
        guard let loadResult = api.invokeMethod("loadArtifact", withArguments: [payloadValue]),
              ctx.exception == nil else {
            throw SuperImgError.evaluation(ctx.exception?.toString() ?? "loadArtifact failed")
        }

        var loadedDict: [String: Any] = [:]
        var loadedStringId: String?
        if !loadResult.isUndefined && !loadResult.isNull {
            ctx.exception = nil
            guard let serialized = stringify.call(withArguments: [loadResult]),
                  ctx.exception == nil else {
                throw SuperImgError.evaluation(ctx.exception?.toString() ?? "Failed to serialize loadArtifact result")
            }
            if let str = serialized.toString(), let data = str.data(using: .utf8),
               let parsed = try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) {
                if let dict = parsed as? [String: Any] {
                    loadedDict = dict
                } else if let strId = parsed as? String {
                    loadedStringId = strId
                }
            }
        }

        let info = buildInfo(loaded: loadedDict, loadedStringId: loadedStringId, media: media, job: job)
        return SuperImgArtifact(
            info: info,
            assets: assets,
            videoAssets: videoAssets,
            context: ctx,
            root: api,
            parse: parse,
            stringify: stringify
        )
    }

    public func sample(
        _ request: SuperImgSampleRequest = .init(),
        dataPatchJSON: String? = nil
    ) throws -> DisplayListFrame {
        let encoded = try encoder.encode(request)
        let reqData: Data
        if let dataPatchJSON {
            var obj = (try JSONSerialization.jsonObject(with: encoded)) as? [String: Any] ?? [:]
            obj["data"] = try JSONSerialization.jsonObject(with: Data(dataPatchJSON.utf8))
            reqData = try JSONSerialization.data(withJSONObject: obj)
        } else {
            reqData = encoded
        }
        let reqJSON = String(decoding: reqData, as: UTF8.self)

        context.exception = nil
        guard let reqValue = parse.call(withArguments: [reqJSON]), context.exception == nil else {
            throw SuperImgError.evaluation(context.exception?.toString() ?? "Failed to serialize sample request")
        }

        // Prefer compact SIDL v1 binary transport when the embedded runtime exposes it,
        // falling back to JSON sampleArtifact for older pre-SIDL runtimes.
        if let binFn = root.objectForKeyedSubscript("sampleArtifactBinaryBase64"),
           !binFn.isUndefined, !binFn.isNull {
            context.exception = nil
            if let b64Val = root.invokeMethod("sampleArtifactBinaryBase64", withArguments: [info.id, reqValue]),
               context.exception == nil,
               b64Val.isString,
               let b64 = b64Val.toString(),
               let raw = Data(base64Encoded: b64) {
                return try DisplayListBinaryDecoder.decode(raw)
            }
            if let exception = context.exception {
                throw SuperImgError.evaluation(exception.toString() ?? "Artifact binary sampling failed")
            }
        }

        context.exception = nil
        guard let result = root.invokeMethod("sampleArtifact", withArguments: [info.id, reqValue]),
              context.exception == nil,
              !result.isUndefined, !result.isNull else {
            throw SuperImgError.evaluation(context.exception?.toString() ?? "Artifact sampling failed")
        }

        context.exception = nil
        guard let jsonValue = stringify.call(withArguments: [result]),
              context.exception == nil,
              jsonValue.isString,
              let jsonString = jsonValue.toString() else {
            throw SuperImgError.evaluation(context.exception?.toString() ?? "Failed to stringify sampled frame")
        }

        let frame = try decoder.decode(DisplayListFrame.self, from: Data(jsonString.utf8))
        try frame.validate()
        return frame
    }

    public func renderPNG(
        _ request: SuperImgSampleRequest = .init(),
        dataPatchJSON: String? = nil,
        scale: CGFloat = 1
    ) throws -> Data {
        try SuperImgGraphicsRenderer.renderPNG(
            sample(request, dataPatchJSON: dataPatchJSON),
            assets: assets,
            scale: scale
        )
    }

    public func dispose() {
        context.exception = nil
        _ = root.invokeMethod("disposeArtifact", withArguments: [info.id])
        context.exception = nil
    }

    /// Merge live input overrides into the artifact's interactive session and record a state-machine event.
    @discardableResult
    public func setInputs(_ patchJSON: String, atSeconds: Double = 0) throws -> SuperImgInteractiveState {
        context.exception = nil
        guard let patchValue = parse.call(withArguments: [patchJSON]), context.exception == nil else {
            throw SuperImgError.evaluation(context.exception?.toString() ?? "Invalid inputs patch JSON")
        }
        context.exception = nil
        guard let result = root.invokeMethod("setInputs", withArguments: [info.id, patchValue, atSeconds]),
              context.exception == nil else {
            throw SuperImgError.evaluation(context.exception?.toString() ?? "setInputs failed")
        }
        return try decodeInteractiveState(result)
    }

    /// Fire a named trigger input at `atSeconds` (advances state machines and increments trigger counter).
    @discardableResult
    public func fireTrigger(_ name: String, atSeconds: Double = 0) throws -> SuperImgInteractiveState {
        context.exception = nil
        guard let result = root.invokeMethod("fireTrigger", withArguments: [info.id, name, atSeconds]),
              context.exception == nil else {
            throw SuperImgError.evaluation(context.exception?.toString() ?? "fireTrigger failed")
        }
        return try decodeInteractiveState(result)
    }

    /// Dispatch a native pointer/touch/hover event (with optional `hitTest()` resolved `entity`) into the runtime.
    @discardableResult
    public func dispatchPointer(_ event: SuperImgPointerEvent) throws -> SuperImgInteractiveState {
        let data = try encoder.encode(event)
        let json = String(decoding: data, as: UTF8.self)
        context.exception = nil
        guard let eventValue = parse.call(withArguments: [json]), context.exception == nil else {
            throw SuperImgError.evaluation(context.exception?.toString() ?? "Failed to serialize pointer event")
        }
        context.exception = nil
        guard let result = root.invokeMethod("dispatchPointer", withArguments: [info.id, eventValue]),
              context.exception == nil else {
            throw SuperImgError.evaluation(context.exception?.toString() ?? "dispatchPointer failed")
        }
        return try decodeInteractiveState(result)
    }

    /// Inspect current interactive inputs and state-machine evaluation at `atSeconds`.
    public func getState(atSeconds: Double = 0) throws -> SuperImgInteractiveState {
        context.exception = nil
        guard let result = root.invokeMethod("getState", withArguments: [info.id, atSeconds]),
              context.exception == nil else {
            throw SuperImgError.evaluation(context.exception?.toString() ?? "getState failed")
        }
        return try decodeInteractiveState(result)
    }

    private func decodeInteractiveState(_ value: JSValue) throws -> SuperImgInteractiveState {
        context.exception = nil
        guard let serialized = stringify.call(withArguments: [value]),
              context.exception == nil,
              let jsonStr = serialized.toString(),
              let raw = jsonStr.data(using: .utf8),
              let dict = try JSONSerialization.jsonObject(with: raw) as? [String: Any] else {
            throw SuperImgError.evaluation(context.exception?.toString() ?? "Invalid interactive state payload")
        }
        let rev = (dict["revision"] as? Int) ?? (dict["revision"] as? NSNumber)?.intValue ?? 0
        let sm = dict["stateMachine"] as? [String: Any]
        let stateName = sm?["state"] as? String
        let transitioning = (sm?["transitioning"] as? Bool) ?? false
        let progress = (sm?["progress"] as? Double) ?? (sm?["progress"] as? NSNumber)?.doubleValue ?? 1.0
        let inputsObj = dict["inputs"] ?? [:]
        let inputsData = try JSONSerialization.data(withJSONObject: inputsObj, options: [.sortedKeys])
        let inputsJSON = String(decoding: inputsData, as: UTF8.self)
        return SuperImgInteractiveState(
            revision: rev,
            state: stateName,
            transitioning: transitioning,
            progress: progress,
            inputsJSON: inputsJSON
        )
    }

    private static func buildInfo(
        loaded: [String: Any],
        loadedStringId: String?,
        media: [String: Any],
        job: [String: Any]
    ) -> SuperImgArtifactInfo {
        let canvas = media["canvas"] as? [String: Any] ?? [:]
        let clock = media["clock"] as? [String: Any] ?? [:]
        let identity = media["identity"] as? [String: Any] ?? [:]

        func number(_ value: Any?) -> Double? {
            if value is Bool { return nil }
            return (value as? NSNumber)?.doubleValue
        }
        func integer(_ value: Any?) -> Int? {
            if value is Bool { return nil }
            return (value as? NSNumber)?.intValue
        }

        let id = (loaded["id"] as? String)
            ?? loadedStringId
            ?? (media["id"] as? String)
            ?? (identity["sourceId"] as? String)
            ?? "artifact"

        let width = number(loaded["width"])
            ?? number(canvas["width"])
            ?? number(job["width"])
            ?? number(media["width"])
            ?? 1920

        let height = number(loaded["height"])
            ?? number(canvas["height"])
            ?? number(job["height"])
            ?? number(media["height"])
            ?? 1080

        let fps = number(loaded["fps"])
            ?? number(clock["fps"])
            ?? number(job["fps"])
            ?? number(media["fps"])
            ?? 30

        let durationSeconds = number(loaded["durationSeconds"])
            ?? number(clock["durationSeconds"])
            ?? number(job["durationSeconds"])
            ?? number(media["durationSeconds"])
            ?? 0

        let totalFrames = integer(loaded["totalFrames"])
            ?? integer(clock["totalFrames"])
            ?? integer(job["totalFrames"])
            ?? integer(media["totalFrames"])
            ?? 1

        let animated = (loaded["animated"] as? Bool)
            ?? (job["animated"] as? Bool)
            ?? (media["animated"] as? Bool)
            ?? false

        let editions: [String]
        if let list = loaded["editions"] as? [String] {
            editions = list
        } else if let dict = loaded["editions"] as? [String: Any] {
            editions = dict.keys.sorted()
        } else if let list = media["editions"] as? [String] {
            editions = list
        } else if let dict = media["editions"] as? [String: Any] {
            editions = dict.keys.sorted()
        } else {
            editions = []
        }

        return SuperImgArtifactInfo(
            id: id,
            width: width,
            height: height,
            fps: fps,
            durationSeconds: durationSeconds,
            totalFrames: totalFrames,
            animated: animated,
            editions: editions
        )
    }

    internal static func cssWeight(from ctFont: CTFont) -> Int {
        let traits = CTFontCopyTraits(ctFont) as NSDictionary
        if let w = traits[kCTFontWeightTrait as String] as? Double {
            if w <= -0.5 { return 200 }
            if w <= -0.3 { return 300 }
            if w < 0.15 { return 400 }
            if w < 0.27 { return 500 }
            if w < 0.35 { return 600 }
            if w < 0.48 { return 700 }
            if w < 0.6 { return 800 }
            return 900
        }
        return CTFontGetSymbolicTraits(ctFont).contains(.traitBold) ? 700 : 400
    }
}

@MainActor
internal protocol SuperImgTimelineObserver: AnyObject {
    func timelinePlayerDidUpdate(didSeek: Bool, playbackChanged: Bool)
}

@MainActor
public final class SuperImgTimelinePlayer {
    public let artifact: SuperImgArtifact
    public var info: SuperImgArtifactInfo { artifact.info }
    public private(set) var currentSeconds: Double = 0
    public private(set) var isPlaying: Bool = false
    public private(set) var edition: String?
    public private(set) var dataPatchJSON: String?
    public private(set) var revision: UInt64 = 0

    private final class WeakObserver {
        weak var value: AnyObject?
        init(_ value: AnyObject) { self.value = value }
    }
    private var observers: [WeakObserver] = []

    public init(
        artifact: SuperImgArtifact,
        edition: String? = nil,
        dataPatchJSON: String? = nil
    ) {
        self.artifact = artifact
        self.edition = edition
        self.dataPatchJSON = dataPatchJSON
    }

    /// Encode an object once. Preserve nil as "no override".
    public convenience init<Patch: Encodable>(
        artifact: SuperImgArtifact, edition: String? = nil, patch: Patch?
    ) throws {
        try self.init(artifact: artifact, edition: edition, dataPatchJSON: patch.map(Self.encodePatch))
    }

    private static func encodePatch<Patch: Encodable>(_ patch: Patch) throws -> String {
        let data = try JSONEncoder().encode(patch)
        guard try JSONSerialization.jsonObject(with: data, options: .fragmentsAllowed) is [String: Any] else {
            throw SuperImgError.invalidFrame("A data patch must encode a JSON object")
        }
        return String(decoding: data, as: UTF8.self)
    }

    /// An encoding failure leaves the current revision untouched.
    public func setDataPatch<Patch: Encodable>(encodable patch: Patch) throws {
        setDataPatch(try Self.encodePatch(patch))
    }

    /// Capture the current edition and patch before leaving the main actor.
    public func renderPNG(at seconds: Double? = nil, scale: CGFloat = 1) async throws -> Data {
        let request = SuperImgSampleRequest(seconds: seconds ?? currentSeconds, edition: edition)
        let patch = dataPatchJSON
        return try await artifact.renderPNG(request, dataPatchJSON: patch, scale: scale)
    }

    /// Export the full timeline, independent of playback and subsequent patch changes.
    public func exportMP4(
        to url: URL, scale: CGFloat = 1,
        assetProvider: SuperImgExporter.AssetProvider? = nil
    ) async throws -> URL {
        let selectedEdition = edition
        let patch = dataPatchJSON
        return try await SuperImgExporter.exportMP4(
            artifact: artifact, to: url, dataPatchJSON: patch, edition: selectedEdition, scale: scale,
            assetProvider: assetProvider
        )
    }

    internal func addObserver(_ observer: SuperImgTimelineObserver) {
        observers.removeAll { $0.value == nil || $0.value === observer }
        observers.append(WeakObserver(observer))
    }

    internal func removeObserver(_ observer: SuperImgTimelineObserver) {
        observers.removeAll { $0.value == nil || $0.value === observer }
    }

    private func notifyObservers(didSeek: Bool = false, playbackChanged: Bool = false) {
        observers.removeAll { $0.value == nil }
        for entry in observers {
            (entry.value as? SuperImgTimelineObserver)?.timelinePlayerDidUpdate(
                didSeek: didSeek,
                playbackChanged: playbackChanged
            )
        }
    }

    internal func updatePlaybackClock(_ seconds: Double) {
        currentSeconds = clampSeconds(seconds)
    }

    public func play() {
        guard !isPlaying else { return }
        isPlaying = true
        notifyObservers(didSeek: false, playbackChanged: true)
    }

    public func pause() {
        guard isPlaying else { return }
        isPlaying = false
        notifyObservers(didSeek: false, playbackChanged: true)
    }

    public func seek(toSeconds seconds: Double) {
        guard seconds.isFinite else { return }
        currentSeconds = clampSeconds(seconds)
        revision &+= 1
        notifyObservers(didSeek: true, playbackChanged: false)
    }

    public func seek(toFrame frame: Int) {
        let maxFrame = max(0, info.totalFrames - 1)
        let clampedFrame = max(0, min(frame, maxFrame))
        let seconds = info.fps > 0 ? Double(clampedFrame) / info.fps : 0
        currentSeconds = clampSeconds(seconds)
        revision &+= 1
        notifyObservers(didSeek: true, playbackChanged: false)
    }

    public func setDataPatch(_ json: String?) {
        dataPatchJSON = json
        revision &+= 1
        notifyObservers(didSeek: false, playbackChanged: false)
    }

    public func setEdition(_ edition: String?) {
        self.edition = edition
        revision &+= 1
        notifyObservers(didSeek: false, playbackChanged: false)
    }

    @discardableResult
    public func setInputs(_ patchJSON: String) async throws -> SuperImgInteractiveState {
        let state = try await artifact.setInputs(patchJSON, atSeconds: currentSeconds)
        revision &+= 1
        notifyObservers(didSeek: false, playbackChanged: false)
        return state
    }

    @discardableResult
    public func fireTrigger(_ name: String) async throws -> SuperImgInteractiveState {
        let state = try await artifact.fireTrigger(name, atSeconds: currentSeconds)
        revision &+= 1
        notifyObservers(didSeek: false, playbackChanged: false)
        return state
    }

    @discardableResult
    public func dispatchPointer(_ event: SuperImgPointerEvent) async throws -> SuperImgInteractiveState {
        let stamped = SuperImgPointerEvent(
            kind: event.kind,
            x: event.x,
            y: event.y,
            entity: event.entity,
            pointerId: event.pointerId,
            atSeconds: event.atSeconds == 0 ? currentSeconds : event.atSeconds
        )
        let state = try await artifact.dispatchPointer(stamped)
        revision &+= 1
        notifyObservers(didSeek: false, playbackChanged: false)
        return state
    }

    public func getState() async throws -> SuperImgInteractiveState {
        try await artifact.getState(atSeconds: currentSeconds)
    }

    public func sampleCurrentFrame(viewport: SuperImgViewport) async throws -> DisplayListFrame {
        try await sampleFrame(at: currentSeconds, viewport: viewport)
    }

    internal func sampleFrame(at seconds: Double, viewport: SuperImgViewport) async throws -> DisplayListFrame {
        let clamped = clampSeconds(seconds)
        let frameIndex: Int
        if info.fps > 0, info.totalFrames > 0 {
            frameIndex = max(0, min(info.totalFrames - 1, Int((clamped * info.fps).rounded())))
        } else {
            frameIndex = 0
        }
        let request = SuperImgSampleRequest(
            seconds: clamped,
            frame: frameIndex,
            width: viewport.width,
            height: viewport.height,
            scale: viewport.scale,
            safeArea: viewport.safeArea,
            reduceMotion: viewport.reduceMotion,
            edition: edition
        )
        return try await artifact.sample(request, dataPatchJSON: dataPatchJSON)
    }

    private func clampSeconds(_ seconds: Double) -> Double {
        let nonNegative = max(0, seconds)
        if info.durationSeconds > 0 {
            return min(nonNegative, info.durationSeconds)
        }
        return nonNegative
    }
}
