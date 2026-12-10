import { Vector, vector, video } from "@foxworth/superimg";
import { ferryShot, ferryTiming } from "../shot";

const width = 768;
const height = 432;
const paper = "#f4efdf";
const ink = "#282a26";
const gray = "#666761";
const source = "examples/showcase/ferry-studies/ink-wash/ink-wash.media.ts";

type Point = { x: number; y: number };

function origin(entity: string, line: number) {
  return {
    id: entity,
    entity,
    sourceRef: `${source}:${line}`,
    semantic: { origin: { file: source, line, blockId: entity } },
  };
}

function wash(d: string, fill: string, opacity = 1, feather = 0) {
  return vector.path({ d, fill, opacity, ...(feather ? { feather } : {}) });
}

function brush(d: string, stroke = ink, strokeWidth = 1, opacity = 1, feather = 0) {
  return vector.path({
    d, fill: "none", stroke, strokeWidth, opacity, strokeLinecap: "round", strokeLinejoin: "round",
    ...(feather ? { feather } : {}),
  });
}

const paperFibers = Array.from({ length: 1340 }, (_, index) => {
  const x = (index * 131.71) % width;
  const y = (index * 79.42) % height;
  const span = (index % 7 + 1) * .24;
  return `M${x.toFixed(2)} ${y.toFixed(2)}l${span} ${index % 3 * .18 - .18}`;
}).join(" ");

const distantRidges = "M0 211Q25 195 40 179Q51 166 62 164Q78 136 89 138Q106 152 124 175Q150 189 172 214Q191 208 209 197Q229 200 256 222L284 240Q323 232 353 244L380 255H0Z M503 253Q535 235 551 220Q579 201 597 211Q624 187 649 178Q660 164 677 145Q682 142 686 150Q704 104 711 112Q724 125 735 163Q758 166 768 194V255Z";
const nearRidges = "M0 152Q12 135 24 130Q33 127 39 110Q45 95 59 90Q66 68 77 68Q83 69 88 84L107 107Q118 111 127 140Q154 159 169 184Q195 195 208 210Q225 216 246 242Q213 252 171 252L0 260Z M602 248Q635 236 653 219Q676 201 699 201Q727 173 746 170L768 163V254Z";
const rockStrata = "M0 168q32-10 49-49m-18 38q26-18 35-48m-25 62q25-23 39-71m-18 86q31-20 30-66m-19 70q22-8 29-40m-12 51q24-11 32-42m-17 50q24-10 32-32m-16 37q22-9 32-19m-4 27 20-11m-131-37q9-14 15-32m-15 51 23-21m584 38q27-22 50-23m-7 17q23-17 34-16m-13 21 26-14m-106 32 28-12";
const mist = vector.ref("ridge-mist");

function landscape() {
  return vector.group({ id: "misty-waterway" },
    vector.defs(vector.linearGradient({ id: mist, x1: "0%", y1: "0%", x2: "0%", y2: "100%" },
      vector.stop({ offset: 0, stopColor: paper, stopOpacity: 0 }),
      vector.stop({ offset: .49, stopColor: paper, stopOpacity: .18 }),
      vector.stop({ offset: 1, stopColor: paper }),
    )),
    vector.rect({ width, height, fill: paper }),
    wash(distantRidges, "#9b9b8c", .45, 2.2),
    brush(distantRidges, "#8a8d80", 1.1, .2),
    wash(nearRidges, "#777b71", .53, 1.1),
    wash("M0 188Q18 165 34 156Q55 132 68 95L78 74Q69 130 79 147Q81 167 101 187L121 213L0 232Z", "#424640", .26, 2.5),
    brush(rockStrata, "#585e55", 4, .3, .85),
    brush(rockStrata, "#5d635a", .85, .35),
    vector.rect({ x: 0, y: 170, width, height: 101, fill: mist }),
    wash("M0 261q72-13 123-10 41 3 79 2-23 8-75 9T0 267Z M581 264q43-9 77-7 54 2 110-9v13q-92 10-187 3Z", "#77786a", .25, 1.25),
    brush("M112 275q78-5 156-1m-68 8 38-1m346-5q85-3 164-5m-70 13 48-2M277 271l47-1", "#8f907f", 1.1, .27),
    brush(paperFibers, "#807754", .45, .20),
  );
}

