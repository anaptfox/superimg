import { createHash } from "node:crypto";

/** Inputs that can affect a rendered variant. Content is explicit so same-path edits invalidate reuse. */
export interface VariantDependencies {
  readonly source: string;
  readonly assets?: Readonly<Record<string, string | Uint8Array>>;
  readonly fonts?: Readonly<Record<string, string | Uint8Array>>;
  readonly renderer: string;
}

export function variantDependencyKey(dependencies: VariantDependencies): string {
  const hash = createHash("sha256");
  const add = (value: string | Uint8Array) => {
    const bytes = Buffer.from(value);
    hash.update(String(bytes.byteLength)).update(":").update(bytes).update("\0");
  };
  add(dependencies.source);
  add(dependencies.renderer);
  for (const group of [dependencies.assets ?? {}, dependencies.fonts ?? {}]) {
    add(String(Object.keys(group).length));
    for (const path of Object.keys(group).sort()) { add(path); add(group[path]!); }
  }
  return hash.digest("hex");
}

/** Bounded FIFO reuse cache. Entries are scoped by the full dependency content key. */
export class VariantReuseCache<T> {
  readonly #entries = new Map<string, T>();
  constructor(readonly limit = 100) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError("limit must be a positive safe integer");
  }
  get(dependencies: VariantDependencies): T | undefined { return this.#entries.get(variantDependencyKey(dependencies)); }
  set(dependencies: VariantDependencies, value: T): void {
    const key = variantDependencyKey(dependencies);
    this.#entries.delete(key);
    this.#entries.set(key, value);
    while (this.#entries.size > this.limit) this.#entries.delete(this.#entries.keys().next().value!);
  }
  get size(): number { return this.#entries.size; }
  clear(): void { this.#entries.clear(); }
}
