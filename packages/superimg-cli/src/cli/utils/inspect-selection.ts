import type { AtSample } from "./inspect-at.js";
import type { PixelRect } from "./inspect-pixels.js";

export type StripSampleMode = "auto" | "cues" | "phases" | "uniform";

export type PixelInspection =
  | { mode: "still"; at: AtSample; crop?: PixelRect }
  | {
      mode: "strip";
      from?: AtSample;
      to?: AtSample;
      step: number;
      cols: number;
      qa: boolean;
      sample: StripSampleMode;
      maxBeats: number;
      safeZone: boolean;
    }
  | { mode: "onion"; at: AtSample; ghosts: number }
  | { mode: "changed"; at: AtSample; threshold: number }
  | { mode: "motion"; from?: AtSample; to?: AtSample; threshold: number; bg?: string; regions: PixelRect[] };
export type PixelInspectMode = PixelInspection["mode"];

export interface PixelInspectOptions {
  at?: string;
  from?: string;
  to?: string;
  crop?: string;
  step?: string;
  cols?: string;
  qa?: boolean;
  sample?: string;
  maxBeats?: string;
  safeZone?: boolean;
  ghosts?: string;
  threshold?: string;
  bg?: string;
  region?: string[];
  csv?: boolean;
  json?: boolean;
}

export function inspectUsage(message: string, code = "INVALID_INSPECT_OPTION"): Error {
  return Object.assign(new Error(message), { code, exitCode: 2, certainty: "not-started" });
}

function integer(flag: string, raw: string, minimum: number, maximum = Number.MAX_SAFE_INTEGER): number {
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
    const range = maximum === Number.MAX_SAFE_INTEGER ? `>= ${minimum}` : `${minimum}–${maximum}`;
    throw inspectUsage(`--${flag} expects an integer ${range}`);
  }
  return value;
}

function rect(flag: string, raw: string): PixelRect {
  const parts = raw.split(",").map(part => part.trim());
  if (parts.length !== 4) throw inspectUsage(`--${flag} expects x,y,w,h in pixels`);
  return {
    x: integer(flag, parts[0]!, 0),
    y: integer(flag, parts[1]!, 0),
    width: integer(flag, parts[2]!, 1),
    height: integer(flag, parts[3]!, 1),
  };
}

async function point(flag: string, raw: string | undefined): Promise<AtSample> {
  if (!raw || raw.includes(",")) throw inspectUsage(`--${flag} requires one frame selector`, "INVALID_TIME");
  const { parseCliAtList } = await import("./inspect-at.js");
  try {
    return parseCliAtList(raw)[0]!;
  } catch (error) {
    if (flag === "at" || !(error instanceof Error)) throw error;
    throw inspectUsage(error.message.replaceAll("--at", `--${flag}`), "INVALID_TIME");
  }
}

export async function parsePixelInspection(mode: PixelInspectMode, options: PixelInspectOptions): Promise<PixelInspection> {
  switch (mode) {
    case "still":
      return { mode, at: await point("at", options.at), ...(options.crop === undefined ? {} : { crop: rect("crop", options.crop) }) };
    case "strip": {
      const qa = options.qa === true;
      const hasRange = options.from !== undefined || options.to !== undefined;
      const rawSample = options.sample ?? (hasRange ? "uniform" : "auto");
      if (rawSample !== "auto" && rawSample !== "cues" && rawSample !== "phases" && rawSample !== "uniform") {
        throw inspectUsage(`--sample expects auto | cues | phases | uniform, got ${JSON.stringify(rawSample)}`);
      }
      if (rawSample === "uniform" && (!options.from || !options.to)) {
        throw inspectUsage("Uniform strip requires --from and --to (or pass --qa / --sample auto)");
      }
      return {
        mode,
        ...(options.from === undefined ? {} : { from: await point("from", options.from) }),
        ...(options.to === undefined ? {} : { to: await point("to", options.to) }),
        step: integer("step", options.step ?? "1", 1),
        cols: integer("cols", options.cols ?? (qa ? "2" : "4"), 1),
        qa,
        sample: rawSample,
        maxBeats: integer("max-beats", options.maxBeats ?? "16", 1, 32),
        safeZone: options.safeZone === true,
      };
    }
    case "onion":
      return { mode, at: await point("at", options.at), ghosts: integer("ghosts", options.ghosts ?? "3", 0) };
    case "changed":
      return { mode, at: await point("at", options.at), threshold: integer("threshold", options.threshold ?? "0", 0, 255) };
    case "motion":
      if (options.csv && options.json) throw inspectUsage("--csv and --json are mutually exclusive");
      return {
        mode,
        ...(options.from === undefined ? {} : { from: await point("from", options.from) }),
        ...(options.to === undefined ? {} : { to: await point("to", options.to) }),
        ...(options.bg === undefined ? {} : { bg: options.bg }),
        threshold: integer("threshold", options.threshold ?? "0", 0, 255),
        regions: (options.region ?? []).map(region => rect("region", region)),
      };
  }
}

export function validateRect(flag: string, rect: PixelRect, width: number, height: number): void {
  if (rect.width > width - rect.x || rect.height > height - rect.y) {
    throw inspectUsage(`--${flag} ${rect.x},${rect.y},${rect.width},${rect.height} lies outside the ${width}×${height} canvas`);
  }
}
