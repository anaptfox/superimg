/**
 * Motion craft critique — phase heuristics + static source scans.
 * Pure enough for agents: JSON issues without watching MP4s.
 */

import type { AnyTemplateModule } from "@superimg/types";
import { readTimeSeconds, wordCount } from "@superimg/stdlib/timing";
import {
  probeDirectorPhases,
  type NormalizedPhase,
} from "../rendering/probe-phases.js";
import { parseDuration } from "../shared/utils.js";

export type CritiqueCode =
  | "HOLD_TOO_SHORT"
  | "EXIT_SLOWER_THAN_ENTER"
  | "TEXT_HOLD_SHORT"
  | "STAGGER_OVER_CAP"
  | "LINEAR_POSITIONAL"
  | "LONG_CONTINUOUS_MOVE"
  | "NO_HOLD_PHASE"
  | "SCALE_FROM_ZERO"
  | "EASE_IN_ON_ENTER"
  | "EASE_OUT_ON_EXIT"
  | "UNIFORM_STAGGER"
  | "DOUBLE_ENTRANCE"
  | "BLUR_OVER_BUDGET"
  | "JITTERY_TICKER"
  | "NO_MOTION_HIERARCHY"
  | "STROBE_VELOCITY"
  | "MISSING_REDUCED_MOTION";

export type CritiqueRuleOverride = "error" | "warning" | "info" | "off";

export interface CritiqueIssue {
  severity: "info" | "warning" | "error";
  code: CritiqueCode;
  message: string;
  suggestion: string;
  progress?: number;
  phase?: string;
}

export interface CritiqueMetrics {
  duration: number;
  holdSeconds: number | null;
  enterSeconds: number | null;
  exitSeconds: number | null;
  sampleCount: number;
}

export interface CritiqueReport {
  issues: CritiqueIssue[];
  phases: NormalizedPhase[] | null;
  metrics: CritiqueMetrics;
}

export interface CritiqueOptions {
  data?: Record<string, unknown>;
  /** Sample progresses for text scrape (default multi-point). */
  samples?: number[];
  /** Source code for static craft scans. */
  source?: string;
  /** Minimum hold seconds when duration ≥ minDurationForHold. Default 1. */
  minHoldSeconds?: number;
  minDurationForHold?: number;
  /** Per-rule severity overrides or `"off"` to silence specific checks. */
  ruleOverrides?: Partial<Record<CritiqueCode, CritiqueRuleOverride>>;
}

export interface CritiqueSourceOptions {
  width?: number;
  height?: number;
  fps?: number;
  duration?: number;
  enterSeconds?: number | null;
  interactive?: boolean;
  ruleOverrides?: Partial<Record<CritiqueCode, CritiqueRuleOverride>>;
}

interface CallInvocation {
  name: string;
  chain: string;
  argsText: string;
}

const EASE_IN_PATTERN =
  /^(?:easeIn(?:Quad|Sine|Cubic|Quart|Quint|Expo|Circ|Back|Elastic|Bounce)?|in(?:Quad|Sine|Cubic|Quart|Quint|Expo|Circ|Back|Elastic|Bounce))$/;
const EASE_OUT_PATTERN =
  /^(?:easeOut(?:Quad|Sine|Cubic|Quart|Quint|Expo|Circ|Back|Elastic|Bounce|Ui|Swift|Spring|Snappy)?|out(?:Quad|Sine|Cubic|Quart|Quint|Expo|Circ|Back|Elastic|Bounce))$/;
const MONOSPACE_FONT_PATTERN =
  /\b(?:mono|monospace|jetbrains|fira\s*code|sf\s*mono|ibm\s*plex\s*mono|geist\s*mono|roboto\s*mono|source\s*code|menlo|consolas|courier)\b/i;
