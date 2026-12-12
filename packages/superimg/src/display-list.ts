//! DisplayList v1 projections for hosts using the portable tree renderer.
import {
  DISPLAY_LIST_KIND, DISPLAY_LIST_SCHEMA_VERSION,
  type DisplayListFrame, type DisplayGradientStop,
  type DisplayOp, type DisplayStroke, type DisplayPaint,
} from "@superimg/stdlib/tree";
export {
  lowerDisplayList,
  DISPLAY_LIST_KIND,
  DISPLAY_LIST_SCHEMA_VERSION,
  type LowerDisplayListOptions,
  type DisplayListFrame,
  type DisplayOp,
  type DisplayOpBase,
  type DisplayMatrix,
  type DisplayRect,
  type DisplayPaint,
  type DisplayGradientStop,
  type DisplayStroke,
  type DisplayBlendMode,
  type DisplayClip,
  type DisplayMask,
  type DisplayShadow,
  type DisplayTextRun,
  type DisplayTextLine,
  type DisplayAnchor,
  type DisplayListIssue,
} from "@superimg/stdlib/tree";
export {
  encodeDisplayListBinary,
  decodeDisplayListBinary,
  DISPLAY_LIST_BINARY_MAGIC,
  DISPLAY_LIST_BINARY_VERSION,
} from "@superimg/stdlib/tree";
const DISPLAY_OP_KINDS = new Set<DisplayOp["kind"]>([
  "rect",
  "ellipse",
  "path",
  "image",
  "text",
  "video",
]);

export interface DisplayListValidationIssue {
  readonly severity: "error" | "warning";
  readonly code: string;
  readonly message: string;
  readonly opId?: string;
}

