import { Frame, Vector, vector } from "@foxworth/superimg";
import { boil, clamp, easeInOutCubic, lerp } from "@foxworth/superimg/stdlib";
import { fps, size, type GameEvent, type Study } from "../game";

const lower = "Lower the lantern";
const offer = "Offer your palm";
const call = "Call to the spirit";
const deadline = 6.5;
const settle = 0.72;
const ink = "#242c2b";
const frost = "#dedccc";
const file = "examples/showcase/lantern-games/rough-ink/study.ts";
const title = "The alder hound";

type Rebuke = "reach" | "call";

function part(entity: string) {
  return { entity, sourceRef: `${file}#${entity}`, semantic: { origin: { file, blockId: entity } } };
}

function play(t: number, events: readonly GameEvent[]) {
  let lowered: number | undefined;
  let trusted: number | undefined;
  let startled: { at: number; cause: Rebuke } | undefined;
  for (const { at, action } of events) {
    if (at > t || at >= deadline || trusted !== undefined) continue;
    if (action === lower) {
      lowered ??= at;
    } else if (action === call) {
      startled = { at, cause: "call" };
    } else if (action === offer) {
      const readyAt = Math.max((lowered ?? Infinity) + settle, (startled?.at ?? -Infinity) + settle);
      if (at + 1e-7 >= readyAt) trusted = at;
      else startled = { at, cause: "reach" };
    }
  }
  return { lowered, trusted, startled };
}

function phase(t: number, start: number, span: number) {
  return easeInOutCubic(clamp((t - start) / span, 0, 1));
}

function stroke(d: string, color = ink, width = 1.2, opacity = 1) {
  return vector.path({ d, fill: "none", stroke: color, strokeWidth: width, strokeLinecap: "round", opacity });
}

function shape(d: string, fill: string, color = ink, width = 2.2) {
  return vector.path({ d, fill, stroke: color, strokeWidth: width, strokeLinejoin: "round" });
}

const displacement = boil({ every: 3, size: 2.1, seed: 39 });

/** Each pen anchor receives its own held displacement; the line shape changes between holds. */
function pen(frame: number) {
  return (x: number, y: number) => {
    const [dx, dy] = displacement(frame, x, y);
    return `${(x + dx).toFixed(1)} ${(y + dy).toFixed(1)}`;
  };
}

function hatch(x: number, y: number, count: number, step: number, lean: number, length: number, color: string, opacity: number) {
  return vector.group({}, ...Array.from({ length: count }, (_, i) => {
    const left = x + i * step;
    const top = y + ((i * 11) % 9);
    const extent = length + ((i * 7) % 11) - 5;
    return stroke(`M${left} ${top}q${lean * 0.33} ${extent * 0.58} ${lean} ${extent}`, color, i % 4 === 0 ? 2 : 0.9, opacity);
  }));
}

