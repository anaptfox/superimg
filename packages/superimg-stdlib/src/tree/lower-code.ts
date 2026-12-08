//! Structured `MediaElement<"Code">` HTML serializer (DOMPurify-free fast path).
//!
//! Kept outside `lower.ts` so templates that do not use `Code` or `Terminal`
//! pay zero bytes in the Player first-play bundle. Auto-registered whenever
//! `Code`, `Terminal`, or `@foxworth/superimg/code` is imported.

import type { MediaElement, MediaLayout } from "./node-types.js";
import type { StructuredCodeProps } from "./structured-code.js";
import { registerStructuredCodeSerializer, type StructuredCodeLowerHelpers } from "./lower.js";

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function codePad(pad: unknown): [number, number] {
  if (typeof pad === "number" && Number.isFinite(pad)) return [pad, pad];
  if (pad && typeof pad === "object") {
    const p = pad as Record<string, unknown>;
    return [num(p.left) ?? num(p.x) ?? 0, num(p.top) ?? num(p.y) ?? 0];
  }
  return [0, 0];
}

function codeIdSeg(v: string): string {
  return v.replace(/[^a-zA-Z0-9_:.-]/g, "_") || "0";
}

function codeTextStyle(item: {
  color?: string;
  background?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  opacity?: number;
}): string {
  let s = "";
  if (item.color) s += `color:${item.color};`;
  if (item.background) s += `background:${item.background};`;
  if (item.bold) s += "font-weight:700;";
  if (item.italic) s += "font-style:italic;";
  if (item.underline || item.strikethrough) {
    s += `text-decoration:${item.underline && item.strikethrough ? "underline line-through" : item.underline ? "underline" : "line-through"};`;
  }
  if (item.opacity !== undefined) s += `opacity:${item.opacity};`;
  return s;
}

