//! Two-seam Boundary + Sigil host contract for sealed SuperImg plugins.
//! SuperImg stays strictly domain-agnostic: plugins declare custom source
//! transforms, pure craft critics, metadata describers, and memoized inspector
//! views without SuperImg knowing anything about the plugin's domain.

import { b, defineInteraction } from "@foxworth/boundary";
import { compileHostContract, defineHostContract, openObject } from "@foxworth/sigil/host";

export const SUPERIMG_PLUGIN_FOOTPRINTS = Object.freeze({
  PROJECT_FILES: "project.files",
  MEDIA_SOURCE: "media.source",
  MEDIA_FRAMES: "media.frames",
  CHECK_FINDINGS: "check.findings",
  PROJECT_EDITS: "project.edits",
  PLUGIN_STATE: "plugin.state",
} as const);

const originSchema = b.object({
  file: b.string(),
  line: b.optional(b.number()),
  column: b.optional(b.number()),
  path: b.optional(b.string()),
  blockId: b.optional(b.string()),
});

const findingSchema = b.object({
  severity: b.enum(["info", "warning", "error"]),
  code: b.string(),
  message: b.string(),
  suggestion: b.optional(b.string()),
  atSeconds: b.optional(b.number()),
  partId: b.optional(b.string()),
  entity: b.optional(b.string()),
  sourceRef: b.optional(b.string()),
  origin: b.optional(originSchema),
});

const askSchema = b.object({
  ask: b.string(),
  mode: b.optional(b.enum(["direct", "request"])),
  input: b.json(),
});

export const SUPERIMG_PLUGIN_CONTRACT_DEF = defineHostContract({
  exports: {
    transform: defineInteraction({
      id: "superimg.plugin.transform",
      input: openObject({
        filePath: b.string(),
        sourceText: b.string(),
        ext: b.string(),
        projectRoot: b.string(),
        data: b.optional(b.json()),
      }),
      output: b.object({
        code: b.string(),
        loader: b.optional(b.enum(["ts", "js"])),
        dependencies: b.optional(b.array(b.string())),
        findings: b.optional(b.array(findingSchema)),
        asks: b.optional(b.array(askSchema)),
      }),
      reads: [SUPERIMG_PLUGIN_FOOTPRINTS.MEDIA_SOURCE],
      changes: [],
    }),
    check: defineInteraction({
      id: "superimg.plugin.check",
      input: openObject({
        sourcePath: b.string(),
        outline: b.array(b.json()),
        frames: b.optional(b.array(b.json())),
        data: b.optional(b.json()),
      }),
      output: b.object({
        findings: b.array(findingSchema),
        asks: b.optional(b.array(askSchema)),
      }),
      reads: [SUPERIMG_PLUGIN_FOOTPRINTS.MEDIA_SOURCE, SUPERIMG_PLUGIN_FOOTPRINTS.MEDIA_FRAMES],
      changes: [],
    }),
    describe: defineInteraction({
      id: "superimg.plugin.describe",
      input: openObject({
        sourcePath: b.string(),
        sourceText: b.optional(b.string()),
        data: b.optional(b.json()),
      }),
      output: b.object({
        title: b.optional(b.string()),
        parts: b.optional(b.array(b.json())),
        metadata: b.optional(b.json()),
      }),
      reads: [SUPERIMG_PLUGIN_FOOTPRINTS.MEDIA_SOURCE],
      changes: [],
    }),
    inspectorView: defineInteraction({
      id: "superimg.plugin.inspectorView",
      input: openObject({
        scopeKey: b.string(),
        frame: b.number(),
        seconds: b.number(),
        /** The scope's committed plugin state (`null` until a `step` commits one). */
        state: b.optional(b.json()),
        data: b.optional(b.json()),
      }),
      output: b.object({
        blocks: b.array(b.json()),
      }),
      reads: [SUPERIMG_PLUGIN_FOOTPRINTS.MEDIA_FRAMES],
      changes: [],
    }),
    /** Stateful turn: the host commits `state` for `scopeKey` under the scope lock, together with the asks it emitted. */
    step: defineInteraction({
      id: "superimg.plugin.step",
      input: openObject({
        scopeKey: b.string(),
        state: b.json(),
        event: b.json(),
        data: b.optional(b.json()),
      }),
      output: b.object({
        state: b.json(),
        findings: b.optional(b.array(findingSchema)),
        asks: b.optional(b.array(askSchema)),
      }),
      reads: [SUPERIMG_PLUGIN_FOOTPRINTS.PLUGIN_STATE],
      changes: [SUPERIMG_PLUGIN_FOOTPRINTS.PLUGIN_STATE],
    }),
  },
  asks: {
    readProjectFile: defineInteraction({
      id: "superimg.host.readProjectFile",
      input: b.object({
        path: b.string(),
      }),
      output: b.object({
        path: b.string(),
        text: b.string(),
        sha256: b.string(),
      }),
      reads: [SUPERIMG_PLUGIN_FOOTPRINTS.PROJECT_FILES],
      changes: [],
    }),
    recordFinding: defineInteraction({
      id: "superimg.host.recordFinding",
      input: findingSchema,
      output: b.object({ recorded: b.boolean() }),
      reads: [],
      changes: [SUPERIMG_PLUGIN_FOOTPRINTS.CHECK_FINDINGS],
    }),
    proposeEdit: defineInteraction({
      id: "superimg.host.proposeEdit",
      input: b.object({
        path: b.string(),
        summary: b.string(),
        patch: b.string(),
        pinId: b.optional(b.string()),
        entity: b.optional(b.string()),
        origin: b.optional(originSchema),
      }),
      output: b.null(),
      reads: [SUPERIMG_PLUGIN_FOOTPRINTS.PROJECT_FILES],
      changes: [SUPERIMG_PLUGIN_FOOTPRINTS.PROJECT_EDITS],
    }),
  },
  receiptTable: {
    [SUPERIMG_PLUGIN_FOOTPRINTS.PROJECT_FILES]: "read project files inside the workspace root",
    [SUPERIMG_PLUGIN_FOOTPRINTS.MEDIA_SOURCE]: "inspect source text and outline metadata",
    [SUPERIMG_PLUGIN_FOOTPRINTS.MEDIA_FRAMES]: "inspect sampled frame semantics",
    [SUPERIMG_PLUGIN_FOOTPRINTS.CHECK_FINDINGS]: "record craft and validation findings",
    [SUPERIMG_PLUGIN_FOOTPRINTS.PROJECT_EDITS]: "propose edits to project files (requires owner approval)",
    [SUPERIMG_PLUGIN_FOOTPRINTS.PLUGIN_STATE]: "keep its own state between steps, per scope",
  },
});

export const SUPERIMG_PLUGIN_CONTRACT = compileHostContract(SUPERIMG_PLUGIN_CONTRACT_DEF);

export type SuperImgPluginContract = typeof SUPERIMG_PLUGIN_CONTRACT;
export type SuperImgPluginExportAlias = keyof typeof SUPERIMG_PLUGIN_CONTRACT_DEF.exports;
export type SuperImgPluginAskAlias = keyof typeof SUPERIMG_PLUGIN_CONTRACT_DEF.asks;
