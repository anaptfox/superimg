//! Deterministic ANSI SGR/CSI escape-sequence parser and virtual line buffer.
//!
//! Handles 16-color, 256-color, and 24-bit truecolor SGR attributes, `\r`
//! in-place line overwrites, `\b` backspace, and CSI erase/cursor commands.

import type { TerminalLine, TerminalStyledSpan } from "../types.js";
import { charCellWidth, splitGraphemes } from "../wcwidth.js";

export const DEFAULT_ANSI_PALETTE: readonly string[] = Object.freeze([
  "#15161e", "#f7768e", "#9ece6a", "#e0af68",
  "#7aa2f7", "#bb9af7", "#7dcfff", "#a9b1d6",
  "#414868", "#ff899d", "#9fe044", "#faba4a",
  "#8db0ff", "#c7a9ff", "#a4daff", "#c0caf5",
]);

interface StyleState {
  fg?: string;
  bg?: string;
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  inverse?: boolean;
}

interface Cell {
  readonly text: string;
  readonly fg?: string;
  readonly bg?: string;
  readonly bold?: boolean;
  readonly dim?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
  readonly strikethrough?: boolean;
  readonly inverse?: boolean;
  /** Continuation cell for a 2-column wide glyph. */
  readonly continuation?: boolean;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(Number.isFinite(n) ? n : 0)));
}

function hexByte(n: number): string {
  return clampByte(n).toString(16).padStart(2, "0");
}

export function ansi256Color(index: number, palette: readonly string[] = DEFAULT_ANSI_PALETTE): string {
  const n = Math.max(0, Math.min(255, Math.floor(index)));
  if (n < 16) return palette[n] ?? DEFAULT_ANSI_PALETTE[n]!;
  if (n < 232) {
    const v = n - 16;
    const levels = [0, 95, 135, 175, 215, 255];
    const r = levels[Math.floor(v / 36)]!;
    const g = levels[Math.floor(v / 6) % 6]!;
    const b = levels[v % 6]!;
    return `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
  }
  const gray = 8 + (n - 232) * 10;
  const hx = hexByte(gray);
  return `#${hx}${hx}${hx}`;
}

function rgbHex(r: number, g: number, b: number): string {
  return `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`;
}

function applySgr(style: StyleState, raw: string, palette: readonly string[]): void {
  const tokens = raw.length === 0 ? ["0"] : raw.split(";");
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] ?? "0";
    // Handle colon-separated subparameters (ITU T.416: e.g. 38:2::r:g:b, 38:5:n).
    if (token.includes(":")) {
      const sub = token.split(":").map((part) => (part === "" ? 0 : Number(part)));
      const head = sub[0] ?? 0;
      if ((head === 38 || head === 48) && sub[1] === 5 && sub.length >= 3) {
        const color = ansi256Color(sub[2]!, palette);
        if (head === 38) style.fg = color;
        else style.bg = color;
      } else if ((head === 38 || head === 48) && sub[1] === 2) {
        // 38:2:colorspace:r:g:b (length >= 6) or 38:2:r:g:b (length === 5)
        const base = sub.length >= 6 ? 3 : sub.length >= 5 ? 2 : -1;
        if (base >= 0) {
          const color = rgbHex(sub[base]!, sub[base + 1]!, sub[base + 2]!);
          if (head === 38) style.fg = color;
          else style.bg = color;
        }
      } else if (head === 4) {
        if ((sub[1] ?? 1) === 0) delete style.underline;
        else style.underline = true;
      }
      continue;
    }

    const code = token === "" ? 0 : Number(token);
    if (!Number.isFinite(code)) continue;
    if (code === 0) {
      delete style.fg;
      delete style.bg;
      delete style.bold;
      delete style.dim;
      delete style.italic;
      delete style.underline;
      delete style.strikethrough;
      delete style.inverse;
    } else if (code === 1) style.bold = true;
    else if (code === 2) style.dim = true;
    else if (code === 3) style.italic = true;
    else if (code === 4) style.underline = true;
    else if (code === 7) style.inverse = true;
    else if (code === 9) style.strikethrough = true;
    else if (code === 22) { delete style.bold; delete style.dim; }
    else if (code === 23) delete style.italic;
    else if (code === 24) delete style.underline;
    else if (code === 27) delete style.inverse;
    else if (code === 29) delete style.strikethrough;
    else if (code === 39) delete style.fg;
    else if (code === 49) delete style.bg;
    else if (code >= 30 && code <= 37) style.fg = palette[code - 30] ?? ansi256Color(code - 30, palette);
    else if (code >= 40 && code <= 47) style.bg = palette[code - 40] ?? ansi256Color(code - 40, palette);
    else if (code >= 90 && code <= 97) style.fg = palette[code - 90 + 8] ?? ansi256Color(code - 90 + 8, palette);
    else if (code >= 100 && code <= 107) style.bg = palette[code - 100 + 8] ?? ansi256Color(code - 100 + 8, palette);
    else if (code === 38 || code === 48) {
      const mode = Number(tokens[i + 1]);
      if (mode === 5) {
        if (i + 2 < tokens.length) {
          const color = ansi256Color(Number(tokens[i + 2]), palette);
          if (code === 38) style.fg = color;
          else style.bg = color;
        }
        i += 2;
      } else if (mode === 2) {
        if (i + 4 < tokens.length) {
          const color = rgbHex(Number(tokens[i + 2]), Number(tokens[i + 3]), Number(tokens[i + 4]));
          if (code === 38) style.fg = color;
          else style.bg = color;
        }
        i += 4;
      } else {
        // Malformed/truncated extended color — consume remaining subargs instead of misinterpreting them as SGR flags.
        break;
      }
    }
  }
}

