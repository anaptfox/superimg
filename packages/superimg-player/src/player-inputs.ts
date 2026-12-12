import type { PlayerInput } from "./player-types.js";
import { normalizeInputSchema, resolveInputValues, validateInputValues, type MediaInputsSpec } from "@superimg/types";

/** Invalid declared controls fail before presentation. Additional host fields
 * stay available to media that combine controls with application data. */
export function assertPlayerInputs(
  schema: MediaInputsSpec | null | undefined,
  data: Readonly<Record<string, unknown>> | undefined,
): void {
  if (!schema || !data) return;
  const result = validateInputValues(schema, data);
  if (!result.ok) {
    throw Object.assign(new TypeError(result.issues.map(issue => issue.message).join(" ")), {
      code: "PLAYER_INVALID_INPUTS",
      issues: result.issues,
    });
  }
}

// Construct this with the deferred session. The idle player shell must not
// import the session chunk just to validate a future control patch.
export function preparePlayerInputs(
  input: PlayerInput,
  data: Readonly<Record<string, unknown>> | undefined,
) {
  const schema = input.inputs ? normalizeInputSchema(input.inputs) : null;
  const initial = { ...input.sample, ...data };
  return {
    schema,
    initial: schema ? { ...resolveInputValues(schema, initial) } : initial,
    patch(current: Record<string, unknown>, update: Readonly<Record<string, unknown>>) {
      assertPlayerInputs(schema, update);
      const merged = { ...current, ...update };
      return schema ? { ...resolveInputValues(schema, merged) } : merged;
    },
  };
}
