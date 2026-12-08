//! Boundary interaction definitions for `superimgd`'s progressive 7-op harness
//! (`status`, `inspect`, `snapshot`, `frame`, `check`, `edit`, `export`) +
//! `ownerOnly` `accept` + secondary discovery ops (`plugins`, `packs`, `takes`,
//! `jobs`, `surface`).

import { b, compileInteractions, defineInteraction } from "@foxworth/boundary";

export const SUPERIMG_DAEMON_INTERACTIONS = {
  // ── 7 Core Agent Operations ───────────────────────────────────────────────
  status: defineInteraction({
    id: "media.status",
    input: b.object({ location: b.optional(b.string()) }),
    output: b.json(),
    reads: ["project.status"],
    changes: [],
  }),
  inspect: defineInteraction({
    id: "media.inspect",
    input: b.object({
      entry: b.string(),
      data: b.optional(b.json()),
      samples: b.optional(b.number()),
    }),
    output: b.json(),
    reads: ["media.source", "media.frames"],
    changes: [],
  }),
  snapshot: defineInteraction({
    id: "media.snapshot",
    input: b.object({
      action: b.enum(["create", "list", "diff", "revert"]),
      label: b.optional(b.string()),
      sha: b.optional(b.string()),
      toSha: b.optional(b.string()),
      files: b.optional(b.array(b.string())),
      visualHashes: b.optional(b.json()),
    }),
    output: b.json(),
    reads: ["project.files"],
    changes: ["project.snapshots"],
  }),
  frame: defineInteraction({
    id: "media.frame",
    input: b.object({
      entry: b.string(),
      seconds: b.optional(b.number()),
      times: b.optional(b.array(b.number())),
      format: b.optional(b.enum(["html", "svg", "contact-sheet"])),
      columns: b.optional(b.number()),
      tileSize: b.optional(b.number()),
      width: b.optional(b.number()),
      height: b.optional(b.number()),
      data: b.optional(b.json()),
    }),
    output: b.json(),
    reads: ["media.source", "media.frames"],
    changes: ["daemon.blobs"],
  }),
  check: defineInteraction({
    id: "media.check",
    input: b.object({
      entry: b.string(),
      times: b.optional(b.array(b.number())),
      sampleCount: b.optional(b.number()),
      loop: b.optional(b.boolean()),
      contactSheet: b.optional(b.boolean()),
      data: b.optional(b.json()),
    }),
    output: b.json(),
    reads: ["media.source", "media.frames"],
    changes: ["check.findings"],
  }),
  edit: defineInteraction({
    id: "media.edit",
    input: b.object({
      kind: b.enum(["pin", "propose"]),
      entry: b.optional(b.string()),
      note: b.optional(b.string()),
      pin: b.optional(b.json()),
      proposal: b.optional(b.json()),
    }),
    output: b.json(),
    reads: ["project.files", "media.source"],
    changes: ["project.proposals"],
  }),
  export: defineInteraction({
    id: "media.export",
    input: b.object({
      entry: b.string(),
      format: b.optional(b.enum(["html", "svg", "contact-sheet"])),
      times: b.optional(b.array(b.number())),
      data: b.optional(b.json()),
    }),
    output: b.json(),
    reads: ["media.source", "media.frames"],
    changes: ["daemon.jobs", "daemon.blobs"],
  }),

  // ── Owner-Only Operation (structurally withheld from grants & MCP) ───────
  accept: defineInteraction({
    id: "media.accept",
    input: b.object({
      action: b.enum(["preview", "apply"]),
      proposalId: b.optional(b.string()),
      previewToken: b.optional(b.string()),
      confirm: b.optional(b.boolean()),
    }),
    output: b.json(),
    reads: ["project.proposals"],
    changes: ["project.acceptance"],
  }),

  // ── Secondary Discovery Operations (search / describe on demand) ─────────
  pluginsList: defineInteraction({
    id: "media.plugins.list",
    input: b.null(),
    output: b.json(),
    reads: ["project.plugins"],
    changes: [],
  }),
  packsList: defineInteraction({
    id: "media.packs.list",
    input: b.null(),
    output: b.json(),
    reads: ["project.packs"],
    changes: [],
  }),
  jobsList: defineInteraction({
    id: "media.jobs.list",
    input: b.null(),
    output: b.json(),
    reads: ["daemon.jobs"],
    changes: [],
  }),
  surfaceUpdate: defineInteraction({
    id: "media.surface.update",
    input: b.object({
      expectedRevision: b.optional(b.number()),
      patch: b.json(),
    }),
    output: b.json(),
    reads: ["surface.state"],
    changes: ["surface.state"],
  }),
} as const;

export const COMPILED_SUPERIMG_DAEMON = compileInteractions(SUPERIMG_DAEMON_INTERACTIONS);

/** The 7 compact core operations exposed by default in progressive CLI & MCP discovery. */
export const SUPERIMG_CORE_OPS = Object.freeze([
  "media.status",
  "media.inspect",
  "media.snapshot",
  "media.frame",
  "media.check",
  "media.edit",
  "media.export",
] as const);

/** Operations structurally withheld from agent/MCP discovery and all non-owner grants. */
export const SUPERIMG_OWNER_ONLY_OPS = Object.freeze([
  "media.accept",
] as const);

/** Operations requiring explicit owner confirmation when invoked via an agent grant. */
export const SUPERIMG_CONFIRM_FIRST_OPS = Object.freeze([
  "media.export",
] as const);

export const SUPERIMG_DAEMON_GRANT_PRESETS = Object.freeze([
  {
    id: "reviewer",
    label: "Read-only media reviewer",
    description: "Inspect, check craft, view frames/blobs, and list plugins/packs/jobs.",
    interactions: [
      "media.status",
      "media.inspect",
      "media.frame",
      "media.check",
      "media.plugins.list",
      "media.packs.list",
      "media.jobs.list",
    ],
  },
  {
    id: "author",
    label: "Media author (propose & snapshot)",
    description: "All reviewer capabilities plus shadow-git snapshots, SpatialPin/OriginPatch proposals, and live surface navigation.",
    interactions: [
      "media.status",
      "media.inspect",
      "media.snapshot",
      "media.frame",
      "media.check",
      "media.edit",
      "media.plugins.list",
      "media.packs.list",
      "media.jobs.list",
      "media.surface.update",
    ],
  },
  {
    id: "exporter",
    label: "Media exporter",
    description: "All author capabilities plus confirm-first durable export jobs.",
    interactions: [
      "media.status",
      "media.inspect",
      "media.snapshot",
      "media.frame",
      "media.check",
      "media.edit",
      "media.export",
      "media.plugins.list",
      "media.packs.list",
      "media.jobs.list",
      "media.surface.update",
    ],
  },
] as const);