const NUMERIC_TICKER_PATTERN =
  /\bMath\.(?:round|floor|ceil)\s*\(|\.toFixed\s*\(|\bformatNumber\s*\(/;
const RAW_CSS_TRANSFORM_PATTERN =
  /\btransform\s*:\s*(?:['"`][^'"`]*(?:\$\{|translate|scale|rotate|skew|matrix)|(?:translate|scale|rotate|skew|matrix))/i;
const INTERACTIVE_OR_DRIVEN_PATTERN =
  /\b(?:defineInteractive|InteractivePlayer|onAction|onPointer|scrollProgress)\b|\bdrive\s*:/;
const MANUAL_UNIFORM_DELAY_PATTERN =
  /(?:^|[^\w$])(?:i|idx|index)\s*\*\s*(?:0\.\d+|\d+)|(?:0\.\d+|\d+)\s*\*\s*(?:i|idx|index)\b/;

function skipStringOrComment(source: string, index: number): number {
  const ch = source[index];
  if (ch === "'" || ch === '"') {
    let i = index + 1;
    while (i < source.length) {
      if (source[i] === "\\") {
        i += 2;
        continue;
      }
      if (source[i] === ch) return i + 1;
      i++;
    }
    return source.length;
  }
  if (ch === "`") {
    let i = index + 1;
    while (i < source.length) {
      if (source[i] === "\\") {
        i += 2;
        continue;
      }
      if (source[i] === "$" && source[i + 1] === "{") {
        i += 2;
        let braceDepth = 1;
        while (i < source.length && braceDepth > 0) {
          if (source[i] === "'" || source[i] === '"' || source[i] === "`") {
            i = skipStringOrComment(source, i);
            continue;
          }
          if (source[i] === "{") braceDepth++;
          else if (source[i] === "}") braceDepth--;
          i++;
        }
        continue;
      }
      if (source[i] === "`") return i + 1;
      i++;
    }
    return source.length;
  }
  if (ch === "/" && source[index + 1] === "/") {
    const nl = source.indexOf("\n", index + 2);
    return nl === -1 ? source.length : nl + 1;
  }
  if (ch === "/" && source[index + 1] === "*") {
    const end = source.indexOf("*/", index + 2);
    return end === -1 ? source.length : end + 2;
  }
  return index;
}

function findMatchingDelimiter(
  source: string,
  openIndex: number,
  openChar: string,
  closeChar: string,
): number {
  let depth = 1;
  let i = openIndex + 1;
  while (i < source.length) {
    const skipped = skipStringOrComment(source, i);
    if (skipped !== i) {
      i = skipped;
      continue;
    }
    const ch = source[i];
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function findCalls(source: string, names?: ReadonlySet<string>): CallInvocation[] {
  const calls: CallInvocation[] = [];
  let i = 0;
  while (i < source.length) {
    const skipped = skipStringOrComment(source, i);
    if (skipped !== i) {
      i = skipped;
      continue;
    }
    if (source[i] === "(") {
      let j = i - 1;
      while (j >= 0 && /\s/.test(source[j]!)) j--;
      const chainEnd = j + 1;
      while (j >= 0 && /[A-Za-z0-9_$.]/.test(source[j]!)) j--;
      const chain = source.slice(j + 1, chainEnd);
      const lastDot = chain.lastIndexOf(".");
      const name = lastDot >= 0 ? chain.slice(lastDot + 1) : chain;
      if (name && (!names || names.has(name))) {
        const closeIndex = findMatchingDelimiter(source, i, "(", ")");
        if (closeIndex !== -1) {
          calls.push({
            name,
            chain,
            argsText: source.slice(i + 1, closeIndex),
          });
        }
      }
    }
    i++;
  }
  return calls;
}

function splitTopLevel(text: string, separator = ","): string[] {
  const parts: string[] = [];
  let start = 0;
  let paren = 0;
  let brace = 0;
  let bracket = 0;
  let i = 0;
  while (i < text.length) {
    const skipped = skipStringOrComment(text, i);
    if (skipped !== i) {
      i = skipped;
      continue;
    }
    const ch = text[i];
    if (ch === "(") paren++;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "{") brace++;
    else if (ch === "}") brace = Math.max(0, brace - 1);
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket = Math.max(0, bracket - 1);
    else if (ch === separator && paren === 0 && brace === 0 && bracket === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
    i++;
  }
  const tail = text.slice(start).trim();
  if (tail.length > 0) parts.push(tail);
  return parts;
}

function unwrapObjectBody(arg: string | undefined): string | null {
  if (!arg) return null;
  const trimmed = arg.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  return trimmed.slice(1, -1);
}

function extractObjectProp(objectText: string, propName: string): string | null {
  const body = unwrapObjectBody(objectText) ?? objectText;
  const entries = splitTopLevel(body, ",");
  for (const entry of entries) {
    let i = 0;
    while (i < entry.length && /\s/.test(entry[i]!)) i++;
    const keyStart = i;
    while (i < entry.length && /[A-Za-z0-9_$]/.test(entry[i]!)) i++;
    const key = entry.slice(keyStart, i);
    if (key !== propName) continue;
    while (i < entry.length && /\s/.test(entry[i]!)) i++;
    if (entry[i] !== ":") continue;
    return entry.slice(i + 1).trim();
  }
  return null;
}

function stripStringQuotes(expr: string | null): string | null {
  if (!expr) return null;
  const trimmed = expr.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return null;
}

function parseNumericLiteral(expr: string | null): number | null {
  if (!expr) return null;
  const trimmed = expr.trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function parseEnterFrames(
  forExpr: string | null,
  fps: number,
  duration: number,
  enterSeconds?: number | null,
): number {
  const str = stripStringQuotes(forExpr)?.trim();
  const baseWindowSec = enterSeconds != null && enterSeconds > 0 ? enterSeconds : duration;
  if (str) {
    const framesMatch = str.match(/^(\d+(?:\.\d+)?)f$/i);
    if (framesMatch) return Math.max(1, Number(framesMatch[1]));
    const msMatch = str.match(/^(\d+(?:\.\d+)?)ms$/i);
    if (msMatch) return Math.max(1, (Number(msMatch[1]) / 1000) * fps);
    const secMatch = str.match(/^(\d+(?:\.\d+)?)s$/i);
    if (secMatch) return Math.max(1, Number(secMatch[1]) * fps);
    const pctMatch = str.match(/^(\d+(?:\.\d+)?)%$/);
    if (pctMatch) return Math.max(1, (Number(pctMatch[1]) / 100) * baseWindowSec * fps);
  }
  const defaultSec = Math.min(0.375, baseWindowSec);
  return Math.max(1, defaultSec * fps);
}

function unwrapArrayItems(expr: string): string[] {
  const trimmed = expr.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return splitTopLevel(trimmed.slice(1, -1), ",");
  }
  return [trimmed];
}

function hasDirectChildMotion(childExpr: string): boolean {
  const trimmed = childExpr.trim();
  const openParen = trimmed.indexOf("(");
  if (openParen <= 0) return false;
  const prefix = trimmed.slice(0, openParen).trim();
  if (!/^[A-Za-z_$][\w$.]*$/.test(prefix)) return false;
  const closeParen = findMatchingDelimiter(trimmed, openParen, "(", ")");
  if (closeParen !== trimmed.length - 1) return false;
  const childArgs = splitTopLevel(trimmed.slice(openParen + 1, closeParen), ",");
  const firstArg = childArgs[0];
  if (!firstArg?.trim().startsWith("{")) return false;
  return extractObjectProp(firstArg, "motion") !== null;
}

function findDoubleEntranceJsx(source: string): boolean {
  const parentPattern = /<(Frame|Stack)\b([^>]*)>/g;
  for (const match of source.matchAll(parentPattern)) {
    const tag = match[1]!;
    const attrs = match[2] ?? "";
    if (!/\bmotion\s*=/.test(attrs) || attrs.trimEnd().endsWith("/")) continue;
    const startIdx = (match.index ?? 0) + match[0].length;
    const closeTag = `</${tag}>`;
    const closeIdx = source.indexOf(closeTag, startIdx);
    if (closeIdx === -1) continue;
    const inner = source.slice(startIdx, closeIdx);
    if (/<[A-Za-z]\w*\b[^>]*\bmotion\s*=/.test(inner)) return true;
  }
  return false;
}

function hasJitteryTickerJsx(source: string): boolean {
  const jsxTextPattern = /<Text\b([^>]*)>([\s\S]*?)<\/Text>/g;
  for (const match of source.matchAll(jsxTextPattern)) {
    const attrs = match[1] ?? "";
    const body = match[2] ?? "";
    if (!NUMERIC_TICKER_PATTERN.test(body)) continue;
    const hasTabular =
      /\btabularNums\b(?:\s*=\s*\{?\s*true\s*\}?|\s*(?=[>/\s]|$))/.test(attrs) ||
      /tabular-nums/i.test(attrs);
    const hasMono = MONOSPACE_FONT_PATTERN.test(attrs);
    if (!hasTabular && !hasMono) return true;
  }
  return false;
}

function motionSignature(propsObj: string): string {
  const keys = ["x", "y", "scale", "rotate", "blur", "during", "for", "easing", "ease"];
  return keys
    .map((k) => {
      const val = extractObjectProp(propsObj, k);
      return val === null ? "" : `${k}:${val.replace(/\s+/g, "")}`;
    })
    .filter(Boolean)
    .join("|");
}

function applyRuleOverrides(
  issues: CritiqueIssue[],
  overrides?: Partial<Record<CritiqueCode, CritiqueRuleOverride>>,
): CritiqueIssue[] {
  if (!overrides) return issues;
  const result: CritiqueIssue[] = [];
  for (const issue of issues) {
    const override = overrides[issue.code];
    if (override === "off") continue;
    if (override === "error" || override === "warning" || override === "info") {
      result.push({ ...issue, severity: override });
      continue;
    }
    result.push(issue);
  }
  return result;
}

function guessHoldPhase(phases: NormalizedPhase[]): NormalizedPhase | null {
  if (phases.length === 0) return null;
  const byName = phases.find((p) =>
    /hold|main|body|develop|settle|read|steady/i.test(p.name),
  );
  if (byName) return byName;
  if (phases.length >= 3) {
    const mid = phases.slice(1, -1);
    return mid.reduce((a, b) => (b.fraction > a.fraction ? b : a), mid[0]!);
  }
  return phases[0]!;
}

function guessEnterPhase(phases: NormalizedPhase[]): NormalizedPhase | null {
  if (phases.length === 0) return null;
  return phases.find((p) => /^(enter|intro)$/i.test(p.name)) ?? null;
}

function guessExitPhase(phases: NormalizedPhase[]): NormalizedPhase | null {
  if (phases.length < 2) return null;
  return phases.find((p) => /^(exit|outro)$/i.test(p.name)) ?? null;
}

/** Static source scan for craft anti-patterns. */
export function critiqueSource(
  source: string,
  opts: CritiqueSourceOptions = {},
): CritiqueIssue[] {
  const issues: CritiqueIssue[] = [];
  const emitted = new Set<CritiqueCode>();
  const pushOnce = (issue: CritiqueIssue): void => {
    if (emitted.has(issue.code)) return;
    emitted.add(issue.code);
    issues.push(issue);
  };

  const width = opts.width ?? 1920;
  const fps = opts.fps ?? 30;
  const duration = opts.duration ?? 5;

  const calls = findCalls(
    source,
    new Set(["motion", "enter", "exit", "tween", "stagger", "Frame", "Stack", "Text"]),
  );

  const hasStaggerOrCast = /\bstagger\b|\bcast\s*\(/.test(source);
  const siblingMotionSignatures = new Map<string, number>();

  for (const call of calls) {
    const args = splitTopLevel(call.argsText, ",");
    const firstArg = args[0];

    if (call.name === "motion" || call.name === "enter" || call.name === "exit" || call.name === "tween") {
      const propsArg = call.name === "tween"
        ? args.find((a) => a.trim().startsWith("{"))
        : firstArg?.trim().startsWith("{")
          ? firstArg
          : undefined;

      if (propsArg) {
        const easingExpr = extractObjectProp(propsArg, "easing") ?? extractObjectProp(propsArg, "ease");
        const easingName = stripStringQuotes(easingExpr);
        const exitEasingExpr = extractObjectProp(propsArg, "exitEasing") ?? extractObjectProp(propsArg, "exitEase");
        const exitEasingName = stripStringQuotes(exitEasingExpr);
        const duringVal = stripStringQuotes(extractObjectProp(propsArg, "during"));
        const isExitContext = call.name === "exit" || duringVal === "exit" || duringVal === "outro";

        if ((call.name === "motion" || call.name === "tween") && easingName === "linear") {
          pushOnce({
            severity: "warning",
            code: "LINEAR_POSITIONAL",
            message: "linear easing used on motion/tween",
            suggestion:
              "Use easeOutCubic (enter), easeInCubic (exit), or easeInOutCubic for on-screen moves — reserve linear for loops/progress fills",
          });
        }

        if (call.name === "motion" || call.name === "enter") {
          const scaleNum = parseNumericLiteral(extractObjectProp(propsArg, "scale"));
          if (scaleNum === 0) {
            pushOnce({
              severity: "warning",
              code: "SCALE_FROM_ZERO",
              message: "scale: 0 on entrance pops elements out of zero area",
              suggestion:
                "Start near rest with scale: 0.94 and fromOpacity: 0 so the entrance feels physical rather than popping in",
            });
          }
        }

        if (!isExitContext && easingName && EASE_IN_PATTERN.test(easingName)) {
          pushOnce({
            severity: "warning",
            code: "EASE_IN_ON_ENTER",
            message: `${easingName} used on an enter motion/tween`,
            suggestion:
              "Use easeOutUi or easeOutCubic on entrances so motion responds immediately and settles gently",
          });
        }

        if (
          (exitEasingName && EASE_OUT_PATTERN.test(exitEasingName)) ||
          (isExitContext && easingName && EASE_OUT_PATTERN.test(easingName))
        ) {
          const badName = exitEasingName && EASE_OUT_PATTERN.test(exitEasingName) ? exitEasingName : easingName;
          pushOnce({
            severity: "warning",
            code: "EASE_OUT_ON_EXIT",
            message: `${badName} used on an exit motion`,
            suggestion:
              "Use easeInCubic on exits so departing elements accelerate cleanly off-screen",
          });
        }

        if (call.name === "motion" || call.name === "enter") {
          const atExpr = extractObjectProp(propsArg, "at");
          if (atExpr && MANUAL_UNIFORM_DELAY_PATTERN.test(atExpr)) {
            pushOnce({
              severity: "info",
              code: "UNIFORM_STAGGER",
              message: "Manual uniform index delay arithmetic in motion({ at })",
              suggestion:
                "Use std.stagger.wave() or stagger(..., { delayEase }) so multi-item cascades feel organic rather than robotic",
            });
          }
        }

        const blurNum = parseNumericLiteral(extractObjectProp(propsArg, "blur"));
        if (blurNum !== null && blurNum > 20) {
          pushOnce({
            severity: "warning",
            code: "BLUR_OVER_BUDGET",
            message: `Animated blur (${blurNum}px) exceeds 20px performance/clarity budget`,
            suggestion:
              "Keep animated blur between 2px and 8px (max 20px) to avoid compositor stalls and visual mud",
          });
        }

        if (call.name === "motion" || call.name === "enter") {
          const xNum = parseNumericLiteral(extractObjectProp(propsArg, "x")) ?? 0;
          const yNum = parseNumericLiteral(extractObjectProp(propsArg, "y")) ?? 0;
          const travel = Math.hypot(Math.abs(xNum), Math.abs(yNum));
          if (travel > 0) {
            const enterFrames = parseEnterFrames(
              extractObjectProp(propsArg, "for"),
              fps,
              duration,
              opts.enterSeconds,
            );
            const perFrame = travel / enterFrames;
            if (perFrame > width / 3) {
              pushOnce({
                severity: "warning",
                code: "STROBE_VELOCITY",
                message: `Positional velocity (${perFrame.toFixed(0)}px/frame) exceeds 1/3 canvas width (${(width / 3).toFixed(0)}px/frame)`,
                suggestion:
                  "Reduce x/y travel or lengthen the enter duration (`for`) so motion reads continuously without strobing",
              });
            }
          }
        }

        if (call.name === "motion" && !hasStaggerOrCast && extractObjectProp(propsArg, "at") === null) {
          const sig = motionSignature(propsArg);
          siblingMotionSignatures.set(sig, (siblingMotionSignatures.get(sig) ?? 0) + 1);
        }
      } else if (call.name === "motion" && !hasStaggerOrCast && args.length === 0) {
        siblingMotionSignatures.set("", (siblingMotionSignatures.get("") ?? 0) + 1);
      }
    }

    if (call.name === "stagger" && !/\.wave$|\.ms$/.test(call.chain)) {
      const optsArg = args.find((a) => a.trim().startsWith("{"));
      if (optsArg) {
        const eachVal = parseNumericLiteral(extractObjectProp(optsArg, "each"));
        if (eachVal !== null && eachVal >= 0.2 && !/stagger\.ms/.test(source)) {
          pushOnce({
            severity: "info",
            code: "STAGGER_OVER_CAP",
            message: "Large stagger `each` fraction may exceed 500ms total cascade",
            suggestion:
              "Prefer std.stagger.ms(items, progress, { windowSeconds, eachMs: 50, capMs: 500 })",
          });
        }
        if (
          extractObjectProp(optsArg, "each") !== null &&
          extractObjectProp(optsArg, "delayEase") === null
        ) {
          pushOnce({
            severity: "info",
            code: "UNIFORM_STAGGER",
            message: "stagger() uses uniform `each` spacing without `delayEase`",
            suggestion:
              "Pass `delayEase` (e.g. \"easeOutQuad\") or use std.stagger.wave() for organic cadence",
          });
        }
      }
    }

    if ((call.name === "Frame" || call.name === "Stack") && firstArg?.trim().startsWith("{")) {
      if (extractObjectProp(firstArg, "motion") !== null) {
        const children = args.slice(1).flatMap(unwrapArrayItems);
        if (children.some(hasDirectChildMotion)) {
          pushOnce({
            severity: "warning",
            code: "DOUBLE_ENTRANCE",
            message: `Parent ${call.name} passes \`motion\` while direct child also passes \`motion\``,
            suggestion:
              "Choreograph Rule 1: keep one entrance per container — animate either the parent container or its children, not both",
          });
        }
      }
    }

    if (call.name === "Text") {
      const hasProps = firstArg?.trim().startsWith("{") ?? false;
      const textArgs = hasProps ? args.slice(1) : args;
      const hasNumericTicker = textArgs.some((arg) => NUMERIC_TICKER_PATTERN.test(arg));
      if (hasNumericTicker) {
        const tabularVal = hasProps ? extractObjectProp(firstArg!, "tabularNums")?.trim() : null;
        const fontVariantVal = hasProps ? extractObjectProp(firstArg!, "fontVariantNumeric") : null;
        const fontFamilyVal = hasProps ? extractObjectProp(firstArg!, "fontFamily") : null;
        const hasTabularNums =
          tabularVal === "true" || (fontVariantVal !== null && /tabular-nums/i.test(fontVariantVal));
        const hasMono = fontFamilyVal !== null && MONOSPACE_FONT_PATTERN.test(fontFamilyVal);
        if (!hasTabularNums && !hasMono) {
          pushOnce({
            severity: "warning",
            code: "JITTERY_TICKER",
            message: "Animated numeric formatting inside Text() without `tabularNums: true` or monospace `fontFamily`",
            suggestion:
              "Add `tabularNums: true` (or a monospace `fontFamily`) on Text() so changing digits stay fixed-width",
          });
        }
      }
    }
  }

  for (const count of siblingMotionSignatures.values()) {
    if (count >= 4) {
      pushOnce({
        severity: "info",
        code: "NO_MOTION_HIERARCHY",
        message: `${count} sibling motion() calls share identical timing and travel with no stagger or hierarchy`,
        suggestion:
          "Stagger sibling entrances with `at`, `std.stagger.ms()`, or `std.cast()` to establish visual focal hierarchy",
      });
      break;
    }
  }

  if (!emitted.has("DOUBLE_ENTRANCE") && findDoubleEntranceJsx(source)) {
    pushOnce({
      severity: "warning",
      code: "DOUBLE_ENTRANCE",
      message: "Parent Frame/Stack passes `motion` while child element also passes `motion`",
      suggestion:
        "Choreograph Rule 1: keep one entrance per container — animate either the parent container or its children, not both",
    });
  }

  if (!emitted.has("JITTERY_TICKER") && hasJitteryTickerJsx(source)) {
    pushOnce({
      severity: "warning",
      code: "JITTERY_TICKER",
      message: "Animated numeric formatting inside <Text> without `tabularNums` or monospace `fontFamily`",
      suggestion:
        "Add `tabularNums: true` (or a monospace `fontFamily`) on Text so changing digits stay fixed-width",
    });
  }

  if (!emitted.has("BLUR_OVER_BUDGET") && /\b(?:motion|tween|director)\b/.test(source)) {
    for (const match of source.matchAll(/\bblur\s*\(\s*(\d+(?:\.\d+)?)\s*px\s*\)/gi)) {
      if (Number(match[1]) > 20) {
        pushOnce({
          severity: "warning",
          code: "BLUR_OVER_BUDGET",
          message: `Animated blur(${match[1]}px) exceeds 20px performance/clarity budget`,
          suggestion:
            "Keep animated blur between 2px and 8px (max 20px) to avoid compositor stalls and visual mud",
        });
        break;
      }
    }
  }

  const isInteractiveOrDriven =
    opts.interactive === true || INTERACTIVE_OR_DRIVEN_PATTERN.test(source);
  if (
    isInteractiveOrDriven &&
    RAW_CSS_TRANSFORM_PATTERN.test(source) &&
    !/\breducedMotion\b/.test(source) &&
    !/\bdirector\b/.test(source)
  ) {
    pushOnce({
      severity: "warning",
      code: "MISSING_REDUCED_MOTION",
      message: "Interactive/driven template uses raw CSS `transform:` without referencing `reducedMotion` or `director`",
      suggestion:
        "Check `ctx.reducedMotion` (or use `ctx.director()`) so viewers with prefers-reduced-motion receive accessible motion",
    });
  }

  return applyRuleOverrides(issues, opts.ruleOverrides);
}

/**
 * Critique a loaded template module for motion craft issues.
 */
export function critiqueTemplate(
  template: AnyTemplateModule,
  opts: CritiqueOptions = {},
): CritiqueReport {
  const issues: CritiqueIssue[] = [];

  const mod = template as AnyTemplateModule & {
    kind?: string;
    config?: {
      fps?: number;
      duration?: number | string;
      width?: number;
      height?: number;
    };
    sample?: Record<string, unknown>;
    render?: (ctx: unknown) => string;
  };

  const config = mod.config ?? {};
  const width = config.width ?? 1920;
  const fps = config.fps ?? 30;
  let duration = 5;
  if (typeof config.duration === "number") duration = config.duration;
  else if (config.duration) {
    try {
      duration = parseDuration(config.duration, "duration", fps);
    } catch {
      duration = 5;
    }
  }

  const phases = probeDirectorPhases(template, {
    fps,
    durationSeconds: duration,
    ...(opts.data !== undefined ? { data: opts.data } : {}),
  });

  const minHold = opts.minHoldSeconds ?? 1;
  const minDur = opts.minDurationForHold ?? 3;

  let holdSeconds: number | null = null;
  let enterSeconds: number | null = null;
  let exitSeconds: number | null = null;

  if (phases && phases.length > 0) {
    const enter = guessEnterPhase(phases);
    const hold = guessHoldPhase(phases);
    const exit = guessExitPhase(phases);
    enterSeconds = enter ? enter.fraction * duration : null;
    holdSeconds = hold ? hold.fraction * duration : null;
    exitSeconds = exit ? exit.fraction * duration : null;

    if (duration >= minDur) {
      if (holdSeconds != null && holdSeconds < minHold) {
        issues.push({
          severity: "warning",
          code: "HOLD_TOO_SHORT",
          message: `Hold phase is ${holdSeconds.toFixed(2)}s (want ≥ ${minHold}s when duration ≥ ${minDur}s)`,
          suggestion:
            'Lengthen hold or use std.phases.recipe("hold-heavy") / std.timing.sceneDuration({ text })',
          ...(hold ? { phase: hold.name } : {}),
        });
      }
      if (phases.length < 2) {
        issues.push({
          severity: "info",
          code: "NO_HOLD_PHASE",
          message: "Single-phase layout — no separate hold/exit",
          suggestion:
            'Prefer establish → develop → resolve: ctx.director({ enter, hold, exit }) or std.phases.recipe("card")',
        });
      }
    }

    if (
      enterSeconds != null &&
      exitSeconds != null &&
      exitSeconds > enterSeconds * 1.05
    ) {
      issues.push({
        severity: "warning",
        code: "EXIT_SLOWER_THAN_ENTER",
        message: `Exit phase (${exitSeconds.toFixed(2)}s) is longer than enter (${enterSeconds.toFixed(2)}s)`,
        suggestion:
          "Make exit ~25% shorter than enter (e.g. enter 0.5s, exit 0.4s) or use std.phases.fromText",
        ...(exit ? { phase: exit.name } : {}),
      });
    }

    if (enterSeconds != null && enterSeconds > 1.0) {
      issues.push({
        severity: "info",
        code: "LONG_CONTINUOUS_MOVE",
        message: `Enter phase is ${enterSeconds.toFixed(2)}s wall-clock (individual motions default-cap at ~375ms)`,
        suggestion:
          "Keep functional element enters under ~400ms; use hold for reading time",
        ...(enter ? { phase: enter.name } : {}),
      });
    }

    const sample = { ...(mod.sample ?? {}), ...(opts.data ?? {}) };
    const textCandidates = Object.values(sample)
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .slice(0, 3);
    if (holdSeconds != null && textCandidates.length > 0) {
      const longest = textCandidates.reduce((a, b) =>
        wordCount(b) > wordCount(a) ? b : a,
      );
      const need = readTimeSeconds(longest);
      if (holdSeconds < need) {
        issues.push({
          severity: "warning",
          code: "TEXT_HOLD_SHORT",
          message: `Hold ${holdSeconds.toFixed(2)}s may be short for "${longest.slice(0, 40)}${longest.length > 40 ? "…" : ""}" (need ≥ ${need.toFixed(2)}s settled)`,
          suggestion:
            "std.timing.readTime(text) for hold length; max(0.8, words/3) seconds",
          ...(hold ? { phase: hold.name } : {}),
        });
      }
    }
  }

  if (opts.source) {
    issues.push(
      ...critiqueSource(opts.source, {
        width,
        fps,
        duration,
        enterSeconds,
        interactive: mod.kind === "interactive",
      }),
    );
  }

  return {
    issues: applyRuleOverrides(issues, opts.ruleOverrides),
    phases,
    metrics: {
      duration,
      holdSeconds,
      enterSeconds,
      exitSeconds,
      sampleCount: opts.samples?.length ?? 0,
    },
  };
}
