// Arena Bench Split — systems refactor paired with live ANSI benchmark output.
// Full-bleed split pane: Neovim-style editor with relative line numbers on the
// left, deterministic terminal with spinner + geometric box-drawing table on the right.

import { video, Frame, Stack, googleFont } from "@foxworth/superimg";
import { Code, Terminal, code, terminal } from "@foxworth/superimg/code";

const REFACTOR = code.steps(
  [
    {
      id: "heap",
      title: "src/alloc.rs",
      code: `#[inline]
pub fn alloc_frame(size: usize) -> *mut u8 {
    let mut buf = vec![0u8; size];
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}`,
      focus: "3-5",
      annotations: [
        { line: 3, match: "vec![0u8; size]", kind: "warning", text: "Heap allocation on every frame" },
      ],
      hold: "2.2s",
    },
    {
      id: "arena",
      title: "src/alloc.rs",
      code: `#[inline]
pub fn alloc_frame<'a>(arena: &'a Bump, size: usize) -> &'a mut [u8] {
    arena.alloc_slice_fill_zero(size)
}`,
      focus: "2-3",
      annotations: [
        { line: 3, match: "alloc_slice_fill_zero", kind: "type", text: "O(1) pointer bump — zero syscall" },
      ],
      transition: "1.0s",
      hold: "4.3s",
    },
  ],
  { lang: "rust", theme: "rose-pine" },
);

const BENCH_TABLE = [
  "\x1b[38;5;146m┌───────────────┬───────────┬──────────┐\x1b[0m",
  "\x1b[38;5;146m│\x1b[0m \x1b[1mBenchmark\x1b[0m     \x1b[38;5;146m│\x1b[0m \x1b[1mMedian\x1b[0m    \x1b[38;5;146m│\x1b[0m \x1b[1mDelta\x1b[0m    \x1b[38;5;146m│\x1b[0m",
  "\x1b[38;5;146m├───────────────┼───────────┼──────────┤\x1b[0m",
  "\x1b[38;5;146m│\x1b[0m alloc/vec     \x1b[38;5;146m│\x1b[0m 142.4 ns  \x1b[38;5;146m│\x1b[0m baseline \x1b[38;5;146m│\x1b[0m",
  "\x1b[38;5;146m│\x1b[0m \x1b[1;36malloc/arena\x1b[0m   \x1b[38;5;146m│\x1b[0m \x1b[1;32m  4.1 ns\x1b[0m  \x1b[38;5;146m│\x1b[0m \x1b[1;32m -97.1%\x1b[0m  \x1b[38;5;146m│\x1b[0m",
  "\x1b[38;5;146m└───────────────┴───────────┴──────────┘\x1b[0m",
];

const BENCH = terminal
  .tape({ prompt: "❯ ", theme: "rose-pine", title: "cargo bench", seed: 11, wpm: 180 })
  .wait("2.9s")
  .run("cargo bench --bench alloc", {
    spinner: { text: "Benchmarking alloc_frame (100 samples)", duration: "1.1s" },
    output: BENCH_TABLE,
    outputDelay: "0.2s",
    lineDelay: "0.06s",
  })
  .hold("1.4s");

export default video({
  fonts: [googleFont("JetBrains+Mono:wght@400;700")],
  editions: {
    portrait: { size: { width: 1080, height: 1920 } },
  },
  resolve: () => {
    const totalSeconds = Math.max(REFACTOR.durationSeconds, BENCH.durationSeconds);
    return { duration: `${totalSeconds}s`, phases: REFACTOR.resolve().phases };
  },
  render(ctx) {
    const { width, height, timeline } = ctx;
    const vertical = height > width;
    const editorW = vertical ? width : Math.round(width * 0.56);
    const termW = vertical ? width : width - editorW - 2;
    const editorH = vertical ? Math.round(height * 0.5) : height;
    const termH = vertical ? height - editorH - 2 : height;

    return Frame(
      { id: "stage", width, height, fill: "#26233A" },
      Stack(
        { direction: vertical ? "column" : "row", width: "fill", height: "fill", gap: 2 },
        Code({
          id: "editor",
          source: REFACTOR,
          at: timeline.seconds,
          width: editorW,
          height: editorH,
          theme: "rose-pine",
          fontSize: vertical ? 20 : 21,
          pad: { x: 28, y: vertical ? 48 : 160 },
          radius: 0,
          lineNumbers: "relative",
          activeLine: 3,
          chrome: { style: "nvim", title: "src/alloc.rs", branch: "main", mode: "NORMAL" },
          measurer: ctx.measureText,
        }),
        Terminal({
          id: "bench-term",
          source: BENCH,
          at: timeline.seconds,
          width: termW,
          height: termH,
          theme: "rose-pine",
          fontSize: vertical ? 22 : 25,
          pad: { x: 28, y: vertical ? 48 : 160 },
          radius: 0,
          chrome: false,
          measurer: ctx.measureText,
        }),
      ),
    );
  },
});
