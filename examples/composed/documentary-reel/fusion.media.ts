// Chapter III — the threshold. One figure, sampled faster and faster, until the
// eye stops counting pictures and calls it motion.
import { video, googleFont } from "@foxworth/superimg";
import { RUST, mono, caption, slate, serif, SCRIPTS, voiceClip, line, stock, runner, BONE, AMBER, DUST } from "./reel.js";

const AXIS = 176;
const SCRIPT = SCRIPTS.ch3;

/** Strides per second — the figure's own tempo, independent of sampling rate. */
const STRIDE_RATE = 1.15;
const THRESHOLD = 16;

/** One tick per exposure in the current second; the live one is lit. */
function exposures(cx: number, y: number, rate: number, seconds: number, op: number): string {
  if (op <= 0.004) return "";
  const n = Math.max(2, Math.round(rate));
  const pitch = Math.min(26, 620 / n);
  const span = (n - 1) * pitch;
  const live = Math.floor((seconds * rate) % n);
  const ticks: string[] = [];
  for (let i = 0; i < n; i++) {
    const x = cx - span / 2 + i * pitch;
    const on = i === live;
    ticks.push(
      `<line x1="${x.toFixed(1)}" y1="${y - (on ? 16 : 9)}" x2="${x.toFixed(1)}" y2="${y + (on ? 16 : 9)}" stroke="${on ? AMBER : BONE}" stroke-width="${on ? 3 : 1.5}" opacity="${on ? 0.95 : 0.3}"/>`,
    );
  }
  return `<g opacity="${op.toFixed(3)}">${ticks.join("")}</g>`;
}

export default video({
  duration: "10s",
  fonts: [googleFont("Fraunces:wght@400;600"), googleFont("Inter:wght@400;500;600"), googleFont("JetBrains+Mono:wght@500;700")],
  audio: { clips: [voiceClip(SCRIPT)] },
  sample: {
    chapter: "CHAPTER III",
    year: "THE THRESHOLD",
    heading: "Sixteen a Second",
    words: SCRIPT.words,
  },
  render(ctx) {
    const { std, width, height, data, timeline } = ctx;
    const t = ctx.director({ plate: "12%", slow: "20%", climb: "40%", fused: "28%" });

    const plateP = t.in("plate");
    const headP = std.interpolate(plateP, [0.15, 1], [0, 1], "easeOutCubic");

    // Sampling rate is the chapter's one variable: 3 fps, then a climb to 24.
    const climbP = std.interpolate(t.in("climb"), [0, 1], [0, 1], "easeInOutCubic");
    const rate =
      t.in("slow") > 0 && t.in("climb") <= 0
        ? 3
        : std.interpolate(climbP, [0, 1], [3, 24], "linear");
    const live = t.in("slow") > 0;

    // Quantise time to the sampling rate — this is the whole chapter in one line.
    const sampled = live ? Math.floor(timeline.seconds * rate) / rate : 0;
    const phase = sampled * STRIDE_RATE;

    const fused = rate >= THRESHOLD;
    const readout = Math.round(rate);
    // The figure's ink spans roughly 12–149 in nominal units, not the full 190.
    const figScale = 3;
    const figX = 1245 - (110 * figScale) / 2;
    const figY = 226;
    const footY = figY + 149 * figScale;

    const bodyP = std.interpolate(t.in("slow"), [0, 0.5], [0, 1], "easeOutCubic");
    const words = ctx.track({ id: "ch3-voice", words: data.words }).transcript().all();
    const capOp = std.interpolate(t.in("slow"), [0.2, 0.7], [0, 1], "easeOutCubic");

    const picture = `<g transform="translate(${figX},${figY})" opacity="${bodyP}">
      ${runner({ phase, scale: figScale, color: BONE, width: 4.2 })}
    </g>${exposures(1245, footY + 62, rate, timeline.seconds, bodyP)}`;
    return stock(width, height, timeline, picture,
      slate(width, height, data.chapter, data.year, plateP),
      line(AXIS, 210, 920, data.heading, 88, headP, serif),
      line(AXIS, 364, 500, String(readout), 132, bodyP,
        { ...mono, weight: 700, tracking: -0.03, color: fused ? AMBER : RUST, rise: 18 }),
      line(AXIS, 526, 590, "FRAMES PER SECOND", 19, bodyP, { ...mono, tracking: 0.3, color: DUST, rise: 18 }),
      line(AXIS, 580, 720, fused ? "The eye sees motion." : "The eye sees pictures.", 24, bodyP,
        { tracking: 0.04, color: fused ? AMBER : DUST, opacity: fused ? 0.95 : 0.7, rise: 18 }),
      caption(words, capOp, height));
  },
});
