//! Pure compile-time ViewModel binding generator (`ts`, `swift`, `kotlin`)
//! from any SuperImg `MediaInputSchema`, `MediaInputsDefinition`, or `MediaDefinition`.

import {
  normalizeInputSchema,
  type MediaInputSchema,
  type MediaInputsSpec,
} from "@superimg/types";

export type InputBindingLanguage = "ts" | "swift" | "kotlin";

export interface GenerateInputBindingsOptions {
  readonly lang: InputBindingLanguage;
  /** PascalCase base type name (default `"Media"` -> `MediaInputs`). */
  readonly name?: string;
  /** Kotlin package name when `lang === "kotlin"` (default `"dev.superimg.generated"`). */
  readonly packageName?: string;
}

function toPascalCase(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9]+/gu, " ").trim();
  if (!cleaned) return "Media";
  const pascal = cleaned
    .split(/\s+/u)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
  return /^[0-9]/u.test(pascal) ? `M${pascal}` : pascal;
}

function toScreamingSnake(raw: string): string {
  return raw
    .replace(/([a-z0-9])([A-Z])/gu, "$1_$2")
    .replace(/[^A-Za-z0-9]+/gu, "_")
    .replace(/^_+|_+$/gu, "")
    .toUpperCase();
}

function sanitizeSwiftCase(value: string): string {
  const parts = value.replace(/[^A-Za-z0-9]+/gu, " ").trim().split(/\s+/u).filter(Boolean);
  if (parts.length === 0) return "unknown";
  const camel = parts
    .map((part, i) => (i === 0 ? part.toLowerCase() : part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()))
    .join("");
  return /^[0-9]/u.test(camel) ? `v${camel}` : camel;
}

// Allocate identifiers once per declaration scope. Raw values remain the wire
// contract, including when punctuation or capitalization normalizes away.
function namesFor(values: readonly string[], normalize: (raw: string, index: number) => string, reserved: string[] = []) {
  const used = new Set(reserved);
  const result = new Map<string, string>();
  values.forEach((raw, index) => {
    if (result.has(raw)) throw new TypeError(`Duplicate input binding value ${JSON.stringify(raw)}.`);
    const base = normalize(raw, index);
    let name = base;
    for (let suffix = 2; used.has(name); suffix++) name = `${base}_${suffix}`;
    used.add(name);
    result.set(raw, name);
  });
  return result;
}

function enumNames(schema: MediaInputSchema, prefix: string, reserved: string[] = []) {
  return namesFor(Object.keys(schema).filter(key => schema[key]!.kind === "enum"),
    key => prefix + toPascalCase(key), [prefix + "Inputs", prefix + "Trigger", ...reserved]);
}

const swiftReserved = new Set(("associatedtype class deinit enum extension fileprivate func import init inout internal let open operator private precedencegroup protocol public rethrows static struct subscript typealias var break case catch continue default defer do else fallthrough for guard if in repeat return switch throw where while as Any false is nil self Self super throws true try _").split(" "));
const kotlinReserved = new Set(("as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while").split(" "));

function property(key: string, lang: "Swift" | "Kotlin"): string {
  if (/^_+$/u.test(key) || (lang === "Swift" && ["self", "Self", "init"].includes(key))) {
    throw new TypeError(`Input "${key}" cannot be represented as a ${lang} field. Rename the input.`);
  }
  return (lang === "Swift" ? swiftReserved : kotlinReserved).has(key) ? `\`${key}\`` : key;
}

