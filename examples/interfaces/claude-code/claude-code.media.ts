import {
  define,
  Fill,
  Frame,
  googleFont,
  layoutTimeline,
  Stack,
  Text,
  Vector,
  vector,
  type MediaMotionValue,
  type MediaNode,
  type RenderContext,
} from "@foxworth/superimg";

/** Diff line inside an edit event. */
export interface ClaudeCodeDiffLine {
  kind: "context" | "del" | "add";
  num: string;
  text: string;
}

export interface ClaudeCodeTodo {
  text: string;
  status: "done" | "active" | "pending";
}

/**
 * Programmable transcript events — any length, any order.
 * Pass a different `events` array (hand-authored or LLM-generated) and duration scales via resolve().
 */
export type ClaudeCodeEvent =
  | { type: "assistant"; text: string }
  | { type: "tool"; name: string; args: string; result: string }
  | { type: "todos"; items: ClaudeCodeTodo[] }
  | { type: "edit"; file: string; diff: ClaudeCodeDiffLine[] }
  | { type: "permission"; file: string; options: string[]; selected?: number }
  | { type: "spinner"; verbs: string[]; tokens: string; seconds?: number };

export interface ClaudeCodeData extends Record<string, unknown> {
  windowTitle: string;
  version: string;
  cwd: string;
  tip: string;
  prompt: string;
  inputPlaceholder: string;
  statusLeft: string;
  statusRight: string;
  events: ClaudeCodeEvent[];
}

const MONO = "'JetBrains Mono', 'SF Mono', ui-monospace, Menlo, Consolas, monospace";

const C = {
  page: "#0e0d0b",
  terminal: "#161513",
  chrome: "#1f1e1b",
  border: "#33312d",
  borderBright: "#4a4740",
  text: "#d6d3cc",
  soft: "#a8a49b",
  muted: "#8a867d",
  dim: "#7d7a72",
  accent: "#d97757",
  selected: "#2b2926",
  diffHeader: "#1c1b18",
  delBg: "#3a1f1c",
  delText: "#e07a6a",
  addBg: "#1e3020",
  addText: "#8fc47a",
  done: "#7fae6a",
  trafficRed: "#e05c48",
  trafficYellow: "#e0a840",
  trafficGreen: "#4fa85c",
};

/** Window settle only — chat content starts after this phase ends. */
const BOOT_S = 1.35;
const SUBMIT_S = 0.6;
const TYPE_MIN_S = 0.9;
const TYPE_CHARS_PER_SEC = 32;
const ASSIST_CHARS_PER_SEC = 50;

function preserveSpaces(value: string): string {
  return value.replace(/ /g, "\u00a0");
}

function typeSeconds(prompt: string): number {
  return Math.max(TYPE_MIN_S, prompt.length / TYPE_CHARS_PER_SEC);
}

/** Seconds for one event — pure, deterministic. Tuned near the original fixed phases. */
export function estimateEventSeconds(e: ClaudeCodeEvent): number {
  switch (e.type) {
    case "assistant":
      return Math.max(0.55, e.text.length / ASSIST_CHARS_PER_SEC + 0.25);
    case "tool":
      return 0.9;
    case "todos":
      return 0.5 + e.items.length * 0.28;
    case "edit":
      return 0.5 + e.diff.length * 0.24;
    case "permission":
      return 0.6 + e.options.length * 0.45;
    case "spinner":
      return e.seconds ?? 2.3;
    default: {
      const _x: never = e;
      return _x;
    }
  }
}

/** Pure timeline: same call for resolve() and render() via std.layoutTimeline. */
export function buildTimeline(data: ClaudeCodeData) {
  const segments: Record<string, number> = {
    boot: BOOT_S,
    type: typeSeconds(data.prompt),
    submit: SUBMIT_S,
  };
  for (let i = 0; i < data.events.length; i++) {
    segments[`event_${i}`] = estimateEventSeconds(data.events[i]!);
  }
  // Leave the last result readable even when the final event is a short tool call.
  segments.hold = 1.6;
  return layoutTimeline(segments);
}

type Enter = (p: number) => { p: number; motion: MediaMotionValue };
type Win = (p: number, start: number, span: number) => number;

