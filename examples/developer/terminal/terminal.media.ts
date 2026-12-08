// Terminal — scriptable CLI demo with ANSI colors, shell syntax highlighting, and auto-resolved timing.

import { video, Frame, Stack, googleFont, type RenderContext } from "@foxworth/superimg";
import { Terminal, resolveTheme, terminal, type CodeTheme, type TerminalTimeline, type ThemeInput } from "@foxworth/superimg/code";

export interface TerminalCommand {
  prompt: string;
  command: string;
  output: string;
  outputDelay: number;
}

export interface TerminalVideoData extends Record<string, unknown> {
  commands: TerminalCommand[];
  title: string;
  theme: "dark" | "light" | "matrix" | "ubuntu";
  fontSize: "small" | "medium" | "large";
}

const MATRIX_THEME: CodeTheme = {
  ...resolveTheme("tokyo-night"),
  name: "matrix",
  background: "#050B06",
  surface: "#0B160D",
  border: "#18391E",
  foreground: "#4ADE80",
  muted: "#2E7D4A",
  accent: "#22C55E",
};

const UBUNTU_THEME: CodeTheme = {
  ...resolveTheme("tokyo-night"),
  name: "ubuntu",
  background: "#300A24",
  surface: "#3E1130",
  border: "#5B2148",
  foreground: "#EEEEEC",
  muted: "#B691A9",
  accent: "#E95420",
};

const THEME_MAP: Record<string, ThemeInput> = {
  dark: "tokyo-night",
  light: "github-light",
  matrix: MATRIX_THEME,
  ubuntu: UBUNTU_THEME,
};

const FONT_SIZE_MAP: Record<string, number> = {
  small: 22,
  medium: 28,
  large: 34,
};

const sessionCache = new WeakMap<object, TerminalTimeline>();

function buildSession(data: TerminalVideoData): TerminalTimeline {
  const cached = sessionCache.get(data);
  if (cached) return cached;
  const theme = THEME_MAP[data.theme] ?? "tokyo-night";
  const tape = terminal.tape({
    theme,
    title: data.title || "Terminal",
    prompt: "$ ",
    wpm: 165,
    seed: "terminal-demo",
  });
  tape.wait("0.25s");
  for (const cmd of data.commands ?? []) {
    const delay = Number.isFinite(cmd.outputDelay) ? Math.max(0, cmd.outputDelay) : 0.25;
    tape.run(cmd.command, {
      prompt: cmd.prompt ?? "$ ",
      output: cmd.output || undefined,
      outputDelay: delay,
      lineDelay: "0.08s",
    });
    tape.wait("0.45s");
  }
  tape.hold("0.7s");
  sessionCache.set(data, tape);
  return tape;
}

export default video<TerminalVideoData>({
  fonts: [googleFont("JetBrains+Mono:wght@400;700")],
  editions: {
    square: { size: { width: 1080, height: 1080 } },
    portrait: { size: { width: 1080, height: 1920 } },
  },
  sample: {
    title: "Terminal",
    commands: [
      {
        prompt: "$ ",
        command: "npm install @acme/cli",
        output: "\x1b[32madded 42 packages\x1b[0m in \x1b[36m2.3s\x1b[0m",
        outputDelay: 0.4,
      },
      {
        prompt: "$ ",
        command: "acme init my-project --ts",
        output: "\x1b[32m✓\x1b[0m Created \x1b[1mmy-project\x1b[0m\n\x1b[32m✓\x1b[0m Installed dependencies\n\x1b[32m✓\x1b[0m Ready to go!",
        outputDelay: 0.35,
      },
    ],
    theme: "dark",
    fontSize: "medium",
  },
  resolve({ data }) {
    return buildSession(data as TerminalVideoData).resolve();
  },
  render(ctx: RenderContext<TerminalVideoData>) {
    const { width, height, data, timeline } = ctx;
    const session = buildSession(data);
    const theme = THEME_MAP[data.theme] ?? "tokyo-night";
    const fontSize = FONT_SIZE_MAP[data.fontSize] ?? 28;
    const padX = Math.round(width * 0.06);
    const winW = Math.min(1440, width - padX * 2);
    const winH = Math.round(Math.min(height - 160, 660));

    return Frame(
      { id: "stage", width, height, fill: data.theme === "light" ? "#E2E8F0" : "#0F1117" },
      Stack(
        { width: "fill", height: "fill", align: "center", justify: "center", pad: { x: padX, y: 60 } },
        Terminal({
          id: "terminal-window",
          source: session,
          at: timeline.seconds,
          theme,
          title: data.title || "Terminal",
          width: winW,
          height: winH,
          fontSize,
          chrome: "window",
          measurer: ctx.measureText,
        }),
      ),
    );
  },
});