// JSON permits escapes not accepted by Swift. Kotlin also interpolates '$'.
function swiftLiteral(raw: string): string {
  return '"' + raw.replace(/[\u0000-\u001f"\\]/gu, c =>
    c === '"' || c === "\\" ? "\\" + c : "\\u{" + c.codePointAt(0)!.toString(16) + "}") + '"';
}

function kotlinLiteral(raw: string): string {
  return '"' + raw.replace(/[\u0000-\u001f"\\$]/gu, c =>
    c === '"' || c === "\\" || c === "$" ? "\\" + c : "\\u" + c.codePointAt(0)!.toString(16).padStart(4, "0")) + '"';
}

function isFieldDescriptor(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    typeof (value as { kind?: unknown }).kind === "string" &&
    ["number", "boolean", "string", "enum", "color", "trigger"].includes(
      (value as { kind: string }).kind,
    )
  );
}

function extractSchema(
  source: MediaInputsSpec | { readonly inputs?: MediaInputsSpec; readonly kind?: unknown; readonly render?: unknown },
): MediaInputSchema {
  if (
    typeof source === "object" &&
    source !== null &&
    "inputs" in source &&
    source.inputs !== undefined &&
    !isFieldDescriptor(source.inputs)
  ) {
    return normalizeInputSchema(source.inputs as MediaInputsSpec);
  }
  if (
    typeof source === "object" &&
    source !== null &&
    (source.kind === "media" || ("render" in source && typeof source.render === "function"))
  ) {
    return {};
  }
  return normalizeInputSchema(source as MediaInputsSpec);
}

function generateTypeScript(schema: MediaInputSchema, baseName: string): string {
  const types = enumNames(schema, baseName);
  const typeName = `${baseName}Inputs`;
  const constPrefix = toScreamingSnake(baseName);
  const lines: string[] = [
    "// Generated by SuperImg — do not edit manually.",
    "",
  ];

  const entries = Object.entries(schema);
  const triggers = entries.filter(([, f]) => f.kind === "trigger").map(([k]) => k);

  for (const [key, field] of entries) {
    if (field.kind === "enum") {
      const enumType = types.get(key)!;
      lines.push(`export type ${enumType} = ${field.values.map((v) => JSON.stringify(v)).join(" | ")};`);
    }
  }
  if (entries.some(([, f]) => f.kind === "enum")) lines.push("");

  lines.push(`export interface ${typeName} {`);
  for (const [key, field] of entries) {
    const tsType =
      field.kind === "number" || field.kind === "trigger" ? "number"
      : field.kind === "boolean" ? "boolean"
      : field.kind === "enum" ? types.get(key)!
      : "string";
    lines.push(`  readonly ${key}: ${tsType};`);
  }
  lines.push("}");
  lines.push("");

  if (triggers.length > 0) {
    lines.push(`export type ${baseName}Trigger = ${triggers.map((t) => JSON.stringify(t)).join(" | ")};`);
    lines.push("");
  }

  lines.push(`export const ${constPrefix}_INPUT_DEFAULTS: ${typeName} = Object.freeze({`);
  for (const [key, field] of entries) {
    const def = field.kind === "trigger" ? 0 : field.default;
    lines.push(`  ${key}: ${JSON.stringify(def)},`);
  }
  lines.push("});");
  return `${lines.join("\n")}\n`;
}

function generateSwift(schema: MediaInputSchema, baseName: string): string {
  const types = enumNames(schema, "", ["String", "Double", "Int", "Bool", "CodingKeys", "Type", "Self", "Any"]);
  const cases = new Map<string, Map<string, string>>();
  const structName = `${baseName}Inputs`;
  const entries = Object.entries(schema);
  const triggers = entries.filter(([, f]) => f.kind === "trigger").map(([k]) => k);
  const lines: string[] = [
    "// Generated by SuperImg — do not edit manually.",
    "import Foundation",
    "",
    `public struct ${structName}: Codable, Equatable, Sendable {`,
  ];

  for (const [key, field] of entries) {
    if (field.kind === "enum") {
      const enumName = types.get(key)!;
      lines.push(`    public enum ${enumName}: String, Codable, Equatable, CaseIterable, Sendable {`);
      const identifiers = namesFor(field.values, sanitizeSwiftCase, [...swiftReserved, "rawValue", "allCases"]);
      cases.set(key, identifiers);
      for (const [value, caseName] of identifiers) {
        lines.push(`        case ${caseName} = ${swiftLiteral(value)}`);
      }
      lines.push("    }");
      lines.push("");
    }
  }

  if (triggers.length > 0) {
    lines.push("    public enum Trigger: String, CaseIterable, Sendable {");
    for (const [key, name] of namesFor(triggers, sanitizeSwiftCase, [...swiftReserved, "rawValue", "allCases"])) {
      lines.push(`        case ${name} = ${swiftLiteral(key)}`);
    }
    lines.push("    }");
    lines.push("");
  }

  for (const [key, field] of entries) {
    const swiftType =
      field.kind === "number" ? "Double"
      : field.kind === "trigger" ? "Int"
      : field.kind === "boolean" ? "Bool"
      : field.kind === "enum" ? types.get(key)!
      : "String";
    lines.push(`    public var ${property(key, "Swift")}: ${swiftType}`);
  }

  lines.push("");
  const initParams = entries.map(([key, field]) => {
    const swiftType =
      field.kind === "number" ? "Double"
      : field.kind === "trigger" ? "Int"
      : field.kind === "boolean" ? "Bool"
      : field.kind === "enum" ? types.get(key)!
      : "String";
    const def =
      field.kind === "number" ? String(field.default)
      : field.kind === "trigger" ? "0"
      : field.kind === "boolean" ? String(field.default)
      : field.kind === "enum" ? `.${cases.get(key)!.get(field.default)}`
      : swiftLiteral(field.default);
    return `${property(key, "Swift")}: ${swiftType} = ${def}`;
  });
  lines.push(`    public init(${initParams.join(", ")}) {`);
  for (const [key] of entries) {
    lines.push(`        self.${property(key, "Swift")} = ${property(key, "Swift")}`);
  }
  lines.push("    }");
  lines.push("}");
  return `${lines.join("\n")}\n`;
}

function generateKotlin(schema: MediaInputSchema, baseName: string, packageName: string): string {
  if (!packageName.split(".").every(part => /^[A-Za-z_][A-Za-z0-9_]*$/u.test(part) && !kotlinReserved.has(part))) {
    throw new TypeError(`Invalid Kotlin package name: ${packageName}`);
  }
  const types = enumNames(schema, baseName);
  const cases = new Map<string, Map<string, string>>();
  const className = `${baseName}Inputs`;
  const entries = Object.entries(schema);
  const triggers = entries.filter(([, f]) => f.kind === "trigger").map(([k]) => k);
  const lines: string[] = [
    "// Generated by SuperImg — do not edit manually.",
    `package ${packageName}`,
    "",
    "import kotlinx.serialization.SerialName",
    "import kotlinx.serialization.Serializable",
    "",
  ];

  for (const [key, field] of entries) {
    if (field.kind === "enum") {
      const enumName = types.get(key)!;
      lines.push("@Serializable");
      lines.push(`public enum class ${enumName} {`);
      const values = field.values;
      const identifiers = namesFor(values, (value, idx) => {
        const name = toScreamingSnake(value) || `VALUE_${idx}`;
        return /^[0-9]/u.test(name) ? "VALUE_" + name : name;
      });
      cases.set(key, identifiers);
      values.forEach((value, idx) => {
        const entryName = identifiers.get(value)!;
        lines.push(`    @SerialName(${kotlinLiteral(value)})`);
        lines.push(`    ${entryName}${idx < values.length - 1 ? "," : ";"}`);
      });
      lines.push("}");
      lines.push("");
    }
  }

  if (triggers.length > 0) {
    lines.push(`public enum class ${baseName}Trigger(public val key: String) {`);
    const triggerNames = namesFor(triggers, (key, idx) => toScreamingSnake(key) || `TRIGGER_${idx}`);
    triggers.forEach((key, idx) => {
      const entryName = triggerNames.get(key)!;
      lines.push(`    ${entryName}(${JSON.stringify(key)})${idx < triggers.length - 1 ? "," : ";"}`);
    });
    lines.push("}");
    lines.push("");
  }

  lines.push("@Serializable");
  if (entries.length === 0) {
    lines.push(`public class ${className}`);
  } else {
    lines.push(`public data class ${className}(`);
    entries.forEach(([key, field], idx) => {
      const ktType =
        field.kind === "number" ? "Double"
        : field.kind === "trigger" ? "Int"
        : field.kind === "boolean" ? "Boolean"
        : field.kind === "enum" ? types.get(key)!
        : "String";
      const def =
        field.kind === "number" ? (/^-?[0-9]+$/u.test(String(field.default)) ? `${field.default}.0` : String(field.default))
        : field.kind === "trigger" ? "0"
        : field.kind === "boolean" ? String(field.default)
        : field.kind === "enum" ? `${types.get(key)!}.${cases.get(key)!.get(field.default)}`
        : kotlinLiteral(field.default);
      lines.push(`    val ${property(key, "Kotlin")}: ${ktType} = ${def}${idx < entries.length - 1 ? "," : ""}`);
    });
    lines.push(")");
  }
  return `${lines.join("\n")}\n`;
}

/**
 * Generate compile-time-safe ViewModel input bindings (`ts`, `swift`, or `kotlin`)
 * from a SuperImg `MediaInputSchema`, `defineInputs(...)`, or `MediaDefinition`.
 */
export function generateInputBindings(
  source: MediaInputsSpec | { readonly inputs?: MediaInputsSpec },
  options: GenerateInputBindingsOptions,
): string {
  const schema = extractSchema(source);
  const baseName = toPascalCase(options.name ?? "Media");
  switch (options.lang) {
    case "ts":
      return generateTypeScript(schema, baseName);
    case "swift":
      return generateSwift(schema, baseName);
    case "kotlin":
      return generateKotlin(schema, baseName, options.packageName ?? "dev.superimg.generated");
  }
}