export function isDisplayListFrame(value: unknown): value is DisplayListFrame {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    v.kind === DISPLAY_LIST_KIND &&
    v.schemaVersion === DISPLAY_LIST_SCHEMA_VERSION &&
    typeof v.width === "number" &&
    typeof v.height === "number" &&
    Array.isArray(v.ops)
  );
}
function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isValidPaint(paint: unknown): boolean {
  if (!paint || typeof paint !== "object") return false;
  const p = paint as Record<string, unknown>;
  if (p.kind === "solid") {
    return typeof p.color === "string" && p.color.trim().length > 0;
  }
  if (p.kind === "linearGradient") {
    if (
      !isFiniteNum(p.x1) ||
      !isFiniteNum(p.y1) ||
      !isFiniteNum(p.x2) ||
      !isFiniteNum(p.y2) ||
      !Array.isArray(p.stops) ||
      p.stops.length === 0
    ) {
      return false;
    }
    return p.stops.every(
      (s: unknown) =>
        s !== null &&
        typeof s === "object" &&
        typeof (s as DisplayGradientStop).color === "string" &&
        (s as DisplayGradientStop).color.trim().length > 0 &&
        isFiniteNum((s as DisplayGradientStop).offset) &&
        (s as DisplayGradientStop).offset >= 0 &&
        (s as DisplayGradientStop).offset <= 1,
    );
  }
  if (p.kind === "radialGradient") {
    if (
      !isFiniteNum(p.cx) ||
      !isFiniteNum(p.cy) ||
      !isFiniteNum(p.r) ||
      p.r < 0 ||
      !Array.isArray(p.stops) ||
      p.stops.length === 0
    ) {
      return false;
    }
    return p.stops.every(
      (s: unknown) =>
        s !== null &&
        typeof s === "object" &&
        typeof (s as DisplayGradientStop).color === "string" &&
        (s as DisplayGradientStop).color.trim().length > 0 &&
        isFiniteNum((s as DisplayGradientStop).offset) &&
        (s as DisplayGradientStop).offset >= 0 &&
        (s as DisplayGradientStop).offset <= 1,
    );
  }
  return false;
}
export function validateDisplayListFrame(frame: DisplayListFrame): DisplayListValidationIssue[] {
  const issues: DisplayListValidationIssue[] = [];
  if (!frame || typeof frame !== "object") {
    return [{ severity: "error", code: "DL_INVALID_FRAME", message: "DisplayList frame must be an object" }];
  }
  if (frame.kind !== DISPLAY_LIST_KIND) {
    issues.push({
      severity: "error",
      code: "DL_INVALID_KIND",
      message: `DisplayList kind must be "${DISPLAY_LIST_KIND}", got "${String(frame.kind)}"`,
    });
  }
  if (frame.schemaVersion !== DISPLAY_LIST_SCHEMA_VERSION) {
    issues.push({
      severity: "error",
      code: "DL_INVALID_VERSION",
      message: `DisplayList schemaVersion must be ${DISPLAY_LIST_SCHEMA_VERSION}, got ${String(frame.schemaVersion)}`,
    });
  }
  if (!isFiniteNum(frame.width) || frame.width <= 0 || !isFiniteNum(frame.height) || frame.height <= 0) {
    issues.push({
      severity: "error",
      code: "DL_INVALID_DIMENSIONS",
      message: `DisplayList dimensions must be finite positive numbers, got ${String(frame.width)}x${String(frame.height)}`,
    });
  }
  if (!Array.isArray(frame.ops)) {
    issues.push({
      severity: "error",
      code: "DL_INVALID_OPS",
      message: "DisplayList ops must be an array",
    });
    return issues;
  }

  const seenIds = new Set<string>();
  for (const op of frame.ops) {
    if (!op || typeof op !== "object") {
      issues.push({ severity: "error", code: "DL_INVALID_OP", message: "DisplayList op must be an object" });
      continue;
    }
    if (typeof op.id !== "string" || op.id.length === 0) {
      issues.push({ severity: "error", code: "DL_EMPTY_OP_ID", message: "DisplayList op missing non-empty id" });
      continue;
    }
    if (seenIds.has(op.id)) {
      issues.push({
        severity: "error",
        code: "DL_DUPLICATE_OP_ID",
        message: `Duplicate DisplayList op id "${op.id}"`,
        opId: op.id,
      });
    }
    seenIds.add(op.id);

    if (!DISPLAY_OP_KINDS.has(op.kind)) {
      issues.push({
        severity: "error",
        code: "DL_UNKNOWN_OP_KIND",
        message: `Unsupported DisplayList op kind "${String((op as { kind?: unknown }).kind)}" on "${op.id}"`,
        opId: op.id,
      });
      continue;
    }

    const b = op.bounds;
    if (
      !b ||
      !isFiniteNum(b.x) ||
      !isFiniteNum(b.y) ||
      !isFiniteNum(b.width) ||
      !isFiniteNum(b.height) ||
      b.width < 0 ||
      b.height < 0
    ) {
      issues.push({
        severity: "error",
        code: "DL_INVALID_BOUNDS",
        message: `DisplayList op "${op.id}" has invalid bounds`,
        opId: op.id,
      });
    }

    const opacity = op.opacity ?? 1;
    if (!isFiniteNum(opacity) || opacity < 0 || opacity > 1) {
      issues.push({
        severity: "error",
        code: "DL_INVALID_OPACITY",
        message: `DisplayList op "${op.id}" opacity must be in [0, 1], got ${String(op.opacity)}`,
        opId: op.id,
      });
    }

    if (op.kind === "video" || op.shadow?.inset || (op.shadow && op.feather)) {
      issues.push({ severity: "warning", code: "DL_SVG_APPROXIMATION", opId: op.id,
        message: "Static SVG uses a video placeholder and cannot combine shadow and feather or render inset shadows" });
    }
    if (op.matrix) {
      const m = op.matrix;
      if (
        !isFiniteNum(m.a) ||
        !isFiniteNum(m.b) ||
        !isFiniteNum(m.c) ||
        !isFiniteNum(m.d) ||
        !isFiniteNum(m.e) ||
        !isFiniteNum(m.f)
      ) {
        issues.push({
          severity: "error",
          code: "DL_INVALID_MATRIX",
          message: `DisplayList op "${op.id}" has non-finite transform matrix`,
          opId: op.id,
        });
      }
    }

    if (op.clips && !Array.isArray(op.clips)) {
      issues.push({ severity: "error", code: "DL_INVALID_CLIP", message: "Expected an array of clips", opId: op.id });
    } else if (op.clips) {
      for (const clip of op.clips) {
        if (
          !clip || !isFiniteNum(clip.x) ||
          !isFiniteNum(clip.y) ||
          !isFiniteNum(clip.width) ||
          !isFiniteNum(clip.height) ||
          clip.width < 0 ||
          clip.height < 0 ||
          (clip.radius !== undefined && (!isFiniteNum(clip.radius) || clip.radius < 0))
        ) {
          issues.push({
            severity: "error",
            code: "DL_INVALID_CLIP",
            message: `DisplayList op "${op.id}" has invalid clip rect`,
            opId: op.id,
          });
        }
      }
    }

    if ("fill" in op && op.fill !== undefined && !isValidPaint(op.fill)) {
      issues.push({
        severity: "error",
        code: "DL_INVALID_FILL",
        message: `DisplayList op "${op.id}" has invalid fill paint`,
        opId: op.id,
      });
    }

    if ("stroke" in op && op.stroke !== undefined) {
      const s = op.stroke;
      if (!s || typeof s.color !== "string" || s.color.trim().length === 0 || !isFiniteNum(s.width) || s.width < 0) {
        issues.push({
          severity: "error",
          code: "DL_INVALID_STROKE",
          message: `DisplayList op "${op.id}" has invalid stroke`,
          opId: op.id,
        });
      }
    }

    if (op.kind === "path" && (typeof op.d !== "string" || op.d.trim().length === 0)) {
      issues.push({
        severity: "error",
        code: "DL_EMPTY_PATH",
        message: `DisplayList path op "${op.id}" missing SVG path data "d"`,
        opId: op.id,
      });
    }

    if ((op.kind === "image" || op.kind === "video") && (typeof op.asset !== "string" || !op.asset)) {
      issues.push({ severity: "error", code: "DL_INVALID_ASSET", opId: op.id, message: "Expected an asset reference" });
    }
    if (op.kind === "text") {
      if (typeof op.fontFamily !== "string" || typeof op.fontStyle !== "string" ||
          typeof op.color !== "string" || !isFiniteNum(op.fontWeight)) {
        issues.push({ severity: "error", code: "DL_INVALID_TEXT_STYLE", opId: op.id, message: "Invalid text style" });
      }
      if (!Array.isArray(op.lines) || op.lines.some(line => !line || typeof line.text !== "string" ||
        !isFiniteNum(line.x) || !isFiniteNum(line.baselineY) || (line.runs !== undefined && (
          !Array.isArray(line.runs) || line.runs.some(run => !run || typeof run.text !== "string" || !isFiniteNum(run.x))
        )))) {
        issues.push({
          severity: "error",
          code: "DL_INVALID_TEXT_LINES",
          message: `DisplayList text op "${op.id}" has invalid lines`,
          opId: op.id,
        });
      }
      if (!isFiniteNum(op.fontSize) || op.fontSize <= 0) {
        issues.push({
          severity: "error",
          code: "DL_INVALID_FONT_SIZE",
          message: `DisplayList text op "${op.id}" has invalid fontSize`,
          opId: op.id,
        });
      }
      if (isFiniteNum(frame.width) && isFiniteNum(frame.height) && b && isFiniteNum(b.x) && isFiniteNum(b.y)) {
        if (b.x + b.width > frame.width + 2 || b.y + b.height > frame.height + 2 || b.x < -2 || b.y < -2) {
          issues.push({
            severity: "warning",
            code: "DL_TEXT_OUT_OF_BOUNDS",
            message: `DisplayList text op "${op.id}" extends past ${frame.width}x${frame.height} canvas`,
            opId: op.id,
          });
        }
      }
    }
  }

  if (Array.isArray(frame.issues)) {
    for (const issue of frame.issues) {
      if (!issue) continue;
      issues.push({
        severity: "warning",
        code: `DL_LOWERING_${issue.code}`,
        message: issue.message,
        ...(issue.nodeId ? { opId: issue.nodeId } : {}),
      });
    }
  }

  return issues;
}
function escXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n * 1000) / 1000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

