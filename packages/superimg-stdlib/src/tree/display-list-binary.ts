//! Compact zero-dependency binary wire codec for DisplayList v1 frames (`SIDL` v1).
//!
//! Deduplicates repeated strings (colors, font families, entity IDs, asset keys) into a
//! UTF-8 string table and encodes coordinates/matrices as little-endian IEEE-754 floats.
//! Mirrors `DisplayListBinary.swift` and `DisplayListBinary.kt` byte-for-byte.

import type { MediaOriginRef } from "../scene-types.js";
import {
  DISPLAY_LIST_KIND,
  DISPLAY_LIST_SCHEMA_VERSION,
  type DisplayAnchor,
  type DisplayBlendMode,
  type DisplayClip,
  type DisplayGradientStop,
  type DisplayListFrame,
  type DisplayListIssue,
  type DisplayMask,
  type DisplayMatrix,
  type DisplayOp,
  type DisplayOpBase,
  type DisplayPaint,
  type DisplayShadow,
  type DisplayStroke,
  type DisplayTextLine,
  type DisplayTextRun,
} from "./display-list.js";

export const DISPLAY_LIST_BINARY_MAGIC = "SIDL" as const;
export const DISPLAY_LIST_BINARY_VERSION = 1 as const;

const MAGIC_BYTES = [0x53, 0x49, 0x44, 0x4c] as const;

const KIND_RECT = 0;
const KIND_ELLIPSE = 1;
const KIND_PATH = 2;
const KIND_IMAGE = 3;
const KIND_TEXT = 4;
const KIND_VIDEO = 5;

const BASE_MATRIX = 1 << 0;
const BASE_OPACITY = 1 << 1;
const BASE_BLEND_MODE = 1 << 2;
const BASE_CLIPS = 1 << 3;
const BASE_ENTITY = 1 << 4;
const BASE_SOURCE_REF = 1 << 5;
const BASE_ORIGIN = 1 << 6;
const BASE_FEATHER = 1 << 7;
const BASE_MASK = 1 << 8;
const BASE_SHADOW = 1 << 9;

const ORIGIN_LINE = 1 << 0;
const ORIGIN_COLUMN = 1 << 1;
const ORIGIN_PATH = 1 << 2;
const ORIGIN_BLOCK_ID = 1 << 3;

const PAINT_SOLID = 1;
const PAINT_LINEAR = 2;
const PAINT_RADIAL = 3;

const BLEND_MODES: readonly DisplayBlendMode[] = ["normal", "multiply", "screen", "overlay"];
const LINE_CAPS = ["butt", "round", "square"] as const;
const LINE_JOINS = ["miter", "round", "bevel"] as const;
const IMAGE_FITS = ["cover", "contain", "fill"] as const;
const TEXT_ALIGNS = ["left", "center", "right"] as const;

const nativeEncoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
const nativeDecoder = typeof TextDecoder !== "undefined" ? new TextDecoder() : null;

function encodeUtf8(str: string): Uint8Array {
  if (nativeEncoder) return nativeEncoder.encode(str);
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let cp = str.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
      const lo = str.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
        i++;
      }
    }
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return new Uint8Array(out);
}