const fair = "#c9c5ad";
const grove = vector.group({},
  vector.rect({ x: 0, y: 0, width: 768, height: 432, fill: "#272e31" }),
  shape("M0 92Q113 32 253 55Q385 44 471 71Q628 72 768 10V368H0Z", "#5a625f", "none"),
  shape("M0 150Q138 117 221 112Q389 83 495 122Q641 124 768 88V364H0Z", "#7e8273", "none"),
  vector.circle({ cx: 466, cy: 151, r: 86, fill: "#aca990", opacity: 0.74 }),
  vector.circle({ cx: 466, cy: 151, r: 78, fill: "#d7cdb0", opacity: 0.64 }),
  ...Array.from({ length: 22 }, (_, i) => {
    const x = i * 41 - 27;
    const y = 230 + ((i * 29) % 31);
    const length = 84 + ((i * 47) % 132);
    return stroke(`M${x} ${y}Q${x + 12} ${y - length * 0.53} ${x + 5} ${y - length}m4 32 17-37m-20 63-17-25`, "#434d4b", 2 + i % 4, 0.36);
  }),
  shape("M0 248Q135 208 252 251Q350 267 437 239Q612 208 768 243V432H0Z", "#555e58", "none"),
  shape("M0 303Q133 280 207 302Q303 331 421 294Q564 258 768 282V432H0Z", "#777968", "none"),
  shape("M0 342Q119 326 226 351Q352 370 493 325Q645 294 768 319V432H0Z", "#9b9276", "none"),
  shape("M0 391Q180 369 253 394Q353 414 507 364Q693 321 768 352V432H0Z", "#665f50", "none"),
  ...Array.from({ length: 104 }, (_, i) => {
    const x = (i * 79 + 17) % 784 - 8;
    const y = 235 + ((i * 61) % 211);
    const w = 4 + ((i * 11) % 29);
    return stroke(`M${x} ${y}q${w * 0.41} -3 ${w} -4`, i % 3 === 0 ? fair : "#343e3d", i % 6 === 0 ? 1.7 : 0.9, 0.34);
  }),
  shape("M0 0H110L77 39 67 91 73 170 52 254 65 302 110 336 55 332 0 361Z", "#303837", "none"),
  shape("M0 0H69L46 66 53 131 27 224 36 296 75 326 41 321 0 342Z", "#21292b", "none"),
  shape("M768 0H690L707 55 703 110 685 142 712 143 709 200 735 269 729 310 673 345 744 327 768 350Z", "#303936", "none"),
  stroke("M39 27Q22 78 31 131T15 272q7 34 28 39M731 31q-16 49-9 85m-4 40q0 51 20 111", "#6b7060", 2, 0.58),
  hatch(2, 281, 10, 4.8, 13, 31, "#797a66", 0.43),
  hatch(687, 295, 11, 5.8, -12, 31, "#313c37", 0.78),
);

function groundHatch() {
  return vector.group({},
    hatch(94, 342, 11, 3.7, 11, 17, ink, 0.55),
    hatch(145, 355, 16, 5.1, 15, 17, ink, 0.65),
    hatch(452, 323, 13, 5.6, -11, 23, ink, 0.64),
    hatch(525, 336, 21, 5.7, -15, 15, ink, 0.59),
    hatch(641, 370, 15, 4.5, 17, 31, "#2d3833", 0.85),
    stroke("M40 377q29-21 35-48m-14 24q-6-17-14-17m17 18q14-16 29-14M718 383q-17-12-21-42m16 36q11-20 34-27m-16 23q4-20 3-28", "#26322c", 2.7),
  );
}

