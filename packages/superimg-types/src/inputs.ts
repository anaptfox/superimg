//! Typed ViewModel `inputs` contract for SuperImg media definitions, live
//! players (Web, Swift, Kotlin), Desktop/Float inspector UIs, and multi-language
//! binding codegen (`ts` / `swift` / `kotlin`).

export interface NumberInputField {
  readonly kind: "number";
  readonly default: number;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly label?: string;
  readonly group?: string;
}

export interface BooleanInputField {
  readonly kind: "boolean";
  readonly default: boolean;
  readonly label?: string;
  readonly group?: string;
}

export interface StringInputField {
  readonly kind: "string";
  readonly default: string;
  readonly label?: string;
  readonly group?: string;
}

export interface EnumInputField<TValues extends readonly string[] = readonly string[]> {
  readonly kind: "enum";
  readonly values: TValues;
  readonly default: TValues[number];
  readonly label?: string;
  readonly group?: string;
}

export interface ColorInputField {
  readonly kind: "color";
  readonly default: string;
  readonly label?: string;
  readonly group?: string;
}

export interface TriggerInputField {
  readonly kind: "trigger";
  readonly label?: string;
  readonly group?: string;
}

export type InputFieldDescriptor =
  | NumberInputField
  | BooleanInputField
  | StringInputField
  | EnumInputField<readonly string[]>
  | ColorInputField
  | TriggerInputField;

export type MediaInputSchema = Readonly<Record<string, InputFieldDescriptor>>;

export type InferInputField<F extends InputFieldDescriptor> =
  F extends NumberInputField ? number
  : F extends BooleanInputField ? boolean
  : F extends StringInputField ? string
  : F extends ColorInputField ? string
  : F extends EnumInputField<infer V> ? V[number]
  : F extends TriggerInputField ? number
  : unknown;

type FieldValues<S extends MediaInputSchema> = {
  readonly [K in keyof S]: InferInputField<S[K]>;
};

/** Control values from a raw schema or a defineInputs(...) result. */
export type InferInputs<S extends MediaInputsSpec> =
  S extends MediaInputsDefinition<infer Fields> ? FieldValues<Fields>
  : S extends MediaInputSchema ? FieldValues<S> : never;

export interface InputValidationIssue {
  readonly key: string;
  readonly code: "UNKNOWN_INPUT" | "TYPE_MISMATCH" | "OUT_OF_RANGE" | "INVALID_ENUM" | "NON_FINITE";
  readonly message: string;
}

export interface InputValidationResult {
  readonly ok: boolean;
  readonly issues: readonly InputValidationIssue[];
}

export const MEDIA_INPUTS_KIND = "@foxworth/superimg/inputs" as const;

export interface MediaInputsDefinition<S extends MediaInputSchema = MediaInputSchema> {
  readonly kind: typeof MEDIA_INPUTS_KIND;
  readonly fields: S;
  defaults(): InferInputs<S>;
  resolve(patch?: Readonly<Record<string, unknown>>): InferInputs<S>;
  validate(values: Readonly<Record<string, unknown>>): InputValidationResult;
}

export type MediaInputsSpec<S extends MediaInputSchema = MediaInputSchema> =
  | S
  | MediaInputsDefinition<S>;

