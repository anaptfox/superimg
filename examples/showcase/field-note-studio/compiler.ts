//! Field Note Compiler — Pure, zero-coupling domain compiler turning plain
//! `.note.json` editorial specs into native-portable SuperImg `VideoDefinition`s
//! with source-level provenance (`entity`, `sourceRef`, `semantic.origin`).

import {
  Fill,
  Frame,
  Stack,
  Text,
  Vector,
  defineInputs,
  getSafeBox,
  input,
  vector,
  video,
  type InferInputs,
  type VideoDefinition,
} from "@foxworth/superimg";
import { clamp, easeOutCubic, mix } from "@foxworth/superimg/stdlib";

export interface FieldNoteSpec {
  readonly id: string;
  readonly kicker: string;
  readonly title: string;
  readonly summary: string;
  readonly metricLabel: string;
  readonly metricValue: string;
  readonly metricDetail: string;
  readonly theme?: "obsidian" | "parchment";
  readonly durationSeconds?: number;
  readonly badgeOffsetY?: number;
}

export interface EditorialThemeTokens {
  readonly bgTop: string;
  readonly bgBottom: string;
  readonly ink: string;
  readonly muted: string;
  readonly accent: string;
  readonly cardBg: string;
  readonly cardBorder: string;
}

export const EDITORIAL_THEMES: Readonly<Record<"obsidian" | "parchment", EditorialThemeTokens>> = {
  obsidian: {
    bgTop: "#0B0F1A",
    bgBottom: "#141B2D",
    ink: "#F8FAFC",
    muted: "#94A3B8",
    accent: "#38BDF8",
    cardBg: "rgba(15, 23, 42, 0.88)",
    cardBorder: "#334155",
  },
  parchment: {
    bgTop: "#F8F4EC",
    bgBottom: "#EFE7D6",
    ink: "#1E1B18",
    muted: "#57534E",
    accent: "#C2410C",
    cardBg: "rgba(255, 251, 244, 0.92)",
    cardBorder: "#D6CBB8",
  },
};

export const FIELD_NOTE_INPUTS = defineInputs({
  theme: input.enum(["obsidian", "parchment"] as const, "obsidian", {
    label: "Editorial palette",
  }),
  showRule: input.boolean(true, {
    label: "Ink trim rule",
  }),
  spotlight: input.number(0.7, {
    min: 0,
    max: 1,
    step: 0.05,
    label: "Feather spotlight",
  }),
  pulseMetric: input.trigger({
    label: "Pulse metric",
  }),
});

export type FieldNoteInputs = InferInputs<typeof FIELD_NOTE_INPUTS.fields>;

export interface CompileFieldNoteOptions {
  /** Logical path to the `.note.json` source file stamped into `sourceRef` and `semantic.origin`. */
  readonly sourceFile: string;
  /** Optional Sigil pack palette override. */
  readonly themes?: Readonly<Record<"obsidian" | "parchment", EditorialThemeTokens>>;
}

/**
 * Compile a plain `.note.json` editorial spec into a deterministic, multi-aspect
 * SuperImg `VideoDefinition` whose every entity points back to the `.note.json`
 * source via `sourceRef` and `semantic.origin`.
 */
