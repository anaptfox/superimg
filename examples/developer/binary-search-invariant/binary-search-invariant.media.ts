// Binary Search Invariant — synchronized code execution trace and live vector array.
// Shared semantic colors connect `lo`, `hi`, and `mid` in code directly to the
// array diagram through a named Scene anchor on the current midpoint.

import { video, Frame, Stack, Text, vector, googleFont } from "@foxworth/superimg";
import { Instance, Scene, visual } from "@foxworth/superimg/scene";
import { code, layout } from "@foxworth/superimg/code";
import { Connect } from "@foxworth/superimg/scene";

const ARRAY = [4, 9, 15, 22, 31, 42, 58, 73] as const;
const TARGET = 42;

const COLOR_LO = "#58C4DD";
const COLOR_HI = "#FC6255";
const COLOR_MID = "#F5C542";
const COLOR_FOUND = "#83C167";

interface SearchState {
  lo: number;
  hi: number;
  mid?: number;
  found?: boolean;
  caption: string;
}

const SOURCE = `def binary_search(arr, target):
    lo, hi = 0, len(arr) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if arr[mid] == target:
            return mid
        elif arr[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1`;

const SHARED_PALETTE = { lo: COLOR_LO, hi: COLOR_HI, mid: COLOR_MID };

const TRACE = code.steps<SearchState>(
  [
    {
      id: "init",
      code: SOURCE,
      focus: "2",
      activeLine: 2,
      values: { lo: 0, hi: 7 },
      palette: SHARED_PALETTE,
      hold: "1.8s",
      state: { lo: 0, hi: 7, caption: "Search interval spans [0, 7] looking for 42" },
    },
    {
      id: "mid-1",
      focus: "4",
      activeLine: 4,
      values: { mid: 3, "arr[3]": 22 },
      palette: SHARED_PALETTE,
      transition: "0.45s",
      hold: "2.0s",
      state: { lo: 0, hi: 7, mid: 3, caption: "Check midpoint index 3 → arr[3] = 22 < 42" },
    },
    {
      id: "narrow",
      focus: "7-8",
      activeLine: 8,
      values: { lo: 4, hi: 7 },
      palette: SHARED_PALETTE,
      transition: "0.45s",
      hold: "1.8s",
      state: { lo: 4, hi: 7, caption: "Discard left half — target must be in [4, 7]" },
    },
    {
      id: "mid-2",
      focus: "4-6",
      activeLine: 6,
      values: { mid: 5, "arr[5]": 42 },
      palette: SHARED_PALETTE,
      transition: "0.45s",
      hold: "2.5s",
      state: { lo: 4, hi: 7, mid: 5, found: true, caption: "Midpoint index 5 matches 42 — invariant holds" },
    },
  ],
  { lang: "python", theme: "midnight" },
);

