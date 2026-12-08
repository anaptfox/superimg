import CoreGraphics
import CryptoKit
import Foundation
import XCTest
@testable import SuperImg

final class InteractiveTests: XCTestCase {
    func testHitTestHonorsZOrderClipsMatricesEllipsesAndPaths() throws {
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
                    entity: "stage:bg",
                    fill: .solid(color: "#0e1014")
                ),
                DisplayOp(
                    id: "clipped-card",
                    kind: .rect,
                    bounds: DisplayRect(x: 20, y: 20, width: 160, height: 100),
                    clips: [DisplayClip(x: 20, y: 20, width: 80, height: 100, radius: nil)],
                    entity: "card:clipped",
                    sourceRef: "scene.media.ts:12",
                    origin: DisplayOriginRef(file: "scene.media.ts", line: 12, column: nil, path: nil, blockId: nil),
                    fill: .solid(color: "#38bdf8"),
                    radius: 8
                ),
                DisplayOp(
                    id: "badge-ellipse",
                    kind: .ellipse,
                    bounds: DisplayRect(x: 200, y: 40, width: 100, height: 100),
                    entity: "badge:circle",
                    sourceRef: "scene.media.ts:24",
                    fill: .solid(color: "#f59e0b")
                ),
                DisplayOp(
                    id: "triangle-path",
                    kind: .path,
                    bounds: DisplayRect(x: 220, y: 180, width: 100, height: 80),
                    entity: "shape:tri",
                    sourceRef: "scene.media.ts:36",
                    fill: .solid(color: "#22c55e"),
                    d: "M 220 260 L 270 180 L 320 260 Z"
                ),
            ],
            anchors: [],
            issues: []
        )
        try frame.validate()

        // Inside clip region hits clipped-card with full provenance.
        let hitInsideClip = frame.hitTest(CGPoint(x: 60, y: 60))
        XCTAssertEqual(hitInsideClip?.entity, "card:clipped")
        XCTAssertEqual(hitInsideClip?.sourceRef, "scene.media.ts:12")
        XCTAssertEqual(hitInsideClip?.origin?.file, "scene.media.ts")
        XCTAssertEqual(hitInsideClip?.origin?.line, 12)

        // Outside clip region falls through to bg.
        let hitOutsideClip = frame.hitTest(CGPoint(x: 140, y: 60))
        XCTAssertEqual(hitOutsideClip?.entity, "stage:bg")

        // Ellipse center hits, corner of bounding box misses ellipse and hits bg.
        XCTAssertEqual(frame.hitTest(CGPoint(x: 250, y: 90))?.entity, "badge:circle")
        XCTAssertEqual(frame.hitTest(CGPoint(x: 202, y: 42))?.entity, "stage:bg")

        // SVG path triangle center hits, upper-left corner outside triangle misses.
        XCTAssertEqual(frame.hitTest(CGPoint(x: 270, y: 230))?.entity, "shape:tri")
        XCTAssertEqual(frame.hitTest(CGPoint(x: 225, y: 185))?.entity, "stage:bg")

        // Viewport transform (2x scale + 10,20 offset) maps cleanly back to authored space.
        let viewportTx = CGAffineTransform(a: 2, b: 0, c: 0, d: 2, tx: 10, ty: 20)
        let scaledHit = frame.hitTest(CGPoint(x: 10 + 250 * 2, y: 20 + 90 * 2), viewportTransform: viewportTx)
        XCTAssertEqual(scaledHit?.entity, "badge:circle")
    }

    func testNativeArtifactInteractiveStateMachineInputsAndPointerDispatch() async throws {
        let dir = FileManager.default.temporaryDirectory
            .appendingPathComponent("superimg-interactive-test-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }

        let programCode = """
        var __template = (function() {
          function h(type, props) {
            var children = [];
            for (var i = 2; i < arguments.length; i++) children.push(arguments[i]);
            return { $$typeof: "@foxworth/superimg/element", type: type, props: props || {}, children: children };
          }
          var sm = {
            kind: "@foxworth/superimg/state-machine",
            id: "card-toggle",
            initial: "idle",
            states: {
              idle: { color: "#1e293b", x: 40 },
              active: { color: "#22c55e", x: 180 }
            },
            transitions: [
              { from: "idle", to: "active", trigger: "tap:cta", duration: 0.25 },
              { from: "active", to: "idle", trigger: "reset", duration: 0.25 }
            ]
          };
          var media = {
            kind: "media",
            media: "video",
            medium: "html",
            animated: true,
            config: { width: 400, height: 240, fps: 30, duration: 2 },
            sample: { label: "Start" },
            stateMachine: sm,
            render: function(ctx) {
              var st = ctx.state ? ctx.state.values : { color: "#1e293b", x: 40 };
              var label = (ctx.inputs && ctx.inputs.label) || "Start";
              return h("Frame", { width: 400, height: 240, entity: "root" },
                h("Frame", {
                  x: st.x,
                  y: 60,
                  width: 140,
                  height: 80,
                  fill: st.color,
                  entity: "cta",
                  sourceRef: "interactive.media.ts:20"
                },
                  h("Text", { size: 20, color: "#ffffff", entity: "cta:label" }, label)
                )
              );
            }
          };
          return { default: media };
        })();
        """

        let mediaObj: [String: Any] = [
            "kind": "@foxworth/superimg/media-ir",
            "schemaVersion": 0,
            "identity": ["id": "interactive-demo"],
            "canvas": ["width": 400, "height": 240],
            "clock": ["fps": 30, "durationSeconds": 2, "totalFrames": 60],
            "animated": true,
        ]
        let jobObj: [String: Any] = [
            "schemaVersion": 0,
            "width": 400,
            "height": 240,
            "fps": 30,
            "durationSeconds": 2,
            "totalFrames": 60,
            "animated": true,
            "medium": "html",
            "data": ["label": "Start"],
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
        let hashManifest = files
            .map { "\($0.0):\(sha256Hex($0.1))" }
            .sorted()
            .joined(separator: "\n")
        let artifactHash = sha256Hex(Data(hashManifest.utf8))
        let artifactManifest: [String: Any] = [
            "kind": "@foxworth/superimg/artifact",
            "schemaVersion": 0,
            "artifactHash": artifactHash,
            "files": files.map { ["path": $0.0, "bytes": $0.1.count, "sha256": sha256Hex($0.1)] },
        ]
        let manifestData = try JSONSerialization.data(withJSONObject: artifactManifest, options: [.sortedKeys])
        try manifestData.write(to: dir.appendingPathComponent("artifact.json"))

        let artifact = try await SuperImgArtifact.load(directory: dir)
        defer { Task { await artifact.dispose() } }

        // 1. Initial idle frame: cta is at x = 40.
        let idleFrame = try await artifact.sample(.init(seconds: 0.0, width: 400, height: 240))
        let hit = idleFrame.hitTest(CGPoint(x: 90, y: 90), entityOnly: true)
        XCTAssertEqual(hit?.entity, "cta")
        XCTAssertEqual(hit?.bounds.x ?? -1, 40, accuracy: 0.5)

        // 2. Dispatch native pointer tap on resolved entity "cta" at t = 0.0s -> transitions to "active".
        let afterTap = try await artifact.dispatchPointer(
            SuperImgPointerEvent(kind: .tap, x: 90, y: 90, entity: hit?.entity, atSeconds: 0.0)
        )
        XCTAssertEqual(afterTap.state, "active")

        // 3. Sample after transition completes (t = 0.5s): cta moved to x = 180 and fill is #22c55e.
        let activeFrame = try await artifact.sample(.init(seconds: 0.5, width: 400, height: 240))
        let activeHit = activeFrame.hitTest(CGPoint(x: 220, y: 90), entityOnly: true)
        XCTAssertEqual(activeHit?.entity, "cta")
        XCTAssertEqual(activeHit?.bounds.x ?? -1, 180, accuracy: 0.5)

        // 4. Live typed input patch updates rendered text immediately.
        _ = try await artifact.setInputs(#"{"label":"Activated!"}"#, atSeconds: 0.6)
        let renamedFrame = try await artifact.sample(.init(seconds: 0.6, width: 400, height: 240))
        let textOp = renamedFrame.ops.first(where: { $0.kind == .text })
        XCTAssertEqual(textOp?.lines?.first?.text, "Activated!")

        // 5. Fire named trigger "reset" at t = 0.7s -> returns to "idle" at t = 1.2s.
        let afterReset = try await artifact.fireTrigger("reset", atSeconds: 0.7)
        XCTAssertEqual(afterReset.state, "idle")
        let resetFrame = try await artifact.sample(.init(seconds: 1.2, width: 400, height: 240))
        XCTAssertEqual(resetFrame.hitTest(CGPoint(x: 90, y: 90), entityOnly: true)?.bounds.x ?? -1, 40, accuracy: 0.5)
    }
}
