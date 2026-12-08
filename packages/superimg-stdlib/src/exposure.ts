import { clamp } from "./math-basic.js";

/**
 * Hold on the first frame in each group of `n` frames.
 * @example onN(7, 3) // 6
 */
export const onN = Object.assign(
  (frame: number, n: number): number => {
    if (!Number.isFinite(frame) || !Number.isSafeInteger(n) || n < 1) {
      throw new RangeError("onN requires a finite frame and a positive integer cadence");
    }
    return Math.floor(frame / n) * n;
  },
  {
    /**
     * The same frame hold expressed in seconds at a positive frame rate.
     * @example onN.seconds(7 / 24, 3, 24) // 0.25
     */
    seconds(seconds: number, n: number, fps: number): number {
      if (!Number.isFinite(fps) || fps <= 0) {
        throw new RangeError("onN.seconds requires a positive finite frame rate");
      }
      const frame = onN(seconds * fps, n);
      // Correct round-off at boundaries represented as frame / fps.
      const start = frame / fps;
      const next = (frame + n) / fps;
      if (seconds < start) return (frame - n) / fps;
      return next > start && seconds >= next ? next : start;
    },
  },
);

export interface ExposureSample<Key extends string = string> {
  key: Key;
  /** Zero-based exposure index in the sheet. */
  index: number;
  /** Zero-based frame within this exposure. */
  frameInDrawing: number;
}

export interface DopeSheet<Key extends string = string> {
  total: number;
  rows: {
    key: Key;
    cells: { index: number; startFrame: number; frames: number }[];
  }[];
}

export interface Exposure<Key extends string = string> {
  /** Sample a zero-based frame. Fractions are floored, then clamped or wrapped. */
  at(frame: number): ExposureSample<Key>;
  total: number;
  /** Number of exposures, including repeat appearances of the same key. */
  drawings: number;
  /** Distinct drawing keys in order of first appearance. */
  keys: readonly Key[];
  /**
   * Return a sparse row per key with a cell for each exposure.
   * @example exposure("AABB").toDopeSheet().rows[0]?.cells[0]?.frames // 2
   */
  toDopeSheet(): DopeSheet<Key>;
}

type ExposureEntry<Key extends string> = readonly [key: Key, frames: number];
interface ExposureOptions {
  loop?: boolean;
}

/**
 * Compile a nonempty sheet of drawing holds. A string groups consecutive equal characters.
 * Tuple entries preserve explicit boundaries, even between repeated keys.
 * @example exposure("AAAABBCC", { loop: true }).at(9) // { key: "A", index: 0, frameInDrawing: 1 }
 */
export function exposure<const Key extends string>(
  sheet: readonly ExposureEntry<Key>[],
  options?: ExposureOptions,
): Exposure<Key>;
export function exposure(sheet: string, options?: ExposureOptions): Exposure;
export function exposure(
  sheet: string | readonly ExposureEntry<string>[],
  { loop = false }: ExposureOptions = {},
): Exposure {
  let entries: readonly ExposureEntry<string>[];
  if (typeof sheet === "string") {
    const runs: [string, number][] = [];
    for (const key of sheet) {
      const last = runs.at(-1);
      if (last?.[0] === key) last[1]++;
      else runs.push([key, 1]);
    }
    entries = runs;
  } else {
    entries = sheet;
  }

  if (entries.length === 0) throw new RangeError("exposure requires at least one drawing");

  let total = 0;
  const rows = new Map<string, DopeSheet["rows"][number]>();
  const exposures = entries.map(([key, frames], index) => {
    if (!Number.isSafeInteger(frames) || frames < 1 || !Number.isSafeInteger(total + frames)) {
      throw new RangeError("exposure requires positive integer holds and a safe total frame count");
    }
    const cell = { index, startFrame: total, frames };
    let row = rows.get(key);
    if (!row) {
      row = { key, cells: [] };
      rows.set(key, row);
    }
    row.cells.push(cell);
    total += frames;
    return { key, ...cell };
  });

  return {
    total,
    drawings: exposures.length,
    keys: Object.freeze([...rows.keys()]),
    at(frame) {
      if (!Number.isFinite(frame)) throw new RangeError("exposure.at requires a finite frame");
      const whole = Math.floor(frame);
      const remainder = whole % total || 0;
      const sample = loop
        ? remainder < 0 ? remainder + total : remainder
        : clamp(whole, 0, total - 1);

      let low = 0;
      let high = exposures.length - 1;
      while (low < high) {
        const mid = Math.floor((low + high + 1) / 2);
        if (exposures[mid]!.startFrame <= sample) low = mid;
        else high = mid - 1;
      }
      const { key, index, startFrame } = exposures[low]!;
      return { key, index, frameInDrawing: sample - startFrame };
    },
    toDopeSheet() {
      return {
        total,
        rows: Array.from(rows.values(), ({ key, cells }) => ({
          key,
          cells: cells.map((cell) => ({ ...cell })),
        })),
      };
    },
  };
}
