import { Frame } from "../../tree/primitives.js";
import type { MediaElement } from "../../tree/node-types.js";
import type {
  CodeCameraTransform,
  CodeCompletionMenu,
  CodeCursorState,
  CodeFrame,
  CodeHudInput,
  CodeRectOverlay,
  CodeSelectionRange,
  CodeTheme,
} from "../types.js";
import { fitLabel, label } from "./chrome.js";
import type { CodeEngineDeps } from "./deps.js";
import type { Rect, SideGeometry } from "./geometry.js";
import { clamp01, round4 } from "./render.js";

interface EditorGrid {
  readonly side: SideGeometry;
  readonly cellWidth: number;
  readonly lineHeight: number;
}

function cell(grid: EditorGrid, line: number, col: number): Rect | undefined {
  const row = grid.side.rows[line - 1];
  if (!row || row.visibility <= 0 || grid.side.prepared.revealed[line - 1]! < 0) return undefined;
  return {
    x: grid.side.gutterWidth + col * grid.cellWidth,
    y: row.y,
    width: grid.cellWidth,
    height: grid.lineHeight,
  };
}

export function editorCaret(grid: EditorGrid, cursor: CodeCursorState): Rect | undefined {
  const box = cell(grid, cursor.line, cursor.col);
  if (!box) return undefined;
  if (cursor.style === "block") return box;
  if (cursor.style === "underline") {
    const height = Math.max(2, Math.round(box.height * 0.12));
    return { ...box, y: box.y + box.height - height, height };
  }
  return { ...box, width: Math.max(2, Math.round(box.width * 0.14)) };
}

export function editorSelection(
  grid: EditorGrid,
  selection: CodeSelectionRange,
  opts: { scope: string; width: number; camera: CodeCameraTransform; theme: CodeTheme; deps: CodeEngineDeps },
): CodeRectOverlay[] {
  const { startLine, endLine, startCol, endCol, linewise } = selection;
  const { scope, width, camera, theme, deps } = opts;
  const out: CodeRectOverlay[] = [];
  for (let line = Math.max(1, startLine); line <= Math.min(endLine, grid.side.rows.length); line++) {
    const col = !linewise && line === startLine ? startCol : 0;
    const start = cell(grid, line, col);
    if (!start) continue;
    const end = line === endLine ? endCol : deps.stringCellWidth(grid.side.rows[line - 1]!.line.text) + 1;
    const selectedWidth = linewise ? (width - camera.x) / camera.zoom - start.x : (end - col) * grid.cellWidth;
    if (selectedWidth <= 0) continue;
    out.push({
      id: `${scope}-selection-${line}`,
      ...start,
      width: selectedWidth,
      fill: theme.selection,
      opacity: grid.side.rows[line - 1]!.visibility,
      layer: "under",
    });
  }
  return out;
}

interface EditorDecorationContext {
  readonly scope: string;
  readonly theme: CodeTheme;
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly deps: CodeEngineDeps;
  /** The content viewport in panel-local coordinates. */
  readonly viewport: Rect;
}

export function completionPopup(
  menu: CodeCompletionMenu,
  grid: EditorGrid,
  camera: CodeCameraTransform,
  ctx: EditorDecorationContext,
): MediaElement | undefined {
  const anchor = cell(grid, menu.line, menu.col);
  if (!anchor || menu.items.length === 0) return undefined;
  const { scope, theme, fontFamily, deps, viewport } = ctx;
  const right = viewport.x + viewport.width;
  const bottom = viewport.y + viewport.height;
  const anchorX = viewport.x + camera.x + camera.zoom * anchor.x;
  const anchorY = viewport.y + camera.y + camera.zoom * anchor.y;
  const anchorBottom = anchorY + camera.zoom * anchor.height;
  if (anchorX < viewport.x || anchorX >= right || anchorY >= bottom || anchorBottom <= viewport.y) return undefined;

  const size = Math.min(24, Math.max(12, Math.round(ctx.fontSize * 0.78)));
  const rowHeight = Math.ceil(size * 1.5);
  const padding = Math.ceil(size * 0.55);
  const approxCell = size * 0.6;
  const gap = 3;
  const below = Math.floor((bottom - anchorBottom - gap) / rowHeight);
  const above = Math.floor((anchorY - viewport.y - gap) / rowHeight);
  const desired = Math.min(menu.items.length, 6);
  const openBelow = below >= desired || below >= above;
  const count = Math.min(desired, openBelow ? below : above);
  if (count <= 0 || viewport.width < padding * 2 + approxCell * 2) return undefined;

  const selected = Math.min(menu.items.length - 1, Math.max(0, menu.selectedIndex));
  const first = Math.min(menu.items.length - count, Math.max(0, selected - Math.floor(count / 2)));
  let naturalWidth = size * 10;
  for (const { label, detail } of menu.items) {
    const cells = deps.stringCellWidth(label) + (detail ? deps.stringCellWidth(detail) + 3 : 0);
    naturalWidth = Math.max(naturalWidth, cells * approxCell + padding * 2 + 3);
    if (naturalWidth >= viewport.width) break;
  }
  const width = Math.min(viewport.width, naturalWidth);
  const height = rowHeight * count;
  const x = Math.min(anchorX, right - width);
  const y = openBelow ? anchorBottom + gap : anchorY - gap - height;
  const textWidth = width - padding * 2;
  const cells = Math.floor((textWidth - 2) / approxCell);
  return Frame(
    { id: `${scope}-completion`, x, y, width, height, fill: theme.surface, radius: 6, overflow: "hidden", style: { border: `1px solid ${theme.border}` } },
    ...menu.items.slice(first, first + count).map((item, index) => {
      const active = first + index === selected;
      const itemY = index * rowHeight;
      const name = fitLabel(item.label, cells, deps);
      const detail = item.detail && fitLabel(item.detail, cells - deps.stringCellWidth(name) - 3, deps);
      return Frame(
        { x: 0, y: itemY, width, height: rowHeight, ...(active ? { fill: theme.selection } : {}) },
        label(name, { x: padding, y: 0, width: textWidth, height: rowHeight, size, color: theme.foreground, fontFamily }),
        ...(detail
          ? [label(detail, {
              x: width - padding - (deps.stringCellWidth(detail) + 1) * approxCell,
              y: 0,
              width: (deps.stringCellWidth(detail) + 1) * approxCell,
              height: rowHeight,
              size,
              color: active ? theme.foreground : theme.gutterActive,
              fontFamily,
              align: "right",
            })]
          : []),
      );
    }),
  );
}