function river(seconds: number, gust: number, depart: number) {
  const ripples = Array.from({ length: 47 }, (_, index) => {
    const x = ((index * 117.41) % 773) - 19 + Math.sin(seconds * .85 + index) * (4 + gust * 9);
    const y = 274 + (index * 11.03) % 156;
    const length = 9 + index % 7 * 5 + (y - 270) * .16;
    return `M${x} ${y}q${length * .45} ${-1.4 - gust} ${length} 0`;
  }).join(" ");
  return vector.group({ id: "river-marks" },
    brush(ripples, "#6d756d", .75, .22),
    brush(ripples, "#7d857b", 2, .13, 1.05),
    wash(`M${342 + depart * 68} 365q133-8 349-6q55 1 99-8q-77 24-204 22q-149 4-244-8Z`, "#838679", .26, 2.7),
    brush(`M${352 + depart * 26} 378q77 5 135-1m-95 15q69 4 191-3m-36-6q46 0 126-9m-258 28q60 4 100-1`, "#5e675f", 1.5, .31),
  );
}

function pier() {
  const planks = "M0 314q113-3 217 0l131-1 -3 13Q156 328 0 326Z M20 322l14-1 -2 87 -8-5Z M117 323l16-1 -3 69 -10 6Z M267 324l13-1 4 62 -13-2Z M324 324l11-1 -2 51 -9 4Z";
  return vector.group(origin("pier", 81),
    wash(planks, ink, .26, 2.1),
    wash(planks, "#504f45", .91),
    brush("M0 315l95 1m8-1 80-1m21 1 74-1m12 1 51-1M2 324l65-1m47 1 82-1m15 0 64 1m18-1 46-2M27 329l2 59m96-52-1 53m149-60 5 38m51-37-1 37", "#aca48b", 1.3, .72),
    brush("M22 397l4 18m12-12 2 22m79-28-1 19m14-22 4 9m136-17 1 11m10-13 2 18", "#6e7065", 1.5, .3, .6),
  );
}

function ferry(boat: Point) {
  const hull = "M345 313q55-5 128-3q135 2 201-1q23 0 39-11q-8 21-22 36q-18 23-49 27q-96 14-218 5q-58-3-76-39Z";
  return vector.group({ ...origin("ferry", 91), transform: boat },
    wash(hull, ink, .31, 2.35),
    wash(hull, "#4c4b40", .95),
    wash("M350 319q98-1 198 3q81 2 151-14q-18 17-51 24Q599 344 431 336q-53-4-81-17Z", "#8d8a77", .71),
    wash("M353 326q35 20 100 24q100 6 171-4q37-3 61-14q-24 35-124 38q-97 4-151-5q-38-7-57-39Z", ink, .83, .63),
    brush("M353 323q41 7 87 7m12 1q47 3 85 2m10 0q57 0 90-6m10-2q39-6 52-15M378 346q43 13 104 13m8 0q92 1 133-7m14-2 30-7", "#bab29a", 1.5, .62),
    brush("M368 314q29-2 49-1m6 0 83 1m7 0 96-1m8-1 42-1", "#292b25", 2.15, .84),
  );
}

function limb(hip: number, side: number, stride: number, pilot: boolean) {
  const shoe = side * (pilot ? 7 : 5) + stride * side * 17;
  const lift = Math.max(0, -stride * side) * 11;
  const knee = (shoe + hip) * .55 - lift * .3;
  return vector.group({},
    brush(`M${hip} ${pilot ? -41 : -34}Q${knee} -20 ${shoe} ${-4 - lift}`, side > 0 ? ink : gray, pilot ? 9 : 6.7),
    wash(`M${shoe - 3} ${-7 - lift}q3 4 8 3l3 3q-6 2-12 0Z`, ink),
  );
}

function raisedArm(start: Point, hand: Point, pilot: boolean) {
  const bend = { x: (start.x + hand.x) * .5 + (pilot ? -4 : 4), y: (start.y + hand.y) * .5 + 8 };
  const wrist = { x: hand.x * .9 + bend.x * .1, y: hand.y * .9 + bend.y * .1 };
  const seam = `M${start.x} ${start.y}Q${bend.x} ${bend.y} ${wrist.x} ${wrist.y}`;
  return vector.group({},
    brush(seam, ink, pilot ? 13 : 9, .22, .9),
    brush(seam, pilot ? "#555850" : "#787d72", pilot ? 11 : 7.5),
    brush(`M${wrist.x} ${wrist.y}L${hand.x} ${hand.y}`, "#ada089", 4.1),
    vector.ellipse({ cx: hand.x, cy: hand.y, rx: pilot ? 3.8 : 3.2, ry: 2.65, fill: "#b6a78e" }),
  );
}