export default video({
  fonts: [googleFont("JetBrains+Mono:wght@400;700"), googleFont("Inter:wght@500;700")],
  resolve: () => TRACE.resolve(),
  render(ctx) {
    const { width, height, timeline } = ctx;
    const frame = TRACE.sample(timeline.seconds);
    const state = frame.state ?? { lo: 0, hi: 7, caption: "" };

    const codeX = 56;
    const codeY = 200;
    const codeW = 910;
    const codeH = 620;
    const view = layout(
      { source: frame },
      {
        id: "algo",
        width: codeW,
        height: codeH,
        theme: "midnight",
        fontSize: 23,
        lineNumbers: true,
        chrome: false,
        measurer: ctx.measureText,
      },
    );

    const diagramX = 996;
    const diagramY = 302;
    const cellW = 98;
    const cellGap = 10;
    const cellH = 110;
    const cellTopOffset = 48;
    const diagramW = ARRAY.length * (cellW + cellGap);

    const arrayBoxes = ARRAY.flatMap((val, idx) => {
      const bx = idx * (cellW + cellGap);
      const inRange = idx >= state.lo && idx <= state.hi;
      const isMid = idx === state.mid;
      const stroke = isMid ? (state.found ? COLOR_FOUND : COLOR_MID) : inRange ? "#334155" : "#1E293B";
      const fill = isMid
        ? state.found
          ? "#163522"
          : "#332A12"
        : inRange
          ? "#131C2E"
          : "#0E1320";
      const op = inRange ? 1 : 0.3;

      const markers: ReturnType<typeof vector.text>[] = [];
      if (idx === state.lo) {
        markers.push(vector.text({ x: bx + cellW / 2, y: cellTopOffset + cellH + 36, size: 22, weight: 700, fill: COLOR_LO, anchor: "middle", family: "JetBrains Mono, monospace" }, "lo"));
      }
      if (idx === state.hi) {
        markers.push(vector.text({ x: bx + cellW / 2, y: cellTopOffset + cellH + (idx === state.lo ? 64 : 36), size: 22, weight: 700, fill: COLOR_HI, anchor: "middle", family: "JetBrains Mono, monospace" }, "hi"));
      }
      if (isMid) {
        markers.push(vector.text({ x: bx + cellW / 2, y: cellTopOffset - 18, size: 22, weight: 700, fill: state.found ? COLOR_FOUND : COLOR_MID, anchor: "middle", family: "JetBrains Mono, monospace" }, "mid"));
      }

      return [
        vector.rect({ x: bx, y: cellTopOffset, width: cellW, height: cellH, rx: 12, fill, stroke, strokeWidth: isMid ? 3 : 1.5, opacity: op }),
        vector.text({ x: bx + cellW / 2, y: cellTopOffset + 58, size: 34, weight: 700, fill: "#E2E8F0", anchor: "middle", family: "JetBrains Mono, monospace", opacity: op }, String(val)),
        vector.text({ x: bx + cellW / 2, y: cellTopOffset + 92, size: 17, fill: "#64748B", anchor: "middle", family: "JetBrains Mono, monospace", opacity: op }, `[${idx}]`),
        ...markers,
      ];
    });

    const codePanel = visual<null>({
      id: "search-code",
      render: () => {
        const panel = view.toVisualFrame({ midpoint: view.token({ match: "mid", line: 4 }) });
        const midpoint = panel.anchors?.midpoint;
        return midpoint?.bounds ? {
          ...panel,
          anchors: { midpoint: { ...midpoint, y: midpoint.bounds.y - 4 } },
        } : panel;
      },
    });
    const arrayPanel = visual<null>({
      id: "search-array",
      render: () => {
        const bounds = { x: 0, y: 0, width: diagramW, height: 260 };
        return {
          bounds,
          parts: [{ id: "cells", bounds, content: vector.group({}, ...arrayBoxes) }],
          anchors: Object.fromEntries(ARRAY.map((_, index) => [`cell-${index}`, {
            x: index * (cellW + cellGap) + cellW / 2,
            y: cellTopOffset - 38,
            bounds: { x: index * (cellW + cellGap), y: cellTopOffset, width: cellW, height: cellH },
          }])),
        };
      },
    });

    return Frame(
      { id: "stage", width, height, fill: "#0B0F19" },
      Frame(
        { id: "header", x: 56, y: 56, width: width - 112, height: 60 },
        Stack(
          { width: "fill", height: "fill", direction: "row", justify: "space-between", align: "center" },
          Text({ variant: "title", size: 42, color: "#F8FAFC", weight: 700 }, "Binary Search — The Invariant"),
          Text({ variant: "label", size: 24, color: COLOR_MID, fontFamily: "JetBrains Mono, monospace", weight: 700 }, `target = ${TARGET}`),
        ),
      ),
      Scene(
        { id: "search", width, height },
        Instance({ id: "code", of: codePanel, data: null, at: { x: codeX, y: codeY } }),
        Instance({ id: "array", of: arrayPanel, data: null, at: { x: diagramX, y: diagramY } }),
        ...(state.mid !== undefined ? [Connect({
          id: "mid-link",
          from: { instance: "code", anchor: "midpoint" },
          to: { instance: "array", anchor: `cell-${state.mid}` },
          color: state.found ? COLOR_FOUND : COLOR_MID,
          strokeWidth: 3,
          curvature: -0.32,
        })] : []),
      ),
      Frame(
        { id: "caption-box", x: 56, y: height - 104, width: width - 112, height: 52 },
        Text({ id: "caption", variant: "body", size: 28, color: "#CBD5E1" }, state.caption),
      ),
    );
  },
});