function paintToSvgAttr(paint: DisplayPaint | undefined, defs: string[], nextDefId: () => string): string {
  if (!paint) return "none";
  if (paint.kind === "solid") return escXml(paint.color);
  const id = nextDefId();
  const stops = paint.stops
    .map((s) => `<stop offset="${fmt(s.offset * 100)}%" stop-color="${escXml(s.color)}" />`)
    .join("");
  if (paint.kind === "linearGradient") {
    defs.push(
      `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fmt(paint.x1)}" y1="${fmt(paint.y1)}" x2="${fmt(paint.x2)}" y2="${fmt(paint.y2)}">${stops}</linearGradient>`,
    );
    return `url(#${id})`;
  }
  defs.push(
    `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${fmt(paint.cx)}" cy="${fmt(paint.cy)}" r="${fmt(paint.r)}">${stops}</radialGradient>`,
  );
  return `url(#${id})`;
}

function strokeAttrs(stroke: DisplayStroke | undefined): string {
  if (!stroke || stroke.width <= 0) return "";
  const parts = [
    `stroke="${escXml(stroke.color)}"`,
    `stroke-width="${fmt(stroke.width)}"`,
  ];
  if (stroke.lineCap) parts.push(`stroke-linecap="${escXml(stroke.lineCap)}"`);
  if (stroke.lineJoin) parts.push(`stroke-linejoin="${escXml(stroke.lineJoin)}"`);
  if (stroke.dashArray && stroke.dashArray.length > 0) {
    parts.push(`stroke-dasharray="${stroke.dashArray.map(fmt).join(" ")}"`);
  }
  if (stroke.dashOffset !== undefined) {
    parts.push(`stroke-dashoffset="${fmt(stroke.dashOffset)}"`);
  }
  return " " + parts.join(" ");
}

