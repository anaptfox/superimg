// Title card. A claim, a cut, then the film's name — struck onto the same film
// stock every later chapter uses.
import { video, Frame, googleFont } from "@foxworth/superimg";
import { FILM_TITLE, serif, line, stock, runner, BONE, AMBER, DUST } from "./reel.js";

const AXIS = 176;

export default video({
  duration: "8s",
  fonts: [googleFont("Fraunces:wght@400;600"), googleFont("Inter:wght@400;500;600")],
  sample: {
    claimA: "Motion is a lie",
    claimB: "your eye agrees to.",
    credit: "Three chapters on the invention of the moving picture",
  },
  render(ctx) {
    const { std, width, height, data, timeline } = ctx;
    const t = ctx.director({
      open: "8%",
      claim: "20%",
      dwell: "14%",
      title: "20%",
      hold: "38%",
    });

    const openP = t.in("open");
    const lineA = std.interpolate(t.in("claim"), [0, 0.6], [0, 1], "easeOutCubic");
    const lineB = std.interpolate(t.in("claim"), [0.2, 0.85], [0, 1], "easeOutCubic");

    // The claim clears before the title lands, so the card reads as two beats.
    const clear = std.interpolate(t.in("title"), [0, 0.42], [0, 1], "easeInOutCubic");
    const titleP = std.interpolate(t.in("title"), [0.34, 1], [0, 1], "easeOutCubic");
    const creditP = std.interpolate(t.in("title"), [0.6, 1], [0, 1], "easeOutCubic");

    // Tracking settles wide-to-set: a title struck on, not slid in.
    const track = std.interpolate(titleP, [0, 1], [0.74, 0.3], "easeOutCubic");
    const ruleW = std.interpolate(openP, [0, 1], [0, 300], "easeOutCubic");

    const figure = `<g transform="translate(${width - AXIS - 204},${height - 396})" opacity="${0.42 * creditP}">
      ${runner({ phase: timeline.seconds * 1.05, color: DUST, width: 4.5, scale: 1.58 })}
    </g>`;
    const mid = height / 2;
    const span = width - 2 * AXIS;
    return stock(width, height, timeline, figure,
      Frame({ x: AXIS, y: mid - 157, width: ruleW, height: 1, fill: AMBER, opacity: 0.75 }),
      line(AXIS, mid - 105 - 52 * clear, span, data.claimA, 108, lineA,
        { ...serif, weight: 400, opacity: 1 - clear }),
      line(AXIS, mid + 15 - 52 * clear, span, data.claimB, 108, lineB,
        { ...serif, color: AMBER, opacity: 1 - clear }),
      line(AXIS, mid - 24, span, FILM_TITLE, 40, titleP, { weight: 600, tracking: track, rise: 22 }),
      line(AXIS, mid + 54, span, data.credit, 19, creditP, { tracking: 0.22, color: DUST, rise: 14 }));
  },
});
