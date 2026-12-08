//! Field Note Studio — Default compiled release-note film (`*.media.ts`).
//!
//! Run with:
//!   just cli check examples/showcase/field-note-studio/field-note.media.ts --craft --target native
//!   just cli inspect examples/showcase/field-note-studio/field-note.media.ts --review
//!   pnpm exec tsx examples/showcase/field-note-studio/verify.ts

import launchSpec from "./specs/v02-launch.note.json" with { type: "json" };
import { compileFieldNote, FIELD_NOTE_INPUTS, type FieldNoteSpec } from "./compiler.js";

export { compileFieldNote, FIELD_NOTE_INPUTS };
export const v02LaunchSpec = launchSpec as FieldNoteSpec;

export default compileFieldNote(v02LaunchSpec, {
  sourceFile: "examples/showcase/field-note-studio/specs/v02-launch.note.json",
});
