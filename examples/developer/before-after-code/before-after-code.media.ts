// Before / After Code — Magic Move refactor with type-level annotations.
// Shared tokens glide into their new slots; removed lines fold away cleanly.

import { video, Frame, Stack, Text, googleFont, type RenderContext } from "@foxworth/superimg";
import { Code, code, type CodeAnnotation, type CodeTimeline, type LangName } from "@foxworth/superimg/code";

export interface CodeContent {
  code: string;
  language?: string;
  filename?: string;
  label?: string;
  annotations?: readonly CodeAnnotation[];
}

export interface BeforeAfterCodeData extends Record<string, unknown> {
  before: CodeContent;
  after: CodeContent;
  title: string;
  accentColor: string;
}

const storyCache = new WeakMap<object, CodeTimeline>();

function buildStory(data: BeforeAfterCodeData): CodeTimeline {
  const cached = storyCache.get(data);
  if (cached) return cached;
  const beforeCode = String(data.before?.code ?? "");
  const afterCode = String(data.after?.code ?? "");
  const lang = ((data.after?.language ?? data.before?.language ?? "typescript") as LangName);

  const built = code.steps(
    [
      {
        id: "before",
        title: data.before?.filename ?? "before.ts",
        code: beforeCode,
        hold: "2.1s",
        ...(data.before?.annotations ? { annotations: data.before.annotations } : {}),
      },
      {
        id: "after",
        title: data.after?.filename ?? "after.ts",
        code: afterCode,
        focus: data.after?.annotations?.length ? "1" : undefined,
        transition: "1.1s",
        hold: "2.6s",
        ...(data.after?.annotations ? { annotations: data.after.annotations } : {}),
      },
    ],
    { lang, theme: "vitesse-dark" },
  );
  storyCache.set(data, built);
  return built;
}

export default video<BeforeAfterCodeData>({
  fonts: [googleFont("JetBrains+Mono:wght@400;500;700"), googleFont("Inter:wght@500;700;800")],
  editions: {
    portrait: { size: { width: 1080, height: 1920 } },
    square: { size: { width: 1080, height: 1080 } },
  },
  sample: {
    title: "Four calls become one",
    before: {
      code: "const res = await fetch('/api/user');\nconst data = await res.json();\nif (!res.ok) throw new Error();\nconsole.log(data.name);",
      language: "typescript",
      filename: "raw-fetch.ts",
      label: "MANUAL FETCH",
      annotations: [
        { line: 2, match: "res.json()", kind: "error", text: "Type 'any' leaks to caller" },
        { line: 2, match: "data", kind: "type", text: "const data: any" },
      ],
    },
    after: {
      code: "const user = await sdk.users.get();\nconsole.log(user.name);",
      language: "typescript",
      filename: "with-sdk.ts",
      label: "TYPED SDK",
      annotations: [
        { line: 1, match: "user", kind: "type", text: "const user: { id: string; name: string }" },
      ],
    },
    accentColor: "#4D9375",
  },
  resolve({ data }) {
    return buildStory(data as BeforeAfterCodeData).resolve();
  },
  render(ctx: RenderContext<BeforeAfterCodeData>) {
    const { width, height, data, timeline } = ctx;
    const story = buildStory(data);
    const frame = story.sample(timeline.seconds);
    const padX = Math.round(width * 0.06);
    const padY = Math.round(height * 0.08);
    const cardW = Math.min(width - padX * 2, 1360);
    const cardH = Math.round(Math.min(height - padY * 2 - 140, 620));
    const isAfter = frame.stepIndex >= 1 && frame.progress >= 0.5;
    const kicker = isAfter ? (data.after?.label ?? "AFTER") : (data.before?.label ?? "BEFORE");
    const afterAccent = typeof data.accentColor === "string" && data.accentColor ? data.accentColor : "#4D9375";

    return Frame(
      { id: "stage", width, height, fill: "#0D1014" },
      Stack(
        { width: "fill", height: "fill", align: "center", justify: "center", gap: 32, pad: { x: padX, y: padY } },
        Stack(
          { width: cardW, align: "center", gap: 10 },
          Text(
            { variant: "label", color: isAfter ? afterAccent : "#CB7676", size: 20, weight: 700, letterSpacing: 3.5 },
            kicker,
          ),
          Text(
            { variant: "display", color: "#F1F5F9", size: width < 1200 ? 48 : 60, weight: 800, align: "center" },
            String(data.title ?? ""),
          ),
        ),
        Code({
          id: "refactor-code",
          source: frame,
          width: cardW,
          height: cardH,
          theme: "vitesse-dark",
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