export function serializeStructuredCode(
  el: MediaElement,
  attrs: string,
  box: MediaLayout | undefined,
  helpers: StructuredCodeLowerHelpers,
): string {
  const { escapeAttr, escapeHtml, escapedId, req } = helpers;
  const p = el.props as StructuredCodeProps & Record<string, unknown>;
  const [bx, by] = codePad(p.pad);
  const lh = p.fontSize * p.lineHeight;
  const gw = num(p.gutter?.width) ?? 0;
  const scope = codeIdSeg(
    typeof p.codeScope === "string" && p.codeScope
      ? p.codeScope
      : typeof p.id === "string" && p.id
        ? p.id
        : "0",
  );
  const svgW = Math.max(1, p.contentWidth ?? box?.width ?? 1);
  const svgH = Math.max(1, p.contentHeight ?? box?.height ?? 1);

  const safeId = (kind: string, key: string): string => {
    const id = escapeAttr(`si-code-${scope}-${kind}-${codeIdSeg(key)}`, req);
    if (req && !escapedId(id)) req();
    return ` id="${id}"`;
  };

  const semanticAttrs = (nodeId: string | undefined, actions: readonly string[] | undefined): string => {
    let out = "";
    if (nodeId) out += ` data-si-node="${escapeAttr(nodeId, req)}"`;
    if (actions?.length) out += ` data-si-actions="${escapeAttr(actions.join(" "), req)}"`;
    return out;
  };

  const emitRects = (over: boolean): string =>
    (p.rects ?? [])
      .filter((r) => (r.layer === "over") === over)
      .map((r) => {
        let s = `position:absolute;left:${bx + r.x}px;top:${by + r.y}px;width:${Math.max(0, r.width)}px;height:${Math.max(0, r.height)}px;box-sizing:border-box`;
        if (r.fill) s += `;background:${r.fill}`;
        if (r.stroke) s += `;border:${r.strokeWidth ?? 1}px solid ${r.stroke}`;
        if (r.radius && r.radius > 0) s += `;border-radius:${r.radius}px`;
        if (r.borderLeft) s += `;border-left:${r.borderLeft.width}px solid ${r.borderLeft.color}`;
        if (r.opacity !== undefined) s += `;opacity:${r.opacity}`;
        return `<div${r.id ? safeId("rect", r.id) : ""} style="${escapeAttr(s, req)}"></div>`;
      })
      .join("");

  const emitPaths = (over: boolean): string => {
    const list = (p.paths ?? []).filter((x) => (x.layer === "over") === over);
    if (!list.length) return "";
    req?.();
    const body = list
      .map(
        (x) =>
          `<path d="${escapeAttr(x.d, req)}" fill="${escapeAttr(x.fill ?? "none", req)}"${x.stroke ? ` stroke="${escapeAttr(x.stroke, req)}"` : ""}${x.strokeWidth !== undefined ? ` stroke-width="${x.strokeWidth}"` : ""}${x.opacity !== undefined ? ` opacity="${x.opacity}"` : ""}/>`,
      )
      .join("");
    return `<svg style="${escapeAttr(`position:absolute;left:${bx}px;top:${by}px;overflow:visible;pointer-events:none`, req)}" width="${svgW}" height="${svgH}">${body}</svg>`;
  };

  let inner = emitRects(false) + emitPaths(false);
  if (p.gutter) {
    for (const c of p.gutter.cells) {
      const op = c.opacity ?? p.gutter.opacity;
      inner += `<span style="${escapeAttr(`position:absolute;left:${bx}px;top:${by + c.y}px;width:${gw}px;height:${lh}px;color:${c.color ?? p.gutter.color};user-select:none;pointer-events:none${op !== undefined ? `;opacity:${op}` : ""}`, req)}">${escapeHtml(c.text)}</span>`;
    }
  }
  if (p.tokens?.length) {
    for (const t of p.tokens) {
      let s = `position:absolute;left:${bx + t.x}px;top:${by + t.y}px;height:${lh}px;${codeTextStyle(t)}`;
      const tx = t.tx ?? 0;
      const ty = t.ty ?? 0;
      const sc = t.scale ?? 1;
      if (tx || ty || sc !== 1) {
        s += `transform:translate3d(${tx}px,${ty}px,0)${sc !== 1 ? ` scale(${sc})` : ""};transform-origin:0 0`;
      }
      inner += `<span${safeId("tok", t.id)} style="${escapeAttr(s, req)}"${semanticAttrs(t.semanticId, t.actions)}>${escapeHtml(t.text)}</span>`;
    }
  } else if (p.lines?.length) {
    for (let i = 0; i < p.lines.length; i++) {
      const l = p.lines[i]!;
      const runs = l.runs
        .map((r) => {
          const rs = codeTextStyle(r);
          const sa = semanticAttrs(r.semanticId, r.actions);
          return rs || sa ? `<span${rs ? ` style="${escapeAttr(rs, req)}"` : ""}${sa}>${escapeHtml(r.text)}</span>` : escapeHtml(r.text);
        })
        .join("");
      inner += `<div${safeId("line", l.id ?? String(l.lineNumber ?? i + 1))} style="${escapeAttr(`position:absolute;left:${bx + gw}px;top:${by + l.y}px;height:${lh}px${l.opacity !== undefined ? `;opacity:${l.opacity}` : ""}`, req)}">${runs}</div>`;
    }
  }
  inner += emitRects(true) + emitPaths(true);
  for (const r of p.hitRegions ?? []) {
    const focusable = r.actions.some((action) => action === "hover" || action === "focus" || action === "scrub");
    const touch = r.actions.includes("scrub") ? ";touch-action:none" : "";
    inner += `<div${semanticAttrs(r.nodeId, r.actions)}${focusable ? ' tabindex="0"' : ""} style="${escapeAttr(`position:absolute;left:${bx + r.x}px;top:${by + r.y}px;width:${Math.max(0, r.width)}px;height:${Math.max(0, r.height)}px;background:transparent${touch}`, req)}"></div>`;
  }

  const cam = p.camera;
  const cx = cam && Number.isFinite(cam.x) ? cam.x : 0;
  const cy = cam && Number.isFinite(cam.y) ? cam.y : 0;
  const cz = cam && Number.isFinite(cam.zoom) ? cam.zoom : 1;
  const camStyle = `position:absolute;left:0;top:0;transform-origin:0 0${cam && (cx || cy || cz !== 1) ? `;transform:translate(${cx}px,${cy}px) scale(${cz})` : ""}`;
  return `<div${attrs}><div style="${escapeAttr(camStyle, req)}">${inner}</div></div>`;
}

export function ensureStructuredCodeLowerer(): void {
  registerStructuredCodeSerializer(serializeStructuredCode);
}

// Auto-register on module import.
ensureStructuredCodeLowerer();
