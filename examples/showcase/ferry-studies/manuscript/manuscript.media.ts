import { Vector, vector, video } from "@foxworth/superimg";
import { ferryShot, ferryTiming } from "../shot";

const width = 768;
const height = 432;
const ink = "#4c332e";
const vellum = "#eddbad";
const ivory = "#f8e8c3";
const gold = "#bd8f42";
const paleGold = "#f7dfa2";
const lapis = "#2c4d73";
const skyBlue = "#5d7d97";
const vermilion = "#a9382e";
const pink = "#d58b72";
const verdigris = "#567565";
const flesh = "#eab58d";
const gilding = vector.ref("leaf-gold");
const fibers = vector.ref("vellum-fibers");
const panel = vector.ref("miniature-panel");
const source = "examples/showcase/ferry-studies/manuscript/manuscript.media.ts";

type Point = { x: number; y: number };
type Paint = string | ReturnType<typeof vector.ref>;

function provenance(entity: string, line: number) {
  return { id: entity, entity, sourceRef: `${source}:${line}`, semantic: { origin: { file: source, line, blockId: entity } } };
}

function shape(d: string, fill: Paint, stroke = ink, strokeWidth = 1.15) {
  return vector.path({ d, fill, stroke, strokeWidth, strokeLinecap: "round", strokeLinejoin: "round" });
}

function pen(d: string, stroke = ink, strokeWidth = .8, opacity = 1) {
  return vector.path({ d, fill: "none", stroke, strokeWidth, opacity, strokeLinecap: "round", strokeLinejoin: "round" });
}

function dot(cx: number, cy: number, r: number, fill: Paint) {
  return vector.circle({ cx, cy, r, fill });
}

function definitions() {
  return vector.defs(
    vector.linearGradient({ id: gilding, x1: "0%", y1: "88%", x2: "93%", y2: "12%" },
      vector.stop({ offset: 0, stopColor: "#bb8b43" }),
      vector.stop({ offset: .25, stopColor: "#e9bc6b" }),
      vector.stop({ offset: .49, stopColor: "#f6dda0" }),
      vector.stop({ offset: .59, stopColor: "#dfb469" }),
      vector.stop({ offset: .8, stopColor: "#efd293" }),
      vector.stop({ offset: 1, stopColor: "#cf9e4c" }),
    ),
    vector.pattern({ id: fibers, width: 93, height: 67, patternUnits: "userSpaceOnUse" },
      ...Array.from({ length: 70 }, (_, i) =>
        vector.ellipse({
          cx: (i * 709 % 911) / 10, cy: (i * i * 23 % 661) / 10,
          rx: .4 + (i % 7) * .18, ry: .25 + (i % 5) * .07,
          fill: i % 3 === 0 ? "#795337" : "#fff9d7", opacity: i % 3 === 0 ? .16 : .36,
        })),
    ),
    vector.clip({ id: panel }, vector.rect({ x: 48, y: 47, width: 672, height: 337 })),
  );
}

function sprig(x: number, y: number, rotate: number, color: string) {
  return vector.group({ transform: { x, y, rotate, originX: 0, originY: 0 } },
    pen("M0 12Q-3-2 3-19M-1 5Q-9 0-14-1M0 0Q6-7 12-8", "#6f6141", .8),
    shape("M0 2Q-3-9-12-11Q-12-3 0 2ZM1-5Q3-15 12-17Q14-10 1-5Z", color, "#71513a", .65),
    shape("M2-16q-6-6 1-9q5 2-1 9ZM-12 0q-7 3-9-1q3-4 9 1Z", gilding, gold, .65),
    pen("M-10-9l7 8m13-14L4-8", paleGold, .65),
  );
}

function rosette(x: number, y: number, color: string) {
  const petal = "M0 0Q-8-5-3-10Q1-13 4-8Q6-4 0 0Z";
  return vector.group({ transform: { x, y } },
    ...[0, 72, 144, 216, 288].map(rotate =>
      vector.group({ transform: { rotate, originX: 0, originY: 0 } }, shape(petal, color, "#82523d", .7))),
    dot(0, 0, 3.2, paleGold),
    dot(0, 0, 1.15, gold),
  );
}