function assertValidField(key: string, field: InputFieldDescriptor): void {
  if (!key || !/^[A-Za-z_][A-Za-z0-9_]*$/u.test(key)) {
    throw new TypeError(`Input key "${key}" must be a valid identifier (letters, digits, underscores).`);
  }
  switch (field.kind) {
    case "number":
      if (typeof field.default !== "number" || !Number.isFinite(field.default)) {
        throw new TypeError(`Number input "${key}" default must be a finite number.`);
      }
      if (field.min !== undefined && (!Number.isFinite(field.min) || field.default < field.min)) {
        throw new RangeError(`Number input "${key}" default ${field.default} is below min ${field.min}.`);
      }
      if (field.max !== undefined && (!Number.isFinite(field.max) || field.default > field.max)) {
        throw new RangeError(`Number input "${key}" default ${field.default} exceeds max ${field.max}.`);
      }
      if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
        throw new RangeError(`Number input "${key}" min (${field.min}) exceeds max (${field.max}).`);
      }
      if (field.step !== undefined && (!Number.isFinite(field.step) || field.step <= 0)) {
        throw new RangeError(`Number input "${key}" step must be a positive finite number.`);
      }
      break;
    case "boolean":
      if (typeof field.default !== "boolean") {
        throw new TypeError(`Boolean input "${key}" default must be a boolean.`);
      }
      break;
    case "string":
    case "color": {
      const kind = field.kind;
      if (typeof field.default !== "string") {
        throw new TypeError(`${kind} input "${key}" default must be a string.`);
      }
      break;
    }
    case "enum":
      if (!Array.isArray(field.values) || field.values.length === 0) {
        throw new TypeError(`Enum input "${key}" must declare at least one allowed value.`);
      }
      if (field.values.some(value => typeof value !== "string") || new Set(field.values).size !== field.values.length) {
        throw new TypeError(`Enum input "${key}" must declare distinct string values.`);
      }
      if (!field.values.includes(field.default)) {
        throw new RangeError(`Enum input "${key}" default "${field.default}" is not in [${field.values.join(", ")}].`);
      }
      break;
    case "trigger":
      break;
    default:
      throw new TypeError(`Input "${key}" has an unknown field kind.`);
  }
}

export function isMediaInputsDefinition(value: unknown): value is MediaInputsDefinition {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { kind?: unknown }).kind === MEDIA_INPUTS_KIND &&
    typeof (value as { fields?: unknown }).fields === "object" &&
    (value as { fields?: unknown }).fields !== null
  );
}

/** Extract and validate a plain `MediaInputSchema` from either a raw record or `defineInputs(...)`. */
export function normalizeInputSchema<S extends MediaInputSchema>(spec: MediaInputsSpec<S>): S {
  const fields = (isMediaInputsDefinition(spec) ? spec.fields : spec) as S;
  const copy: Record<string, InputFieldDescriptor> = {};
  for (const [key, field] of Object.entries(fields)) {
    assertValidField(key, field);
    copy[key] =
      field.kind === "enum"
        ? Object.freeze({ ...field, values: Object.freeze([...field.values]) })
        : Object.freeze({ ...field });
  }
  return Object.freeze(copy) as S;
}

/** Build the default values object for a `MediaInputSchema` (triggers default to fire count `0`). */
export function resolveInputDefaults<S extends MediaInputSchema>(spec: MediaInputsSpec<S>): InferInputs<S> {
  const schema = normalizeInputSchema(spec);
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema)) {
    out[key] = field.kind === "trigger" ? 0 : field.default;
  }
  return out as InferInputs<S>;
}

/** Validate a partial or full input patch against a `MediaInputSchema`. */
export function validateInputValues<S extends MediaInputSchema>(
  spec: MediaInputsSpec<S>,
  values: Readonly<Record<string, unknown>>,
): InputValidationResult {
  const schema = normalizeInputSchema(spec);
  const issues: InputValidationIssue[] = [];
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    const field = schema[key];
    if (!field) continue; // Allow extra host data fields alongside typed inputs.
    switch (field.kind) {
      case "number":
        if (typeof value !== "number") {
          issues.push({ key, code: "TYPE_MISMATCH", message: `Expected number for "${key}".` });
        } else if (!Number.isFinite(value)) {
          issues.push({ key, code: "NON_FINITE", message: `Input "${key}" must be finite.` });
        } else if (
          (field.min !== undefined && value < field.min) ||
          (field.max !== undefined && value > field.max)
        ) {
          issues.push({
            key,
            code: "OUT_OF_RANGE",
            message: `Input "${key}" value ${value} is outside [${field.min ?? "-inf"}, ${field.max ?? "+inf"}].`,
          });
        }
        break;
      case "boolean":
        if (typeof value !== "boolean") {
          issues.push({ key, code: "TYPE_MISMATCH", message: `Expected boolean for "${key}".` });
        }
        break;
      case "string":
      case "color":
        if (typeof value !== "string") {
          issues.push({ key, code: "TYPE_MISMATCH", message: `Expected string for "${key}".` });
        }
        break;
      case "enum":
        if (typeof value !== "string" || !field.values.includes(value)) {
          issues.push({
            key,
            code: "INVALID_ENUM",
            message: `Input "${key}" must be one of: ${field.values.join(", ")}.`,
          });
        }
        break;
      case "trigger":
        if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
          issues.push({
            key,
            code: "TYPE_MISMATCH",
            message: `Trigger "${key}" fire count must be a non-negative integer.`,
          });
        }
        break;
    }
  }
  return { ok: issues.length === 0, issues };
}

