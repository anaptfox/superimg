// Shared authoring data for this example's three outputs.
export interface LessonStep {
  id: string;
  label: string;
  seconds: number;
  language: "ts" | "terminal";
  source: string;
  focus?: number;
  fold?: readonly [start: number, end: number];
  note?: string;
  prompt?: string;
  narration?: { text: string; end: number; asset: string };
}

export const firstTitle = "One key for equivalent emails";
export const lesson: readonly LessonStep[] = [
  {
    id: "normalize",
    label: "Normalize before you cache.",
    seconds: 5,
    language: "ts",
    focus: 2,
    note: "A [normalized email](concept:normalized) removes surrounding spaces and folds case before it enters the cache.",
    prompt: "Which inputs should share a cache key?",
    source: `export function cacheKey(email: string) {
  // !concept[normalized:normalized]
  const normalized = email.trim().toLowerCase();
  return \`user:\${normalized}\`;
}`,
    narration: { text: "Trim spaces, then lowercase the email. Both inputs now point to the same cache key.", end: 4.95, asset: "assets/normalize-voice.m4a" },
  },
  {
    id: "expire",
    label: "Set the cache lifetime.",
    seconds: 5,
    language: "ts",
    focus: 2,
    fold: [4, 6],
    note: "A [cache lifetime](concept:lifetime) decides how long the cached answer can be reused.",
    prompt: "What changes when you drag the lifetime?",
    source: `export const cacheOptions = {
  ttlSeconds: {{ttl}},
  namespace: "user",
  storage: {
    snapshots: true,
  },
};`,
    narration: { text: "The lifetime is independent of the key. Increase it to reuse each answer for longer.", end: 4.5, asset: "assets/expire-voice.m4a" },
  },
  {
    id: "verify",
    label: "Verify equivalent inputs.",
    seconds: 4,
    language: "terminal",
    source: `$ node verify-cache.mjs
  Ada@Example.com    -> user:ada@example.com
  ada@example.com    -> user:ada@example.com
✓ Both inputs resolve to the same key`,
  },
];
