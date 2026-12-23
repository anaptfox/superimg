import type { Use } from "@superimg/types";

export type NamedChildren = Readonly<Record<string, Use["content"] | Omit<Use, "id">>>;

export function namedUses(children: NamedChildren): Use[] {
  return Object.entries(children).map(([id, item]) => {
    if (/^\d+$/.test(id)) throw new TypeError("Numeric names can reorder children. Use an array instead.");
    if (!item || typeof item !== "object" || "then" in item) {
      throw new TypeError(`Expected prepared content at "${id}"`);
    }
    return "content" in item ? { ...item, id } : { id, content: item };
  });
}