function hound(t: number, blink: number, wary: number, lean: number, retreat: number) {
  const p = pen(Math.floor(t * fps + 1e-6));
  const panic = wary * (1 - lean);
  const settled = (1 - panic) * (1 - retreat);
  const headX = 477 - 107 * lean + 25 * panic;
  const headY = 224 + 43 * lean - 13 * settled + 17 * panic;
  const muzzle = -55 - lean * 5;
  const eye = "#202b2b";
  return vector.group({ ...part("alder-hound"), transform: { x: 54 * retreat, y: -8 * retreat }, opacity: 1 - 0.70 * retreat },
    vector.ellipse({ cx: 541, cy: 325, rx: 116, ry: 14, fill: ink, opacity: 0.32 }),
    shape(`M${p(571, 250)}Q${p(613, 208)} ${p(661, 199 - 25 * panic)}Q${p(697, 179 - 44 * panic)} ${p(708, 138 - 41 * panic)}Q${p(716, 185)} ${p(681, 213)}Q${p(638, 235)} ${p(598, 273)}Z`, "#9da38f"),
    stroke(`M${p(609, 249)}Q${p(645, 223)} ${p(683, 207)}`, "#555f56", 1.4, 0.81),
    shape(`M${p(516, 269)}Q${p(535, 217)} ${p(578, 229)}Q${p(615, 235)} ${p(623, 263)}L${p(604, 303)} ${p(619, 320)}Q${p(607, 329)} ${p(591, 321)}L${p(584, 292)}Q${p(534, 315)} ${p(491, 294)}Z`, "#a3a48d"),
    hatch(525, 268, 17, 4, -12, 27, "#4f5d55", 0.76),
    stroke(`M${p(552, 257)}Q${p(590, 224)} ${p(611, 250)}`, frost, 1.55, 0.87),
    shape(`M${p(566, 239)}Q${p(511, 232)} ${p(headX + 28, headY - 4)}L${p(headX + 7, headY + 18)}Q${p(493 - lean * 24, 287)} ${p(473 - lean * 59, 314)}L${p(463 - lean * 64, 329)}Q${p(489 - lean * 44, 335)} ${p(496 - lean * 52, 324)}L${p(512 - lean * 39, 294)}Q${p(550, 304)} ${p(578, 269)}Z`, "#c8c6ad"),
    ...Array.from({ length: 22 }, (_, i) => {
      const x = 471 + i * 4.4 - 33 * lean;
      const y = 255 + ((i * 7) % 8) + 24 * Math.exp(-i / 5);
      return stroke(`M${p(x, y)}q-1 ${6 + i % 4} ${-7 + i % 8} ${11 + i % 9}`, "#636c5e", i % 5 === 0 ? 1.7 : 0.9, 0.27 + 0.19 * panic);
    }),
    stroke(`M${p(headX + 25, headY + 13)}Q${p(503 - lean * 31, 276)} ${p(484 - lean * 61, 317)}`, "#666d60", 1.7),
    vector.group({ ...part("hound-expression"), transform: { x: headX, y: headY, rotate: -4 + lean * 11 + panic * 5 } },
      shape(`M${p(14, -20)}L${p(23 + panic * 34, -80 + panic * 53)}Q${p(42 + panic * 18, -59 + panic * 32)} ${p(41, -17)}Z`, "#849087"),
      shape(`M${p(-5, -12)}Q${p(8, -46)} ${p(4 + panic * 42, -94 + panic * 61)}Q${p(26 + panic * 25, -83 + panic * 47)} ${p(30, -40)}Q${p(47, -24)} ${p(33, 0)}L${p(19, 21)}Q${p(-2, 27)} ${p(-21, 15)}Q${p(-46, 14)} ${p(muzzle, 3)}L${p(muzzle + 1, -6)}Q${p(-35, -10)} ${p(-29, -19)}Q${p(-17, -27)} ${p(-5, -12)}Z`, "#d1cfba"),
      shape(`M${p(7, -28)}Q${p(12 + panic * 21, -55 + panic * 26)} ${p(10 + panic * 32, -79 + panic * 45)}Q${p(23 + panic * 17, -62 + panic * 30)} ${p(25, -38)}Z`, "#7d8370", "none"),
      hatch(11, -27, 7, 2.1, 9, 20, "#4c5b51", 0.68),
      stroke(`M${p(-47, 6)}Q${p(-24, 11)} ${p(-11, 5)}M${p(-15, 13)}Q${p(3, 20)} ${p(15, 14)}`, "#747865"),
      shape(`M${p(muzzle, -7)}L${p(muzzle + 11, -5)}L${p(muzzle + 5, 1)} ${p(muzzle, 0)}Z`, eye, eye, 1),
      stroke(`M${p(-26, -16 - panic * 4)}Q${p(-15, -21 - panic * 5)} ${p(-6, -16)}`, eye, 1.9),
      vector.ellipse({ cx: -17, cy: -13, rx: 5.1, ry: lerp(4 + panic * 2, 0.9, blink), fill: eye }),
      vector.circle({ cx: -18.6, cy: -14.5, r: 1.5, fill: "#f4df9e", opacity: 1 - blink }),
      stroke(`M${p(-44, 0)}l-2 1m6-3-3-1m8 2-2 1`, "#6b7568"),
    ),
  );
}

