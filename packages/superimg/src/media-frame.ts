//! Zero-JS responsive HTML media frame using CSS container queries (`cqw`).
//! Renders an aspect-ratio-locked static or poster frame that scales smoothly
//! to any container width without iframes or client JavaScript.

export interface MediaFrameHtmlOptions {
  /** Pre-rendered inner HTML (e.g. from `renderToHtml({ media, composite: false })`). */
  html: string;
  /** Authored canvas width in pixels. */
  width: number;
  /** Authored canvas height in pixels. */
  height: number;
  /** Optional accessible label for the outer figure. */
  label?: string;
  /** Optional background color behind the scaled stage. */
  background?: string;
}

function escAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Wrap pre-rendered SuperImg HTML in a zero-JS CSS container-query responsive box.
 * Uses `scale(tan(atan2(100cqw, <width>px)))` so any width scales proportionally
 * with zero ResizeObserver or hydration required.
 */
export function renderMediaFrameHtml(options: MediaFrameHtmlOptions): string {
  const w = Math.max(1, Math.round(options.width));
  const h = Math.max(1, Math.round(options.height));
  const outerStyle = [
    "position:relative",
    "width:100%",
    `aspect-ratio:${w}/${h}`,
    "container-type:inline-size",
    "overflow:hidden",
    ...(options.background ? [`background:${options.background}`] : []),
  ].join(";");
  const innerStyle = [
    "position:absolute",
    "top:0",
    "left:0",
    `width:${w}px`,
    `height:${h}px`,
    "transform-origin:0 0",
    `transform:scale(tan(atan2(100cqw,${w}px)))`,
  ].join(";");
  const aria = options.label
    ? ` role="img" aria-label="${escAttr(options.label)}"`
    : "";
  return `<div data-superimg-frame="true"${aria} style="${escAttr(outerStyle)}"><div style="${escAttr(innerStyle)}">${options.html}</div></div>`;
}
