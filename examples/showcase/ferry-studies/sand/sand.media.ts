import { Vector, vector, video } from "@foxworth/superimg";
import { ferryShot, ferryTiming } from "../shot";

const width = 768;
const height = 432;
const dark = "#351207";
const coffee = "#602609";
const rust = "#984517";
const amber = "#e89634";
const gold = "#ffd17a";
const light = "#ffdda0";
const source = "examples/showcase/ferry-studies/sand/sand.media.ts";

type Point = { x: number; y: number };

function origin(entity: string, line: number) {
  return {
    id: entity,
    entity,
    sourceRef: `${source}:${line}`,
    semantic: { origin: { file: source, line, blockId: entity } },
  };
}

function fill(d: string, color: string, opacity = 1, feather = 0) {
  return vector.path({ d, fill: color, opacity, ...(feather ? { feather } : {}) });
}

function stroke(d: string, color: string, strokeWidth: number, opacity = 1, feather = 0) {
  return vector.path({
    d, fill: "none", stroke: color, strokeWidth, opacity, strokeLinecap: "round",
    ...(feather ? { feather } : {}),
  });
}

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function grain(x: number, y: number, radius: number, skew: number) {
  return `M${x.toFixed(1)} ${y.toFixed(1)}l${radius.toFixed(2)} ${skew.toFixed(2)}`;
}

const spread = random(1609);
const looseSand = Array.from({ length: 7600 }, () => ({
  x: spread() * width,
  y: spread() * height,
  radius: .14 + spread() * 1.35,
  angle: spread() * 2 - 1,
  density: spread(),
}));

function pileDensity(x: number, y: number) {
  const top = 26 + 13 * Math.sin(x / 46) + 8 * Math.cos(x / 17);
  const bottom = 409 + 9 * Math.sin(x / 53) + 11 * Math.sin(x / 29);
  const left = 19 + 10 * Math.sin(y / 30);
  const right = 753 + 13 * Math.sin(y / 23);
  const distance = Math.min(y - top, bottom - y, x - left, right - x);
  return Math.max(0, Math.min(1, .6 - distance / 58));
}

const grainBands = [[], [], [], []] as string[][];
for (const { x, y, radius, angle, density } of looseSand) {
  const pile = pileDensity(x, y);
  const water = y > 281 ? .29 : .09;
  if (density > water + pile * .73) continue;
  const band = pile > .4 ? (density < .3 ? 3 : 2) : density < .045 ? 0 : 1;
  grainBands[band]!.push(grain(x, y, radius, radius * angle * .55));
}

const sky = vector.ref("backlit-glass");
const banks = "M0 233q17-5 46-8q19-2 32-12q15-7 27 0q17 1 28 12q42 8 74 26q48 2 78 19H0Z M575 268q27-8 47-17q24-9 44-8q17-6 28-12q21-4 29-21q18-13 45-15v83Z";
const waterMass = "M0 279q96-15 208 0q132 7 210 0q113-13 180-7q100 5 170-5v165H0Z";
const rim = "M0 0H768V32q-34 9-55 3t-71-4q-33 2-55-4q-45-15-91-4q-53 9-110 3q-53 4-102 9q-75 0-103-7q-22-4-54 4q-53 13-73 28Q31 75 0 85Z M0 401q35-9 61 4q32 20 75 11q50-12 91-10q52 2 101 8q54 10 107 3q85-10 143-4q50 8 90-4q62-18 100-11v34H0Z";

