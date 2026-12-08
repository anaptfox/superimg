//! Minimal internal CSS style-object serializer for tree lowering and media placeholders.

import unitless from "@emotion/unitless";

const UNITLESS_KEYS = new Set(Object.keys(unitless));

function camelToKebab(str: string): string {
  const kebab = str.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
  if (/^(webkit|moz|ms|o)-/.test(kebab)) return `-${kebab}`;
  return kebab;
}

function kebabToCamel(str: string): string {
  return str.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function isUnitlessProperty(key: string): boolean {
  if (key.startsWith("--")) return true;
  const camel = key.includes("-") ? kebabToCamel(key) : key;
  if (UNITLESS_KEYS.has(camel)) return true;
  const unprefixed = camel.replace(/^(Webkit|Moz|ms|O)/, "");
  const normalized = unprefixed
    ? unprefixed.charAt(0).toLowerCase() + unprefixed.slice(1)
    : "";
  return normalized ? UNITLESS_KEYS.has(normalized) : false;
}

type Property = { name: string; unitless: boolean };
const properties = new Map<string, Property>();

function property(key: string): Property {
  const cached = properties.get(key);
  if (cached) return cached;
  const result = { name: camelToKebab(key), unitless: isUnitlessProperty(key) };
  if (key.length <= 64 && !key.startsWith("--")) {
    if (properties.size >= 256) properties.delete(properties.keys().next().value!);
    properties.set(key, result);
  }
  return result;
}

function serializeValue(isUnitless: boolean, value: unknown): string {
  if (typeof value === "number") {
    return isUnitless ? String(value) : `${value}px`;
  }
  return String(value);
}

export function css(...args: (Record<string, unknown> | string)[]): string {
  let out = "";
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (typeof arg === "string") {
      if (arg) out = out ? `${out};${arg}` : arg;
    } else {
      for (const key in arg) {
        if (!Object.prototype.hasOwnProperty.call(arg, key)) continue;
        const value = arg[key];
        if (value === null || value === undefined) continue;
        const metadata = property(key);
        const serialized = typeof value === "number"
          ? (metadata.unitless ? `${value}` : `${value}px`)
          : String(value);
        out = out ? `${out};${metadata.name}:${serialized}` : `${metadata.name}:${serialized}`;
      }
    }
  }
  return out;
}
