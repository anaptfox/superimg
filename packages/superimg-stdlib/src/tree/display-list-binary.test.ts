import { describe, expect, it } from "vitest";
import {
  DISPLAY_LIST_BINARY_VERSION,
  DISPLAY_LIST_KIND,
  DISPLAY_LIST_SCHEMA_VERSION,
  decodeDisplayListBinary,
  encodeDisplayListBinary,
  lowerDisplayList,
  type DisplayListFrame,
} from "./index.js";
import { Frame, Text, Vector, Video, vector } from "./index.js";

describe("DisplayListBinaryCodec (SIDL v1)", () => {
  it("round-trips a full-featured DisplayListFrame losslessly across all op kinds and provenance", () => {
    const frame: DisplayListFrame = {
      kind: DISPLAY_LIST_KIND,
      schemaVersion: DISPLAY_LIST_SCHEMA_VERSION,
      width: 1920,
      height: 1080,
      ops: [
        {
          id: "bg-rect",
          kind: "rect",
          bounds: { x: 0, y: 0, width: 1920, height: 1080 },
          opacity: 1,
          fill: {
            kind: "linearGradient",
            x1: 0,
            y1: 0,
            x2: 1,
            y2: 1,
            stops: [
              { color: "#0f172aff", offset: 0 },
              { color: "#1e293bff", offset: 1 },
            ],
          },
          stroke: {
            color: "#38bdf8ff",
            width: 3,
            lineCap: "round",
            lineJoin: "bevel",
            dashArray: [8, 4],
            dashOffset: 2,
          },
          radius: 16,
          entity: "backdrop",
          sourceRef: "shots/open.md#L10",
          origin: {
            file: "shots/open.media.ts",
            line: 10,
            column: 4,
            path: "scene.backdrop",
            blockId: "blk-1",
          },
        },
        {
          id: "glow-orb",
          kind: "ellipse",
          bounds: { x: 200, y: 150, width: 120, height: 120 },
          matrix: { a: 1, b: 0, c: 0, d: 1, e: 12.5, f: -4.25 },
          opacity: 0.75,
          blendMode: "screen",
          clips: [{ x: 100, y: 100, width: 400, height: 400, radius: 24 }],
          feather: 6.5,
          fill: {
            kind: "radialGradient",
            cx: 0.5,
            cy: 0.5,
            r: 0.5,
            stops: [
              { color: "#fbbf24ff", offset: 0 },
              { color: "#fbbf2400", offset: 1 },
            ],
          },
          entity: "lantern-glow",
        },
        {
          id: "ink-stroke",
          kind: "path",
          bounds: { x: 50, y: 50, width: 300, height: 200 },
          opacity: 0.9,
          d: "M 50 150 C 120 50 230 250 350 150",
          fillRule: "evenodd",
          stroke: { color: "#111827ff", width: 4, lineCap: "round", lineJoin: "round" },
          trimStart: 0.1,
          trimEnd: 0.85,
          trimOffset: 0.25,
          feather: 1.5,
          entity: "character.tail",
        },
        {
          id: "sprite-1",
          kind: "image",
          bounds: { x: 600, y: 400, width: 128, height: 128 },
          opacity: 1,
          asset: "assets/fox.png",
          fit: "contain",
          pixelArt: true,
          radius: 8,
        },
        {
          id: "caption-1",
          kind: "text",
          bounds: { x: 100, y: 900, width: 800, height: 64 },
          opacity: 1,
          lines: [
            { text: "Hello Fireside — 🦊", x: 100, y: 900, baselineY: 942, width: 420 },
          ],
          fontFamily: "Fraunces, Georgia, serif",
          fontSize: 48,
          fontWeight: 700,
          fontStyle: "italic",
          letterSpacing: -0.5,
          lineHeight: 1.2,
          align: "center",
          color: "#f8fafcff",
          metricsExact: true,
          entity: "subtitle",
        },
      ],
      anchors: [
        { entity: "fox", name: "head", x: 664, y: 420 },
      ],
      issues: [
        { nodeId: "sprite-1", code: "ASSET_HINT", message: "Using pixel-art scaling" },
        { code: "INFO", message: "Frame validated" },
      ],
    };

    const bytes = encodeDisplayListBinary(frame);
    expect(bytes[0]).toBe(0x53); // 'S'
    expect(bytes[1]).toBe(0x49); // 'I'
    expect(bytes[2]).toBe(0x44); // 'D'
    expect(bytes[3]).toBe(0x4c); // 'L'
    expect(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(4, true)).toBe(
      DISPLAY_LIST_BINARY_VERSION,
    );

    const decoded = decodeDisplayListBinary(bytes);
    expect(decoded).toEqual(frame);

    const jsonBytes = new TextEncoder().encode(JSON.stringify(frame));
    expect(bytes.byteLength).toBeLessThan(jsonBytes.byteLength);
  });

  it("round-trips a lowered media tree with trim, feather, and provenance", () => {
    const tree = Frame(
      { width: 640, height: 360 },
      Vector(
        { viewBox: { x: 0, y: 0, width: 640, height: 360 } },
        vector.path({
          id: "ribbon",
          entity: "ribbon",
          d: "M 40 180 Q 320 40 600 180",
          stroke: "#f59e0b",
          strokeWidth: 6,
          trimStart: 0.15,
          trimEnd: 0.75,
          trimOffset: 0.1,
          feather: 3,
        }),
      ),
    );
    const frame = lowerDisplayList(tree, { width: 640, height: 360 });
    const bytes = encodeDisplayListBinary(frame);
    const decoded = decodeDisplayListBinary(bytes);
    expect(decoded).toEqual(frame);
    const pathOp = decoded.ops.find((o) => o.kind === "path");
    expect(pathOp?.kind).toBe("path");
    if (pathOp?.kind === "path") {
      expect(pathOp.trimStart).toBe(0.15);
      expect(pathOp.trimEnd).toBe(0.75);
      expect(pathOp.trimOffset).toBe(0.1);
      expect(pathOp.feather).toBe(3);
      expect(pathOp.entity).toBe("ribbon");
    }
  });

  it("round-trips DisplayList v1.1 masks, drop shadows, inline text runs, and video ops", () => {
    const tree = Frame(
      {
        id: "card",
        width: 640,
        height: 360,
        fill: "#0f172a",
        radius: 20,
        shadow: { color: "rgba(0,0,0,0.45)", offsetX: 0, offsetY: 12, blur: 24 },
        mask: { kind: "path", d: "M 0 0 L 640 0 L 600 360 L 0 360 Z", fillRule: "evenodd" },
      },
      Frame(
        { x: 40, y: 40 },
        Text({
          id: "headline",
          width: 560,
          size: 32,
          color: "#f8fafc",
          runs: [
            "Hello ",
            { text: "Native", color: "#38bdf8", weight: 800, italic: true, size: 36 },
            " World",
          ],
        }),
      ),
      Video({
        id: "broll",
        x: 40,
        y: 120,
        width: 320,
        height: 180,
        src: "clips/intro.mp4",
        fit: "cover",
        radius: 12,
        at: 1.5,
      }),
    );
    const frame = lowerDisplayList(tree, { width: 640, height: 360 });
    expect(frame.issues).toEqual([]);
    const bytes = encodeDisplayListBinary(frame);
    const decoded = decodeDisplayListBinary(bytes);
    expect(decoded).toEqual(frame);

    const card = decoded.ops.find((o) => o.id === "card");
    expect(card?.shadow).toEqual({ color: "#00000073", offsetX: 0, offsetY: 12, blur: 24 });
    expect(card?.mask).toEqual({ kind: "path", d: "M 0 0 L 640 0 L 600 360 L 0 360 Z", fillRule: "evenodd" });

    const textOp = decoded.ops.find((o) => o.id === "headline");
    expect(textOp?.kind).toBe("text");
    if (textOp?.kind === "text") {
      expect(textOp.lines[0]?.runs?.length).toBe(3);
      expect(textOp.lines[0]?.runs?.[1]).toMatchObject({
        text: "Native",
        color: "#38bdf8",
        fontWeight: 800,
        fontStyle: "italic",
        fontSize: 36,
      });
    }

    const vid = decoded.ops.find((o) => o.id === "broll");
    expect(vid).toMatchObject({
      kind: "video",
      asset: "clips/intro.mp4",
      fit: "cover",
      radius: 12,
      atSeconds: 1.5,
    });
  });

  it("rejects invalid magic bytes or unsupported versions", () => {
    expect(() => decodeDisplayListBinary(new Uint8Array([0, 1, 2, 3, 1, 0]))).toThrow(/magic/i);
    const badVersion = new Uint8Array([0x53, 0x49, 0x44, 0x4c, 99, 0, 0, 0]);
    expect(() => decodeDisplayListBinary(badVersion)).toThrow(/version/i);
  });
});