function glass() {
  return vector.group(origin("backlit-glass", 80),
    vector.defs(vector.radialGradient({ id: sky, cx: "47%", cy: "39%", r: "64%" },
      vector.stop({ offset: 0, stopColor: "#fff0b8" }),
      vector.stop({ offset: .38, stopColor: "#ffcf71" }),
      vector.stop({ offset: .77, stopColor: "#ca6b20" }),
      vector.stop({ offset: 1, stopColor: "#75310e" }),
    )),
    vector.rect({ width, height, fill: sky }),
    fill(banks, rust, .74, 2.7),
    fill(banks, coffee, .24, .7),
    fill(waterMass, coffee, .58, 3),
    fill(rim, dark, .89, 4),
    stroke(rim, coffee, 9, .5, 3),
    stroke(grainBands[0]!.join(" "), coffee, .68, .26),
    stroke(grainBands[1]!.join(" "), gold, .9, .36),
    stroke(grainBands[2]!.join(" "), dark, 1.12, .43),
    stroke(grainBands[3]!.join(" "), gold, .75, .43),
  );
}

const furrowRandom = random(42);
const sweptWater = Array.from({ length: 27 }, (_, i) => ({
  x: furrowRandom() * 850 - 100,
  y: 282 + i * 5.15,
  length: 58 + furrowRandom() * 202,
  phase: furrowRandom() * 7,
  thickness: 1 + furrowRandom() * 2.9,
}));

function furrows(seconds: number, s: ReturnType<typeof ferryShot>) {
  const marks = sweptWater.map(({ x, y, length, phase, thickness }) => {
    const tip = x + 8 * Math.sin(seconds * .61 + phase) + s.depart * (y - 230) / 14;
    const bow = Math.sin(phase) * 8 + 3 + s.gust * 5;
    const bank = `M${tip - 3} ${y + thickness}q${length * .33} ${bow + 2} ${length * .64} 1t${length * .36} -3`;
    const channel = `M${tip} ${y}q${length * .34} ${bow} ${length * .64} 0t${length * .36} -2`;
    return vector.group({},
      stroke(bank, dark, thickness * 1.8, .39, 1.65),
      stroke(channel, gold, thickness, .61, .6),
      stroke(channel, light, thickness * .36, .58),
    );
  });
  return vector.group(origin("swept-water", 110), ...marks);
}

const fleckRandom = random(182);
function texture(x: number, y: number, w: number, h: number, count: number) {
  return Array.from({ length: count }, () => {
    const radius = .2 + fleckRandom() * 1.45;
    return grain(x + fleckRandom() * w, y + fleckRandom() * h, radius, radius * (fleckRandom() - .5));
  }).join(" ");
}

const dockShape = "M0 313q24-3 47 0q83 1 134-1q73-1 109 0l58 .7-3 14q-65 3-149 1L0 332Z M22 327l14-1-2 95-13 5Z M121 325l14-1 4 72-14 1Z M248 326l16-1-3 63-13 3Z M314 325h16l-3 51-12 4Z";
const hullShape = "M345 313q46 2 93 0q139 1 236-2q27-1 39-13q-5 22-19 38q-20 26-53 29q-131 13-219 5q-52-4-70-32Z";
const coatChild = "M-9-65q12-5 21 1q5 8 6 25l4 11q-17 7-39 0q5-9 6-19Z";
const coatPilot = "M-11-83q12-5 24 1q9 12 10 31q1 11 6 25q-19 9-50-1q5-14 7-31Z";
const dockGrains = texture(0, 310, 350, 118, 1350);
const hullGrains = texture(345, 302, 360, 73, 1600);
const childGrains = texture(-18, -67, 40, 44, 290);
const pilotGrains = texture(-25, -88, 54, 68, 520);
const capGrains = texture(-17, -23, 38, 25, 170);

function sandShape(id: string, shape: string, grains: string, color: string, opacity = .58) {
  const clip = vector.ref(id);
  return vector.group({},
    vector.defs(vector.clip({ id: clip }, fill(shape, dark))),
    stroke(shape, dark, 3.7, .48, 1.7),
    fill(shape, color),
    vector.group({ clip },
      stroke(grains, gold, .85, opacity),
      stroke(grains, dark, .46, .63, .15),
    ),
  );
}