function margin() {
  return vector.group({},
    vector.rect({ x: 42, y: 41, width: 684, height: 349, fill: "none", stroke: gold, strokeWidth: 2 }),
    vector.rect({ x: 45, y: 44, width: 678, height: 343, fill: "none", stroke: vermilion, strokeWidth: 1 }),
    vector.rect({ x: 48, y: 47, width: 672, height: 337, fill: "none", stroke: ink, strokeWidth: 1.1 }),
    pen("M30 365C7 321 43 289 25 243S46 186 24 139 36 86 29 50C28 24 52 29 79 26S115 18 140 25 184 30 213 24 253 17 288 25 335 32 370 25 422 16 452 24 497 32 530 24 574 18 605 24 648 33 680 24 741 14 741 51C726 88 756 105 740 145S752 193 738 228 752 265 740 308 749 355 738 379", "#8a7748", 1.1),
    pen("M29 367C27 389 42 413 74 401S118 395 152 403 203 409 236 402 282 395 313 402 362 409 396 402 441 395 475 402 521 409 555 402 603 394 634 402 687 410 722 402Q739 397 738 379", "#8a7748", 1.1),
    ...Array.from({ length: 14 }, (_, i) =>
      sprig(61 + i * 49.5, 25 + (i % 2) * 2, i % 2 ? -100 : 88, i % 3 ? verdigris : lapis)),
    ...Array.from({ length: 13 }, (_, i) =>
      sprig(85 + i * 49.5, 402 - (i % 2) * 2, i % 2 ? 82 : -93, i % 3 ? lapis : verdigris)),
    ...Array.from({ length: 7 }, (_, i) =>
      vector.group({},
        sprig(27, 64 + i * 47, i % 2 ? -14 : 169, i % 3 ? verdigris : lapis),
        sprig(741, 71 + i * 47, i % 2 ? 178 : 20, i % 3 ? lapis : verdigris),
      )),
    ...[29, 740].flatMap(x => [27, 403].map(y => rosette(x, y, x < 100 ? vermilion : lapis))),
    ...[170, 336, 500, 665].map((x, i) => rosette(x, i % 2 ? 401 : 25, i % 2 ? vermilion : lapis)),
  );
}

function turret(x: number, y: number, roof: string) {
  return vector.group({ transform: { x, y } },
    shape("M-18 62V-4H12V62Z", "#d6ab79", "#936647", .9),
    shape("M12 62V-4L21 3V59Z", "#a67858", "#936647", .9),
    shape("M-24-3L-4-34 19-3Z", roof, "#785845", .9),
    pen("M-19-5L-3-29 13-5M-14 10h27m-27 13h27m-27 13h27m-27 13h27", "#f2d491", .65),
    shape("M-8 19V10q5-9 10 0v9Z", "#684c4a", "#ecd19d", .7),
  );
}

