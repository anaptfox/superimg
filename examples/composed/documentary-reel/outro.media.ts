// Colophon. The figure keeps running while the reel signs off.
import { video, Frame, googleFont } from "@foxworth/superimg";
import { FILM_TITLE, serif, mono, line, stock, runner, BONE, AMBER, DUST } from "./reel.js";

const AXIS = 176;

export default video({
  duration: "6s",
  fonts: [googleFont("Fraunces:wght@400;600"), googleFont("Inter:wght@400;500;600"), googleFont("JetBrains+Mono:wght@500")],
  sample: {
    chapters: [
      { n: "I", title: "The Zoetrope", year: "1834" },
      { n: "II", title: "Animal Locomotion", year: "1878" },
      { n: "III", title: "Sixteen a Second", year: "The threshold" },
    ],
    cta: "superimg.dev",
    sign: "Composed from three chapters and one music bed",
  },
  render(ctx) {
    const { std, width, height, data, timeline } = ctx;
    const t = ctx.director({ list: "40%", mark: "30%", hold: "30%" });

    const titleP = std.interpolate(t.in("list"), [0, 0.4], [0, 1], "easeOutCubic");
    const markP = std.interpolate(t.in("mark"), [0, 0.7], [0, 1], "easeOutCubic");
    const signP = std.interpolate(t.in("mark"), [0.35, 0.8], [0, 1], "easeOutCubic");

    // Chapters recite in order, on the same cadence the reel used to build them.
    // Derive the cascade window from its actual phase.
    const listSteps = std.stagger.ms(data.chapters.length, t.in("list"), {
      eachMs: 190,
      windowSeconds: t.clip({ during: "list" }).durationSeconds,
    });
    const rows = data.chapters.map((chapter, i) => {
      const p = listSteps[i] ?? 0;
      return Frame({ x: AXIS, y: 286 + 78 * i + (1 - p) * 18, width: 840, height: 78, opacity: p },
        Frame({ width: 840, height: 1, fill: BONE, opacity: 0.1 }),
        line(0, 28, 60, chapter.n, 16, 1, { ...mono, color: AMBER }),
        line(78, 13, 560, chapter.title, 37, 1, { ...serif, weight: 400 }),
        line(630, 28, 210, chapter.year, 15, 1, { ...mono, color: DUST, align: "right" }));
    });
    const figure = `<g transform="translate(1314,288)" opacity="${0.46 * markP}">
      ${runner({ phase: timeline.seconds * 1.15, scale: 2.1, color: BONE, width: 4.4 })}
    </g>`;
    return stock(width, height, timeline, figure,
      line(AXIS, 196, 960, FILM_TITLE, 31, titleP, { weight: 600, tracking: 0.28 }),
      ...rows,
      Frame({ x: AXIS, y: height - 289, width: 220 * markP, height: 1, fill: AMBER, opacity: markP * 0.8 }),
      line(AXIS, height - 262, 1080, data.cta, 62, markP, { ...serif, color: AMBER, rise: 20 }),
      line(AXIS, height - 174, 1160, data.sign, 18, signP, { tracking: 0.16, color: DUST, rise: 12 }));
  },
});
