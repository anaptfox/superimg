//! Theme registry for `@foxworth/superimg/code`.
//!
//! Every built-in theme fills every `CodeTheme` slot (including the optional
//! token slots) and a 16-color ANSI palette. All colors are opaque `#rrggbb`, so
//! DOM, SVG rasterizers, and native DisplayList players read them identically.

import type { CodeTheme, ThemeInput, ThemeName, TokenKind } from "./types.js";

const DEFAULT_THEME: ThemeName = "tokyo-night";

type Tokens = Required<CodeTheme["tokens"]>;

interface ThemeDefinition extends Omit<CodeTheme, "tokens" | "ansi"> {
  readonly tokens: Tokens;
  readonly ansi: readonly string[];
}

function define(theme: ThemeDefinition): CodeTheme {
  return Object.freeze({
    ...theme,
    tokens: Object.freeze({ ...theme.tokens }),
    ansi: Object.freeze([...theme.ansi]),
  });
}

/** Split a space-separated list of 16 colors: black..white, then bright black..bright white. */
function ansi(colors: string): string[] {
  return colors.split(" ");
}

export const THEMES: Readonly<Record<ThemeName, CodeTheme>> = Object.freeze({
  "tokyo-night": define({
    name: "tokyo-night", appearance: "dark",
    background: "#1a1b26", foreground: "#c0caf5", surface: "#16161e", border: "#292e42",
    gutter: "#3b4261", gutterActive: "#737aa2", selection: "#283457", lineHighlight: "#292e42",
    cursor: "#c0caf5", accent: "#7aa2f7",
    diffAddBg: "#20303b", diffAddBorder: "#449dab", diffDelBg: "#37222c", diffDelBorder: "#914c54",
    error: "#f7768e", warning: "#e0af68", info: "#0db9d7",
    tokens: {
      keyword: "#9d7cd8", control: "#bb9af7", type: "#2ac3de", function: "#7aa2f7",
      property: "#73daca", variable: "#c0caf5", string: "#9ece6a", template: "#9ece6a",
      number: "#ff9e64", boolean: "#ff9e64", comment: "#565f89", operator: "#89ddff",
      punctuation: "#a9b1d6", tag: "#f7768e", attr: "#bb9af7", decorator: "#e0af68",
      regex: "#b4f9f8", diffAdd: "#9ece6a", diffDel: "#f7768e", diffHunk: "#7dcfff",
    },
    ansi: ansi("#15161e #f7768e #9ece6a #e0af68 #7aa2f7 #bb9af7 #7dcfff #a9b1d6 #414868 #ff899d #9fe044 #faba4a #8db0ff #c7a9ff #a4daff #c0caf5"),
  }),
  "catppuccin-mocha": define({
    name: "catppuccin-mocha", appearance: "dark",
    background: "#1e1e2e", foreground: "#cdd6f4", surface: "#181825", border: "#313244",
    gutter: "#6c7086", gutterActive: "#b4befe", selection: "#45475a", lineHighlight: "#2a2b3c",
    cursor: "#f5e0dc", accent: "#cba6f7",
    diffAddBg: "#364143", diffAddBorder: "#a6e3a1", diffDelBg: "#443244", diffDelBorder: "#f38ba8",
    error: "#f38ba8", warning: "#f9e2af", info: "#89dceb",
    tokens: {
      keyword: "#cba6f7", control: "#cba6f7", type: "#f9e2af", function: "#89b4fa",
      property: "#b4befe", variable: "#cdd6f4", string: "#a6e3a1", template: "#a6e3a1",
      number: "#fab387", boolean: "#fab387", comment: "#9399b2", operator: "#89dceb",
      punctuation: "#9399b2", tag: "#89b4fa", attr: "#f9e2af", decorator: "#fab387",
      regex: "#f5c2e7", diffAdd: "#a6e3a1", diffDel: "#f38ba8", diffHunk: "#89dceb",
    },
    ansi: ansi("#45475a #f38ba8 #a6e3a1 #f9e2af #89b4fa #f5c2e7 #94e2d5 #bac2de #585b70 #f38ba8 #a6e3a1 #f9e2af #89b4fa #f5c2e7 #94e2d5 #a6adc8"),
  }),
  "catppuccin-latte": define({
    name: "catppuccin-latte", appearance: "light",
    background: "#eff1f5", foreground: "#4c4f69", surface: "#e6e9ef", border: "#ccd0da",
    gutter: "#8c8fa1", gutterActive: "#7287fd", selection: "#bcc0cc", lineHighlight: "#e4e6ec",
    cursor: "#dc8a78", accent: "#8839ef",
    diffAddBg: "#d4e6d5", diffAddBorder: "#40a02b", diffDelBg: "#eacfd8", diffDelBorder: "#d20f39",
    error: "#d20f39", warning: "#df8e1d", info: "#04a5e5",
    tokens: {
      keyword: "#8839ef", control: "#8839ef", type: "#df8e1d", function: "#1e66f5",
      property: "#7287fd", variable: "#4c4f69", string: "#40a02b", template: "#40a02b",
      number: "#fe640b", boolean: "#fe640b", comment: "#7c7f93", operator: "#04a5e5",
      punctuation: "#7c7f93", tag: "#1e66f5", attr: "#df8e1d", decorator: "#fe640b",
      regex: "#ea76cb", diffAdd: "#40a02b", diffDel: "#d20f39", diffHunk: "#04a5e5",
    },
    ansi: ansi("#5c5f77 #d20f39 #40a02b #df8e1d #1e66f5 #ea76cb #179299 #acb0be #6c6f85 #d20f39 #40a02b #df8e1d #1e66f5 #ea76cb #179299 #bcc0cc"),
  }),
  "rose-pine": define({
    name: "rose-pine", appearance: "dark",
    background: "#191724", foreground: "#e0def4", surface: "#1f1d2e", border: "#26233a",
    gutter: "#524f67", gutterActive: "#908caa", selection: "#403d52", lineHighlight: "#21202e",
    cursor: "#e0def4", accent: "#c4a7e7",
    diffAddBg: "#252d38", diffAddBorder: "#9ccfd8", diffDelBg: "#37202f", diffDelBorder: "#eb6f92",
    error: "#eb6f92", warning: "#f6c177", info: "#9ccfd8",
    tokens: {
      keyword: "#31748f", control: "#31748f", type: "#9ccfd8", function: "#ebbcba",
      property: "#9ccfd8", variable: "#e0def4", string: "#f6c177", template: "#f6c177",
      number: "#f6c177", boolean: "#ebbcba", comment: "#6e6a86", operator: "#908caa",
      punctuation: "#908caa", tag: "#9ccfd8", attr: "#c4a7e7", decorator: "#c4a7e7",
      regex: "#ebbcba", diffAdd: "#9ccfd8", diffDel: "#eb6f92", diffHunk: "#c4a7e7",
    },
    ansi: ansi("#26233a #eb6f92 #31748f #f6c177 #9ccfd8 #c4a7e7 #ebbcba #e0def4 #6e6a86 #eb6f92 #31748f #f6c177 #9ccfd8 #c4a7e7 #ebbcba #e0def4"),
  }),
  "gruvbox-dark": define({
    name: "gruvbox-dark", appearance: "dark",
    background: "#282828", foreground: "#ebdbb2", surface: "#1d2021", border: "#3c3836",
    gutter: "#7c6f64", gutterActive: "#fabd2f", selection: "#504945", lineHighlight: "#3c3836",
    cursor: "#ebdbb2", accent: "#fe8019",
    diffAddBg: "#32361a", diffAddBorder: "#98971a", diffDelBg: "#3c1f1e", diffDelBorder: "#cc241d",
    error: "#fb4934", warning: "#fabd2f", info: "#83a598",
    tokens: {
      keyword: "#fb4934", control: "#fb4934", type: "#fabd2f", function: "#b8bb26",
      property: "#83a598", variable: "#ebdbb2", string: "#b8bb26", template: "#b8bb26",
      number: "#d3869b", boolean: "#d3869b", comment: "#928374", operator: "#fe8019",
      punctuation: "#a89984", tag: "#8ec07c", attr: "#fabd2f", decorator: "#8ec07c",
      regex: "#fe8019", diffAdd: "#b8bb26", diffDel: "#fb4934", diffHunk: "#8ec07c",
    },
    ansi: ansi("#282828 #cc241d #98971a #d79921 #458588 #b16286 #689d6a #a89984 #928374 #fb4934 #b8bb26 #fabd2f #83a598 #d3869b #8ec07c #ebdbb2"),
  }),
  "vitesse-dark": define({
    name: "vitesse-dark", appearance: "dark",
    background: "#121212", foreground: "#dbd7ca", surface: "#181818", border: "#252525",
    gutter: "#4b4b49", gutterActive: "#bfbaaa", selection: "#2c2c2a", lineHighlight: "#181818",
    cursor: "#dbd7ca", accent: "#4d9375",
    diffAddBg: "#182420", diffAddBorder: "#4d9375", diffDelBg: "#2a1a1a", diffDelBorder: "#cb7676",
    error: "#cb7676", warning: "#d4976c", info: "#6394bf",
    tokens: {
      keyword: "#4d9375", control: "#4d9375", type: "#5da994", function: "#80a665",
      property: "#b8a965", variable: "#bd976a", string: "#c98a7d", template: "#c98a7d",
      number: "#4c9a91", boolean: "#4d9375", comment: "#758575", operator: "#cb7676",
      punctuation: "#666666", tag: "#4d9375", attr: "#bd976a", decorator: "#d4976c",
      regex: "#c4704f", diffAdd: "#80a665", diffDel: "#cb7676", diffHunk: "#6394bf",
    },
    ansi: ansi("#393a34 #cb7676 #4d9375 #e6cc77 #6394bf #d9739f #5eaab5 #dbd7ca #777777 #cb7676 #4d9375 #e6cc77 #6394bf #d9739f #5eaab5 #ffffff"),
  }),
  "vitesse-light": define({
    name: "vitesse-light", appearance: "light",
    background: "#ffffff", foreground: "#393a34", surface: "#f7f7f7", border: "#f0f0f0",
    gutter: "#b0b1ab", gutterActive: "#4e4f47", selection: "#e8e8e3", lineHighlight: "#f7f7f7",
    cursor: "#393a34", accent: "#1c6b48",
    diffAddBg: "#e3f1e9", diffAddBorder: "#1e754f", diffDelBg: "#f6e3e3", diffDelBorder: "#ab5959",
    error: "#ab5959", warning: "#a65e2b", info: "#296aa3",
    tokens: {
      keyword: "#1e754f", control: "#1e754f", type: "#2e8f82", function: "#59873a",
      property: "#998418", variable: "#b07d48", string: "#b56959", template: "#b56959",
      number: "#2f798a", boolean: "#1e754f", comment: "#a0ada0", operator: "#ab5959",
      punctuation: "#999999", tag: "#1e754f", attr: "#b07d48", decorator: "#a65e2b",
      regex: "#ab5e3f", diffAdd: "#59873a", diffDel: "#ab5959", diffHunk: "#296aa3",
    },
    ansi: ansi("#121212 #ab5959 #1e754f #bda437 #296aa3 #a13865 #2993a3 #dbd7ca #aaaaaa #ab5959 #1e754f #bda437 #296aa3 #a13865 #2993a3 #dddddd"),
  }),
  "one-dark-pro": define({
    name: "one-dark-pro", appearance: "dark",
    background: "#282c34", foreground: "#abb2bf", surface: "#21252b", border: "#3e4452",
    gutter: "#495162", gutterActive: "#abb2bf", selection: "#3e4451", lineHighlight: "#2c313c",
    cursor: "#528bff", accent: "#61afef",
    diffAddBg: "#2f3d34", diffAddBorder: "#98c379", diffDelBg: "#42323a", diffDelBorder: "#e06c75",
    error: "#e06c75", warning: "#e5c07b", info: "#61afef",
    tokens: {
      keyword: "#c678dd", control: "#c678dd", type: "#e5c07b", function: "#61afef",
      property: "#e06c75", variable: "#abb2bf", string: "#98c379", template: "#98c379",
      number: "#d19a66", boolean: "#d19a66", comment: "#7f848e", operator: "#56b6c2",
      punctuation: "#abb2bf", tag: "#e06c75", attr: "#d19a66", decorator: "#61afef",
      regex: "#56b6c2", diffAdd: "#98c379", diffDel: "#e06c75", diffHunk: "#56b6c2",
    },
    ansi: ansi("#3f4451 #e05561 #8cc265 #d18f52 #4aa5f0 #c162de #42b3c2 #d7dae0 #4f5666 #ff616e #a5e075 #f0a45d #4dc4ff #de73ff #4cd1e0 #e6e6e6"),
  }),
  "night-owl": define({
    name: "night-owl", appearance: "dark",
    background: "#011627", foreground: "#d6deeb", surface: "#01111d", border: "#122d42",
    gutter: "#4b6479", gutterActive: "#c5e4fd", selection: "#1d3b53", lineHighlight: "#0e293f",
    cursor: "#80a4c2", accent: "#82aaff",
    diffAddBg: "#0f3030", diffAddBorder: "#addb67", diffDelBg: "#2d1b2a", diffDelBorder: "#ef5350",
    error: "#ef5350", warning: "#ecc48d", info: "#82aaff",
    tokens: {
      keyword: "#c792ea", control: "#c792ea", type: "#ffcb8b", function: "#82aaff",
      property: "#80cbc4", variable: "#d6deeb", string: "#ecc48d", template: "#ecc48d",
      number: "#f78c6c", boolean: "#ff5874", comment: "#637777", operator: "#7fdbca",
      punctuation: "#d6deeb", tag: "#7fdbca", attr: "#addb67", decorator: "#82aaff",
      regex: "#5ca7e4", diffAdd: "#addb67", diffDel: "#ef5350", diffHunk: "#7fdbca",
    },
    ansi: ansi("#011627 #ef5350 #22da6e #addb67 #82aaff #c792ea #21c7a8 #ffffff #575656 #ef5350 #22da6e #ffeb95 #82aaff #c792ea #7fdbca #ffffff"),
  }),
  kanagawa: define({
    name: "kanagawa", appearance: "dark",
    background: "#1f1f28", foreground: "#dcd7ba", surface: "#16161d", border: "#363646",
    gutter: "#54546d", gutterActive: "#ff9e3b", selection: "#2d4f67", lineHighlight: "#2a2a37",
    cursor: "#c8c093", accent: "#7e9cd8",
    diffAddBg: "#2b3328", diffAddBorder: "#76946a", diffDelBg: "#43242b", diffDelBorder: "#c34043",
    error: "#e82424", warning: "#ff9e3b", info: "#658594",
    tokens: {
      keyword: "#957fb8", control: "#957fb8", type: "#7aa89f", function: "#7e9cd8",
      property: "#e6c384", variable: "#dcd7ba", string: "#98bb6c", template: "#98bb6c",
      number: "#d27e99", boolean: "#ffa066", comment: "#727169", operator: "#c0a36e",
      punctuation: "#9cabca", tag: "#e6c384", attr: "#7fb4ca", decorator: "#ffa066",
      regex: "#c0a36e", diffAdd: "#98bb6c", diffDel: "#e46876", diffHunk: "#7fb4ca",
    },
    ansi: ansi("#090618 #c34043 #76946a #c0a36e #7e9cd8 #957fb8 #6a9589 #c8c093 #727169 #e82424 #98bb6c #e6c384 #7fb4ca #938aa9 #7aa89f #dcd7ba"),
  }),
  "midnight": define({
    name: "midnight", appearance: "dark",
    background: "#0b0f19", foreground: "#ece6e2", surface: "#121826", border: "#222b3d",
    gutter: "#444c5e", gutterActive: "#9cdceb", selection: "#1f3a55", lineHighlight: "#151d2e",
    cursor: "#ffff00", accent: "#58c4dd",
    diffAddBg: "#16291f", diffAddBorder: "#83c167", diffDelBg: "#2e181c", diffDelBorder: "#fc6255",
    error: "#fc6255", warning: "#f7d96f", info: "#58c4dd",
    tokens: {
      keyword: "#58c4dd", control: "#9a72ac", type: "#5cd0b3", function: "#f7d96f",
      property: "#9cdceb", variable: "#ece6e2", string: "#83c167", template: "#a6cf8c",
      number: "#f0ac5f", boolean: "#d147bd", comment: "#6b7589", operator: "#ff8c82",
      punctuation: "#a3adbf", tag: "#58c4dd", attr: "#f7d96f", decorator: "#d147bd",
      regex: "#5cd0b3", diffAdd: "#83c167", diffDel: "#fc6255", diffHunk: "#9a72ac",
    },
    ansi: ansi("#222b3d #fc6255 #83c167 #f7d96f #58c4dd #9a72ac #5cd0b3 #bbbbbb #6b7589 #ff8080 #a6cf8c #ffff00 #9cdceb #b189c6 #acead7 #ffffff"),
  }),
  "dark-plus": define({
    name: "dark-plus", appearance: "dark",
    background: "#1e1e1e", foreground: "#d4d4d4", surface: "#252526", border: "#3c3c3c",
    gutter: "#858585", gutterActive: "#c6c6c6", selection: "#264f78", lineHighlight: "#2a2d2e",
    cursor: "#aeafad", accent: "#007acc",
    diffAddBg: "#2a3a24", diffAddBorder: "#587c0c", diffDelBg: "#44201f", diffDelBorder: "#94151b",
    error: "#f14c4c", warning: "#cca700", info: "#3794ff",
    tokens: {
      keyword: "#569cd6", control: "#c586c0", type: "#4ec9b0", function: "#dcdcaa",
      property: "#9cdcfe", variable: "#9cdcfe", string: "#ce9178", template: "#ce9178",
      number: "#b5cea8", boolean: "#569cd6", comment: "#6a9955", operator: "#d4d4d4",
      punctuation: "#d4d4d4", tag: "#569cd6", attr: "#9cdcfe", decorator: "#dcdcaa",
      regex: "#d16969", diffAdd: "#b5cea8", diffDel: "#ce9178", diffHunk: "#569cd6",
    },
    ansi: ansi("#000000 #cd3131 #0dbc79 #e5e510 #2472c8 #bc3fbc #11a8cd #e5e5e5 #666666 #f14c4c #23d18b #f5f543 #3b8eea #d670d6 #29b8db #e5e5e5"),
  }),
  "github-dark": define({
    name: "github-dark", appearance: "dark",
    background: "#0d1117", foreground: "#c9d1d9", surface: "#161b22", border: "#30363d",
    gutter: "#6e7681", gutterActive: "#c9d1d9", selection: "#1f3b5c", lineHighlight: "#161b22",
    cursor: "#58a6ff", accent: "#58a6ff",
    diffAddBg: "#12261e", diffAddBorder: "#3fb950", diffDelBg: "#2d1517", diffDelBorder: "#f85149",
    error: "#f85149", warning: "#d29922", info: "#58a6ff",
    tokens: {
      keyword: "#ff7b72", control: "#ff7b72", type: "#ffa657", function: "#d2a8ff",
      property: "#79c0ff", variable: "#c9d1d9", string: "#a5d6ff", template: "#a5d6ff",
      number: "#79c0ff", boolean: "#79c0ff", comment: "#8b949e", operator: "#ff7b72",
      punctuation: "#c9d1d9", tag: "#7ee787", attr: "#79c0ff", decorator: "#d2a8ff",
      regex: "#7ee787", diffAdd: "#aff5b4", diffDel: "#ffdcd7", diffHunk: "#d2a8ff",
    },
    ansi: ansi("#484f58 #ff7b72 #3fb950 #d29922 #58a6ff #bc8cff #39c5cf #b1bac4 #6e7681 #ffa198 #56d364 #e3b341 #79c0ff #d2a8ff #56d4dd #ffffff"),
  }),
  "github-light": define({
    name: "github-light", appearance: "light",
    background: "#ffffff", foreground: "#24292f", surface: "#f6f8fa", border: "#d0d7de",
    gutter: "#8c959f", gutterActive: "#24292f", selection: "#b6d7ff", lineHighlight: "#f6f8fa",
    cursor: "#0969da", accent: "#0969da",
    diffAddBg: "#dafbe1", diffAddBorder: "#1a7f37", diffDelBg: "#ffebe9", diffDelBorder: "#cf222e",
    error: "#cf222e", warning: "#9a6700", info: "#0969da",
    tokens: {
      keyword: "#cf222e", control: "#cf222e", type: "#953800", function: "#8250df",
      property: "#0550ae", variable: "#24292f", string: "#0a3069", template: "#0a3069",
      number: "#0550ae", boolean: "#0550ae", comment: "#6e7781", operator: "#cf222e",
      punctuation: "#24292f", tag: "#116329", attr: "#0550ae", decorator: "#8250df",
      regex: "#116329", diffAdd: "#116329", diffDel: "#82071e", diffHunk: "#8250df",
    },
    ansi: ansi("#24292f #cf222e #116329 #4d2d00 #0969da #8250df #1b7c83 #6e7781 #57606a #a40e26 #1a7f37 #633c01 #218bff #a475f9 #3192aa #8c959f"),
  }),
  dracula: define({
    name: "dracula", appearance: "dark",
    background: "#282a36", foreground: "#f8f8f2", surface: "#21222c", border: "#44475a",
    gutter: "#6272a4", gutterActive: "#f8f8f2", selection: "#44475a", lineHighlight: "#343746",
    cursor: "#f8f8f2", accent: "#bd93f9",
    diffAddBg: "#2a4238", diffAddBorder: "#50fa7b", diffDelBg: "#45293a", diffDelBorder: "#ff5555",
    error: "#ff5555", warning: "#ffb86c", info: "#8be9fd",
    tokens: {
      keyword: "#ff79c6", control: "#ff79c6", type: "#8be9fd", function: "#50fa7b",
      property: "#66d9ef", variable: "#f8f8f2", string: "#f1fa8c", template: "#f1fa8c",
      number: "#bd93f9", boolean: "#bd93f9", comment: "#6272a4", operator: "#ff79c6",
      punctuation: "#f8f8f2", tag: "#ff79c6", attr: "#50fa7b", decorator: "#50fa7b",
      regex: "#ffb86c", diffAdd: "#50fa7b", diffDel: "#ff5555", diffHunk: "#8be9fd",
    },
    ansi: ansi("#21222c #ff5555 #50fa7b #f1fa8c #bd93f9 #ff79c6 #8be9fd #f8f8f2 #6272a4 #ff6e6e #69ff94 #ffffa5 #d6acff #ff92df #a4ffff #ffffff"),
  }),
  nord: define({
    name: "nord", appearance: "dark",
    background: "#2e3440", foreground: "#d8dee9", surface: "#3b4252", border: "#434c5e",
    gutter: "#4c566a", gutterActive: "#d8dee9", selection: "#434c5e", lineHighlight: "#3b4252",
    cursor: "#d8dee9", accent: "#88c0d0",
    diffAddBg: "#3b4a47", diffAddBorder: "#a3be8c", diffDelBg: "#47383f", diffDelBorder: "#bf616a",
    error: "#bf616a", warning: "#ebcb8b", info: "#81a1c1",
    tokens: {
      keyword: "#81a1c1", control: "#81a1c1", type: "#8fbcbb", function: "#88c0d0",
      property: "#8fbcbb", variable: "#d8dee9", string: "#a3be8c", template: "#a3be8c",
      number: "#b48ead", boolean: "#81a1c1", comment: "#616e88", operator: "#81a1c1",
      punctuation: "#eceff4", tag: "#81a1c1", attr: "#8fbcbb", decorator: "#d08770",
      regex: "#ebcb8b", diffAdd: "#a3be8c", diffDel: "#bf616a", diffHunk: "#88c0d0",
    },
    ansi: ansi("#3b4252 #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #88c0d0 #e5e9f0 #4c566a #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #8fbcbb #eceff4"),
  }),
});

