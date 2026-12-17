//! Shared helpers for clamping box border-radius and mapping styled Text runs across lines.

export interface RawTextRunObject {
  readonly text?: unknown;
  readonly color?: unknown;
  readonly weight?: unknown;
  readonly fontWeight?: unknown;
  readonly italic?: unknown;
  readonly fontStyle?: unknown;
  readonly size?: unknown;
  readonly fontSize?: unknown;
  readonly fontFamily?: unknown;
  readonly opacity?: unknown;
  readonly baseline?: unknown;
}

export type RawTextRun = string | RawTextRunObject;

export interface NormalizedTextRun {
  readonly text: string;
  readonly color?: string;
  readonly fontWeight?: number;
  readonly fontStyle?: "normal" | "italic";
  readonly fontSize?: number;
  readonly fontFamily?: string;
  readonly opacity?: number;
  readonly baseline?: "sub" | "super";
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * Clamp a uniform box radius to `Math.min(width, height) / 2` so large values
 * (like `radius: 999`) render as CSS stadium pills instead of SVG ellipses.
 */
export function clampBoxRadius(
  radius: number | undefined,
  width: number,
  height: number,
): number | undefined {
  if (radius === undefined || !Number.isFinite(radius) || radius <= 0) return undefined;
  const maxRadius = Math.min(Math.max(0, width), Math.max(0, height)) / 2;
  const clamped = Math.min(radius, maxRadius);
  return clamped > 0 ? clamped : undefined;
}

export function normalizeRawTextRun(run: RawTextRun): NormalizedTextRun | undefined {
  if (typeof run === "string") {
    return run.length > 0 ? { text: run } : undefined;
  }
  if (!run || typeof run !== "object" || typeof run.text !== "string" || run.text.length === 0) {
    return undefined;
  }
  const color = typeof run.color === "string" && run.color.trim().length > 0 ? run.color.trim() : undefined;
  const fontWeight = finiteNumber(run.weight) ?? finiteNumber(run.fontWeight);
  const fontStyle: "normal" | "italic" | undefined =
    run.italic === true || run.fontStyle === "italic"
      ? "italic"
      : run.italic === false || run.fontStyle === "normal"
        ? "normal"
        : undefined;
  const fontSize = finiteNumber(run.size) ?? finiteNumber(run.fontSize);
  const fontFamily = typeof run.fontFamily === "string" && run.fontFamily.trim().length > 0 ? run.fontFamily : undefined;
  const opacity = finiteNumber(run.opacity);
  const baseline = run.baseline === "sub" || run.baseline === "super" ? run.baseline : undefined;
  return {
    text: run.text,
    ...(color !== undefined ? { color } : {}),
    ...(fontWeight !== undefined ? { fontWeight } : {}),
    ...(fontStyle !== undefined ? { fontStyle } : {}),
    ...(fontSize !== undefined ? { fontSize } : {}),
    ...(fontFamily !== undefined ? { fontFamily } : {}),
    ...(opacity !== undefined ? { opacity } : {}),
    ...(baseline !== undefined ? { baseline } : {}),
  };
}

export function joinRawTextRuns(runs: readonly RawTextRun[]): string {
  return runs
    .map((r) => (typeof r === "string" ? r : r && typeof r === "object" && typeof r.text === "string" ? r.text : ""))
    .join("");
}

/**
 * Partition styled text runs across laid-out lines (handling both explicit `\n`
 * breaks and word-wrap breaks, as well as `reveal`-truncated lines).
 */
export function sliceTextRunsByLines(
  rawRuns: readonly RawTextRun[],
  lines: readonly string[],
): NormalizedTextRun[][] {
  const normalized: Array<{ readonly run: NormalizedTextRun; readonly chars: readonly string[] }> = [];
  for (const raw of rawRuns) {
    const run = normalizeRawTextRun(raw);
    if (!run) continue;
    normalized.push({ run, chars: Array.from(run.text) });
  }

  let runIdx = 0;
  let charIdx = 0;

  const peek = (): string | undefined => {
    while (runIdx < normalized.length && charIdx >= normalized[runIdx]!.chars.length) {
      runIdx += 1;
      charIdx = 0;
    }
    return runIdx < normalized.length ? normalized[runIdx]!.chars[charIdx] : undefined;
  };

  const advance = (): void => {
    charIdx += 1;
    while (runIdx < normalized.length && charIdx >= normalized[runIdx]!.chars.length) {
      runIdx += 1;
      charIdx = 0;
    }
  };

  const result: NormalizedTextRun[][] = [];

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const lineChars = Array.from(lines[lineIdx]!);

    if (lineIdx > 0) {
      // Consume line separator (`\r\n` or `\n`) or wrap-elided whitespace between lines.
      const ch = peek();
      if (ch === "\r") {
        advance();
        if (peek() === "\n") advance();
      } else if (ch === "\n") {
        advance();
      } else {
        // Word-wrap may have consumed one or more spaces/tabs between lines.
        const targetFirst = lineChars[0];
        while (true) {
          const cur = peek();
          if (cur === undefined || cur === targetFirst) break;
          if (cur === " " || cur === "\t" || cur === "\r" || cur === "\n") {
            advance();
            continue;
          }
          break;
        }
      }
    }

    const lineRuns: NormalizedTextRun[] = [];
    let needed = lineChars.length;
    while (needed > 0 && peek() !== undefined) {
      const entry = normalized[runIdx]!;
      const available = entry.chars.length - charIdx;
      const take = Math.min(needed, available);
      const text = entry.chars.slice(charIdx, charIdx + take).join("");
      charIdx += take;
      needed -= take;
      if (charIdx >= entry.chars.length) {
        runIdx += 1;
        charIdx = 0;
      }
      if (text.length > 0) {
        lineRuns.push({
          ...entry.run,
          text,
        });
      }
    }

    result.push(lineRuns);
  }

  return result;
}
