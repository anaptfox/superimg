//! Layer 1: Pure data-only Sigil Packs (`@foxworth/sigil/packs`).
//! Zero code execution: canonical JSON, SHA-256 release envelopes, and
//! typo-aware diagnostics (`nearestKey`, `checkMetaKeys`, `formatPackProblems`).

import {
  canonicalJson,
  checkMetaKeys,
  checkPackForHost,
  checkPacks,
  contribute,
  createPackHost,
  createRegistry,
  createRelease,
  defineKind,
  defineMetaSchema,
  defineModDataKind,
  definePack,
  formatModGuide,
  formatPackProblems,
  MAX_RELEASE_BYTES,
  nearestKey,
  readRelease,
  readReviewedContribution,
  releaseDigest,
  resolvePackOrder,
  type Kind,
  type Pack,
  type PackHost,
  type PackHostModRegistration,
  type Problem,
} from "@foxworth/sigil/packs";

export const SUPERIMG_PACK_FORMAT = "superimg.pack.v1" as const;

export interface MotionTasteValue {
  readonly enterMs?: number;
  readonly exitMs?: number;
  readonly staggerCapMs?: number;
  readonly defaultEasing?: string;
  readonly rules?: Readonly<Record<string, "error" | "warning" | "info" | "off">>;
}

export interface ThemeTokensValue {
  readonly colors?: Readonly<Record<string, string>>;
  readonly fonts?: Readonly<Record<string, string>>;
  readonly radii?: Readonly<Record<string, number>>;
  readonly spacing?: Readonly<Record<string, number>>;
}

export interface DestinationPresetValue {
  readonly width: number;
  readonly height: number;
  readonly fps?: number;
  readonly format?: "mp4" | "webm" | "mov" | "gif" | "png" | "jpeg" | "webp" | "svg";
  readonly safeArea?: "broadcast" | "social-vertical" | "none";
}

