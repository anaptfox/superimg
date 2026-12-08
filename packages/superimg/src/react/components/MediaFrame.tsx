//! Zero-JS SSR-safe responsive MediaFrame component using CSS container queries.

import React from "react";

export interface MediaFrameProps {
  /** Pre-rendered inner HTML (e.g. from `renderToHtml({ media, composite: false })`). */
  html: string;
  /** Authored canvas width in pixels. */
  width: number;
  /** Authored canvas height in pixels. */
  height: number;
  /** Optional accessible label. */
  label?: string;
  /** Optional background color. */
  background?: string;
  className?: string;
  style?: React.CSSProperties;
}

export function MediaFrame({
  html,
  width,
  height,
  label,
  background,
  className,
  style,
}: MediaFrameProps): React.ReactElement {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  return React.createElement(
    "div",
    {
      "data-superimg-frame": "true",
      role: label ? "img" : undefined,
      "aria-label": label,
      className,
      style: {
        position: "relative",
        width: "100%",
        aspectRatio: `${w} / ${h}`,
        containerType: "inline-size",
        overflow: "hidden",
        ...(background ? { background } : {}),
        ...style,
      },
    },
    React.createElement("div", {
      style: {
        position: "absolute",
        top: 0,
        left: 0,
        width: `${w}px`,
        height: `${h}px`,
        transformOrigin: "0 0",
        transform: `scale(tan(atan2(100cqw, ${w}px)))`,
      },
      dangerouslySetInnerHTML: { __html: html },
    }),
  );
}