function child(feet: Point, hand: Point, stride: number, gust: number) {
  const coat = "M-7-64q9-4 19 1q5 9 4 18l6 16q-18 5-38-1q5-8 6-17q-2-10 3-17Z";
  return vector.group({ ...origin("child", 125), transform: feet },
    limb(-4, -1, stride, false),
    limb(5, 1, stride, false),
    brush(`M-6-61q-12 10 ${-13 - gust * 4} 21l${7 + stride * 9} 6`, gray, 6, .82),
    wash(coat, "#6f7469", .3, 1.6),
    wash(coat, "#797e70"),
    wash("M-6-61q5 4 12 4l7 27q-14 0-24-2l3-11Z", "#5d655a", .75),
    brush("M-6-60q6 7 15 5m-17 25q12 2 23 0m-20-19 6 14m11-10 3 10", paper, .8, .62),
    wash("M-9-72q-2-10 7-12q13-3 15 8l4 3-4 2q-1 7-6 7l-1 4-6-2v-4q-8 0-9-6Z", "#b7aa92"),
    wash("M-9-69q-7-8 0-14q6-6 16-3q5 2 6 6q-7-1-12 2l-3 6-2-3-3 5Z", ink),
    brush("M8-74l2-.5", ink, 1.4),
    raisedArm({ x: 7, y: -57 }, { x: hand.x - feet.x, y: hand.y - feet.y }, false),
  );
}

function pilot(feet: Point, hand: Point) {
  const coat = "M-11-82q12-5 24 2q7 13 5 28l6 19q-7 8-26 7l-22-6q7-13 7-27q0-15 6-23Z";
  return vector.group({ ...origin("ferryperson", 142), transform: feet },
    limb(5, 1, 0, true),
    limb(-6, -1, 0, true),
    brush("M12-73q12 15 10 25l-7 10", gray, 10),
    wash(coat, ink, .33, 1.9),
    wash(coat, "#40443c"),
    wash("M-11-81q6 8 12 11l6 42q-16-1-28-6l6-17Z", "#333932", .85),
    brush("M-11-80q9 8 21 10M1-69q-6 7-4 26m9-11 8 20m-32-2q15 7 32 3m-27-14 3-13", "#b6b39e", 1.2, .66),
    brush("M-12-34q5 3 14 3m8-1 4-1", "#242820", 2.3, .75),
    wash("M12-97q1-13-11-16q-10-3-15 10l-2 8-4 4 5 2q2 6 8 7l0 5 7-1 1-7q8-2 11-10Z", "#aa9e85"),
    wash("M12-97q6-14-6-19q-14-6-21 7q-4 3-4 7q11-5 17-3l4 6 4-1 1 6Z", ink),
    wash("M-17-81q7 6 16 3q-3 8-9 6q-6-1-7-9Z", "#55574a"),
    brush("M-14-96l5 1", ink, 1.55),
    raisedArm({ x: -10, y: -72 }, { x: hand.x - feet.x, y: hand.y - feet.y }, true),
  );
}

function cap(anchor: Point & { angle: number }) {
  const crown = "M-13-2q-1-11 7-15q11-6 18 2q4 4 4 12q7 0 11 4q-3 4-14 2l-12-3q-7 2-14-2Z";
  return vector.group({
    ...origin("cap", 161),
    transform: { x: anchor.x, y: anchor.y, rotate: anchor.angle, originX: 0, originY: 0 },
  },
    wash(crown, "#9d3929", .44, 1),
    wash(crown, "#ac3927"),
    wash("M-12-5q8 2 17 0l11 2q-1 4-12 4L-12-1Z", "#762e22"),
    brush("M-9-10q3-7 10-7m4 0q4 2 5 6m-18 7 7 1m17 3 5 1", "#da8161", 1.25, .96),
  );
}

const backdrop = landscape();

export default video({
  size: { width, height },
  fps: 24,
  duration: "8s",
  render(ctx) {
    const s = ferryShot(ctx.timeline.seconds, ctx.director(ferryTiming));
    return Vector({ width, height },
      backdrop,
      river(ctx.timeline.seconds, s.gust, s.depart),
      ferry(s.boat),
      pier(),
      child(s.child, s.childHand, s.stride, s.gust),
      pilot(s.pilot, s.pilotHand),
      cap(s.cap),
    );
  },
});