export interface ReviewPresetValue {
  readonly sampleCount?: number;
  readonly clutterLimit?: number;
  readonly deadAirSeconds?: number;
  readonly focalTeleportThreshold?: number;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function checkAllowedKeys(
  record: Record<string, unknown>,
  known: readonly string[],
  id: string,
  codePrefix: string,
): Problem[] {
  const problems: Problem[] = [];
  const knownSet = new Set(known);
  for (const key of Object.keys(record)) {
    if (!knownSet.has(key)) {
      const guess = nearestKey(key, known);
      problems.push({
        code: `${codePrefix}.unknown-key`,
        message: guess
          ? `${id}: unknown key "${key}". Did you mean "${guess}"?`
          : `${id}: unknown key "${key}". Allowed keys: ${known.join(", ")}`,
      });
    }
  }
  return problems;
}

const MOTION_TASTE_KEYS = ["enterMs", "exitMs", "staggerCapMs", "defaultEasing", "rules"] as const;
const THEME_TOKENS_KEYS = ["colors", "fonts", "radii", "spacing"] as const;
const DESTINATION_KEYS = ["width", "height", "fps", "format", "safeArea"] as const;
const REVIEW_PRESET_KEYS = ["sampleCount", "clutterLimit", "deadAirSeconds", "focalTeleportThreshold"] as const;

export const motionTasteKind = defineKind<"motion-taste", MotionTasteValue>({
  kind: "motion-taste",
  summary: "Motion timing defaults, easing preferences, and craft rule severities",
  check(value, id) {
    if (!isPlainRecord(value)) return [{ code: "motion-taste.shape", message: `${id}: must be an object` }];
    const problems = checkAllowedKeys(value, MOTION_TASTE_KEYS, id, "motion-taste");
    for (const numKey of ["enterMs", "exitMs", "staggerCapMs"] as const) {
      if (value[numKey] !== undefined && (typeof value[numKey] !== "number" || !Number.isFinite(value[numKey]) || (value[numKey] as number) <= 0)) {
        problems.push({ code: `motion-taste.${numKey}`, message: `${id}: ${numKey} must be a positive finite number` });
      }
    }
    if (value.defaultEasing !== undefined && typeof value.defaultEasing !== "string") {
      problems.push({ code: "motion-taste.defaultEasing", message: `${id}: defaultEasing must be a string` });
    }
    if (value.rules !== undefined) {
      if (!isPlainRecord(value.rules)) {
        problems.push({ code: "motion-taste.rules", message: `${id}: rules must be an object` });
      } else {
        const valid = new Set(["error", "warning", "info", "off"]);
        for (const [k, v] of Object.entries(value.rules)) {
          if (typeof v !== "string" || !valid.has(v)) {
            problems.push({ code: "motion-taste.rules.value", message: `${id}: rules.${k} must be one of error, warning, info, off` });
          }
        }
      }
    }
    return problems;
  },
  receipt: (v) => `Motion taste preset (${v.defaultEasing ?? "default easing"})`,
});

export const themeTokensKind = defineKind<"theme-tokens", ThemeTokensValue>({
  kind: "theme-tokens",
  summary: "Data-only visual design tokens (colors, fonts, radii, spacing)",
  check(value, id) {
    if (!isPlainRecord(value)) return [{ code: "theme-tokens.shape", message: `${id}: must be an object` }];
    const problems = checkAllowedKeys(value, THEME_TOKENS_KEYS, id, "theme-tokens");
    for (const strMap of ["colors", "fonts"] as const) {
      if (value[strMap] !== undefined) {
        if (!isPlainRecord(value[strMap])) {
          problems.push({ code: `theme-tokens.${strMap}`, message: `${id}: ${strMap} must be a string map` });
        } else {
          for (const [k, v] of Object.entries(value[strMap] as Record<string, unknown>)) {
            if (typeof v !== "string") {
              problems.push({ code: `theme-tokens.${strMap}.value`, message: `${id}: ${strMap}.${k} must be a string` });
            }
          }
        }
      }
    }
    for (const numMap of ["radii", "spacing"] as const) {
      if (value[numMap] !== undefined) {
        if (!isPlainRecord(value[numMap])) {
          problems.push({ code: `theme-tokens.${numMap}`, message: `${id}: ${numMap} must be a number map` });
        } else {
          for (const [k, v] of Object.entries(value[numMap] as Record<string, unknown>)) {
            if (typeof v !== "number" || !Number.isFinite(v)) {
              problems.push({ code: `theme-tokens.${numMap}.value`, message: `${id}: ${numMap}.${k} must be a finite number` });
            }
          }
        }
      }
    }
    return problems;
  },
  receipt: (v) => `Theme tokens (${Object.keys(v.colors ?? {}).length} colors)`,
});

export const destinationPresetKind = defineKind<"destination", DestinationPresetValue>({
  kind: "destination",
  summary: "Named canvas dimensions, frame rate, format, and safe-area preset",
  check(value, id) {
    if (!isPlainRecord(value)) return [{ code: "destination.shape", message: `${id}: must be an object` }];
    const problems = checkAllowedKeys(value, DESTINATION_KEYS, id, "destination");
    if (typeof value.width !== "number" || !Number.isInteger(value.width) || value.width <= 0) {
      problems.push({ code: "destination.width", message: `${id}: width must be a positive integer` });
    }
    if (typeof value.height !== "number" || !Number.isInteger(value.height) || value.height <= 0) {
      problems.push({ code: "destination.height", message: `${id}: height must be a positive integer` });
    }
    if (value.fps !== undefined && (typeof value.fps !== "number" || !Number.isFinite(value.fps) || value.fps <= 0)) {
      problems.push({ code: "destination.fps", message: `${id}: fps must be a positive finite number` });
    }
    return problems;
  },
  receipt: (v) => `Destination preset ${v.width}x${v.height}${v.fps ? ` @ ${v.fps}fps` : ""}`,
});

export const reviewPresetKind = defineKind<"review-preset", ReviewPresetValue>({
  kind: "review-preset",
  summary: "Temporal craft & sampling thresholds for programmatic review",
  check(value, id) {
    if (!isPlainRecord(value)) return [{ code: "review-preset.shape", message: `${id}: must be an object` }];
    const problems = checkAllowedKeys(value, REVIEW_PRESET_KEYS, id, "review-preset");
    for (const key of REVIEW_PRESET_KEYS) {
      if (value[key] !== undefined && (typeof value[key] !== "number" || !Number.isFinite(value[key]) || (value[key] as number) <= 0)) {
        problems.push({ code: `review-preset.${key}`, message: `${id}: ${key} must be a positive finite number` });
      }
    }
    return problems;
  },
  receipt: (v) => `Review preset (samples=${v.sampleCount ?? "auto"})`,
});

/** Data-only kinds permitted inside portable `superimg.pack.v1` releases (zero executable code). */
export const SUPERIMG_DATA_PACK_KINDS: readonly Kind[] = Object.freeze([
  motionTasteKind,
  themeTokensKind,
  destinationPresetKind,
  reviewPresetKind,
]);

export function createSuperImgPackHost(options: {
  readonly mods?: readonly PackHostModRegistration[];
  readonly extraKinds?: readonly Kind[];
  readonly builtIns?: readonly Pack[];
  readonly hostCommand?: string;
  readonly maxBytes?: number;
} = {}): PackHost<typeof SUPERIMG_PACK_FORMAT> {
  return createPackHost({
    format: SUPERIMG_PACK_FORMAT,
    mods: options.mods ?? [],
    extraKinds: [...SUPERIMG_DATA_PACK_KINDS, ...(options.extraKinds ?? [])],
    ...(options.builtIns ? { builtIns: options.builtIns } : {}),
    hostCommand: options.hostCommand ?? "superimg pack",
    ...(options.maxBytes !== undefined ? { maxBytes: options.maxBytes } : {}),
  });
}

export {
  canonicalJson,
  checkMetaKeys,
  checkPackForHost,
  checkPacks,
  contribute,
  createPackHost,
  createRegistry,
  createRelease,
  defineKind,
  defineMetaSchema,
  defineModDataKind,
  definePack,
  formatModGuide,
  formatPackProblems,
  MAX_RELEASE_BYTES,
  nearestKey,
  readRelease,
  readReviewedContribution,
  releaseDigest,
  resolvePackOrder,
};
export type { Kind, Pack, PackHost, PackHostModRegistration, Problem };
