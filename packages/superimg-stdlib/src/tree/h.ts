//! Hyperscript constructor for the authoring tree.

import {
  MEDIA_ELEMENT,
  type MediaChild,
  type MediaElement,
  type MediaProps,
} from "./node-types.js";
export { MEDIA_ELEMENT };

export function isMediaElement(value: unknown): value is MediaElement {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as MediaElement).$$typeof === MEDIA_ELEMENT &&
    typeof (value as MediaElement).type === "string"
  );
}

/**
 * Fail-loud runtime guard for boundaries that expect a portable `MediaElement`
 * tree (created by `Frame`, `Stack`, `Text`, `Fill`, `Vector`, etc.).
 */
export function assertMediaElement(
  value: unknown,
  caller = "render()",
): asserts value is MediaElement {
  if (isMediaElement(value)) return;
  if (typeof value === "string") {
    const trimmed = value.trimStart();
    const looksLikeMarkup = trimmed.startsWith("<");
    const kind = trimmed.startsWith("<svg")
      ? "a raw SVG string"
      : looksLikeMarkup
        ? "a raw HTML/SVG string"
        : "a string";
    throw new TypeError(
      `${caller} returned ${kind} instead of a portable MediaElement tree. Return composed primitives (Frame, Stack, Text, Fill, Vector/vector.*) instead of raw markup strings — or wrap non-portable third-party HTML in Html({ html }).`,
    );
  }
  const actual = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  throw new TypeError(
    `${caller} returned ${actual} instead of a portable MediaElement tree. Return a MediaElement created by Frame, Stack, Text, Fill, or Vector.`,
  );
}

function flattenChildren(children: readonly MediaChild[]): MediaChild[] {
  const out: MediaChild[] = [];
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === true) {
      continue;
    }
    if (Array.isArray(child)) {
      out.push(...flattenChildren(child));
      continue;
    }
    out.push(child);
  }
  return out;
}

/**
 * Hyperscript constructor. `type` is an HTML/SVG tag or a primitive name
 * (`Frame`, `Stack`, `Text`, …).
 */
export function h<
  const TType extends string,
  const TProps extends object = MediaProps,
>(
  type: TType,
  props?: (TProps & MediaProps) | null,
  ...children: MediaChild[]
): MediaElement<TType, TProps & MediaProps> {
  const raw = (props ?? {}) as TProps & MediaProps;
  const { key, ...rest } = raw;
  const fromProps = (rest as Record<string, unknown>).children;
  const nested = Array.isArray(fromProps)
    ? (fromProps as MediaChild[])
    : fromProps !== undefined
      ? [fromProps as MediaChild]
      : [];
  const { children: _ignored, ...attrProps } = rest as Record<string, unknown>;
  return {
    $$typeof: "@foxworth/superimg/element",
    type,
    props: attrProps as TProps & MediaProps & Record<string, unknown>,
    children: flattenChildren([...nested, ...children]),
    ...(key !== undefined && key !== null ? { key: String(key) } : {}),
  };
}
