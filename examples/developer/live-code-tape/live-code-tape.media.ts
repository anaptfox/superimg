import { Frame, Text, video } from "@foxworth/superimg";
import { Code, code } from "@foxworth/superimg/code";

const tape = code.tape(
  "export function cacheKey(email: string) {\n  return email;\n}",
  { title: "cache-key.ts", vim: true, seed: 42 },
)
  .mark("edit", "Normalize the email before using it as a key.")
  .hold("0.8s")
  .vim("j0wwciw", { keyDelay: "0.15s" })
  .type("email.tr", { wpm: 142 })
  .mark("complete", "Accept trim() from the completion menu.")
  .autocomplete([
    { label: "trimEnd", detail: "method", insertText: "trimEnd()" },
    { label: "trim", detail: "method", insertText: "trim()", kind: "method" },
    { label: "trimStart", detail: "method", insertText: "trimStart()" },
  ], { pick: 1, replaceChars: 2, hold: "0.8s" })
  .type(".toLowerCase()", { wpm: 146 })
  .vim("<Esc>V", { keyDelay: "0.18s" })
  .mark("select", "Review the normalization in Visual mode.")
  .hold("1.15s")
  .mark("save", "Save the edit with :w.")
  .vim("<Esc>:w", { keyDelay: "0.19s" })
  .hold("0.65s")
  .vim("<CR>", { keyDelay: "0.18s" })
  .hold("0.65s")
  .mark("refactor", "Name the intermediate value and namespace the key.")
  .morph([
    "export function cacheKey(email: string) {",
    "  const normalized = email.trim().toLowerCase();",
    "  return `user:${normalized}`;",
    "}",
  ].join("\n"), { transition: "1.2s", hold: "2.3s" });

const { duration, markers, audio } = tape.resolve({
  audio: { profile: "topre", seed: 42, volume: 0.85 },
});

export default video({
  duration,
  ...(audio === undefined ? {} : { audio }),
  render({ width, height, timeline, measureText }) {
    const inset = Math.round(width * 0.08);
    const editorWidth = width - inset * 2;
    const editorHeight = Math.round(height * 0.57);
    const editorY = Math.round(height * 0.23);
    const caption = markers.findLast(({ at }) => Number(at) <= timeline.seconds)?.label ?? "";
    return Frame(
      { id: "stage", width, height, fill: "#0D1019" },
      Frame({ id: "accent", x: inset, y: height * 0.10, width: 52, height: 6, fill: "#8FB5FF", radius: 3 }),
      Frame({ id: "title-position", x: inset, y: height * 0.12, width: editorWidth },
        Text({
          id: "title", maxWidth: editorWidth, size: Math.round(width * 0.036),
          weight: 700, color: "#F5F7FF",
        }, "A better cache key"),
      ),
      Code({
        id: "editor", x: inset, y: editorY, width: editorWidth, height: editorHeight,
        source: tape, at: timeline.seconds, chrome: "nvim", hud: "keys",
        lineNumbers: "relative", fontSize: Math.round(width * 0.025),
        pad: Math.round(width * 0.018), radius: 18, measurer: measureText,
      }),
      Frame({ id: "caption-position", x: inset, y: height * 0.85, width: editorWidth },
        Text({
          id: "caption", maxWidth: editorWidth, size: Math.round(width * 0.019), color: "#C9D4EB",
        }, caption),
      ),
    );
  },
});
