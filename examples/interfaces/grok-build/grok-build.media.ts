import {
  define,
  Frame,
  googleFont,
  Spacer,
  Stack,
  Text,
  Vector,
  vector,
  type MediaMotionValue,
  type MediaNode,
  type RenderContext,
  type TextRun,
} from "@foxworth/superimg";

export interface PlanLine {
  num: string;
  text: string;
  tone: "heading" | "body" | "blank";
}

export interface Hotkey {
  key: string;
  label: string;
}

export interface Subagent {
  label: string;
  role: string;
  status: "running" | "done";
}

export interface GrokBuildData extends Record<string, unknown> {
  workspace: string;
  prompt: string;
  thoughtSeconds: number;
  planTitle: string;
  planLines: PlanLine[];
  hotkeys: Hotkey[];
  subagents: Subagent[];
  model: string;
  modes: { idle: string; afterApprove: string };
}

const MONO = "'JetBrains Mono', 'SF Mono', ui-monospace, Menlo, Consolas, monospace";

const C = {
  page: "#000000",
  chrome: "#0c0c0c",
  border: "#2a2a2a",
  borderSoft: "#1e1e1e",
  text: "#e9e9e9",
  soft: "#9c9c9c",
  muted: "#787878",
  dim: "#626262",
  done: "#686868",
  traffic: "#3a3a3a",
};

const BAR_WIDTH = 34;

function chevronIcon(size: number, color: string): MediaNode {
  const s = size * 0.58;
  return Frame(
    { width: size * 0.72, height: size * 1.45 },
    Vector(
      {
        x: 0,
        y: (size * 1.45 - s) / 2,
        width: s,
        height: s,
        viewBox: { x: 0, y: 0, width: 14, height: 14 },
      },
      vector.path({
        d: "M4 2.5L9.5 7L4 11.5",
        fill: "none",
        stroke: color,
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      }),
    ),
  );
}

function diamondIcon(size: number, color: string): MediaNode {
  const s = size * 0.55;
  return Frame(
    { width: size * 0.72, height: size * 1.45 },
    Vector(
      {
        x: 0,
        y: (size * 1.45 - s) / 2,
        width: s,
        height: s,
        viewBox: { x: 0, y: 0, width: 14, height: 14 },
      },
      vector.path({ d: "M7 1.5L12.5 7L7 12.5L1.5 7Z", fill: color }),
    ),
  );
}

function checkIcon(size: number, color: string): MediaNode {
  const s = size * 0.62;
  return Frame(
    { width: size * 0.85, height: size * 1.45 },
    Vector(
      {
        x: 0,
        y: (size * 1.45 - s) / 2,
        width: s,
        height: s,
        viewBox: { x: 0, y: 0, width: 16, height: 16 },
      },
      vector.path({
        d: "M3 8.5L6.5 12L13 4.5",
        fill: "none",
        stroke: color,
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      }),
    ),
  );
}

function spinnerIcon(size: number, color: string, step: number): MediaNode {
  const s = size * 0.62;
  // 4-phase half-filled circle matching ◐ ◓ ◑ ◒
  const halfPaths = [
    "M8 2 A6 6 0 0 0 8 14 Z",
    "M2 8 A6 6 0 0 1 14 8 Z",
    "M8 2 A6 6 0 0 1 8 14 Z",
    "M2 8 A6 6 0 0 0 14 8 Z",
  ];
  const d = halfPaths[step % 4]!;
  return Frame(
    { width: size * 0.85, height: size * 1.45 },
    Vector(
      {
        x: 0,
        y: (size * 1.45 - s) / 2,
        width: s,
        height: s,
        viewBox: { x: 0, y: 0, width: 16, height: 16 },
      },
      vector.circle({ cx: 8, cy: 8, r: 6, fill: "none", stroke: color, strokeWidth: 1.4 }),
      vector.path({ d, fill: color }),
    ),
  );
}