function decodeUtf8(bytes: Uint8Array): string {
  if (nativeDecoder) return nativeDecoder.decode(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i++]!;
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0) {
      const b1 = bytes[i++] ?? 0;
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0) {
      const b1 = bytes[i++] ?? 0;
      const b2 = bytes[i++] ?? 0;
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
    } else {
      const b1 = bytes[i++] ?? 0;
      const b2 = bytes[i++] ?? 0;
      const b3 = bytes[i++] ?? 0;
      const cp =
        (((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)) -
        0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

class ByteWriter {
  private buf: Uint8Array;
  private view: DataView;
  pos = 0;

  constructor(initialCapacity = 1024) {
    this.buf = new Uint8Array(initialCapacity);
    this.view = new DataView(this.buf.buffer);
  }

  private ensure(extra: number): void {
    const needed = this.pos + extra;
    if (needed <= this.buf.length) return;
    let nextLen = this.buf.length * 2;
    while (nextLen < needed) nextLen *= 2;
    const next = new Uint8Array(nextLen);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }

  u8(v: number): void {
    this.ensure(1);
    this.buf[this.pos++] = v & 0xff;
  }

  u16(v: number): void {
    this.ensure(2);
    this.view.setUint16(this.pos, v, true);
    this.pos += 2;
  }

  i32(v: number): void {
    this.ensure(4);
    this.view.setInt32(this.pos, v, true);
    this.pos += 4;
  }

  f64(v: number): void {
    this.ensure(8);
    this.view.setFloat64(this.pos, v, true);
    this.pos += 8;
  }

  varint(v: number): void {
    let n = v >>> 0;
    this.ensure(5);
    while (n >= 0x80) {
      this.buf[this.pos++] = (n & 0x7f) | 0x80;
      n >>>= 7;
    }
    this.buf[this.pos++] = n;
  }

  bytes(src: Uint8Array): void {
    this.ensure(src.length);
    this.buf.set(src, this.pos);
    this.pos += src.length;
  }

  finish(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}

class ByteReader {
  private view: DataView;
  private pos = 0;

  constructor(private readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  private assertAvailable(n: number): void {
    if (this.pos + n > this.buf.length) {
      throw new RangeError("Unexpected end of DisplayList binary buffer");
    }
  }

  u8(): number {
    this.assertAvailable(1);
    return this.buf[this.pos++]!;
  }

  u16(): number {
    this.assertAvailable(2);
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }

  i32(): number {
    this.assertAvailable(4);
    const v = this.view.getInt32(this.pos, true);
    this.pos += 4;
    return v;
  }

  f64(): number {
    this.assertAvailable(8);
    const v = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }

  varint(): number {
    let result = 0;
    let shift = 0;
    while (true) {
      const b = this.u8();
      result |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) return result >>> 0;
      shift += 7;
      if (shift > 35) throw new RangeError("DisplayList binary varint overflow");
    }
  }

  slice(len: number): Uint8Array {
    this.assertAvailable(len);
    const out = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return out;
  }
}

class StringTable {
  constructor(private readonly onReference?: (value: string) => void) {}
  private readonly map = new Map<string, number>();
  readonly list: string[] = [];

  intern(value: string): number {
    this.onReference?.(value);
    const existing = this.map.get(value);
    if (existing !== undefined) return existing;
    const idx = this.list.length;
    this.map.set(value, idx);
    this.list.push(value);
    return idx;
  }
}

function writePaint(w: ByteWriter, paint: DisplayPaint, strings: StringTable): void {
  if (paint.kind === "solid") {
    w.u8(PAINT_SOLID);
    w.varint(strings.intern(paint.color));
    return;
  }
  if (paint.kind === "linearGradient") {
    w.u8(PAINT_LINEAR);
    w.f64(paint.x1);
    w.f64(paint.y1);
    w.f64(paint.x2);
    w.f64(paint.y2);
    w.varint(paint.stops.length);
    for (const stop of paint.stops) {
      w.varint(strings.intern(stop.color));
      w.f64(stop.offset);
    }
    return;
  }
  w.u8(PAINT_RADIAL);
  w.f64(paint.cx);
  w.f64(paint.cy);
  w.f64(paint.r);
  w.varint(paint.stops.length);
  for (const stop of paint.stops) {
    w.varint(strings.intern(stop.color));
    w.f64(stop.offset);
  }
}

function readPaint(r: ByteReader, strings: readonly string[]): DisplayPaint {
  const tag = r.u8();
  if (tag === PAINT_SOLID) {
    return { kind: "solid", color: readStr(r, strings) };
  }
  if (tag === PAINT_LINEAR) {
    const x1 = r.f64();
    const y1 = r.f64();
    const x2 = r.f64();
    const y2 = r.f64();
    const count = r.varint();
    const stops: DisplayGradientStop[] = [];
    for (let i = 0; i < count; i++) {
      stops.push({ color: readStr(r, strings), offset: r.f64() });
    }
    return { kind: "linearGradient", x1, y1, x2, y2, stops };
  }
  if (tag === PAINT_RADIAL) {
    const cx = r.f64();
    const cy = r.f64();
    const rVal = r.f64();
    const count = r.varint();
    const stops: DisplayGradientStop[] = [];
    for (let i = 0; i < count; i++) {
      stops.push({ color: readStr(r, strings), offset: r.f64() });
    }
    return { kind: "radialGradient", cx, cy, r: rVal, stops };
  }
  throw new RangeError(`Unknown DisplayPaint binary tag: ${tag}`);
}

function writeStroke(w: ByteWriter, stroke: DisplayStroke, strings: StringTable): void {
  w.varint(strings.intern(stroke.color));
  w.f64(stroke.width);
  const capCode = stroke.lineCap ? LINE_CAPS.indexOf(stroke.lineCap) + 1 : 0;
  const joinCode = stroke.lineJoin ? LINE_JOINS.indexOf(stroke.lineJoin) + 1 : 0;
  const hasDash = stroke.dashArray !== undefined && stroke.dashArray.length > 0;
  const hasOffset = stroke.dashOffset !== undefined;
  const flags =
    (capCode & 0x03) |
    ((joinCode & 0x03) << 2) |
    (hasDash ? 1 << 4 : 0) |
    (hasOffset ? 1 << 5 : 0);
  w.u8(flags);
  if (hasDash) {
    w.varint(stroke.dashArray!.length);
    for (const d of stroke.dashArray!) w.f64(d);
  }
  if (hasOffset) {
    w.f64(stroke.dashOffset!);
  }
}

function readStroke(r: ByteReader, strings: readonly string[]): DisplayStroke {
  const color = readStr(r, strings);
  const width = r.f64();
  const flags = r.u8();
  const capCode = flags & 0x03;
  const joinCode = (flags >> 2) & 0x03;
  const out: DisplayStroke = { color, width };
  if (capCode >= 1 && capCode <= 3) out.lineCap = LINE_CAPS[capCode - 1];
  if (joinCode >= 1 && joinCode <= 3) out.lineJoin = LINE_JOINS[joinCode - 1];
  if ((flags & (1 << 4)) !== 0) {
    const len = r.varint();
    const dashArray: number[] = [];
    for (let i = 0; i < len; i++) dashArray.push(r.f64());
    out.dashArray = dashArray;
  }
  if ((flags & (1 << 5)) !== 0) {
    out.dashOffset = r.f64();
  }
  return out;
}

function readStr(r: ByteReader, strings: readonly string[]): string {
  const idx = r.varint();
  if (idx >= strings.length) {
    throw new RangeError(`DisplayList binary string index out of bounds: ${idx}`);
  }
  return strings[idx]!;
}

/**
 * Encode a canonical `DisplayListFrame` into a compact `SIDL` v1 binary buffer.
 */
export function encodeDisplayListBinary(frame: DisplayListFrame): Uint8Array {
  return encodeFrame(frame);
}

/** Byte positions for rewriting variable-length text without losing string interning.
 * Positions within the body exclude the header and UTF-8 table. */
export function indexDisplayListBinary(frame: DisplayListFrame) {
  const index: BinaryIndex = { body: 0, refs: [], text: [], boxes: [] };
  const bytes = encodeFrame(frame, index);
  return { bytes, ...index };
}

interface BinaryIndex {
  body: number;
  boxes: {
    id: string;
    offset: number;
    flags: number;
    clips: { offset: number; radius: boolean }[];
  }[];
  refs: { at: number; value: string }[];
  text: { id: string; bounds: number; lines: number; end: number }[];
}

function encodeFrame(frame: DisplayListFrame, index?: BinaryIndex): Uint8Array {
  const body = new ByteWriter(Math.max(256, frame.ops.length * 48));

  const strings = new StringTable(index ? value => index.refs.push({ at: body.pos, value }) : undefined);
  body.varint(frame.ops.length);
  for (const op of frame.ops) {
    const kindCode =
      op.kind === "rect"
        ? KIND_RECT
        : op.kind === "ellipse"
          ? KIND_ELLIPSE
          : op.kind === "path"
            ? KIND_PATH
            : op.kind === "image"
              ? KIND_IMAGE
              : op.kind === "video"
                ? KIND_VIDEO
                : KIND_TEXT;
    body.u8(kindCode);

    let baseFlags = 0;
    if (op.matrix) baseFlags |= BASE_MATRIX;
    if (op.opacity !== 1) baseFlags |= BASE_OPACITY;
    if (op.blendMode !== undefined) baseFlags |= BASE_BLEND_MODE;
    if (op.clips && op.clips.length > 0) baseFlags |= BASE_CLIPS;
    if (op.entity !== undefined) baseFlags |= BASE_ENTITY;
    if (op.sourceRef !== undefined) baseFlags |= BASE_SOURCE_REF;
    if (op.origin !== undefined) baseFlags |= BASE_ORIGIN;
    if (op.feather !== undefined) baseFlags |= BASE_FEATHER;
    if (op.mask !== undefined) baseFlags |= BASE_MASK;
    if (op.shadow !== undefined) baseFlags |= BASE_SHADOW;
    const flags = body.pos;
    body.u16(baseFlags);

    body.varint(strings.intern(op.id));
    const bounds = body.pos;
    const clips: BinaryIndex["boxes"][number]["clips"] | undefined = index ? [] : undefined;
    if (index && clips) index.boxes.push({ id: op.id, offset: bounds, flags, clips });
    body.f64(op.bounds.x);
    body.f64(op.bounds.y);
    body.f64(op.bounds.width);
    body.f64(op.bounds.height);

    if (op.matrix) {
      body.f64(op.matrix.a);
      body.f64(op.matrix.b);
      body.f64(op.matrix.c);
      body.f64(op.matrix.d);
      body.f64(op.matrix.e);
      body.f64(op.matrix.f);
    }
    if (op.opacity !== 1) {
      body.f64(op.opacity);
    }
    if (op.blendMode !== undefined) {
      body.u8(Math.max(0, BLEND_MODES.indexOf(op.blendMode)));
    }
    if (op.clips && op.clips.length > 0) {
      body.varint(op.clips.length);
      for (const clip of op.clips) {
        clips?.push({ offset: body.pos, radius: clip.radius !== undefined });
        body.f64(clip.x);
        body.f64(clip.y);
        body.f64(clip.width);
        body.f64(clip.height);
        if (clip.radius !== undefined) {
          body.u8(1);
          body.f64(clip.radius);
        } else {
          body.u8(0);
        }
      }
    }
    if (op.entity !== undefined) body.varint(strings.intern(op.entity));
    if (op.sourceRef !== undefined) body.varint(strings.intern(op.sourceRef));
    if (op.origin !== undefined) {
      let oFlags = 0;
      if (op.origin.line !== undefined) oFlags |= ORIGIN_LINE;
      if (op.origin.column !== undefined) oFlags |= ORIGIN_COLUMN;
      if (op.origin.path !== undefined) oFlags |= ORIGIN_PATH;
      if (op.origin.blockId !== undefined) oFlags |= ORIGIN_BLOCK_ID;
      body.u8(oFlags);
      body.varint(strings.intern(op.origin.file));
      if (op.origin.line !== undefined) body.i32(op.origin.line);
      if (op.origin.column !== undefined) body.i32(op.origin.column);
      if (op.origin.path !== undefined) body.varint(strings.intern(op.origin.path));
      if (op.origin.blockId !== undefined) body.varint(strings.intern(op.origin.blockId));
    }
    if (op.feather !== undefined) body.f64(op.feather);
    if (op.mask !== undefined) {
      let mFlags = 0;
      if (op.mask.kind === "alpha") mFlags |= 1 << 0;
      if (op.mask.fillRule !== undefined) {
        mFlags |= 1 << 1;
        if (op.mask.fillRule === "evenodd") mFlags |= 1 << 2;
      }
      body.u8(mFlags);
      body.varint(strings.intern(op.mask.d));
    }
    if (op.shadow !== undefined) {
      body.u8(op.shadow.inset === true ? 1 : 0);
      body.varint(strings.intern(op.shadow.color));
      body.f64(op.shadow.offsetX);
      body.f64(op.shadow.offsetY);
      body.f64(op.shadow.blur);
    }

    switch (op.kind) {
      case "rect": {
        let f = 0;
        if (op.fill) f |= 1 << 0;
        if (op.stroke) f |= 1 << 1;
        if (op.radius !== undefined) f |= 1 << 2;
        if (op.borderBox === true) f |= 1 << 3;
        body.u8(f);
        if (op.fill) writePaint(body, op.fill, strings);
        if (op.stroke) writeStroke(body, op.stroke, strings);
        if (op.radius !== undefined) body.f64(op.radius);
        break;
      }
      case "ellipse": {
        let f = 0;
        if (op.fill) f |= 1 << 0;
        if (op.stroke) f |= 1 << 1;
        body.u8(f);
        if (op.fill) writePaint(body, op.fill, strings);
        if (op.stroke) writeStroke(body, op.stroke, strings);
        break;
      }
      case "path": {
        let f = 0;
        if (op.fill) f |= 1 << 0;
        if (op.fillRule !== undefined) f |= 1 << 1;
        if (op.fillRule === "evenodd") f |= 1 << 2;
        if (op.stroke) f |= 1 << 3;
        if (op.trimStart !== undefined) f |= 1 << 4;
        if (op.trimEnd !== undefined) f |= 1 << 5;
        if (op.trimOffset !== undefined) f |= 1 << 6;
        body.u8(f);
        body.varint(strings.intern(op.d));
        if (op.fill) writePaint(body, op.fill, strings);
        if (op.stroke) writeStroke(body, op.stroke, strings);
        if (op.trimStart !== undefined) body.f64(op.trimStart);
        if (op.trimEnd !== undefined) body.f64(op.trimEnd);
        if (op.trimOffset !== undefined) body.f64(op.trimOffset);
        break;
      }
      case "image": {
        const fitCode = Math.max(0, IMAGE_FITS.indexOf(op.fit));
        let f = fitCode & 0x03;
        if (op.pixelArt !== undefined) {
          f |= 1 << 2;
          if (op.pixelArt) f |= 1 << 3;
        }
        if (op.radius !== undefined) f |= 1 << 4;
        body.u8(f);
        body.varint(strings.intern(op.asset));
        if (op.radius !== undefined) body.f64(op.radius);
        break;
      }
      case "text": {
        const alignCode = Math.max(0, TEXT_ALIGNS.indexOf(op.align));
        const hasRuns = op.lines.some((l) => l.runs && l.runs.length > 0);
        let f =
          (op.fontStyle === "italic" ? 1 : 0) |
          ((alignCode & 0x03) << 1) |
          (op.metricsExact ? 1 << 3 : 0) |
          (op.letterSpacing !== undefined ? 1 << 4 : 0) |
          (hasRuns ? 1 << 5 : 0);
        body.u8(f);
        body.varint(strings.intern(op.fontFamily));
        body.f64(op.fontSize);
        body.i32(Math.round(op.fontWeight));
        if (op.letterSpacing !== undefined) body.f64(op.letterSpacing);
        body.f64(op.lineHeight);
        body.varint(strings.intern(op.color));
        const lines = body.pos;
        body.varint(op.lines.length);
        for (const line of op.lines) {
          body.varint(strings.intern(line.text));
          body.f64(line.x);
          body.f64(line.y);
          body.f64(line.baselineY);
          body.f64(line.width);
          if (hasRuns) {
            const runs = line.runs ?? [];
            body.varint(runs.length);
            for (const run of runs) {
              let rFlags = 0;
              if (run.color !== undefined) rFlags |= 1 << 0;
              if (run.fontWeight !== undefined) rFlags |= 1 << 1;
              if (run.fontStyle !== undefined) {
                rFlags |= 1 << 2;
                if (run.fontStyle === "italic") rFlags |= 1 << 3;
              }
              if (run.fontSize !== undefined) rFlags |= 1 << 4;
              body.u8(rFlags);
              body.varint(strings.intern(run.text));
              body.f64(run.x);
              body.f64(run.width);
              if (run.color !== undefined) body.varint(strings.intern(run.color));
              if (run.fontWeight !== undefined) body.i32(Math.round(run.fontWeight));
              if (run.fontSize !== undefined) body.f64(run.fontSize);
            }
          }
        }
        index?.text.push({ id: op.id, bounds, lines, end: body.pos });
        break;
      }
      case "video": {
        const fitCode = Math.max(0, IMAGE_FITS.indexOf(op.fit));
        let f = fitCode & 0x03;
        if (op.radius !== undefined) f |= 1 << 2;
        if (op.atSeconds !== undefined) f |= 1 << 3;
        body.u8(f);
        body.varint(strings.intern(op.asset));
        if (op.radius !== undefined) body.f64(op.radius);
        if (op.atSeconds !== undefined) body.f64(op.atSeconds);
        break;
      }
    }
  }

  body.varint(frame.anchors.length);
  for (const anchor of frame.anchors) {
    body.varint(strings.intern(anchor.entity));
    body.varint(strings.intern(anchor.name));
    body.f64(anchor.x);
    body.f64(anchor.y);
  }

  body.varint(frame.issues.length);
  for (const issue of frame.issues) {
    if (issue.nodeId !== undefined) {
      body.u8(1);
      body.varint(strings.intern(issue.nodeId));
    } else {
      body.u8(0);
    }
    body.varint(strings.intern(issue.code));
    body.varint(strings.intern(issue.message));
  }

  const bodyBytes = body.finish();
  const out = new ByteWriter(24 + strings.list.length * 16 + bodyBytes.length);
  for (const b of MAGIC_BYTES) out.u8(b);
  out.u16(DISPLAY_LIST_BINARY_VERSION);
  out.u16(0);
  out.f64(frame.width);
  out.f64(frame.height);

  out.varint(strings.list.length);
  for (const str of strings.list) {
    const encoded = encodeUtf8(str);
    out.varint(encoded.length);
    out.bytes(encoded);
  }
  if (index) index.body = out.pos;
  out.bytes(bodyBytes);
  return out.finish();
}

/**
 * Decode a `SIDL` v1 binary buffer back into a canonical `DisplayListFrame`.
 */
export function decodeDisplayListBinary(bytes: Uint8Array): DisplayListFrame {
  const r = new ByteReader(bytes);
  for (let i = 0; i < 4; i++) {
    if (r.u8() !== MAGIC_BYTES[i]) {
      throw new Error("Invalid DisplayList binary magic header (expected SIDL)");
    }
  }
  const version = r.u16();
  if (version !== DISPLAY_LIST_BINARY_VERSION) {
    throw new Error(`Unsupported DisplayList binary version: ${version}`);
  }
  r.u16(); // reserved flags
  const width = r.f64();
  const height = r.f64();

  const stringCount = r.varint();
  const strings: string[] = [];
  for (let i = 0; i < stringCount; i++) {
    const len = r.varint();
    strings.push(decodeUtf8(r.slice(len)));
  }

  const opCount = r.varint();
  const ops: DisplayOp[] = [];
  for (let i = 0; i < opCount; i++) {
    const kindCode = r.u8();
    const baseFlags = r.u16();
    const id = readStr(r, strings);
    const bounds = { x: r.f64(), y: r.f64(), width: r.f64(), height: r.f64() };
    let matrix: DisplayMatrix | undefined;
    if ((baseFlags & BASE_MATRIX) !== 0) {
      matrix = { a: r.f64(), b: r.f64(), c: r.f64(), d: r.f64(), e: r.f64(), f: r.f64() };
    }
    const opacity = (baseFlags & BASE_OPACITY) !== 0 ? r.f64() : 1;
    let blendMode: DisplayBlendMode | undefined;
    if ((baseFlags & BASE_BLEND_MODE) !== 0) {
      blendMode = BLEND_MODES[r.u8()] ?? "normal";
    }
    let clips: DisplayClip[] | undefined;
    if ((baseFlags & BASE_CLIPS) !== 0) {
      const count = r.varint();
      clips = [];
      for (let c = 0; c < count; c++) {
        const cx = r.f64();
        const cy = r.f64();
        const cw = r.f64();
        const ch = r.f64();
        const hasRadius = r.u8() !== 0;
        const clip: DisplayClip = { x: cx, y: cy, width: cw, height: ch };
        if (hasRadius) clip.radius = r.f64();
        clips.push(clip);
      }
    }
    const entity = (baseFlags & BASE_ENTITY) !== 0 ? readStr(r, strings) : undefined;
    const sourceRef = (baseFlags & BASE_SOURCE_REF) !== 0 ? readStr(r, strings) : undefined;
    let origin: MediaOriginRef | undefined;
    if ((baseFlags & BASE_ORIGIN) !== 0) {
      const oFlags = r.u8();
      const file = readStr(r, strings);
      const line = (oFlags & ORIGIN_LINE) !== 0 ? r.i32() : undefined;
      const column = (oFlags & ORIGIN_COLUMN) !== 0 ? r.i32() : undefined;
      const path = (oFlags & ORIGIN_PATH) !== 0 ? readStr(r, strings) : undefined;
      const blockId = (oFlags & ORIGIN_BLOCK_ID) !== 0 ? readStr(r, strings) : undefined;
      origin = {
        file,
        ...(line !== undefined ? { line } : {}),
        ...(column !== undefined ? { column } : {}),
        ...(path !== undefined ? { path } : {}),
        ...(blockId !== undefined ? { blockId } : {}),
      };
    }
    const feather = (baseFlags & BASE_FEATHER) !== 0 ? r.f64() : undefined;
    let mask: DisplayMask | undefined;
    if ((baseFlags & BASE_MASK) !== 0) {
      const mFlags = r.u8();
      const d = readStr(r, strings);
      const kind: "path" | "alpha" = (mFlags & (1 << 0)) !== 0 ? "alpha" : "path";
      const fillRule =
        (mFlags & (1 << 1)) !== 0 ? ((mFlags & (1 << 2)) !== 0 ? "evenodd" : "nonzero") : undefined;
      mask = { kind, d, ...(fillRule ? { fillRule } : {}) };
    }
    let shadow: DisplayShadow | undefined;
    if ((baseFlags & BASE_SHADOW) !== 0) {
      const sFlags = r.u8();
      const color = readStr(r, strings);
      const offsetX = r.f64();
      const offsetY = r.f64();
      const blur = r.f64();
      shadow = {
        color,
        offsetX,
        offsetY,
        blur,
        ...((sFlags & (1 << 0)) !== 0 ? { inset: true } : {}),
      };
    }

    const base: DisplayOpBase = {
      id,
      bounds,
      ...(matrix ? { matrix } : {}),
      opacity,
      ...(blendMode !== undefined ? { blendMode } : {}),
      ...(clips ? { clips } : {}),
      ...(entity !== undefined ? { entity } : {}),
      ...(sourceRef !== undefined ? { sourceRef } : {}),
      ...(origin !== undefined ? { origin } : {}),
      ...(feather !== undefined ? { feather } : {}),
      ...(mask !== undefined ? { mask } : {}),
      ...(shadow !== undefined ? { shadow } : {}),
    };

    if (kindCode === KIND_RECT) {
      const f = r.u8();
      const fill = (f & (1 << 0)) !== 0 ? readPaint(r, strings) : undefined;
      const stroke = (f & (1 << 1)) !== 0 ? readStroke(r, strings) : undefined;
      const radius = (f & (1 << 2)) !== 0 ? r.f64() : undefined;
      const borderBox = (f & (1 << 3)) !== 0 ? true : undefined;
      ops.push({
        ...base,
        kind: "rect",
        ...(fill ? { fill } : {}),
        ...(stroke ? { stroke } : {}),
        ...(radius !== undefined ? { radius } : {}),
        ...(borderBox !== undefined ? { borderBox } : {}),
      });
    } else if (kindCode === KIND_ELLIPSE) {
      const f = r.u8();
      const fill = (f & (1 << 0)) !== 0 ? readPaint(r, strings) : undefined;
      const stroke = (f & (1 << 1)) !== 0 ? readStroke(r, strings) : undefined;
      ops.push({
        ...base,
        kind: "ellipse",
        ...(fill ? { fill } : {}),
        ...(stroke ? { stroke } : {}),
      });
    } else if (kindCode === KIND_PATH) {
      const f = r.u8();
      const d = readStr(r, strings);
      const fill = (f & (1 << 0)) !== 0 ? readPaint(r, strings) : undefined;
      const fillRule =
        (f & (1 << 1)) !== 0 ? ((f & (1 << 2)) !== 0 ? "evenodd" : "nonzero") : undefined;
      const stroke = (f & (1 << 3)) !== 0 ? readStroke(r, strings) : undefined;
      const trimStart = (f & (1 << 4)) !== 0 ? r.f64() : undefined;
      const trimEnd = (f & (1 << 5)) !== 0 ? r.f64() : undefined;
      const trimOffset = (f & (1 << 6)) !== 0 ? r.f64() : undefined;
      ops.push({
        ...base,
        kind: "path",
        d,
        ...(fill ? { fill } : {}),
        ...(fillRule ? { fillRule } : {}),
        ...(stroke ? { stroke } : {}),
        ...(trimStart !== undefined ? { trimStart } : {}),
        ...(trimEnd !== undefined ? { trimEnd } : {}),
        ...(trimOffset !== undefined ? { trimOffset } : {}),
      });
    } else if (kindCode === KIND_IMAGE) {
      const f = r.u8();
      const fit = IMAGE_FITS[f & 0x03] ?? "cover";
      const pixelArt = (f & (1 << 2)) !== 0 ? (f & (1 << 3)) !== 0 : undefined;
      const asset = readStr(r, strings);
      const radius = (f & (1 << 4)) !== 0 ? r.f64() : undefined;
      ops.push({
        ...base,
        kind: "image",
        asset,
        fit,
        ...(pixelArt !== undefined ? { pixelArt } : {}),
        ...(radius !== undefined ? { radius } : {}),
      });
    } else if (kindCode === KIND_TEXT) {
      const f = r.u8();
      const fontStyle: "normal" | "italic" = (f & 1) !== 0 ? "italic" : "normal";
      const align = TEXT_ALIGNS[(f >> 1) & 0x03] ?? "left";
      const metricsExact = (f & (1 << 3)) !== 0;
      const hasLetterSpacing = (f & (1 << 4)) !== 0;
      const hasRuns = (f & (1 << 5)) !== 0;
      const fontFamily = readStr(r, strings);
      const fontSize = r.f64();
      const fontWeight = r.i32();
      const letterSpacing = hasLetterSpacing ? r.f64() : undefined;
      const lineHeight = r.f64();
      const color = readStr(r, strings);
      const lineCount = r.varint();
      const lines: DisplayTextLine[] = [];
      for (let l = 0; l < lineCount; l++) {
        const lineText = readStr(r, strings);
        const lx = r.f64();
        const ly = r.f64();
        const baselineY = r.f64();
        const lw = r.f64();
        let runs: DisplayTextRun[] | undefined;
        if (hasRuns) {
          const runCount = r.varint();
          if (runCount > 0) {
            runs = [];
            for (let ri = 0; ri < runCount; ri++) {
              const rFlags = r.u8();
              const rText = readStr(r, strings);
              const rx = r.f64();
              const rw = r.f64();
              const rColor = (rFlags & (1 << 0)) !== 0 ? readStr(r, strings) : undefined;
              const rWeight = (rFlags & (1 << 1)) !== 0 ? r.i32() : undefined;
              const rStyle: "normal" | "italic" | undefined =
                (rFlags & (1 << 2)) !== 0 ? ((rFlags & (1 << 3)) !== 0 ? "italic" : "normal") : undefined;
              const rSize = (rFlags & (1 << 4)) !== 0 ? r.f64() : undefined;
              runs.push({
                text: rText,
                x: rx,
                width: rw,
                ...(rColor !== undefined ? { color: rColor } : {}),
                ...(rWeight !== undefined ? { fontWeight: rWeight } : {}),
                ...(rStyle !== undefined ? { fontStyle: rStyle } : {}),
                ...(rSize !== undefined ? { fontSize: rSize } : {}),
              });
            }
          }
        }
        lines.push({
          text: lineText,
          x: lx,
          y: ly,
          baselineY,
          width: lw,
          ...(runs ? { runs } : {}),
        });
      }
      ops.push({
        ...base,
        kind: "text",
        lines,
        fontFamily,
        fontSize,
        fontWeight,
        fontStyle,
        ...(letterSpacing !== undefined ? { letterSpacing } : {}),
        lineHeight,
        align,
        color,
        metricsExact,
      });
    } else if (kindCode === KIND_VIDEO) {
      const f = r.u8();
      const fit = IMAGE_FITS[f & 0x03] ?? "cover";
      const asset = readStr(r, strings);
      const radius = (f & (1 << 2)) !== 0 ? r.f64() : undefined;
      const atSeconds = (f & (1 << 3)) !== 0 ? r.f64() : undefined;
      ops.push({
        ...base,
        kind: "video",
        asset,
        fit,
        ...(radius !== undefined ? { radius } : {}),
        ...(atSeconds !== undefined ? { atSeconds } : {}),
      });
    } else {
      throw new RangeError(`Unknown DisplayOp binary kind code: ${kindCode}`);
    }
  }

  const anchorCount = r.varint();
  const anchors: DisplayAnchor[] = [];
  for (let i = 0; i < anchorCount; i++) {
    anchors.push({
      entity: readStr(r, strings),
      name: readStr(r, strings),
      x: r.f64(),
      y: r.f64(),
    });
  }

  const issueCount = r.varint();
  const issues: DisplayListIssue[] = [];
  for (let i = 0; i < issueCount; i++) {
    const hasNodeId = r.u8() !== 0;
    const nodeId = hasNodeId ? readStr(r, strings) : undefined;
    const code = readStr(r, strings);
    const message = readStr(r, strings);
    issues.push({
      ...(nodeId !== undefined ? { nodeId } : {}),
      code,
      message,
    });
  }

  return {
    kind: DISPLAY_LIST_KIND,
    schemaVersion: DISPLAY_LIST_SCHEMA_VERSION,
    width,
    height,
    ops,
    anchors,
    issues,
  };
}