function sameSpanStyle(a: TerminalStyledSpan, b: TerminalStyledSpan): boolean {
  return (
    a.fg === b.fg &&
    a.bg === b.bg &&
    Boolean(a.bold) === Boolean(b.bold) &&
    Boolean(a.dim) === Boolean(b.dim) &&
    Boolean(a.italic) === Boolean(b.italic) &&
    Boolean(a.underline) === Boolean(b.underline) &&
    Boolean(a.strikethrough) === Boolean(b.strikethrough) &&
    Boolean(a.inverse) === Boolean(b.inverse)
  );
}

export interface TerminalBufferSnapshot {
  readonly rows: readonly (readonly (Cell | null)[])[];
  readonly row: number;
  readonly col: number;
  readonly savedRow: number;
  readonly savedCol: number;
  readonly style: Readonly<StyleState>;
  readonly pending: string;
}

export interface TerminalBuffer {
  write(chunk: string): void;
  writeStyled(spans: readonly TerminalStyledSpan[]): void;
  clear(): void;
  lines(): TerminalLine[];
  cursor(): { row: number; col: number };
  snapshot(): TerminalBufferSnapshot;
  restore(snapshot: TerminalBufferSnapshot): void;
}

const CONTROL_CHAR_RE = /^[\x00-\x1f\x7f-\x9f]+$/;