// The tape retains recent groups for 2.2s. Ease each cap out during its final 0.5s.
const HUD_LIFE = 2.2;
const HUD_FADE_DURATION = 0.5;

export function keycapHud(
  frame: Pick<CodeFrame, "hudKeys" | "timeSeconds">,
  input: CodeHudInput | undefined,
  ctx: EditorDecorationContext,
): MediaElement | undefined {
  if (!input || !frame.hudKeys?.length) return undefined;
  const options = input === "keys" ? undefined : input;
  const { scope, theme, fontFamily, deps, viewport } = ctx;
  const size = Math.min(21, Math.max(13, Math.round(ctx.fontSize * 0.73)));
  const height = Math.ceil(size * 1.8);
  const padding = Math.ceil(size * 0.5);
  const gap = Math.max(4, Math.round(size / 3));
  const usableWidth = viewport.width - gap * 2;
  const maxKeys = Math.max(0, Math.floor(options?.maxKeys ?? 5));
  if (maxKeys === 0 || usableWidth < height || viewport.height < height + gap * 2) return undefined;

  let width = 0;
  const keys: Array<{ name: string; width: number; opacity: number; highlight?: boolean }> = [];
  const approxCell = size * 0.6;
  const cells = Math.floor((usableWidth - padding * 2 - 2) / approxCell);
  for (const event of frame.hudKeys.slice(-maxKeys).reverse()) {
    const opacity = clamp01((HUD_LIFE - ((frame.timeSeconds ?? event.timeSeconds) - event.timeSeconds)) / HUD_FADE_DURATION);
    const name = fitLabel(event.label, cells, deps);
    if (opacity <= 0 || !name) continue;
    const keyWidth = Math.max(height, Math.ceil(deps.stringCellWidth(name) * approxCell) + padding * 2 + 2);
    const nextWidth = width + (keys.length ? gap : 0) + keyWidth;
    if (nextWidth > usableWidth) break;
    keys.unshift({ name, width: keyWidth, opacity, ...(event.highlight !== undefined ? { highlight: event.highlight } : {}) });
    width = nextWidth;
  }
  if (keys.length === 0) return undefined;
  const x = options?.position === "bottom-left" ? viewport.x + gap : viewport.x + viewport.width - gap - width;
  const y = options?.position === "top-right" ? viewport.y + gap : viewport.y + viewport.height - gap - height;
  let left = 0;
  return Frame(
    { id: `${scope}-keys`, x: round4(x), y: round4(y), width, height },
    ...keys.map((key) => {
      const offset = left;
      left += key.width + gap;
      return Frame(
        { x: offset, y: 0, width: key.width, height, style: { opacity: key.opacity } },
        Frame({
          x: 0,
          y: 0,
          width: key.width,
          height,
          fill: theme.surface,
          radius: 6,
          style: { opacity: 0.9, border: `1px solid ${key.highlight ? theme.accent : theme.border}` },
        }),
        label(key.name, { x: 0, y: 0, width: key.width, height, size, color: key.highlight ? theme.accent : theme.foreground, fontFamily, align: "center", weight: 700 }),
      );
    }),
  );
}