/** Merge `patch` onto input defaults, clamping numeric fields to declared `[min, max]`. */
export function resolveInputValues<S extends MediaInputSchema>(
  spec: MediaInputsSpec<S>,
  patch?: Readonly<Record<string, unknown>>,
): InferInputs<S> {
  const schema = normalizeInputSchema(spec);
  const out = resolveInputDefaults(schema) as Record<string, unknown>;
  if (!patch) return out as InferInputs<S>;

  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const field = schema[key];
    if (!field) {
      out[key] = value;
      continue;
    }
    switch (field.kind) {
      case "number":
        if (typeof value === "number" && Number.isFinite(value)) {
          let clamped = value;
          if (field.min !== undefined) clamped = Math.max(field.min, clamped);
          if (field.max !== undefined) clamped = Math.min(field.max, clamped);
          out[key] = clamped;
        }
        break;
      case "boolean":
        if (typeof value === "boolean") out[key] = value;
        break;
      case "string":
      case "color":
        if (typeof value === "string") out[key] = value;
        break;
      case "enum":
        if (typeof value === "string" && field.values.includes(value)) out[key] = value;
        break;
      case "trigger":
        if (typeof value === "number" && Number.isInteger(value) && value >= 0) out[key] = value;
        break;
    }
  }
  return out as InferInputs<S>;
}

/** Concise builders for typed ViewModel inputs (`defineInputs({ zoom: input.number(1, { min: 0.5, max: 2 }) })`). */
export const input = Object.freeze({
  number(
    defaultValue: number,
    opts?: Omit<NumberInputField, "kind" | "default">,
  ): NumberInputField {
    return Object.freeze({ kind: "number", default: defaultValue, ...(opts ?? {}) });
  },
  boolean(
    defaultValue: boolean,
    opts?: Omit<BooleanInputField, "kind" | "default">,
  ): BooleanInputField {
    return Object.freeze({ kind: "boolean", default: defaultValue, ...(opts ?? {}) });
  },
  string(
    defaultValue: string,
    opts?: Omit<StringInputField, "kind" | "default">,
  ): StringInputField {
    return Object.freeze({ kind: "string", default: defaultValue, ...(opts ?? {}) });
  },
  enum<const TValues extends readonly [string, ...string[]]>(
    values: TValues,
    defaultValue: TValues[number] = values[0],
    opts?: Omit<EnumInputField<TValues>, "kind" | "values" | "default">,
  ): EnumInputField<TValues> {
    return Object.freeze({
      kind: "enum",
      values: Object.freeze([...values]) as unknown as TValues,
      default: defaultValue,
      ...(opts ?? {}),
    });
  },
  color(
    defaultValue: string,
    opts?: Omit<ColorInputField, "kind" | "default">,
  ): ColorInputField {
    return Object.freeze({ kind: "color", default: defaultValue, ...(opts ?? {}) });
  },
  trigger(opts?: Omit<TriggerInputField, "kind">): TriggerInputField {
    return Object.freeze({ kind: "trigger", ...(opts ?? {}) });
  },
});

/** Declare a validated, frozen ViewModel inputs contract for any SuperImg media definition. */
export function defineInputs<const S extends MediaInputSchema>(
  fields: S,
): MediaInputsDefinition<S> {
  const normalized = normalizeInputSchema(fields);
  return Object.freeze({
    kind: MEDIA_INPUTS_KIND,
    fields: normalized,
    defaults: () => resolveInputDefaults(normalized),
    resolve: (patch?: Readonly<Record<string, unknown>>) => resolveInputValues(normalized, patch),
    validate: (values: Readonly<Record<string, unknown>>) => validateInputValues(normalized, values),
  });
}