function landscape(seconds: number) {
  return vector.group({},
    vector.rect({ x: 48, y: 47, width: 672, height: 337, fill: gilding }),
    ...Array.from({ length: 94 }, (_, i) => {
      const x = 55 + (i * 491 % 655);
      const y = 55 + (i * i * 271 % 210);
      return pen(`M${x-2} ${y}h4m-2-2v4`, i % 3 ? "#a87d45" : "#fff0bf", .65, .52);
    }),
    shape("M48 126Q70 128 70 118Q84 120 85 109Q95 113 99 107Q113 116 124 112Q133 126 156 125Q160 134 173 135H48Z", "#edd49a", "#b2854d", .8),
    pen("M55 131h97m-80 4h51", "#faf0c1", .75),
    shape("M48 245Q75 191 105 198Q134 162 181 192Q200 173 214 199Q242 196 266 236L303 260H48Z", "#91a075", "#7b7751", .9),
    shape("M48 234Q93 208 136 230Q178 191 218 225Q260 212 304 256L335 264H48Z", "#687f65", "#617156", .95),
    pen("M158 219q28-16 42 0m31 13q27-10 44 11m-217-20q16-13 43-8", "#bdba83", .85),
    shape("M48 213L145 213 177 230 239 230 256 251H48Z", "#c4976d", "#80624c", .9),
    turret(77, 177, vermilion),
    turret(115, 197, lapis),
    turret(161, 202, vermilion),
    shape("M48 247Q137 247 192 250T310 261Q424 241 528 251T720 249V387H48Z", skyBlue, "#48667b", 1),
    ...Array.from({ length: 8 }, (_, row) =>
      vector.group({}, ...Array.from({ length: 8 }, (_, col) => {
        const x = 51 + col * 89 + (row % 2) * 23;
        const y = 262 + row * 16 + Math.sin(seconds * 1.2 + row * .78 + col * .75) * 1.6;
        return vector.group({},
          pen(`M${x} ${y}q9-4 17 0t18 0t18 0m-37 4q7-2 14 0t17-1`, row % 2 ? "#d3d6b6" : "#eff1d3", .9, .84),
          pen(`M${x + 38} ${y + 7}q10-4 24 0`, "#244767", .9, .7),
        );
      }))),
  );
}

function mooring() {
  return vector.group({ ...provenance("pier", 143) },
    shape("M48 302L273 302 348 313H48Z", "#e0bc86"),
    shape("M48 313H348L339 332 326 343 48 360Z", "#c4986d"),
    shape("M48 335L341 328 335 338 48 356Z", "#9a745a", "#775542", .8),
    pen("M49 317H345m-295 7l291-1m-285 23l279-12m-282 20l271-14", "#e9c896", .9),
    ...[72, 102, 132, 164, 196, 228, 260, 292, 320].map((x, i) =>
      pen(`M${x} 313l-3 8 4 5m${i % 2 ? 9 : -8} 5l4 7-2 4`, "#715745", .68)),
    shape("M310 314v-19q5-4 9 0l-1 19m-228 5v-20q5-4 9 0v20", "#8c674c"),
    sprig(81, 322, -28, verdigris), sprig(63, 324, -44, verdigris),
  );
}

function ferry(pos: Point, gust: number) {
  return vector.group({ ...provenance("ferry", 156), transform: pos },
    pen("M615 306L615 79M621 309L617 82", "#674b38", 2.5),
    pen("M617 90L570 309M617 93L698 305M616 113L669 304M617 88L601 310", "#745338", .85),
    shape("M616 88Q635 77 650 86L668 84 655 91 667 98Q643 92 617 103Z", vermilion),
    pen("M619 91Q627 86 635 88m-15 11q13-9 26-6", "#f6c58c", .7),
    vector.group({ transform: { x: 0, y: 0, rotate: 1.5 * gust, originX: 617, originY: 113 } },
      shape("M578 113L695 102Q705 156 723 194Q659 185 584 212Q601 163 578 113Z", ivory, "#84624a", 1.1),
      shape("M579 115L695 104 700 125 587 142Q584 128 579 115ZM591 174L712 162 721 190Q661 182 587 210Z", "#b95544", "#a45443", .65),
      pen("M590 116Q612 163 598 202M610 111Q630 155 621 197M635 109Q649 143 644 191M656 107Q668 139 669 187M678 105Q689 142 696 187", "#9d7554", .7, .86),
      pen("M584 120l109-13m-103 29l110-14m-107 57l119-13m-121 37q78-21 128-17", "#f3cc90", .9),
      pen("M574 113L695 101", "#674b38", 2.5),
      dot(575, 113, 2.1, gold),
    ),
    shape("M345 313H713L726 286 729 314Q723 342 690 355Q636 373 429 372Q368 366 354 338Z", "#7c4232"),
    shape("M351 318H707L720 309 714 328Q673 352 588 354L421 357Q377 353 365 339Z", lapis),
    shape("M371 346Q421 357 588 350Q688 345 716 327Q702 348 687 355Q581 369 440 367Q393 365 371 346Z", vermilion),
    pen("M346 314h365l16-23M359 330q179 9 355-9M367 344q181 16 337-11M396 359q158 17 290-9", "#ebc075", 1.3),
    pen("M359 324q179 9 355-9M383 352q159 18 308-8", "#dea078", .6),
    ...Array.from({ length: 19 }, (_, i) => {
      const x = 374 + 17 * i;
      return shape(`M${x} 333l4-3 4 3-4 3Z`, gilding, "#967348", .55);
    }),
    shape("M659 313v-17l12 1v7l8 1v-8h8v7l8-1v-9h9v16Z", "#b97753", "#72503a"),
    pen("M661 309l42-4", "#efc080"),
  );
}