export default define<GrokBuildData>({
  sample: {
    workspace: "projects/main · product-demo/src",
    prompt: "Migrate auth from sessions to JWT with token rotation.",
    thoughtSeconds: 3.4,
    planTitle: "plan.md",
    planLines: [
      { num: "1", text: "Bottom line", tone: "heading" },
      {
        num: "2",
        text: "Swap legacy sessions for JWT + rotation, behind a flag with 7d compat.",
        tone: "body",
      },
      { num: "3", text: "", tone: "blank" },
      { num: "4", text: "Approach", tone: "heading" },
      { num: "5", text: "• Add jwtVerify helper in src/lib/jwt.ts.", tone: "body" },
      { num: "6", text: "• Add /auth/refresh with rotating refresh tokens.", tone: "body" },
      { num: "7", text: "• Replace session check in authMiddleware.", tone: "body" },
    ],
    hotkeys: [
      { key: "a", label: "pprove" },
      { key: "c", label: "omment" },
      { key: "q", label: "uit plan" },
    ],
    subagents: [
      { label: "Explore session middleware", role: "explore", status: "running" },
      { label: "Explore token storage", role: "explore", status: "running" },
      { label: "Draft jwt.ts helper", role: "build", status: "running" },
      { label: "Audit refresh endpoints", role: "review", status: "running" },
      { label: "Map auth call sites", role: "explore", status: "done" },
      { label: "Read AGENTS.md", role: "explore", status: "done" },
    ],
    model: "grok-4.5",
    modes: { idle: "ask", afterApprove: "build" },
  },
  config: {
    width: 1920,
    height: 1080,
    fps: 30,
    duration: "13s",
    fonts: [googleFont("JetBrains+Mono:wght@400;500;600")],
  },
  render(ctx: RenderContext<GrokBuildData>) {
    const { std, width, height, data, timeline } = ctx;
    const t = ctx.director({
      boot: "8%",
      prompt: "10%",
      think: "10%",
      plan: "22%",
      agents: "20%",
      progress: "12%",
      approve: "8%",
      hold: "10%",
    });

    const fs = 20;
    const small = fs * 0.9;
    const lineH = Math.round(fs * 1.6);
    const cardW = Math.min(width - 280, 1280);
    const cardH = Math.min(height - 140, 900);
    const cardX = Math.round((width - cardW) / 2);
    const cardY = Math.round((height - cardH) / 2);
    const chromeH = 44;
    const bodyPadX = 18;
    const bodyPadY = 14;
    const innerW = cardW - bodyPadX * 2;
    const bodyH = cardH - chromeH;

    const enter = (p: number): { p: number; motion: MediaMotionValue } => {
      const e = std.interpolate(p, [0, 1], [0, 1], "easeOutCubic");
      const y = (1 - e) * 10;
      return {
        p: e,
        motion: {
          y,
          opacity: e,
          phase: "steady",
          style: `opacity:${e};transform:translateY(${y}px)`,
        },
      };
    };
    const win = (p: number, start: number, span: number) => std.clamp01((p - start) / span);

    const intro = t.motion({ during: "boot", y: 20, scale: 0.992, exit: false });
    const blink = std.text.cursor(timeline.seconds, 1 / 1.06) ? 1 : 0;
    const spinStep = Math.floor(timeline.seconds / 0.18) % 4;

    // ---- prompt typing ------------------------------------------------------
    const promptP = t.in("prompt");
    const typedChars = Math.floor(std.clamp01(promptP / 0.88) * data.prompt.length);
    const promptDone = promptP >= 0.88 || t.in("think") > 0;
    const promptText = promptDone ? data.prompt : data.prompt.slice(0, typedChars);
    const promptVisible = t.in("boot") > 0.4 || promptP > 0;

    // ---- think --------------------------------------------------------------
    const thinkP = t.in("think");
    const thinkEnter = enter(win(thinkP, 0, 0.35));
    const thoughtVal =
      thinkP > 0 ? Math.min(data.thoughtSeconds, thinkP * data.thoughtSeconds * 1.15) : 0;
    const thoughtShown =
      t.in("plan") > 0 ||
      t.in("agents") > 0 ||
      t.in("progress") > 0 ||
      t.in("approve") > 0 ||
      t.in("hold") > 0
        ? data.thoughtSeconds
        : thoughtVal;

    // ---- plan ---------------------------------------------------------------
    const planP = t.in("plan");
    const planHead = enter(win(planP, 0, 0.18));
    const planLineNodes: MediaNode[] = [];
    for (let i = 0; i < data.planLines.length; i++) {
      const line = data.planLines[i]!;
      const row = enter(win(planP, 0.12 + i * 0.08, 0.14));
      if (row.p <= 0) continue;
      const fg = line.tone === "heading" ? C.text : line.tone === "body" ? C.soft : C.dim;
      planLineNodes.push(
        Stack(
          {
            direction: "row",
            width: innerW,
            height: lineH,
            align: "center",
            motion: row.motion,
          },
          Frame(
            { width: 28 },
            Text({ fontFamily: MONO, size: fs, lineHeight: 1.55, color: C.dim }, line.num),
          ),
          line.text.length > 0
            ? Text({ fontFamily: MONO, size: fs, lineHeight: 1.55, color: fg }, line.text)
            : Frame({ width: 1, height: lineH }),
        ),
      );
    }

    const hotkeysEnter = enter(win(planP, 0.72, 0.2));
    const approveP = t.in("approve");
    const approveActive = approveP > 0.35 || t.in("hold") > 0;
    const hotkeyNodes = data.hotkeys.map((hk) => {
      const isApprove = hk.key === "a" && approveActive;
      const labelColor = isApprove ? C.text : C.muted;
      return Frame(
        {
          ...(isApprove ? { fill: "rgba(233,233,233,0.08)" } : {}),
          radius: 2,
          pad: { left: 2, right: 10, y: 1 },
        },
        Text({
          fontFamily: MONO,
          size: fs,
          lineHeight: 1.55,
          color: labelColor,
          runs: [
            { text: `[${hk.key}]`, color: C.text },
            { text: hk.label, color: labelColor },
          ],
        }),
      );
    });

    // ---- subagents ----------------------------------------------------------
    const agentsP = t.in("agents");
    const agentsHead = enter(win(agentsP, 0, 0.15));
    const runningCount = data.subagents.filter((s) => s.status === "running").length;
    const doneCount = data.subagents.filter((s) => s.status === "done").length;

    const agentNodes: MediaNode[] = [];
    for (let i = 0; i < data.subagents.length; i++) {
      const agent = data.subagents[i]!;
      const row = enter(win(agentsP, 0.1 + i * 0.07, 0.14));
      if (row.p <= 0) continue;
      const flipDone =
        agent.status === "running" && i < 2 && win(agentsP, 0.55 + i * 0.12, 0.15) >= 1;
      const isDone = agent.status === "done" || flipDone;
      const labelColor = isDone ? C.done : C.soft;

      agentNodes.push(
        Stack(
          {
            direction: "row",
            height: Math.round(fs * 1.55),
            align: "center",
            gap: 6,
            motion: row.motion,
          },
          isDone ? checkIcon(fs, C.done) : spinnerIcon(fs, C.text, spinStep),
          Text({
            fontFamily: MONO,
            size: fs,
            lineHeight: 1.45,
            color: labelColor,
            runs: [
              { text: `${agent.label} `, color: labelColor },
              { text: agent.role, color: C.dim },
            ],
          }),
        ),
      );
    }

    const liveRunning = Math.max(
      0,
      runningCount -
        (win(agentsP, 0.55, 0.15) >= 1 ? 1 : 0) -
        (win(agentsP, 0.67, 0.15) >= 1 ? 1 : 0),
    );
    const liveDone = doneCount + (runningCount - liveRunning);

    // ---- progress + meter ---------------------------------------------------
    const pctBase = 8.45;
    const pctEnd = 72.4;
    const progressLocal =
      t.in("hold") > 0 || t.in("approve") > 0
        ? 1
        : t.in("progress") > 0
          ? 0.08 + 0.92 * t.in("progress")
          : t.in("agents") > 0.7
            ? win(t.in("agents"), 0.7, 0.3) * 0.08
            : 0;
    const pct =
      progressLocal <= 0
        ? pctBase
        : pctBase +
          (pctEnd - pctBase) * std.interpolate(Math.min(1, progressLocal), [0, 1], [0, 1], "linear");
    const barTrackW = Math.round(BAR_WIDTH * small * 0.6);
    const barFillW = Math.max(2, Math.round((pct / 100) * barTrackW));
    const turnBase = 12.4;
    const tokBase = 41.2;
    const workClock = Math.max(
      0,
      t.in("agents") * 0.4 + t.in("progress") * 0.5 + t.in("approve") * 0.2 + t.in("hold") * 0.1,
    );
    const turnSec = turnBase + workClock * 18;
    const tokens = tokBase + workClock * 12;

    // ---- mode ---------------------------------------------------------------
    const mode = approveActive || t.in("hold") > 0 ? data.modes.afterApprove : data.modes.idle;

    // ---- workspace runs -----------------------------------------------------
    const workspaceParts = data.workspace.split(" · ");
    const workspaceRuns: TextRun[] = [];
    workspaceParts.forEach((part, idx) => {
      if (idx > 0) workspaceRuns.push({ text: " · ", color: C.dim });
      workspaceRuns.push({ text: part, color: C.muted });
    });

    // ---- blocks -------------------------------------------------------------
    const thoughtVisible = thinkEnter.p > 0 || t.in("plan") > 0;
    const thoughtNode = thoughtVisible
      ? Stack(
          {
            direction: "row",
            width: innerW,
            height: Math.round(fs * 2.1),
            align: "center",
            gap: 6,
            pad: { bottom: fs * 0.55 },
            ...(thinkEnter.p > 0 && t.in("plan") <= 0 ? { motion: thinkEnter.motion } : {}),
          },
          diamondIcon(fs, C.muted),
          Text(
            { fontFamily: MONO, size: fs, lineHeight: 1.55, color: C.muted },
            `Thought for ${thoughtShown.toFixed(1)}s`,
          ),
        )
      : null;

    const planVisible =
      planHead.p > 0 ||
      t.in("agents") > 0 ||
      t.in("progress") > 0 ||
      t.in("approve") > 0 ||
      t.in("hold") > 0;
    const planNode = planVisible
      ? Stack(
          {
            direction: "column",
            width: innerW,
            pad: { bottom: fs * 0.55 },
            ...(planHead.p < 1 && t.in("agents") <= 0 ? { motion: planHead.motion } : {}),
          },
          Stack(
            { direction: "row", width: innerW, height: Math.round(fs * 1.55), align: "center", gap: 10 },
            Frame({ width: "fill", height: 1, fill: C.dim }),
            Text({ fontFamily: MONO, size: fs, lineHeight: 1.5, color: C.text }, data.planTitle),
            Frame({ width: "fill", height: 1, fill: C.dim }),
            Text({ fontFamily: MONO, size: fs, lineHeight: 1.5, color: C.muted }, "×"),
          ),
          Stack(
            { direction: "column", width: innerW, pad: { top: 8, bottom: 4 } },
            ...planLineNodes,
          ),
          Frame({ width: innerW, height: 1, fill: C.dim }),
          Stack(
            {
              direction: "row",
              width: innerW,
              height: Math.round(fs * 1.9),
              align: "center",
              gap: 6,
              pad: { top: 6 },
              ...(hotkeysEnter.p < 1 && t.in("agents") <= 0 ? { motion: hotkeysEnter.motion } : {}),
            },
            ...hotkeyNodes,
          ),
        )
      : null;

    const agentsVisible =
      agentsHead.p > 0 || t.in("progress") > 0 || t.in("approve") > 0 || t.in("hold") > 0;
    const agentsNode = agentsVisible
      ? Stack(
          {
            direction: "column",
            width: innerW,
            pad: { bottom: fs * 0.55 },
            ...(agentsHead.p < 1 && t.in("progress") <= 0 ? { motion: agentsHead.motion } : {}),
          },
          Stack(
            {
              direction: "column",
              width: innerW,
              border: `0.5px solid ${C.borderSoft}`,
              radius: 3,
              pad: { x: 12, y: 8 },
              gap: 6,
            },
            Text({
              fontFamily: MONO,
              size: fs,
              lineHeight: 1.5,
              color: C.muted,
              runs: [
                { text: "subagents ", color: C.muted },
                { text: `— ${liveRunning} running, ${liveDone} done`, color: C.dim },
              ],
            }),
            Stack(
              {
                columns: 2,
                width: innerW - 24,
                gap: 6,
              },
              ...agentNodes,
            ),
          ),
        )
      : null;

    const progressOpacity =
      t.in("progress") > 0 || t.in("approve") > 0 || t.in("hold") > 0
        ? 1
        : t.in("agents") > 0.7
          ? win(t.in("agents"), 0.7, 0.3)
          : 0;

    const cursorBlock = () =>
      Frame({
        width: 7,
        height: Math.round(fs * 0.85),
        fill: C.text,
        opacity: blink,
      });

    const chromeNode = Frame(
      { id: "chrome", width: cardW, height: chromeH, fill: C.chrome },
      Stack(
        {
          direction: "row",
          width: cardW,
          height: chromeH,
          align: "center",
          gap: 10,
          pad: { x: 14 },
        },
        Frame({ width: 12, height: 12, radius: 6, fill: C.traffic }),
        Frame({ width: 12, height: 12, radius: 6, fill: C.traffic }),
        Frame({ width: 12, height: 12, radius: 6, fill: C.traffic }),
        Frame(
          { pad: { left: 8 } },
          Text({ fontFamily: MONO, size: small, color: C.muted }, "grok"),
        ),
      ),
      Frame({ x: 0, y: chromeH - 1, width: cardW, height: 1, fill: C.border }),
    );

    const statusBar = Stack(
      { direction: "column", width: innerW, pad: { bottom: 12 } },
      Stack(
        {
          direction: "row",
          width: innerW,
          height: Math.round(small * 1.9),
          align: "center",
          justify: "space-between",
          pad: { bottom: 8 },
        },
        Text({ fontFamily: MONO, size: small, color: C.muted, runs: workspaceRuns }),
        Text({
          fontFamily: MONO,
          size: small,
          color: C.muted,
          tabularNums: true,
          runs: [
            { text: `[turn: ${turnSec.toFixed(1)}s, ↓${tokens.toFixed(1)}k] `, color: C.muted },
            { text: "[×]", color: C.dim },
          ],
        }),
      ),
      Frame({ width: innerW, height: 1, fill: C.borderSoft }),
    );

    const promptRow = promptVisible
      ? Stack(
          {
            direction: "row",
            width: innerW,
            height: Math.round(fs * 2.05),
            align: "center",
            gap: 6,
            pad: { bottom: 10 },
          },
          chevronIcon(fs, C.text),
          ...(promptText.length > 0
            ? [Text({ fontFamily: MONO, size: fs, lineHeight: 1.55, color: C.soft }, promptText)]
            : []),
          ...(!promptDone ? [cursorBlock()] : []),
        )
      : null;

    const progressRow = Stack(
      {
        direction: "row",
        width: innerW,
        height: Math.round(small * 1.8),
        align: "center",
        gap: 2,
        pad: { bottom: 8 },
        opacity: progressOpacity,
      },
      Text({ fontFamily: MONO, size: small, color: C.muted }, "|"),
      Frame(
        { width: barTrackW, height: Math.round(small * 0.9) },
        Frame({
          x: 0,
          y: 0,
          width: barFillW,
          height: Math.round(small * 0.9),
          fill: C.soft,
        }),
      ),
      Text(
        { fontFamily: MONO, size: small, color: C.muted, tabularNums: true },
        ` ${pct.toFixed(2)}%|`,
      ),
    );

    const bottomBar = Stack(
      { direction: "column", width: innerW },
      Frame({ width: innerW, height: 1, fill: C.borderSoft }),
      Stack(
        {
          direction: "row",
          width: innerW,
          height: Math.round(fs * 1.9),
          align: "center",
          gap: 8,
          pad: { top: 8 },
        },
        chevronIcon(fs, C.text),
        cursorBlock(),
        Spacer(),
        Text({
          fontFamily: MONO,
          size: small,
          color: C.muted,
          runs: [
            { text: data.model, color: C.muted },
            { text: " · ", color: C.dim },
            { text: mode, color: C.muted },
          ],
        }),
      ),
    );

    return Frame(
      { id: "grok-build-terminal", width, height, fill: C.page, overflow: "hidden" },
      Frame(
        {
          id: "terminal-card",
          x: cardX,
          y: cardY,
          width: cardW,
          height: cardH,
          fill: C.page,
          border: `0.5px solid ${C.border}`,
          radius: 8,
          overflow: "hidden",
          shadow: { offsetX: 0, offsetY: 28, blur: 80, color: "rgba(0,0,0,0.65)" },
          motion: intro,
        },
        chromeNode,
        Frame(
          {
            id: "terminal-body",
            x: 0,
            y: chromeH,
            width: cardW,
            height: bodyH,
            overflow: "hidden",
          },
          Stack(
            {
              direction: "column",
              width: cardW,
              height: bodyH,
              pad: { x: bodyPadX, y: bodyPadY },
            },
            statusBar,
            promptRow,
            thoughtNode,
            planNode,
            agentsNode,
            Spacer(),
            progressRow,
            bottomBar,
          ),
        ),
      ),
    );
  },
});