const dock = vector.group(origin("pier", 156),
  sandShape("pier-grain", dockShape, dockGrains, dark),
  stroke("M1 315q44 1 56 0m13 1q39-2 98 0m12-1q85-2 157 0M31 333l-1 70m98-68l3 49m124-49l-2 49m66-47l2 30", amber, 1.3, .69),
  stroke("M0 324q89-4 155-1m21 0q82-4 164-3", gold, .7, .48),
);

function boat(at: Point) {
  return vector.group({ ...origin("ferry", 163), transform: at },
    sandShape("hull-grain", hullShape, hullGrains, coffee),
    fill("M350 328q76 18 184 14q112 1 163-13q-20 33-64 36q-142 13-227 3q-38-6-56-40Z", dark, .75),
    stroke("M355 320q115 5 237 2q66 0 101-10m-315 35q70 21 174 14m19-1q71-3 100-14", gold, 1.7, .71),
    stroke("M367 332q55 7 101 9m13 1q93 4 178-9M407 364q36 7 89 4", amber, .87, .7),
  );
}

function legs(stride: number, tall: boolean) {
  return vector.group({}, ...[-1, 1].map(side => {
    const lift = Math.max(0, -stride * side) * 11;
    const shoe = side * (tall ? 11 : 6) + stride * side * 16;
    const hip = side * (tall ? 9 : 5);
    const shin = `M${hip} ${tall ? -35 : -32}Q${(shoe + hip) * .52} -20 ${shoe} ${-4 - lift}`;
    return vector.group({},
      stroke(shin, dark, tall ? 12 : 9, .42, 1.2),
      stroke(shin, side > 0 ? dark : coffee, tall ? 10 : 7.5),
      stroke(`M${shoe - 4} ${-3.3 - lift}h${tall ? 10 : 9}`, dark, 5.7),
      stroke(`M${shoe - 3} ${-3.8 - lift}h5`, amber, .86, .65),
    );
  }));
}

function reach(hand: Point, tall: boolean) {
  const shoulder = { x: tall ? -11 : 6, y: tall ? -72 : -56 };
  const elbow = {
    x: (shoulder.x + hand.x) * .5 + (tall ? -1 : 3),
    y: (shoulder.y + hand.y) * .5 + 8,
  };
  const wrist = { x: hand.x * .91 + elbow.x * .09, y: hand.y * .91 + elbow.y * .09 };
  const sleeve = `M${shoulder.x} ${shoulder.y}Q${elbow.x} ${elbow.y} ${wrist.x} ${wrist.y}`;
  return vector.group({},
    stroke(sleeve, dark, tall ? 14 : 11, .34, 1.15),
    stroke(sleeve, tall ? dark : rust, tall ? 11.5 : 8.8),
    stroke(sleeve, amber, 1, .58),
    vector.ellipse({ cx: hand.x, cy: hand.y, rx: tall ? 4.3 : 3.3, ry: 3.1, fill: gold, stroke: coffee, strokeWidth: 1 }),
  );
}

