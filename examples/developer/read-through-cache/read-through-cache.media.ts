// Read-Through Cache — single Markdown source with in-place semantic folding.
// Step 1 collapses the body into a compact fold pill while keeping monotonic
// source line numbers; Step 2 smoothly unfolds in place and spotlights the hit path.

import { video, Frame, Stack, Text, googleFont } from "@foxworth/superimg";
import { Code, code } from "@foxworth/superimg/code";

const WALKTHROUGH_MD = `
Show the contract first — the caller never sees the cache layer.

\`\`\`ts id=contract title="cache.ts"
export async function getUser(id: string): Promise<User> {
  // !fold[body] 5 lines — cache lookup & fetch
  const cached = cache.get(id);
  if (cached !== undefined) return cached;
  const user = await fetchUser(id);
  cache.set(id, user);
  return user;
  // !endfold
}
\`\`\`

Now unfold the body in place: a cache hit exits before touching the network.

\`\`\`ts id=fast-path title="cache.ts" focus=2-3
export async function getUser(id: string): Promise<User> {
  // !callout[cache.get(id)] Constant-time in-memory lookup
  const cached = cache.get(id);
  if (cached !== undefined) return cached;
  const user = await fetchUser(id);
  cache.set(id, user);
  return user;
}
\`\`\`
`;

const STORY = code.fromMarkdown(WALKTHROUGH_MD, {
  theme: "catppuccin-mocha",
  defaultHold: "2.8s",
  defaultTransition: "0.9s",
});

export default video({
  fonts: [googleFont("JetBrains+Mono:wght@400;500"), googleFont("Inter:wght@500;700")],
  editions: {
    square: { size: { width: 1080, height: 1080 } },
    portrait: { size: { width: 1080, height: 1920 } },
  },
  resolve: () => STORY.resolve(),
  render(ctx) {
    const { width, height, timeline } = ctx;
    const frame = STORY.sample(timeline.seconds);
    const padX = Math.round(width * 0.07);
    const cardW = Math.min(width - padX * 2, 1340);
    const cardH = Math.round(Math.min(height * 0.56, 560));

    return Frame(
      { id: "stage", width, height, fill: "#11111B" },
      Stack(
        { width: "fill", height: "fill", align: "center", justify: "center", gap: 32, pad: { x: padX, y: 64 } },
        Text(
          { variant: "title", size: width < 1200 ? 34 : 42, color: "#CDD6F4", weight: 700, align: "center", maxWidth: cardW },
          frame.state?.prose || "Read-Through Caching",
        ),
        Code({
          id: "cache-md",
          source: frame,
          width: cardW,
          height: cardH,
          theme: "catppuccin-mocha",
          fontSize: "auto",
          lineNumbers: true,
          chrome: "minimal",
          measurer: ctx.measureText,
        }),
      ),
    );
  },
});