function keeper(t: number, dropped: number, reaching: number, recoil: number, calling: number) {
  const p = pen(Math.floor(t * fps + 1e-6));
  const gripX = 216 + 25 * dropped;
  const gripY = 214 + 94 * dropped;
  const palmX = 226 + 39 * reaching;
  const palmY = 281 - 34 * reaching;
  return vector.group({ ...part("lantern-keeper"), transform: { x: 51 * reaching - 12 * recoil, y: -3 * recoil } },
    vector.ellipse({ cx: 185, cy: 341, rx: 70, ry: 12, fill: ink, opacity: 0.28 }),
    shape(`M${p(141, 289)}L${p(165, 293)} ${p(155, 332)} ${p(170, 340)}Q${p(144, 346)} ${p(132, 337)}Z`, "#353c3b"),
    shape(`M${p(183, 293)}L${p(210, 286)} ${p(207, 327)} ${p(226, 336)}Q${p(216, 344)} ${p(185, 339)}Z`, "#353c3b"),
    shape(`M${p(151, 185)}Q${p(169, 173)} ${p(183, 198)}Q${p(203, 231)} ${p(215, 307)}Q${p(175, 331)} ${p(120, 314)}Q${p(127, 283)} ${p(131, 239)}Z`, "#736057"),
    shape(`M${p(141, 211)}Q${p(159, 222)} ${p(154, 267)}L${p(141, 314)} ${p(120, 314)}Q${p(131, 257)} ${p(133, 231)}Z`, "#524b49", "none"),
    hatch(137, 284, 14, 3.8, -10, 24, "#322f2f", 0.85),
    hatch(163, 245, 9, 3, 6, 19, "#322f2f", 0.5),
    stroke(`M${p(151, 219)}Q${p(150, 274)} ${p(139, 306)}M${p(182, 236)}Q${p(178, 277)} ${p(198, 300)}`, "#a18a70", 1.4, 0.75),
    vector.group({ transform: { x: 164, y: 173, rotate: -9 * calling - 7 * recoil + 5 * dropped } },
      shape(`M${p(-24, 25)}Q${p(-39, 7)} ${p(-25, -26)}Q${p(-9, -46)} ${p(7, -37)}Q${p(25, -29)} ${p(27, -10)}L${p(14, 26)}Q${p(-2, 39)} ${p(-24, 25)}Z`, "#494546"),
      shape(`M${p(0, -24)}Q${p(20, -29)} ${p(23, -9)}L${p(32, -1)} ${p(26, 5)} ${p(26, 13)}Q${p(18, 23)} ${p(3, 11)}Q${p(-2, -9)} ${p(0, -24)}Z`, "#c09a75"),
      stroke(`M${p(13, -11)}q6 -3 10 0m-7 2 3 1`, "#352e30", 1.6),
      vector.ellipse({ cx: 24, cy: 8.5, rx: 2.3 + 2.8 * calling, ry: 1.1 + 3.2 * calling, fill: "#503939" }),
      stroke(`M${p(-27, 11)}Q${p(-25, -25)} ${p(-7, -32)}M${p(-23, 17)}Q${p(-17, -21)} ${p(2, -28)}`, "#a18a70", 1.5, 0.74),
      hatch(-20, 4, 6, 2.4, -6, 17, "#242b2c", 0.73),
    ),
    shape(`M${p(186, 207)}Q${p(199, 196)} ${p(205, 211)}Q${p(208 - 4 * dropped, 229 + 45 * dropped)} ${p(gripX, gripY - 9)}L${p(gripX - 9, gripY + 1)}Q${p(188, 244 + 45 * dropped)} ${p(186, 207)}Z`, "#8a705d"),
    shape(`M${p(151, 228)}Q${p(159, 219)} ${p(171, 231)}L${p(183 + 9 * reaching, 263 - 21 * reaching)} ${p(palmX - 7, palmY - 5)} ${p(palmX - 6, palmY + 7)}Q${p(188 + 10 * reaching, 289 - 27 * reaching)} ${p(169 + 13 * reaching, 279 - 22 * reaching)}Z`, "#9b7b62"),
    stroke(`M${p(161, 235)}L${p(176 + 29 * reaching, 273 - 21 * reaching)} ${p(palmX - 5, palmY + 5)}`, "#5e554b", 2),
    shape(`M${p(palmX - 8, palmY - 3)}Q${p(palmX + 4, palmY - 4)} ${p(palmX + 13, palmY - 6)}Q${p(palmX + 21, palmY - 4)} ${p(palmX + 13, palmY + 2)}Q${p(palmX + 17, palmY + 5)} ${p(palmX + 2, palmY + 8)}L${p(palmX - 8, palmY + 5)}Z`, "#c8a47d", ink, 1.4),
    shape(`M${p(gripX - 6, gripY - 3)}Q${p(gripX - 1, gripY - 10)} ${p(gripX + 7, gripY - 4)}L${p(gripX + 8, gripY + 3)} ${p(gripX - 6, gripY + 4)}Z`, "#c8a47d", ink, 1.4),
    lantern(gripX + 3, gripY + 14, t, dropped),
  );
}