function bulletIcon(fs: number): MediaNode {
  const d = fs * 0.44;
  return Frame(
    { width: fs * 0.72, height: fs * 1.55 },
    Frame({
      x: 1,
      y: (fs * 1.55 - d) / 2,
      width: d,
      height: d,
      radius: d / 2,
      fill: C.accent,
    }),
  );
}

function sparkleIcon(fs: number): MediaNode {
  const s = fs * 0.75;
  return Frame(
    { width: fs * 0.85, height: fs * 1.55 },
    Vector(
      {
        x: 0,
        y: (fs * 1.55 - s) / 2,
        width: s,
        height: s,
        viewBox: { x: 0, y: 0, width: 16, height: 16 },
      },
      vector.path({
        d: "M8 1.5V14.5M2.4 4.75L13.6 11.25M13.6 4.75L2.4 11.25",
        fill: "none",
        stroke: C.accent,
        strokeWidth: 1.8,
        strokeLinecap: "round",
      }),
    ),
  );
}

function branchIcon(fs: number): MediaNode {
  const s = fs * 0.72;
  return Frame(
    { width: fs * 1.15, height: fs * 1.5 },
    Vector(
      {
        x: fs * 0.25,
        y: (fs * 1.5 - s) / 2 - 1,
        width: s,
        height: s,
        viewBox: { x: 0, y: 0, width: 16, height: 16 },
      },
      vector.path({
        d: "M4 2V11H13",
        fill: "none",
        stroke: C.muted,
        strokeWidth: 1.5,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      }),
    ),
  );
}

function checkboxIcon(fs: number, checked: boolean, color: string): MediaNode {
  const s = fs * 0.62;
  return Frame(
    { width: fs * 0.85, height: fs * 1.5 },
    Vector(
      {
        x: 0,
        y: (fs * 1.5 - s) / 2,
        width: s,
        height: s,
        viewBox: { x: 0, y: 0, width: 16, height: 16 },
      },
      vector.rect({
        x: 2,
        y: 2,
        width: 12,
        height: 12,
        rx: 2,
        fill: "none",
        stroke: color,
        strokeWidth: 1.6,
      }),
      ...(checked
        ? [
            vector.path({
              d: "M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5",
              fill: "none",
              stroke: color,
              strokeWidth: 1.6,
              strokeLinecap: "round",
            }),
          ]
        : []),
    ),
  );
}

