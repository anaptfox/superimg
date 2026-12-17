export interface Difference {
  readonly field: string;
  readonly expected: unknown;
  readonly actual: unknown;
}

export function firstDifference(expected: unknown, actual: unknown, field: string): Difference | undefined {
  if (expected === actual) return;
  if (expected === null || actual === null || typeof expected !== "object" || typeof actual !== "object" ||
    Array.isArray(expected) !== Array.isArray(actual)) return { field, expected, actual };

  if (expected instanceof URL || actual instanceof URL) {
    return firstDifference(expected instanceof URL ? expected.href : expected, actual instanceof URL ? actual.href : actual, field);
  }
  if (expected instanceof ArrayBuffer || actual instanceof ArrayBuffer) {
    return firstDifference(expected instanceof ArrayBuffer ? new Uint8Array(expected) : expected,
      actual instanceof ArrayBuffer ? new Uint8Array(actual) : actual, field);
  }
  if (expected instanceof Uint8Array || actual instanceof Uint8Array) {
    if (!(expected instanceof Uint8Array) || !(actual instanceof Uint8Array)) return { field, expected, actual };
    if (expected.length !== actual.length) return { field: `${field}.byteLength`, expected: expected.length, actual: actual.length };
    for (let index = 0; index < expected.length; index++) {
      if (expected[index] !== actual[index]) return { field: `${field}.${index}`, expected: expected[index], actual: actual[index] };
    }
    return;
  }
  if (Array.isArray(expected) && Array.isArray(actual) && expected.length !== actual.length) {
    return { field: `${field}.length`, expected: expected.length, actual: actual.length };
  }

  const left = expected as Record<string, unknown>;
  const right = actual as Record<string, unknown>;
  for (const key of Object.keys(left)) {
    const difference = firstDifference(left[key], Object.hasOwn(right, key) ? right[key] : undefined, `${field}.${key}`);
    if (difference) return difference;
  }
  for (const key of Object.keys(right)) {
    if (!Object.hasOwn(left, key) && right[key] !== undefined) {
      return { field: `${field}.${key}`, expected: undefined, actual: right[key] };
    }
  }
}