export function compileFieldNote(
  spec: FieldNoteSpec,
  options: CompileFieldNoteOptions,
): VideoDefinition<FieldNoteInputs> {
  const durationSeconds = spec.durationSeconds ?? 6;
  const themes = options.themes ?? EDITORIAL_THEMES;
  const sourceFile = options.sourceFile;
  const badgeOffsetY = spec.badgeOffsetY ?? 0;

  return video<FieldNoteInputs>({
    inputs: FIELD_NOTE_INPUTS,
    size: { width: 1280, height: 720 },
    fps: 30,
    duration: `${durationSeconds}s`,
    editions: {
      square: { size: { width: 1080, height: 1080 } },
      portrait: { size: { width: 1080, height: 1920 } },
    },
    render(ctx) {
      const { width, height, timeline, reducedMotion } = ctx;
      const defaults = FIELD_NOTE_INPUTS.defaults();
      const data: FieldNoteInputs = {
        ...defaults,
        ...(ctx.data ?? {}),
        theme: ctx.data?.theme ?? spec.theme ?? defaults.theme,
      };
      const palette = themes[data.theme] ?? themes.obsidian;
      const safe = getSafeBox(width, height, "broadcast");
      const isPortrait = height > width * 1.15;
      const d = ctx.director({
        enter: "0.9s",
        hold: `${Math.max(1.5, timeline.durationSeconds - 1.5)}s`,
        outro: "0.6s",
      });

      const enterP = easeOutCubic(d.in("enter"));
      const ruleTrimEnd = reducedMotion ? 1 : clamp(d.in("enter") * 1.15, 0, 1);
      const pulseCount = typeof data.pulseMetric === "number" ? data.pulseMetric : 0;
      const pulseLift =
        pulseCount > 0 && !reducedMotion
          ? Math.sin(timeline.seconds * 6 + pulseCount) * 4
          : 0;
      const spotlight = clamp(data.spotlight, 0, 1);

      const contentW = isPortrait ? safe.width : Math.round(safe.width * 0.58);
      const cardW = isPortrait ? safe.width : Math.round(safe.width * 0.34);
      const cardH = isPortrait ? 210 : 220;

      const headlineX = safe.x;
      const headlineY = Math.round(isPortrait ? safe.y + 56 : safe.y + (safe.height - 320) * 0.42);

      const cardX = isPortrait ? safe.x : Math.round(safe.x + safe.width - cardW);
      const cardY = Math.round(
        (isPortrait ? headlineY + 370 : safe.y + (safe.height - cardH) * 0.48) +
          badgeOffsetY +
          pulseLift,
      );

      const ruleY = headlineY + (isPortrait ? 186 : 168);
      const ruleW = Math.min(contentW, isPortrait ? 520 : 480);

      return Frame(
        {
          id: "field-note-stage",
          width,
          height,
          fill: palette.bgTop,
        },
        Fill({
          gradient: {
            kind: "linear",
            angle: 160,
            stops: [`${palette.bgTop} 0%`, `${palette.bgBottom} 100%`],
          },
        }),
        // Feathered editorial ambient spotlight + trim-animated ink divider rule
        Vector(
          {
            id: "field-note-ornament",
            x: 0,
            y: 0,
            width,
            height,
            viewBox: { x: 0, y: 0, width, height },
          },
          vector.circle({
            cx: Math.round(cardX + cardW * 0.5),
            cy: Math.round(cardY + cardH * 0.45),
            r: Math.round(Math.min(width, height) * 0.24),
            fill: palette.accent,
            opacity: 0.1 + spotlight * 0.16,
            feather: 32,
          }),
          ...(data.showRule
            ? [
                vector.path({
                  id: "editorial-rule",
                  entity: "editorial-rule",
                  sourceRef: `${sourceFile}:4`,
                  semantic: { origin: { file: sourceFile, line: 4, blockId: "title" } },
                  d: `M ${headlineX} ${ruleY} L ${headlineX + ruleW} ${ruleY}`,
                  fill: "none",
                  stroke: palette.accent,
                  strokeWidth: 4,
                  strokeLinecap: "round",
                  trimStart: 0,
                  trimEnd: ruleTrimEnd,
                }),
              ]
            : []),
        ),
        // Editorial headline block (origin points directly to `.note.json`)
        Frame(
          {
            id: "note-headline",
            entity: "note-headline",
            sourceRef: `${sourceFile}:4`,
            semantic: { origin: { file: sourceFile, line: 4, blockId: "title" } },
            x: headlineX,
            y: headlineY,
            width: contentW,
            height: 156,
            opacity: enterP,
          },
          Stack(
            { width: "fill", height: "fill", direction: "column", gap: 14 },
            Text(
              {
                size: 13,
                weight: 700,
                color: palette.accent,
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                letterSpacing: 2.0,
              },
              spec.kicker,
            ),
            Text(
              {
                size: isPortrait ? 52 : 54,
                weight: 800,
                color: palette.ink,
                fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
                lineHeight: 1.08,
                maxWidth: contentW,
              },
              spec.title,
            ),
          ),
        ),
        // Summary copy block (independent entity for causal diff isolation!)
        Frame(
          {
            id: "note-summary",
            entity: "note-summary",
            sourceRef: `${sourceFile}:5`,
            semantic: { origin: { file: sourceFile, line: 5, blockId: "summary" } },
            x: headlineX,
            y: ruleY + 28,
            width: contentW,
            height: 130,
            opacity: enterP,
          },
          Text(
            {
              size: isPortrait ? 24 : 21,
              weight: 500,
              color: palette.muted,
              fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
              lineHeight: 1.45,
              maxWidth: contentW,
            },
            spec.summary,
          ),
        ),
        // Metric spotlight card (target of SpatialPin revision in verify.ts)
        Frame(
          {
            id: "note-metric-card",
            entity: "note-metric-card",
            sourceRef: `${sourceFile}:7`,
            semantic: { origin: { file: sourceFile, line: 7, blockId: "badgeOffsetY" } },
            x: cardX,
            y: cardY,
            width: cardW,
            height: cardH,
            fill: palette.cardBg,
            style: { border: `1.5px solid ${mix(palette.cardBorder, palette.accent, 0.45)}` },
            radius: 20,
            opacity: enterP,
          },
          Stack(
            {
              width: "fill",
              height: "fill",
              direction: "column",
              justify: "center",
              gap: 10,
              pad: { x: 28, y: 24 },
            },
            Text(
              {
                size: 12,
                weight: 700,
                color: palette.accent,
                fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
                letterSpacing: 1.6,
              },
              spec.metricLabel,
            ),
            Text(
              {
                size: isPortrait ? 46 : 44,
                weight: 800,
                color: palette.ink,
                fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
                tabularNums: true,
                maxWidth: cardW - 56,
              },
              spec.metricValue,
            ),
            Text(
              {
                size: 15,
                weight: 500,
                color: palette.muted,
                fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
                maxWidth: cardW - 56,
              },
              spec.metricDetail,
            ),
          ),
        ),
      );
    },
  });
}