function arm(hand: Point, shoulder: Point, color: string, accent: string) {
  const x = hand.x;
  const y = hand.y;
  const dx = shoulder.x - x;
  const dy = shoulder.y - y;
  const elbowX = x + dx * .53 - Math.sign(dx) * 4;
  const elbowY = y + dy * .53 + 10;
  const sleeve = `M${shoulder.x} ${shoulder.y}Q${elbowX} ${elbowY} ${x} ${y}`;
  return vector.group({},
    pen(sleeve, ink, 12),
    pen(sleeve, color, 9.5),
    pen(`M${shoulder.x} ${shoulder.y-2}Q${elbowX} ${elbowY-3} ${x} ${y-3}`, accent, .85),
    shape(`M${x-4} ${y-2}q1-4 3-2l1 2 4-1q4 1 0 4l-4 2q-3 1-4-3Z`, flesh, "#7f5443", .7),
    pen(`M${x} ${y+1}l4-1`, "#ac6f54", .5),
  );
}

function child(pos: Point, hand: Point, stride: number, gust: number) {
  const near = 11 * stride;
  const far = -near;
  return vector.group({ ...provenance("child", 201) },
    vector.group({ transform: pos },
      shape(`M-12-28L-4-28Q${far-3}-16 ${far-9}-5L${far-10}-3Q${far-4}-3 ${far+1} 0H${far-13}Z`, "#956642"),
      shape(`M2-29H12Q${near+8}-18 ${near+4}-4Q${near+10}-4 ${near+13}-1L${near+12} 0H${near-2}Z`, "#b7865b"),
      pen(`M7-26Q${near+7}-16 ${near+2}-6`, "#e1b882", .9),
      shape(`M-4-57Q-18-58 ${-29-gust * 13}-48Q${-20-gust * 12}-50 -12-43L-1-46Z`, vermilion),
      pen(`M${-24-gust*13}-49q12-5 18-3`, "#f8c383", .9),
      shape("M-7-57L6-57Q12-49 13-40L17-29Q0-21-19-29L-12-45Q-12-53-7-57Z", lapis),
      shape("M-17-32Q0-27 16-33L17-29Q0-24-19-29Z", gilding, "#826147", .75),
      shape("M-12-40Q0-36 13-42L13-39Q0-34-13-37Z", "#653d2f", "#44322d", .65),
      shape("M-2-43h5v5h-5Z", gilding, "#84613c", .55),
      pen("M-8-49l-6 17m9-2q1 3-1 6m14-8 4 5", "#b4c3be", .75),
      shape("M-4-62L-3-56 4-54 8-59 4-65Z", flesh, "#925d47", .9),
      shape("M-10-65Q-15-79-8-82Q2-88 9-81L10-75 15-71 11-68 12-65 8-61Q3-59-1-64L-5-65Z", flesh, "#765044", 1),
      shape("M-10-64Q-17-70-13-78Q-11-84-4-84Q4-87 10-80Q6-80 4-78L2-73Q-3-77-4-71L-3-67Z", "#734838", "#644336", .9),
      pen("M-11-78q4-4 9-4m-8 8 7-4M6-74l3 1m1 7h2m-16-5q2 0 2 2", "#8e5642", .65),
      dot(8.5, -72.4, .8, "#51362d"),
      dot(7.4, -67.9, 1.55, pink),
    ),
    arm(hand, { x: pos.x + 8, y: pos.y - 50 }, lapis, "#aebbc0"),
  );
}

