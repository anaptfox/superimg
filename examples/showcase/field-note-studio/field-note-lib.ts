//! Field Note Studio Media Lib — Zero-coupling genre framework registered via
//! `defineMediaLib()` + Sigil Layer-1 data-only packs + custom domain `CraftCritic`.

import type { CraftCritic, CraftFinding } from "@foxworth/superimg/runtime";
import {
  contribute,
  defineMediaLib,
  definePack,
  motionTasteKind,
  themeTokensKind,
} from "@superimg/node/plugins";

/** Layer-1 data-only Sigil pack: editorial tokens + motion taste (zero executable code). */
export const fieldNoteEditorialPack = definePack({
  id: "field-note.editorial",
  name: "Field Note Editorial Tokens",
  version: "1.0.0",
  contributes: [
    contribute(themeTokensKind, "obsidian", {
      colors: {
        bgTop: "#0B0F1A",
        bgBottom: "#141B2D",
        ink: "#F8FAFC",
        muted: "#94A3B8",
        accent: "#38BDF8",
      },
      radii: { card: 20 },
      spacing: { padX: 28, padY: 24 },
    }),
    contribute(motionTasteKind, "editorial", {
      enterMs: 900,
      exitMs: 500,
      defaultEasing: "easeOutCubic",
    }),
  ],
});

/**
 * Domain-specific `CraftCritic` proving a vertical Media Lib can enforce
 * editorial quality invariants inside SuperImg's standard `verify()` loop.
 */
export const fieldNoteCritic: CraftCritic = (ctx) => {
  const findings: CraftFinding[] = [];
  const midFrame = ctx.frames[Math.floor(ctx.frames.length / 2)];
  if (!midFrame) return findings;

  const entities = new Set(midFrame.nodes.map((n) => n.entity).filter(Boolean));
  if (!entities.has("note-headline")) {
    findings.push({
      severity: "error",
      code: "FIELD_NOTE_MISSING_HEADLINE",
      message: "Field Note frame is missing the required `note-headline` entity.",
      suggestion: "Ensure compileFieldNote stamps `entity: \"note-headline\"` on the headline lockup.",
      source: "plugin",
    });
  }
  if (!entities.has("note-metric-card")) {
    findings.push({
      severity: "error",
      code: "FIELD_NOTE_MISSING_METRIC",
      message: "Field Note frame is missing the required `note-metric-card` entity.",
      suggestion: "Ensure compileFieldNote stamps `entity: \"note-metric-card\"` on the metric callout.",
      source: "plugin",
    });
  }

  // Editorial reading budget check (~3 words/sec floor for headline + summary).
  const totalWords = midFrame.nodes
    .filter((n) => typeof n.text === "string" && n.text.trim().length > 0)
    .reduce((acc, n) => acc + n.text!.trim().split(/\s+/u).length, 0);
  const minReadSeconds = totalWords / 4.5;
  if (ctx.durationSeconds < minReadSeconds) {
    findings.push({
      severity: "warning",
      code: "FIELD_NOTE_READING_BUDGET",
      message: `Editorial copy (${totalWords} words) needs at least ${minReadSeconds.toFixed(1)}s, got ${ctx.durationSeconds.toFixed(1)}s.`,
      suggestion: "Increase `durationSeconds` in the `.note.json` spec or tighten summary copy.",
      source: "plugin",
    });
  }

  return findings;
};

/**
 * Complete Media Lib descriptor wired into `superimg.config.ts` with zero
 * genre-specific code inside SuperImg core.
 */
export const fieldNoteLib = defineMediaLib({
  id: "showcase.field-note",
  version: "0.1.0",
  description: "Zero-coupling editorial field-note compiler (.note.json -> SuperImg VideoDefinition)",
  extensions: [".note.json"],
  packs: [fieldNoteEditorialPack],
  critic: fieldNoteCritic,
});