function figures(s: ReturnType<typeof ferryShot>) {
  return vector.group({},
    vector.group({ ...origin("child", 204), transform: s.child },
      legs(s.stride, false),
      stroke(`M-7 -59q-8 5 ${-9 - s.gust * 5} 17l${6 + s.stride * 9} 8`, coffee, 6.5),
      sandShape("child-coat-grain", coatChild, childGrains, rust, .69),
      fill("M-10-78q4-11 14-7q7 1 8 9l5 4-4 2q-1 6-7 7l-1 4-5-2v-3q-10 0-10-14Z", amber),
      fill("M-10-70q-6-11 4-16q11-6 19 4q-6-3-9 4l-4 5q-2-6-5-3l-1 6Z", coffee),
      stroke("M9-74l2-.6M-7-60q9 6 17 4M-13-30q12 3 26 1", gold, 1.05, .84),
      reach({ x: s.childHand.x - s.child.x, y: s.childHand.y - s.child.y }, false),
    ),
    vector.group({ ...origin("ferryperson", 213), transform: s.pilot },
      legs(0, true),
      stroke("M12-75q14 10 9 27l-9 10", dark, 10),
      sandShape("pilot-coat-grain", coatPilot, pilotGrains, coffee),
      fill("M12-97q2-18-10-20q-12-2-17 13l-2 6-6 6 7 1q0 7 8 10v5l9 1 2-8q8-4 9-14Z", amber),
      fill("M11-92q-4-11-1-16q-12-5-27 4q1-12 10-15q12-7 22 2q11 10-4 25Z", dark),
      fill("M-16-88q8 6 19 2q-3 10-12 9q-5-2-7-11Z", coffee),
      stroke("M-16-79q6 5 18 4m-16 44q14 4 34 1M-14-97l4 .4", gold, 1.2, .85),
      reach({ x: s.pilotHand.x - s.pilot.x, y: s.pilotHand.y - s.pilot.y }, true),
    ),
  );
}

const capShape = "M-15-2q-1-10 4-15q5-6 14-5q10 2 11 13l1 5q9 2 11 5q-7 4-19-.8q-16 3-22-2.2Z";
function cap(at: Point & { angle: number }) {
  return vector.group({
    ...origin("cap", 227),
    transform: { x: at.x, y: at.y, rotate: at.angle, originX: 0, originY: 0 },
  },
    stroke(capShape, gold, 2.8, .78, .55),
    sandShape("cap-grain", capShape, capGrains, dark, .79),
    stroke("M-12-8q10 2 23 0M-10-13q5-7 12-6M13-3q5 3 9 3", amber, 1.35, .9),
  );
}

const wakeRandom = random(791);
const wakeGrains = Array.from({ length: 165 }, () => ({
  f: wakeRandom(),
  offset: (wakeRandom() - .5) * 29,
  spread: wakeRandom(),
  size: .2 + wakeRandom() * 1.5,
}));

function flightTrace(s: ReturnType<typeof ferryShot>, trail: number, seconds: number) {
  const end = s.owner === "wind" ? s.cap : { x: 506, y: 206 };
  const start = { x: 220, y: 233 };
  const arc = s.owner === "wind" ? (end.x - start.x) * .28 : 80;
  const path = `M${start.x} ${start.y}Q${(end.x + start.x) * .49} ${(end.y + start.y) * .5 - arc} ${end.x} ${end.y}`;
  const grains = wakeGrains.map(({ f, offset, spread, size }) => {
    const x = start.x + (end.x - start.x) * f + (seconds - 1.35) * spread * (1 - f) * 9;
    const y = start.y + (end.y - start.y) * f - 2 * arc * f * (1 - f) +
      offset * (.24 + (1 - f) * .86) - 4 * Math.sin(f * 9 + seconds * 3);
    return grain(x, y, size, .1);
  }).join(" ");
  return vector.group({ ...origin("gust-in-grains", 246), opacity: trail },
    stroke(path, light, 10, .68, 2.9),
    stroke(path, gold, 2.2, .54, .6),
    stroke(grains, coffee, 1.07, .6),
  );
}

const backdrop = glass();

export default video({
  size: { width, height },
  fps: 24,
  duration: "8s",
  render(ctx) {
    const s = ferryShot(ctx.timeline.seconds, ctx.director(ferryTiming));
    const d = ctx.director({ cues: { appear: [1.35, 1.85], settle: [2.63, 3.34] } });
    const trail = d.span("appear", "outCubic") * (1 - d.span("settle", "inOutQuad"));
    return Vector({ width, height },
      backdrop,
      furrows(ctx.timeline.seconds, s),
      boat(s.boat),
      dock,
      trail > 0 ? flightTrace(s, trail, ctx.timeline.seconds) : null,
      figures(s),
      cap(s.cap),
    );
  },
});