function pilot(pos: Point, hand: Point) {
  return vector.group({ ...provenance("pilot", 227) },
    vector.group({ transform: pos },
      shape("M-9-27H8L9-2l-4 2-15-1q-4-2 1-4ZM9-28h12L22-5q4 4 1 5H9L8-4Z", "#6f4d3d"),
      pen("M-7-15l-1 9m27-13 1 12", "#b38661", .7),
      shape("M-6-72Q4-78 16-69L24-41 29-16Q17-7 3-12L-2-27 -4-13 -22-16 -18-33 -17-58Z", vermilion),
      shape("M4-74Q15-73 19-63L22-44 28-18Q18-18 12-27L7-45 -5-60Z", "#934336", "#7f493b", .8),
      shape("M-18-25l15 3-1 8-17-3Zm23 5q12 4 22-3l2 7q-11 7-26 4Z", gilding, "#915b42", .85),
      pen("M-15-30Q-11-45-10-54m4 25 4-12m12 0 6 17m-4-40q7 18 10 35", "#e29776", .95),
      pen("M-13-44Q3-40 22-47M-13-40Q5-37 22-43", "#593a31", 1.35),
      shape("M0-45l5-1 1 6-5 1Z", gilding, "#7e5539", .65),
      shape("M-5-80l8-2 9 10Q8-66 0-69L-7-73Z", flesh, "#935f48", .8),
      shape("M6-73Q-3-74-10-77L-12-81 -13-85 -17-87 -12-93 -11-98Q-7-109 4-108Q14-106 14-94L11-78Z", flesh, "#755041", .95),
      shape("M-13-83Q-10-85-7-81L-2-83 -1-95 11-95 12-81Q8-76 7-72L0-69 -5-73 -10-75Z", "#65483f", "#665047", .9),
      pen("M-8-80l7 4-2-4m5 3 2-7m3-1 3-10", "#b29375", .7),
      shape("M-15-94Q-13-104-8-109Q1-115 12-110Q17-106 15-98L12-94Q1-93-5-97Z", lapis),
      shape("M-16-96q15-4 31 0l-1 4q-17-4-30-1Z", gilding, "#79523b", .75),
      pen("M-7-105q8-5 17-3m-15 1-3 8m-2 9-3 1m2 7h-2", "#845744", .74),
      dot(-9.1, -90.3, .85, ink),
      dot(-7, -85, 1.85, pink),
    ),
    arm(hand, { x: pos.x - 12, y: pos.y - 63 }, vermilion, "#efb87e"),
  );
}

function cap(anchor: Point & { angle: number }) {
  return vector.group({
    ...provenance("cap", 252),
    transform: { x: anchor.x, y: anchor.y, rotate: anchor.angle, originX: 0, originY: 0 },
  },
    shape("M-13-2Q-16-6-11-12Q-1-23 10-15Q14-12 12-6L18-4Q22-2 17 0L-14 0Z", vermilion, "#633731", 1.1),
    shape("M-12-4Q1-2 12-6L16-5Q6 0-13-1Z", gilding, "#87543d", .7),
    pen("M-10-9Q-6-16 0-16m3 0q5 4 4 9", "#efad77", .85),
  );
}

export default video({
  size: { width, height },
  fps: 24,
  duration: "8s",
  render(ctx) {
    const s = ferryShot(ctx.timeline.seconds, ctx.director(ferryTiming));
    return Vector({ width, height },
      definitions(),
      vector.rect({ width, height, fill: vellum }),
      vector.group({ clip: panel },
        landscape(ctx.timeline.seconds),
        ferry(s.boat, s.gust),
        mooring(),
        child(s.child, s.childHand, s.stride, s.gust),
        pilot(s.pilot, s.pilotHand),
        cap(s.cap),
      ),
      vector.rect({ width, height, fill: fibers }),
      margin(),
    );
  },
});