/** Match the tree renderer. Explicit dash arrays take precedence over trim. */
function pathStrokeAttrs(op: Extract<DisplayOp, { kind: "path" }>): string {
  const stroke = op.stroke;
  if (!stroke || stroke.dashArray || (op.trimStart === undefined && op.trimEnd === undefined && op.trimOffset === undefined)) {
    return strokeAttrs(stroke);
  }
  const start = Math.max(0, Math.min(1, op.trimStart ?? 0));
  const end = Math.max(0, Math.min(1, op.trimEnd ?? 1));
  const length = Math.abs(end - start);
  if (length <= 1e-6) return ' stroke="none"';
  if (length >= 1 - 1e-6) return strokeAttrs(stroke);
  const offset = ((Math.min(start, end) + (op.trimOffset ?? 0)) % 1 + 1) % 1;
  const gap = offset + length > 1 + 1e-9 ? 1 - length : 2;
  return ' pathLength="1"' + strokeAttrs({ ...stroke, dashArray: [length, gap], dashOffset: -offset });
}

function renderOpShape(op: DisplayOp, defs: string[], nextDefId: () => string): string {
  const b = op.bounds;
  switch (op.kind) {
    case "rect": {
      const fill = paintToSvgAttr(op.fill, defs, nextDefId);
      const inset = op.borderBox && op.stroke && op.stroke.width > 0 ? op.stroke.width / 2 : 0;
      const x = b.x + inset;
      const y = b.y + inset;
      const w = Math.max(0, b.width - inset * 2);
      const h = Math.max(0, b.height - inset * 2);
      const r = op.radius ? Math.max(0, Math.min(op.radius - inset, w / 2, h / 2)) : 0;
      const rxAttr = r > 0 ? ` rx="${fmt(r)}" ry="${fmt(r)}"` : "";
      return `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(h)}"${rxAttr} fill="${fill}"${strokeAttrs(op.stroke)} />`;
    }
    case "ellipse": {
      const fill = paintToSvgAttr(op.fill, defs, nextDefId);
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const rx = b.width / 2;
      const ry = b.height / 2;
      return `<ellipse cx="${fmt(cx)}" cy="${fmt(cy)}" rx="${fmt(rx)}" ry="${fmt(ry)}" fill="${fill}"${strokeAttrs(op.stroke)} />`;
    }
    case "path": {
      const fill = paintToSvgAttr(op.fill, defs, nextDefId);
      const fillRule = op.fillRule ? ` fill-rule="${escXml(op.fillRule)}"` : "";
      return `<path d="${escXml(op.d)}" fill="${fill}"${fillRule}${pathStrokeAttrs(op)} />`;
    }
    case "image": {
      const par = op.fit === "fill" ? "none" : op.fit === "contain" ? "xMidYMid meet" : "xMidYMid slice";
      const renderStyle = op.pixelArt ? ` image-rendering="pixelated"` : "";
      let clipAttr = "";
      if (op.radius && op.radius > 0) {
        const cid = nextDefId();
        const r = Math.min(op.radius, b.width / 2, b.height / 2);
        defs.push(
          `<clipPath id="${cid}"><rect x="${fmt(b.x)}" y="${fmt(b.y)}" width="${fmt(b.width)}" height="${fmt(b.height)}" rx="${fmt(r)}" ry="${fmt(r)}" /></clipPath>`,
        );
        clipAttr = ` clip-path="url(#${cid})"`;
      }
      return `<image href="${escXml(op.asset)}" x="${fmt(b.x)}" y="${fmt(b.y)}" width="${fmt(b.width)}" height="${fmt(b.height)}" preserveAspectRatio="${par}"${renderStyle}${clipAttr} />`;
    }
    case "video": {
      // Deterministic vector placeholder when video frames are not decoded in static SVG lane.
      const r = op.radius ? Math.min(op.radius, b.width / 2, b.height / 2) : 0;
      const rxAttr = r > 0 ? ` rx="${fmt(r)}" ry="${fmt(r)}"` : "";
      return `<rect x="${fmt(b.x)}" y="${fmt(b.y)}" width="${fmt(b.width)}" height="${fmt(b.height)}"${rxAttr} fill="#18181b" stroke="#3f3f46" stroke-width="1" />`;
    }
    case "text": {
      const letterAttr =
        op.letterSpacing !== undefined && op.letterSpacing !== 0
          ? ` letter-spacing="${fmt(op.letterSpacing)}"`
          : "";
      const baseAttrs =
        `font-family="${escXml(op.fontFamily)}" font-size="${fmt(op.fontSize)}" ` +
        `font-weight="${fmt(op.fontWeight)}" font-style="${escXml(op.fontStyle)}" ` +
        `fill="${escXml(op.color)}"${letterAttr}`;
      return op.lines
        .map((line) => {
          if (line.runs && line.runs.length > 0) {
            const spans = line.runs
              .map((run) => {
                const attrs = [`x="${fmt(run.x)}"`];
                if (run.color) attrs.push(`fill="${escXml(run.color)}"`);
                if (run.fontWeight !== undefined) attrs.push(`font-weight="${fmt(run.fontWeight)}"`);
                if (run.fontStyle) attrs.push(`font-style="${escXml(run.fontStyle)}"`);
                if (run.fontSize !== undefined) attrs.push(`font-size="${fmt(run.fontSize)}"`);
                return `<tspan ${attrs.join(" ")}>${escXml(run.text)}</tspan>`;
              })
              .join("");
            return `<text y="${fmt(line.baselineY)}" ${baseAttrs} xml:space="preserve">${spans}</text>`;
          }
          return `<text x="${fmt(line.x)}" y="${fmt(line.baselineY)}" ${baseAttrs} xml:space="preserve">${escXml(line.text)}</text>`;
        })
        .join("");
    }
  }
}