function lantern(x: number, y: number, t: number, down: number) {
  const flicker = Math.sin(Math.floor(t * 12) * 1.8);
  return vector.group({ ...part("keeper-lantern"), transform: { x, y, rotate: -5 + 8 * down + flicker * 1.2 } },
    vector.circle({ cx: 0, cy: 0, r: 45 - 16 * down, fill: "#edb96b", opacity: 0.15 + flicker * 0.014, feather: 15 }),
    vector.circle({ cx: 0, cy: 0, r: 26 - 6 * down, fill: "#edb96b", opacity: 0.2, feather: 9 }),
    stroke("M-6-6v-8q6-9 12 0v8", "#382e2d", 2.4),
    shape("M-14-7L-7-12H7L14-7 11 12 15 16 11 20H-11L-15 16-11 12Z", "#403630", "#272f2e"),
    shape("M-10-6H10L7 14H-7Z", "#e9a250", "none"),
    shape(`M-5 12Q-7 4 ${flicker * 2} -4Q7 3 5 12Z`, "#fcdfa0", "none"),
    stroke("M-2-6v19m-11 3h26", "#6f4935", 1.5),
  );
}

function outcome(t: number, events: readonly GameEvent[]) {
  const { lowered, trusted, startled } = play(t, events);
  if (trusted !== undefined) return "The alder hound rests its muzzle in your palm.";
  if (t >= deadline) return "The alder hound slips back into the trees.";
  if (startled && t - startled.at < settle) {
    return startled.cause === "call" ? "Your voice sends it skittering." : "It flinches from the reaching hand.";
  }
  if (lowered === undefined) return "It pins its ears and looks away from the flame.";
  if (t - lowered < settle) return "The lantern dips. Give the hound a moment.";
  return "Its ears rise. It blinks and brings its nose forward.";
}

function draw(t: number, events: readonly GameEvent[]) {
  const { lowered, trusted, startled } = play(t, events);
  const down = lowered === undefined ? 0 : phase(t, lowered, 0.49);
  const start = Math.max(lowered ?? Infinity, startled?.at ?? -Infinity);
  const calm = phase(t, start + 0.3, 0.42);
  const blink = phase(t, start + 0.34, 0.14) * (1 - phase(t, start + 0.48, 0.24));
  const jolt = startled ? phase(t, startled.at, 0.16) * (1 - phase(t, startled.at + 0.24, 0.46)) : 0;
  const reach = startled?.cause === "reach" ? jolt * 0.56 : 0;
  const calling = startled?.cause === "call" ? jolt : 0;
  const contact = trusted === undefined ? 0 : phase(t, trusted + 0.14, 1.04);
  const openHand = trusted === undefined ? reach : lerp(reach, 1, phase(t, trusted, 0.42));
  const retreat = trusted === undefined ? phase(t, deadline, 1.06) : 0;
  const nosing = contact > 0.8 ? ((contact - 0.8) / 0.2) * (0.76 + 0.24 * Math.cos(t * 4.2)) : 0;
  const subtitle = t < 1.28 ? title : outcome(t, events);
  return Frame(size,
    Vector({ ...size, viewBox: { x: 0, y: 0, ...size } },
      grove,
      keeper(t, down, openHand, jolt * 0.65, calling),
      vector.group({ opacity: calling },
        stroke("M194 169q20-12 40-7m-31 17q17-2 27 3m-31 4q18 5 30 16", "#c4b587", 1.5),
      ),
      hound(t, Math.max(blink, nosing), Math.max(1 - calm, jolt), contact, retreat),
      groundHatch(),
      stroke("M22 390Q161 384 291 391T746 386", "#b5a486", 1.1, 0.46),
      vector.rect({ x: 0, y: 398, width: 768, height: 34, fill: "#282d2b", opacity: 0.91 }),
      vector.text({ ...part("folio-caption"), x: 384, y: 420, anchor: "middle", size: 17, family: "Georgia, serif", fill: "#f1dfb8" }, subtitle),
    ),
  );
}

export default {
  title,
  instruction: "Watch the hound’s ears and eyes. When it relaxes, let it come to you.",
  controls: [lower, offer, call],
  demo: [{ at: 1.65, action: lower }, { at: 3.5, action: offer }],
  outcome,
  draw,
} satisfies Study;
