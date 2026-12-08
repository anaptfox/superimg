// Code Focus — keep the whole function in view while one region owns the explanation.

import { video, Frame, Stack, Text, googleFont } from "@foxworth/superimg";
import { Code, code } from "@foxworth/superimg/code";

const SOURCE = `export async function getUser(id: string): Promise<User> {
  const cached = cache.get(id);
  if (cached !== undefined) return cached;

  const user = await fetchUser(id);

  cache.set(id, user);
  return user;
}`;

const WALKTHROUGH = code.steps(
  [
    {
      id: "lookup",
      title: "get-user.ts",
      code: SOURCE,
      focus: "2-3",
      annotations: [{ line: 2, match: "cache.get(id)", kind: "callout", text: "1. Fast path — return immediately on hit" }],
      hold: "2.4s",
      state: { step: "1. Check the cache", note: "Return immediately when the value is already available." },
    },
    {
      id: "load",
      focus: "5",
      annotations: [{ line: 5, match: "fetchUser(id)", kind: "callout", text: "2. Only a miss touches the network" }],
      transition: "0.7s",
      hold: "2.4s",
      state: { step: "2. Load on miss", note: "Only a cache miss reaches the data source." },
    },
    {
      id: "remember",
      focus: "7-8",
      annotations: [{ line: 7, match: "cache.set(id, user)", kind: "callout", text: "3. Populate cache for the next caller" }],
      transition: "0.7s",
      hold: "2.6s",
      state: { step: "3. Remember the result", note: "Subsequent calls take the fast path." },
    },
  ],
  { lang: "ts", theme: "github-light" },
);

export default video({
  poster: "5.5s",
  fonts: [googleFont("JetBrains+Mono:wght@400;500"), googleFont("Inter:wght@400;600;700")],
  editions: {
    square: { size: { width: 1080, height: 1080 } },
    portrait: { size: { width: 1080, height: 1920 } },
  },
  sample: { title: "A cache, in three steps", accent: "#285DAB" },
  resolve: () => WALKTHROUGH.resolve(),
  render(ctx) {
    const { width, height, data, timeline } = ctx;
    const frame = WALKTHROUGH.sample(timeline.seconds);
    const padX = Math.round(width * 0.065);
    const cardW = Math.min(width - padX * 2, 1340);
    const cardH = Math.round(Math.min(height * 0.62, 640));

    return Frame(
      { id: "stage", width, height, fill: "#F2F4F7" },
      Stack(
        { width: "fill", height: "fill", align: "center", justify: "center", gap: 28, pad: { x: padX, y: 48 } },
        Stack(
          { width: cardW, gap: 10 },
          Text({ id: "step-kicker", variant: "label", size: 18, color: data.accent || "#285DAB", weight: 700, letterSpacing: 1.5 }, (frame.state?.step ?? "").toUpperCase()),
          Text({ id: "title", variant: "title", size: width < 1200 ? 44 : 56, color: "#17212F", weight: 700 }, data.title),
          Text({ id: "subtitle", variant: "body", size: width < 1200 ? 22 : 26, color: "#475569" }, frame.state?.note ?? ""),
        ),
        Code({
          id: "cache-walkthrough",
          source: frame,
          width: cardW,
          height: cardH,
          theme: "github-light",
          fontSize: "auto",
          lineNumbers: true,
          chrome: "minimal",
          camera: width < height ? "auto" : false,
          measurer: ctx.measureText,
        }),
      ),
    );
  },
});