/**
 * Convert a trusted frame to static SVG. Asset references remain host-owned.
 * Inspect validation warnings before using approximate projections.
 */
export function displayListToSvg(frame: DisplayListFrame): string {
  const error = validateDisplayListFrame(frame).find(issue => issue.severity === "error");
  if (error) throw new TypeError(error.message);
  const defs: string[] = [];
  let defSeq = 0;
  const nextDefId = () => `dl-${++defSeq}`;

  const body: string[] = [];

  for (const op of frame.ops) {
    if (op.opacity !== undefined && op.opacity <= 0) continue;
    let node = renderOpShape(op, defs, nextDefId);

    const groupAttrs: string[] = [];
    if (op.matrix) {
      const m = op.matrix;
      if (!(m.a === 1 && m.b === 0 && m.c === 0 && m.d === 1 && m.e === 0 && m.f === 0)) {
        groupAttrs.push(`transform="matrix(${fmt(m.a)} ${fmt(m.b)} ${fmt(m.c)} ${fmt(m.d)} ${fmt(m.e)} ${fmt(m.f)})"`);
      }
    }
    if (op.opacity !== undefined && op.opacity < 1) {
      groupAttrs.push(`opacity="${fmt(op.opacity)}"`);
    }
    if (op.blendMode && op.blendMode !== "normal") {
      groupAttrs.push(`style="mix-blend-mode:${escXml(op.blendMode)}"`);
    }

    if (op.shadow && !op.shadow.inset) {
      const fid = nextDefId();
      defs.push(
        `<filter id="${fid}" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="${fmt(op.shadow.offsetX)}" dy="${fmt(op.shadow.offsetY)}" stdDeviation="${fmt(op.shadow.blur / 2)}" flood-color="${escXml(op.shadow.color)}" /></filter>`,
      );
      groupAttrs.push(`filter="url(#${fid})"`);
    } else if (op.feather && op.feather > 0) {
      const fid = nextDefId();
      defs.push(
        `<filter id="${fid}" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="${fmt(op.feather)}" /></filter>`,
      );
      groupAttrs.push(`filter="url(#${fid})"`);
    }

    if (op.mask && op.mask.d) {
      const mid = nextDefId();
      const fillRule = op.mask.fillRule ? ` fill-rule="${escXml(op.mask.fillRule)}"` : "";
      defs.push(
        `<mask id="${mid}"><path transform="translate(${fmt(op.bounds.x)} ${fmt(op.bounds.y)})" d="${escXml(op.mask.d)}" fill="#ffffff"${fillRule} /></mask>`,
      );
      groupAttrs.push(`mask="url(#${mid})"`);
    }

    if (groupAttrs.length > 0) {
      node = `<g ${groupAttrs.join(" ")}>${node}</g>`;
    }

    // Clips are evaluated in authored coordinates outside op.matrix (matching DisplayList.swift).
    if (op.clips && op.clips.length > 0) {
      for (const clip of op.clips) {
        const cid = nextDefId();
        const r = clip.radius ? Math.min(clip.radius, clip.width / 2, clip.height / 2) : 0;
        const rxAttr = r > 0 ? ` rx="${fmt(r)}" ry="${fmt(r)}"` : "";
        defs.push(
          `<clipPath id="${cid}"><rect x="${fmt(clip.x)}" y="${fmt(clip.y)}" width="${fmt(clip.width)}" height="${fmt(clip.height)}"${rxAttr} /></clipPath>`,
        );
        node = `<g clip-path="url(#${cid})">${node}</g>`;
      }
    }

    body.push(node);
  }

  const defsBlock = defs.length > 0 ? `<defs>${defs.join("")}</defs>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(frame.width)}" height="${fmt(frame.height)}" viewBox="0 0 ${fmt(frame.width)} ${fmt(frame.height)}">${defsBlock}${body.join("")}</svg>`;
}
