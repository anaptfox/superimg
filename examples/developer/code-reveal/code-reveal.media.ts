// Code Reveal — progressive zero-flicker syntax-highlighted code reveal.

import { video, layoutTimeline, Frame, Stack, Text, googleFont, type RenderContext } from "@foxworth/superimg";
import { Code, type LangName } from "@foxworth/superimg/code";

export interface CodeRevealData extends Record<string, unknown> {
  code: string;
  language: string;
  filename: string;
  theme: "dark" | "light";
  showLineNumbers: boolean;
}

const SAMPLE_CODE = `import { userSchema } from "./schema";

export async function getUser(id: string) {
  const res = await fetch(\`/api/users/\${id}\`);

  if (!res.ok) {
    throw new HttpError(res.status, "user lookup failed");
  }

  return userSchema.parse(await res.json());
}`;

function plan(data: CodeRevealData) {
  const src = typeof data.code === "string" && data.code.length > 0 ? data.code : SAMPLE_CODE;
  const lines = src.replace(/\s+$/, "").split("\n").length;
  return layoutTimeline({
    open: 0.45,
    reveal: Math.max(1.4, 0.5 + lines * 0.16),
    hold: 2.2,
    out: 0.35,
  });
}

export default video<CodeRevealData>({
  fonts: [googleFont("JetBrains+Mono:wght@400;500;700"), googleFont("Inter:wght@500;600;700")],
  editions: {
    square: { size: { width: 1080, height: 1080 } },
    portrait: { size: { width: 1080, height: 1920 } },
  },
  sample: {
    code: SAMPLE_CODE,
    language: "typescript",
    filename: "lib/get-user.ts",
    theme: "dark",
    showLineNumbers: true,
  },
  resolve({ data }) {
    const { totalSeconds, phases } = plan(data as CodeRevealData);
    return { duration: `${totalSeconds}s`, phases };
  },
  render(ctx: RenderContext<CodeRevealData>) {
    const { width, height, data } = ctx;
    const isLight = data.theme === "light";
    const bg = isLight ? "#EFEBE2" : "#0D111A";
    const ink = isLight ? "#1E232E" : "#C7D1E3";
    const muted = isLight ? "#64748B" : "#758299";
    const accent = isLight ? "#C2410C" : "#FF7A45";

    const timings = plan(data);
    const t = ctx.director(timings.phases);
    const revealP = t.in("reveal", "outCubic");
    const holdP = t.in("hold");
    const sheetMotion = t.motion({ id: "sheet", during: "open", y: 20, exit: { y: -14 } });

    const padX = Math.round(width * 0.07);
    const sheetW = Math.min(width - padX * 2, 1400);
    const sheetH = Math.round(Math.min(height * 0.68, 680));
    const src = typeof data.code === "string" && data.code.length > 0 ? data.code : SAMPLE_CODE;

    return Frame(
      { id: "stage", width, height, fill: bg },
      Stack(
        { id: "sheet", width: "fill", height: "fill", align: "center", justify: "center", gap: 20, motion: sheetMotion },
        Code({
          id: "listing",
          code: src,
          lang: (data.language || "typescript") as LangName,
          theme: isLight ? "github-light" : "tokyo-night",
          title: String(data.filename ?? "untitled.ts"),
          width: sheetW,
          height: sheetH,
          fontSize: "auto",
          lineNumbers: data.showLineNumbers !== false,
          chrome: "minimal",
          reveal: revealP,
          measurer: ctx.measureText,
        }),
        Stack(
          { direction: "row", width: sheetW, justify: "space-between", align: "center" },
          Text({ variant: "label", color: muted, size: 18, fontFamily: "JetBrains Mono, monospace" }, `${src.split("\n").length} lines · ${(data.language || "ts").toUpperCase()}`),
          Text({ variant: "label", color: holdP > 0 ? accent : ink, size: 18, weight: 700, letterSpacing: 2 }, holdP > 0 ? "READY" : `${Math.round(revealP * 100)}%`),
        ),
      ),
    );
  },
});