function chevronRightIcon(fs: number, color: string): MediaNode {
  const s = fs * 0.6;
  return Frame(
    { width: fs * 0.8, height: fs * 1.5 },
    Vector(
      {
        x: 0,
        y: (fs * 1.5 - s) / 2,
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

function renderAssistantEvent(
  p: number,
  ev: Extract<ClaudeCodeEvent, { type: "assistant" }>,
  win: Win,
  fs: number,
  innerW: number,
): MediaNode | null {
  if (p <= 0) return null;
  const chars = Math.floor(win(p, 0, 0.85) * ev.text.length);
  if (chars <= 0) return null;
  const textW = Math.max(120, innerW - fs * 0.9);
  return Stack(
    {
      direction: "row",
      width: innerW,
      align: "start",
      gap: fs * 0.15,
      pad: { bottom: fs * 0.5 },
    },
    bulletIcon(fs),
    Frame(
      { width: textW },
      Text(
        { fontFamily: MONO, size: fs, lineHeight: 1.55, color: C.text, maxWidth: textW },
        ev.text.slice(0, chars),
      ),
    ),
  );
}

function renderToolEvent(
  p: number,
  ev: Extract<ClaudeCodeEvent, { type: "tool" }>,
  enter: Enter,
  win: Win,
  fs: number,
  innerW: number,
): MediaNode | null {
  const call = enter(win(p, 0, 0.35));
  const result = enter(win(p, 0.35, 0.4));
  if (call.p <= 0) return null;
  const textW = Math.max(120, innerW - fs * 0.9);

  return Stack(
    { direction: "column", width: innerW, pad: { bottom: fs * 0.5 } },
    Stack(
      {
        direction: "row",
        width: innerW,
        align: "start",
        gap: fs * 0.15,
        pad: { bottom: fs * 0.08 },
        motion: call.motion,
      },
      bulletIcon(fs),
      Frame(
        { width: textW },
        Text({
          fontFamily: MONO,
          size: fs,
          lineHeight: 1.55,
          color: C.text,
          maxWidth: textW,
          runs: [
            { text: ev.name, color: C.text, weight: 500 },
            { text: `(${ev.args})`, color: C.muted },
          ],
        }),
      ),
    ),
    Stack(
      {
        direction: "row",
        width: innerW,
        height: Math.round(fs * 1.55),
        align: "center",
        gap: fs * 0.25,
        pad: { left: fs * 0.45 },
        opacity: result.p,
      },
      branchIcon(fs),
      Text(
        {
          fontFamily: MONO,
          size: fs,
          lineHeight: 1.5,
          color: C.muted,
          maxWidth: Math.max(120, innerW - fs * 2),
        },
        ev.result,
      ),
    ),
  );
}

function renderTodosEvent(
  p: number,
  ev: Extract<ClaudeCodeEvent, { type: "todos" }>,
  enter: Enter,
  win: Win,
  fs: number,
  innerW: number,
): MediaNode | null {
  const block = enter(win(p, 0, 0.25));
  if (block.p <= 0) return null;

  const rows = ev.items.map((todo, i) => {
    const checked = todo.status === "done" && win(p, 0.3 + i * 0.28, 0.12) >= 1;
    const iconColor = checked ? C.done : todo.status === "pending" ? C.muted : C.text;
    const textColor = checked ? C.dim : todo.status === "pending" ? C.muted : C.text;
    const labelText = Text(
      { fontFamily: MONO, size: fs, lineHeight: 1.5, color: textColor },
      todo.text,
    );
    const labelNode = checked
      ? Frame(
          {},
          labelText,
          Frame({
            x: 0,
            y: fs * 0.78,
            width: "fill",
            height: 1.5,
            fill: C.dim,
          }),
        )
      : labelText;

    return Stack(
      {
        direction: "row",
        width: innerW,
        height: Math.round(fs * 1.55),
        align: "center",
        gap: fs * 0.25,
        pad: { left: fs * 0.45 },
      },
      i === 0 ? branchIcon(fs) : Frame({ width: fs * 1.15, height: fs * 1.5 }),
      checkboxIcon(fs, checked, iconColor),
      labelNode,
    );
  });

  return Stack(
    {
      direction: "column",
      width: innerW,
      pad: { bottom: fs * 0.5 },
      motion: block.motion,
    },
    Stack(
      { direction: "row", width: innerW, height: Math.round(fs * 1.6), align: "center", gap: fs * 0.15 },
      bulletIcon(fs),
      Text({ fontFamily: MONO, size: fs, weight: 500, lineHeight: 1.55, color: C.text }, "Update Todos"),
    ),
    ...rows,
  );
}

function renderEditEvent(
  p: number,
  ev: Extract<ClaudeCodeEvent, { type: "edit" }>,
  enter: Enter,
  win: Win,
  fs: number,
  innerW: number,
): MediaNode | null {
  const head = enter(win(p, 0, 0.2));
  if (head.p <= 0) return null;

  const boxW = innerW - 2;
  const lineH = Math.round(fs * 1.58);
  const diffRows: MediaNode[] = [];

  for (let i = 0; i < ev.diff.length; i++) {
    const line = ev.diff[i]!;
    const row = win(p, 0.18 + i * 0.09, 0.1);
    if (row <= 0) continue;
    const bg = line.kind === "del" ? C.delBg : line.kind === "add" ? C.addBg : undefined;
    const fg = line.kind === "del" ? C.delText : line.kind === "add" ? C.addText : C.muted;
    const padSpace = line.kind === "context" ? "\u00a0\u00a0" : "\u00a0";

    diffRows.push(
      Stack(
        {
          direction: "row",
          width: boxW - 2,
          height: lineH,
          align: "center",
          ...(bg ? { fill: bg } : {}),
          pad: { x: fs * 0.45 },
        },
        Text(
          { fontFamily: MONO, size: fs, lineHeight: 1.55, color: C.dim },
          preserveSpaces(`  ${line.num}`) + padSpace,
        ),
        Text(
          { fontFamily: MONO, size: fs, lineHeight: 1.55, color: fg },
          preserveSpaces(line.text),
        ),
      ),
    );
  }

  return Stack(
    { direction: "column", width: innerW, pad: { bottom: fs * 0.5 } },
    Stack(
      {
        direction: "row",
        width: innerW,
        height: Math.round(fs * 1.65),
        align: "center",
        gap: fs * 0.15,
        pad: { bottom: fs * 0.12 },
        motion: head.motion,
      },
      bulletIcon(fs),
      Text({
        fontFamily: MONO,
        size: fs,
        lineHeight: 1.55,
        color: C.text,
        runs: [
          { text: "Update", color: C.text, weight: 500 },
          { text: `(${ev.file})`, color: C.muted },
        ],
      }),
    ),
    Frame(
      {
        width: boxW,
        border: `1px solid ${C.border}`,
        radius: 4,
        overflow: "hidden",
        opacity: head.p,
      },
      Stack(
        { direction: "column", width: boxW },
        Frame(
          {
            width: boxW,
            fill: C.diffHeader,
            pad: { x: fs * 0.45, y: fs * 0.16 },
          },
          Text({ fontFamily: MONO, size: fs, lineHeight: 1.5, color: C.muted }, ev.file),
        ),
        Frame({ width: boxW, height: 1, fill: C.border }),
        Stack(
          { direction: "column", width: boxW, pad: { y: fs * 0.16 } },
          ...diffRows,
        ),
      ),
    ),
  );
}

function renderPermissionEvent(
  p: number,
  ev: Extract<ClaudeCodeEvent, { type: "permission" }>,
  enter: Enter,
  win: Win,
  fs: number,
  innerW: number,
): MediaNode | null {
  const box = enter(win(p, 0, 0.22));
  if (box.p <= 0) return null;
  const selectedIdx = ev.selected ?? 0;
  const padX = fs * 0.55;
  const contentW = innerW - padX * 2;

  const optionRows = ev.options.map((option, i) => {
    const selected = i === selectedIdx;
    return Stack(
      {
        direction: "row",
        width: contentW,
        height: Math.round(fs * 1.65),
        align: "center",
        gap: fs * 0.12,
        ...(selected ? { fill: C.selected } : {}),
        radius: 3,
        pad: { x: fs * 0.28, y: 2 },
      },
      selected ? chevronRightIcon(fs, C.accent) : Frame({ width: fs * 0.8, height: fs * 1.5 }),
      Text(
        {
          fontFamily: MONO,
          size: fs,
          lineHeight: 1.55,
          color: selected ? C.accent : C.text,
        },
        option,
      ),
    );
  });

  return Stack(
    { direction: "column", width: innerW, pad: { bottom: fs * 0.5 }, motion: box.motion },
    Stack(
      {
        direction: "column",
        width: innerW,
        border: `1px solid ${C.accent}`,
        radius: 6,
        pad: { x: padX, y: fs * 0.42 },
        gap: 2,
      },
      Frame(
        { pad: { bottom: fs * 0.28 } },
        Text({
          fontFamily: MONO,
          size: fs,
          lineHeight: 1.55,
          color: C.text,
          runs: [
            { text: "Do you want to make this edit to ", color: C.text },
            { text: ev.file, color: C.accent, weight: 500 },
            { text: "?", color: C.text },
          ],
        }),
      ),
      ...optionRows,
    ),
  );
}

function renderSpinnerEvent(
  p: number,
  ev: Extract<ClaudeCodeEvent, { type: "spinner" }>,
  enter: Enter,
  win: Win,
  timelineSeconds: number,
  phaseSeconds: number,
  fs: number,
  innerW: number,
): MediaNode | null {
  const spin = enter(win(p, 0, 0.12));
  if (spin.p <= 0) return null;
  const localSec = p * phaseSeconds;
  const verb = ev.verbs[Math.floor(localSec / 0.7) % ev.verbs.length] ?? ev.verbs[0] ?? "Working…";
  const elapsed = Math.floor(timelineSeconds);

  return Stack(
    {
      direction: "row",
      width: innerW,
      height: Math.round(fs * 2.05),
      align: "center",
      gap: fs * 0.2,
      pad: { bottom: fs * 0.5 },
      motion: spin.motion,
    },
    sparkleIcon(fs),
    Text({
      fontFamily: MONO,
      size: fs,
      lineHeight: 1.55,
      color: C.muted,
      runs: [
        { text: verb, color: C.accent },
        { text: ` (${elapsed}s · ${ev.tokens} · esc to interrupt)`, color: C.muted },
      ],
    }),
  );
}

const SAMPLE_EVENTS: ClaudeCodeEvent[] = [
  {
    type: "assistant",
    text: "I'll read the current middleware first, then find every call site.",
  },
  {
    type: "tool",
    name: "Read",
    args: "src/middleware/auth.ts",
    result: "Read 148 lines (ctrl+o to expand)",
  },
  {
    type: "tool",
    name: "Grep",
    args: 'pattern: "sessionStore", glob: "src/**/*.ts"',
    result: "Found 6 matches across 4 files",
  },
  {
    type: "todos",
    items: [
      { text: "Read current auth middleware", status: "done" },
      { text: "Locate all sessionStore call sites", status: "done" },
      { text: "Swap resolver to SessionStore.get()", status: "active" },
      { text: "Update tests in auth.test.ts", status: "pending" },
    ],
  },
  {
    type: "edit",
    file: "src/middleware/auth.ts",
    diff: [
      { kind: "context", num: "41", text: "export async function requireAuth(c: Context) {" },
      { kind: "del", num: "42", text: "-   const raw = c.req.header('cookie')" },
      { kind: "del", num: "43", text: "-   const session = await legacyStore.parse(raw)" },
      { kind: "add", num: "42", text: "+   const session = await sessionStore.get(c, {" },
      { kind: "add", num: "43", text: "+     rolling: true," },
      { kind: "add", num: "44", text: "+   })" },
      { kind: "context", num: "45", text: "  if (!session) return c.redirect('/login')" },
    ],
  },
  {
    type: "permission",
    file: "auth.ts",
    options: [
      "1. Yes",
      "2. Yes, allow all edits during this session (shift+tab)",
      "3. No, and tell Claude what to do differently (esc)",
    ],
  },
  {
    type: "spinner",
    verbs: ["Percolating…", "Cogitating…", "Simmering…", "Ruminating…", "Noodling…", "Marinating…"],
    tokens: "↑ 3.4k tokens",
    seconds: 2.3,
  },
];

export default define<ClaudeCodeData>({
  sample: {
    windowTitle: "dev@workstation: ~/projects/product-demo — claude",
    version: "2.1.4",
    cwd: "/workspace/product-demo",
    tip: "Use # to memorize shortcuts and preferences in CLAUDE.md",
    prompt: "refactor the auth middleware to use the new session store",
    inputPlaceholder: 'Try "run the auth tests and fix what breaks"',
    statusLeft: "? for shortcuts",
    statusRight: "⏵⏵ accept edits on · Opus 4.8 · 41% context left",
    events: SAMPLE_EVENTS,
  },
  config: {
    width: 1920,
    height: 1080,
    fps: 30,
    // Fallback for AST discovery (must look animated). resolve() overrides per events[].
    duration: "14s",
    fonts: [googleFont("JetBrains+Mono:wght@400;500;600")],
  },
  resolve({ data }) {
    const { totalSeconds, phases } = buildTimeline(data);
    return {
      duration: `${totalSeconds}s`,
      phases,
    };
  },
  render(ctx: RenderContext<ClaudeCodeData>) {
    const { std, width, height, data, timeline } = ctx;
    const { phases } = buildTimeline(data);
    const t = ctx.director(phases);

    const fs = 23;
    const small = fs * 0.92;
    const cardW = Math.min(width - 340, 1460);
    const cardH = Math.min(height - 180, 880);
    const cardX = Math.round((width - cardW) / 2);
    const cardY = Math.round((height - cardH) / 2);
    const bodyPadX = Math.round(fs * 0.7);
    const innerW = cardW - bodyPadX * 2;
    const chromeH = Math.round(fs * 0.34 * 2 + small * 1.55);
    const composerAreaH = Math.round(fs * 4.5);
    const bodyH = Math.max(0, cardH - chromeH - composerAreaH);

    // Card settles fully during boot; no transcript until type phase (after boot).
    const intro = t.motion({
      during: "boot",
      y: 22,
      scale: 0.992,
      at: "0s",
      for: "55%",
      exit: false,
      easing: "easeOutCubic",
    });
    const submitted = t.in("submit") > 0.05;
    const blink = std.text.cursor(timeline.seconds, 1 / 1.06) ? 1 : 0;
    // Hide composer/status until the window has settled (boot >= 55%).
    const settled = t.in("boot") >= 0.55 || t.in("type") > 0 || t.in("submit") > 0;

    const enter: Enter = (p) => {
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
    const win: Win = (p, start, span) => std.clamp01((p - start) / span);

    const bootP = t.in("boot");
    // Banner/tip only after card fade-in completes (second half of boot).
    const banner = enter(win(bootP, 0.58, 0.22));
    const tip = enter(win(bootP, 0.78, 0.18));

    const typedChars = Math.floor(std.clamp01(t.in("type") / 0.88) * data.prompt.length);
    const inputText = submitted ? "" : data.prompt.slice(0, typedChars);

    const submitP = t.in("submit");
    const promptLine = enter(win(submitP, 0, 0.4));

    const transcriptNodes: MediaNode[] = [];

    if (banner.p > 0) {
      transcriptNodes.push(
        Stack(
          { direction: "column", width: innerW, pad: { bottom: fs * 0.5 }, motion: banner.motion },
          Stack(
            {
              direction: "column",
              width: innerW,
              border: `1px solid ${C.borderBright}`,
              radius: 6,
              pad: { x: fs * 0.55, y: fs * 0.35 },
              gap: 2,
            },
            Stack(
              { direction: "row", height: Math.round(fs * 1.6), align: "center", gap: fs * 0.2 },
              sparkleIcon(fs),
              Text({
                fontFamily: MONO,
                size: fs,
                lineHeight: 1.55,
                color: C.text,
                runs: [
                  { text: "Welcome to ", color: C.text },
                  { text: "Claude Code ", color: C.accent },
                  { text: `v${data.version}`, color: C.muted },
                ],
              }),
            ),
            Frame(
              { pad: { top: fs * 0.2 } },
              Text(
                { fontFamily: MONO, size: fs, lineHeight: 1.55, color: C.muted },
                "/help for help, /status for your current setup",
              ),
            ),
            Text(
              { fontFamily: MONO, size: fs, lineHeight: 1.55, color: C.muted },
              `cwd: ${data.cwd}`,
            ),
          ),
        ),
      );
    }

    if (tip.p > 0) {
      transcriptNodes.push(
        Frame(
          { width: innerW, pad: { bottom: fs * 0.5 }, motion: tip.motion },
          Text(
            { fontFamily: MONO, size: fs, lineHeight: 1.55, color: C.muted, maxWidth: innerW },
            `* Tip: ${data.tip}`,
          ),
        ),
      );
    }

    if (promptLine.p > 0) {
      transcriptNodes.push(
        Frame(
          { width: innerW, pad: { bottom: fs * 0.5 }, motion: promptLine.motion },
          Text({
            fontFamily: MONO,
            size: fs,
            lineHeight: 1.55,
            color: C.soft,
            maxWidth: innerW,
            runs: [
              { text: "> ", color: C.muted },
              { text: data.prompt, color: C.soft },
            ],
          }),
        ),
      );
    }

    // t.in() is 0 before a phase, 0->1 during, and stays 1 after — stack-like stay.
    for (let i = 0; i < data.events.length; i++) {
      const ev = data.events[i]!;
      const p = t.in(`event_${i}`);
      if (p <= 0) continue;
      let node: MediaNode | null = null;
      switch (ev.type) {
        case "assistant":
          node = renderAssistantEvent(p, ev, win, fs, innerW);
          break;
        case "tool":
          node = renderToolEvent(p, ev, enter, win, fs, innerW);
          break;
        case "todos":
          node = renderTodosEvent(p, ev, enter, win, fs, innerW);
          break;
        case "edit":
          node = renderEditEvent(p, ev, enter, win, fs, innerW);
          break;
        case "permission":
          node = renderPermissionEvent(p, ev, enter, win, fs, innerW);
          break;
        case "spinner":
          node = renderSpinnerEvent(p, ev, enter, win, timeline.seconds, estimateEventSeconds(ev), fs, innerW);
          break;
        default: {
          const _x: never = ev;
          return _x;
        }
      }
      if (node) transcriptNodes.push(node);
    }

    const showPlaceholder = submitted || typedChars === 0;
    const dotD = Math.round(fs * 0.48);

    const chromeNode = Frame(
      { id: "chrome", width: cardW, height: chromeH, fill: C.chrome },
      Stack(
        {
          direction: "row",
          width: cardW,
          height: chromeH,
          align: "center",
          gap: fs * 0.36,
          pad: { x: fs * 0.55 },
        },
        Frame({ width: dotD, height: dotD, radius: dotD / 2, fill: C.trafficRed }),
        Frame({ width: dotD, height: dotD, radius: dotD / 2, fill: C.trafficYellow }),
        Frame({ width: dotD, height: dotD, radius: dotD / 2, fill: C.trafficGreen }),
        Frame(
          { pad: { left: fs * 0.36 } },
          Text({ fontFamily: MONO, size: small, color: C.muted }, data.windowTitle),
        ),
      ),
      Frame({ x: 0, y: chromeH - 1, width: cardW, height: 1, fill: C.border }),
    );

    const composerNode = Frame(
      {
        id: "composer",
        x: 0,
        y: chromeH + bodyH,
        width: cardW,
        height: composerAreaH,
        opacity: settled ? 1 : 0,
      },
      Stack(
        {
          direction: "column",
          width: cardW,
          height: composerAreaH,
          pad: { left: bodyPadX, right: bodyPadX, top: fs * 0.2, bottom: fs * 0.45 },
          gap: fs * 0.22,
        },
        Stack(
          {
            direction: "row",
            width: innerW,
            height: Math.round(fs * 2.0),
            align: "center",
            gap: fs * 0.36,
            border: `1px solid ${C.borderBright}`,
            radius: 6,
            pad: { x: fs * 0.55, y: fs * 0.2 },
          },
          Text({ fontFamily: MONO, size: fs, lineHeight: 1.5, color: C.accent }, ">"),
          ...(inputText.length > 0
            ? [
                Text(
                  { fontFamily: MONO, size: fs, lineHeight: 1.5, color: C.text },
                  preserveSpaces(inputText),
                ),
              ]
            : []),
          Frame({
            width: Math.round(fs * 0.55),
            height: Math.round(fs * 1.1),
            fill: C.text,
            opacity: blink,
          }),
          ...(showPlaceholder
            ? [
                Text(
                  { fontFamily: MONO, size: fs, lineHeight: 1.5, color: C.dim },
                  data.inputPlaceholder,
                ),
              ]
            : []),
        ),
        Stack(
          {
            direction: "row",
            width: innerW,
            height: Math.round(small * 1.55),
            align: "center",
            justify: "space-between",
            pad: { x: fs * 0.2 },
          },
          Text({ fontFamily: MONO, size: small, color: C.dim }, data.statusLeft),
          data.statusRight.startsWith("⏵⏵")
            ? Stack(
                { direction: "row", height: Math.round(small * 1.55), align: "center", gap: fs * 0.25 },
                Vector(
                  {
                    width: small * 0.95,
                    height: small * 0.7,
                    viewBox: { x: 0, y: 0, width: 18, height: 12 },
                  },
                  vector.path({ d: "M1 1.5L8 6L1 10.5ZM9.5 1.5L16.5 6L9.5 10.5Z", fill: C.dim }),
                ),
                Text(
                  { fontFamily: MONO, size: small, color: C.dim },
                  data.statusRight.slice(2).trimStart(),
                ),
              )
            : Text({ fontFamily: MONO, size: small, color: C.dim }, data.statusRight),
        ),
      ),
    );

    return Frame(
      { id: "claude-code-terminal", width, height, overflow: "hidden" },
      Fill({
        gradient: {
          kind: "radial",
          at: "50% 0%",
          stops: ["#1a1815 0%", `${C.page} 62%`],
        },
      }),
      Frame(
        {
          id: "terminal-card",
          x: cardX,
          y: cardY,
          width: cardW,
          height: cardH,
          fill: C.terminal,
          border: `1px solid ${C.border}`,
          radius: 10,
          overflow: "hidden",
          shadow: { offsetX: 0, offsetY: 30, blur: 90, color: "rgba(0,0,0,0.55)" },
          motion: intro,
        },
        chromeNode,
        Frame(
          {
            id: "transcript-viewport",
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
              justify: "end",
              pad: { left: bodyPadX, right: bodyPadX, top: fs * 0.6 },
            },
            ...transcriptNodes,
          ),
        ),
        composerNode,
      ),
    );
  },
});