export function getThemes(): ThemeName[] {
  return Object.keys(THEMES) as ThemeName[];
}

/** Resolve a theme name or custom theme object. Omitted input selects `tokyo-night`. */
export function resolveTheme(input?: ThemeInput): CodeTheme {
  if (input === undefined) return THEMES[DEFAULT_THEME];
  if (typeof input !== "string") return input;
  if (!Object.hasOwn(THEMES, input)) {
    throw new Error(`Unknown code theme "${input}". Use one of: ${getThemes().join(", ")}, or pass a CodeTheme object.`);
  }
  return THEMES[input];
}

/** Color for a token kind. Optional theme slots fall back to the closest required slot. */
export function tokenColor(theme: CodeTheme, kind: TokenKind): string {
  const tokens = theme.tokens;
  switch (kind) {
    case "plain":
      return theme.foreground;
    case "control":
      return tokens.control ?? tokens.keyword;
    case "variable":
      return tokens.variable ?? theme.foreground;
    case "template":
      return tokens.template ?? tokens.string;
    case "boolean":
      return tokens.boolean ?? tokens.number;
    case "regex":
      return tokens.regex ?? tokens.string;
    case "diff-add":
      return tokens.diffAdd ?? theme.diffAddBorder;
    case "diff-del":
      return tokens.diffDel ?? theme.diffDelBorder;
    case "diff-hunk":
      return tokens.diffHunk ?? theme.info;
    default:
      return tokens[kind] ?? theme.foreground;
  }
}