export function createTerminalBuffer(
  ansiPalette: readonly string[] = DEFAULT_ANSI_PALETTE,
): TerminalBuffer {
  let rows: (Cell | null)[][] = [[]];
  let row = 0;
  let col = 0;
  let savedRow = 0;
  let savedCol = 0;
  let style: StyleState = {};
  let pending = "";

  const ensureRow = (r: number): (Cell | null)[] => {
    while (rows.length <= r) rows.push([]);
    return rows[r]!;
  };

  const clearOrphanedWide = (line: (Cell | null)[], at: number): void => {
    const existing = line[at];
    if (existing?.continuation && at > 0) {
      line[at - 1] = null;
    }
    if (line[at + 1]?.continuation) {
      line[at + 1] = null;
    }
  };

  const putGrapheme = (g: string, overrideStyle?: StyleState): void => {
    if (!g || CONTROL_CHAR_RE.test(g)) return;
    const w = charCellWidth(g);
    const line = ensureRow(row);
    const active = overrideStyle ?? style;
    if (w === 0) {
      if (col > 0 && line[col - 1]) {
        const targetIdx = line[col - 1]?.continuation && col > 1 ? col - 2 : col - 1;
        const prev = line[targetIdx];
        if (prev) line[targetIdx] = { ...prev, text: prev.text + g };
      }
      return;
    }
    clearOrphanedWide(line, col);
    if (w === 2) clearOrphanedWide(line, col + 1);
    const cell: Cell = {
      text: g,
      ...(active.fg !== undefined ? { fg: active.fg } : {}),
      ...(active.bg !== undefined ? { bg: active.bg } : {}),
      ...(active.bold ? { bold: true } : {}),
      ...(active.dim ? { dim: true } : {}),
      ...(active.italic ? { italic: true } : {}),
      ...(active.underline ? { underline: true } : {}),
      ...(active.strikethrough ? { strikethrough: true } : {}),
      ...(active.inverse ? { inverse: true } : {}),
    };
    line[col] = cell;
    col += 1;
    if (w === 2) {
      line[col] = { ...cell, text: "", continuation: true };
      col += 1;
    }
  };

  const writePlainText = (text: string, overrideStyle?: StyleState): void => {
    if (!text) return;
    for (const g of splitGraphemes(text)) {
      if (g === "\t") {
        const nextStop = Math.floor(col / 8 + 1) * 8;
        while (col < nextStop) putGrapheme(" ", overrideStyle);
      } else {
        putGrapheme(g, overrideStyle);
      }
    }
  };

  const write = (chunk: string): void => {
    const src = pending + chunk;
    pending = "";
    let i = 0;
    let plainStart = 0;

    const flushPlain = (end: number): void => {
      if (end > plainStart) writePlainText(src.slice(plainStart, end));
    };

    while (i < src.length) {
      const ch = src[i]!;
      if (ch === "\x1b") {
        flushPlain(i);
        // Incomplete ESC at end of chunk
        if (i === src.length - 1) {
          pending = "\x1b";
          return;
        }
        const next = src[i + 1]!;
        // String-terminated control sequences: OSC (`]`), DCS (`P`), APC (`_`), PM (`^`), SOS (`X`).
        if (next === "]" || next === "P" || next === "_" || next === "^" || next === "X") {
          const st = src.indexOf("\x1b\\", i + 2);
          const bel = next === "]" ? src.indexOf("\x07", i + 2) : -1;
          const st8 = src.indexOf("\x9c", i + 2);
          let end = -1;
          if (bel >= 0) end = bel + 1;
          if (st >= 0 && (end < 0 || st + 2 < end)) end = st + 2;
          if (st8 >= 0 && (end < 0 || st8 + 1 < end)) end = st8 + 1;
          if (end < 0) {
            pending = src.slice(i);
            return;
          }
          i = end;
          plainStart = i;
          continue;
        }
        // CSI sequence (`ESC [ params intermediates final`)
        if (next === "[") {
          const m = /^\x1b\[([0-?]*)([ -/]*)([@-~])/.exec(src.slice(i));
          if (!m) {
            if (src.length - i < 64) {
              pending = src.slice(i);
              return;
            }
            i += 2;
            plainStart = i;
            continue;
          }
          i += m[0].length;
          plainStart = i;
          const rawParams = m[1]!;
          const intermediates = m[2]!;
          const cmd = m[3]!;
          const isPrivate = rawParams.length > 0 && rawParams[0]! >= "<" && rawParams[0]! <= "?";
          const clean = isPrivate ? rawParams.slice(1) : rawParams;
          const nums = clean.length ? clean.split(";").map((v) => (v === "" ? 0 : Number(v))) : [];

          if (cmd === "m" && !isPrivate && intermediates.length === 0) {
            applySgr(style, clean, ansiPalette);
          } else if (cmd === "K" && !isPrivate && intermediates.length === 0) {
            const mode = nums[0] ?? 0;
            const line = ensureRow(row);
            if (mode === 0) line.splice(col);
            else if (mode === 1) {
              for (let x = 0; x <= col && x < line.length; x++) line[x] = null;
            } else if (mode === 2) {
              rows[row] = [];
            }
          } else if (cmd === "J" && !isPrivate && intermediates.length === 0) {
            const mode = nums[0] ?? 0;
            if (mode === 2 || mode === 3) {
              rows = [[]];
              row = 0;
              col = 0;
            } else if (mode === 0) {
              ensureRow(row).splice(col);
              rows.splice(row + 1);
            }
          } else if (cmd === "A" && !isPrivate && intermediates.length === 0) {
            row = Math.max(0, row - (nums[0] || 1));
          } else if (cmd === "B" && !isPrivate && intermediates.length === 0) {
            row += nums[0] || 1;
            ensureRow(row);
          } else if (cmd === "C" && !isPrivate && intermediates.length === 0) {
            col += nums[0] || 1;
          } else if (cmd === "D" && !isPrivate && intermediates.length === 0) {
            col = Math.max(0, col - (nums[0] || 1));
          } else if (cmd === "E" && !isPrivate && intermediates.length === 0) {
            row += nums[0] || 1;
            col = 0;
            ensureRow(row);
          } else if (cmd === "F" && !isPrivate && intermediates.length === 0) {
            row = Math.max(0, row - (nums[0] || 1));
            col = 0;
          } else if (cmd === "G" && !isPrivate && intermediates.length === 0) {
            col = Math.max(0, (nums[0] || 1) - 1);
          } else if (cmd === "d" && !isPrivate && intermediates.length === 0) {
            row = Math.max(0, (nums[0] || 1) - 1);
            ensureRow(row);
          } else if ((cmd === "H" || cmd === "f") && !isPrivate && intermediates.length === 0) {
            row = Math.max(0, (nums[0] || 1) - 1);
            col = Math.max(0, (nums[1] || 1) - 1);
            ensureRow(row);
          } else if (cmd === "s" && !isPrivate && intermediates.length === 0) {
            savedRow = row;
            savedCol = col;
          } else if (cmd === "u" && !isPrivate && intermediates.length === 0) {
            row = savedRow;
            col = savedCol;
            ensureRow(row);
          }
          continue;
        }
        // nF escape sequences: ESC followed by intermediate bytes (0x20..0x2F) + 1 final byte (0x30..0x7E), e.g. `ESC ( B`.
        if (next >= "\x20" && next <= "\x2f") {
          let j = i + 1;
          while (j < src.length && src[j]! >= "\x20" && src[j]! <= "\x2f") j += 1;
          if (j >= src.length) {
            pending = src.slice(i);
            return;
          }
          i = j + 1;
          plainStart = i;
          continue;
        }
        // Save/restore cursor (`ESC 7` / `ESC 8`)
        if (next === "7") {
          savedRow = row;
          savedCol = col;
        } else if (next === "8") {
          row = savedRow;
          col = savedCol;
          ensureRow(row);
        }
        i += 2;
        plainStart = i;
        continue;
      }

      if (ch === "\r" || ch === "\n" || ch === "\b") {
        flushPlain(i);
        i += 1;
        plainStart = i;
        if (ch === "\r") {
          col = 0;
        } else if (ch === "\n") {
          row += 1;
          col = 0;
          ensureRow(row);
        } else if (ch === "\b") {
          col = Math.max(0, col - 1);
        }
        continue;
      }
      i += 1;
    }
    flushPlain(src.length);
  };

  const writeStyled = (spans: readonly TerminalStyledSpan[]): void => {
    for (const span of spans) {
      const spanStyle: StyleState = {
        ...(span.fg !== undefined ? { fg: span.fg } : {}),
        ...(span.bg !== undefined ? { bg: span.bg } : {}),
        ...(span.bold ? { bold: true } : {}),
        ...(span.dim ? { dim: true } : {}),
        ...(span.italic ? { italic: true } : {}),
        ...(span.underline ? { underline: true } : {}),
        ...(span.strikethrough ? { strikethrough: true } : {}),
        ...(span.inverse ? { inverse: true } : {}),
      };
      const parts = span.text.split("\n");
      for (let p = 0; p < parts.length; p++) {
        if (p > 0) {
          row += 1;
          col = 0;
          ensureRow(row);
        }
        writePlainText(parts[p]!, spanStyle);
      }
    }
  };

  const lines = (): TerminalLine[] =>
    rows.map((cells) => {
      const spans: TerminalStyledSpan[] = [];
      for (let x = 0; x < cells.length; x++) {
        const cell = cells[x];
        if (cell?.continuation) continue;
        const next: TerminalStyledSpan = cell
          ? {
              text: cell.text,
              ...(cell.fg !== undefined ? { fg: cell.fg } : {}),
              ...(cell.bg !== undefined ? { bg: cell.bg } : {}),
              ...(cell.bold ? { bold: true } : {}),
              ...(cell.dim ? { dim: true } : {}),
              ...(cell.italic ? { italic: true } : {}),
              ...(cell.underline ? { underline: true } : {}),
              ...(cell.strikethrough ? { strikethrough: true } : {}),
              ...(cell.inverse ? { inverse: true } : {}),
            }
          : { text: " " };
        const prev = spans[spans.length - 1];
        if (prev && sameSpanStyle(prev, next)) {
          spans[spans.length - 1] = { ...prev, text: prev.text + next.text };
        } else {
          spans.push(next);
        }
      }
      return { spans };
    });

  return {
    write,
    writeStyled,
    clear() {
      rows = [[]];
      row = 0;
      col = 0;
      savedRow = 0;
      savedCol = 0;
      style = {};
      pending = "";
    },
    cursor() {
      return { row, col };
    },
    lines,
    snapshot() {
      return {
        rows: rows.map((r) => r.slice()),
        row,
        col,
        savedRow,
        savedCol,
        style: { ...style },
        pending,
      };
    },
    restore(snap: TerminalBufferSnapshot) {
      rows = snap.rows.map((r) => r.slice());
      row = snap.row;
      col = snap.col;
      savedRow = snap.savedRow;
      savedCol = snap.savedCol;
      style = { ...snap.style };
      pending = snap.pending;
    },
  };
}

export function parseAnsiLines(
  text: string,
  ansiPalette: readonly string[] = DEFAULT_ANSI_PALETTE,
): TerminalLine[] {
  const buffer = createTerminalBuffer(ansiPalette);
  buffer.write(text);
  return buffer.lines();
}
