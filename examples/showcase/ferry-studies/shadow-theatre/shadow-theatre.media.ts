import { Vector, vector, video } from "@foxworth/superimg";
import { ferryShot, ferryTiming } from "../shot";

const WIDTH = 768;
const HEIGHT = 432;
const INK = "#211522";
const PAPER_EDGE = "#a15e4a";
const SOURCE = "examples/showcase/ferry-studies/shadow-theatre/shadow-theatre.media.ts";
const light = vector.ref("scrim-light");
const sea = vector.ref("sea-light");
const vignette = vector.ref("proscenium-vignette");

type Point = { x: number; y: number };

const shape = (d: string, fill = INK, stroke?: string, strokeWidth = 1) =>
  vector.path({ d, fill, ...(stroke ? { stroke, strokeWidth, strokeLinejoin: "round" } : {}) });

const line = (d: string, stroke = PAPER_EDGE, strokeWidth = 1, opacity = 1) =>
  vector.path({ d, fill: "none", stroke, strokeWidth, opacity, strokeLinecap: "round", strokeLinejoin: "round" });

const label = (entity: string, blockId: string, sourceLine: number) => ({
  id: entity,
  entity,
  sourceRef: `${SOURCE}:${sourceLine}`,
  semantic: { origin: { file: SOURCE, line: sourceLine, blockId } },
});

function scrim() {
  const weave = Array.from({ length: 66 }, (_, index) => {
    const y = index * 6.6 + 1;
    return `M0 ${y}Q384 ${y + ((index % 5) - 2) * .76} 768 ${y}`;
  }).join(" ");
  const warp = Array.from({ length: 95 }, (_, index) => {
    const x = index * 8.2 + 1;
    return `M${x} 0Q${x + 1.6} 218 ${x} 432`;
  }).join(" ");
  return vector.group({ id: "lit-scrim" },
    vector.defs(
      vector.radialGradient({ id: light, cx: "55%", cy: "46%", r: "68%" },
        vector.stop({ offset: 0, stopColor: "#ffe6a3" }),
        vector.stop({ offset: .35, stopColor: "#f8cb86" }),
        vector.stop({ offset: .68, stopColor: "#c57d61" }),
        vector.stop({ offset: 1, stopColor: "#633d52" }),
      ),
      vector.linearGradient({ id: sea, x1: "0%", y1: "0%", x2: "0%", y2: "100%" },
        vector.stop({ offset: 0, stopColor: "#ac716a" }),
        vector.stop({ offset: .45, stopColor: "#724e60" }),
        vector.stop({ offset: 1, stopColor: "#322b43" }),
      ),
      vector.radialGradient({ id: vignette, cx: "50%", cy: "46%", r: "65%" },
        vector.stop({ offset: .54, stopColor: "#211522", stopOpacity: 0 }),
        vector.stop({ offset: 1, stopColor: "#211522", stopOpacity: .57 }),
      ),
    ),
    vector.rect({ width: WIDTH, height: HEIGHT, fill: light }),
    vector.ellipse({ cx: 512, cy: 167, rx: 101, ry: 101, fill: "#ffd995", opacity: .16 }),
    vector.ellipse({ cx: 512, cy: 167, rx: 93, ry: 93, fill: "#ffe1a1", opacity: .2 }),
    vector.circle({ cx: 512, cy: 167, r: 84, fill: "#ffdf9b", opacity: .22 }),
    line(weave, "#8e5862", .4, .22),
    line(warp, "#ffdfaf", .5, .14),
  );
}

function waterfront() {
  return vector.group({ id: "distant-waterfront" },
    shape("M0 277V225C28 217 51 239 71 237C105 208 132 206 170 237Q199 242 221 259Q267 252 289 263L333 275Z", "#9e6264"),
    shape("M0 289V247H18V236L29 225L41 236V250H64V226H80V248H93V236L107 217L123 236V255H141V244H155V262H170V249L181 237L192 249V270H213V261H234V278H271L295 286Z", "#885263"),
    shape("M0 290V265H33V260L49 249L65 260V280H84V268L94 257L107 268V274H136V267H164V279H209L258 293Z", "#794a5b"),
    shape("M588 282Q617 259 642 257L663 246L687 244L696 229H705V248L724 254L749 247Q765 245 768 237V291Z", "#97616a"),
    shape("M640 288Q662 269 677 272L696 261L713 268L739 257L768 258V292Z", "#825264"),
    shape("M698 242L700 213H713L715 249Z M697 213L706 203L716 213Z", "#885663"),
    line("M704 219h5m-4 4h3 M104 236h6 M28 239h4 M176 251h6", "#e3a477", 1.4, .74),
    line("M23 186q8-3 15 2q5-5 10-4 M169 171q7-4 13 0q5-4 11-4 M629 176q6-4 12 0q4-5 9-4", "#9b6268", 1.3, .58),
  );
}

function water(seconds: number, wind: number) {
  const rippleLayers = Array.from({ length: 7 }, (_, layer) => {
    const d = Array.from({ length: 18 }, (_, index) => {
      const seed = layer * 41 + index * 17;
      const x = (seed * 47 % 810) - 35 + Math.sin(seconds * 1.25 + seed) * (3 + wind * 4);
      const y = 289 + layer * 18 + seed % 14;
      const length = 9 + seed % 35 + layer * 3;
      return `M${x} ${y}q${length * .5} ${-1.5 - layer * .18} ${length} 0`;
    }).join(" ");
    return line(d, layer < 3 ? "#f4b887" : "#d2a199", 1 - layer * .07, .4 - layer * .028);
  });
  return vector.group({ id: "rippling-water" },
    vector.rect({ x: 0, y: 287, width: WIDTH, height: 145, fill: sea }),
    line("M0 287q160 2 341 0q252 3 427 0", "#efb18d", 1.2, .68),
    ...rippleLayers,
    ...Array.from({ length: 11 }, (_, index) => {
      const x = 507 + Math.sin(index * 2.7 + seconds * 1.6) * (11 + index * 1.4);
      const y = 293 + index * 4.8;
      const width = 22 + index * 4 + Math.cos(index) * 7;
      return line(`M${x - width / 2} ${y}h${width}`, "#f6bd8c", 1.35, .45 - index * .022);
    }),
  );
}

function pier() {
  return vector.group(label("pier", "pier", 101),
    shape("M0 313H348V325H0Z M17 325H34V432H14Z M107 325H124L122 416H105Z M199 325H216V432H197Z M311 325H326L328 423H308Z", "#2c1b29"),
    ...[12, 105, 198].map((x, index) => {
      const bay = index === 2 ? 110 : 93;
      return vector.group({ transform: { x, y: 328 } },
        shape(`M6 0H${bay + 6}V11C${bay * .75} 11 ${bay * .56} 43 ${bay * .53} 67H${bay * .43}C${bay * .41} 40 ${bay * .23} 11 6 11Z`, "#382438"),
        line(`M7 9Q${bay * .34} 11 ${bay * .49} 60Q${bay * .63} 11 ${bay + 5} 9`, "#b67667", 1.1, .65),
        line(`M12 40Q26 40 28 53Q29 63 21 64Q15 64 15 58Q15 53 22 54 M${bay - 3} 40q-14 0 -16 13q-1 10 7 11q6 0 6-6q0-5-7-4`, "#704555", 2),
        shape(`M${bay * .48} 23l6 7l-6 7l-6-7Z`, "#d5a083"),
      );
    }),
    line("M0 315h345 M0 324h348 M22 330l-2 72 M115 331l-2 71 M208 332l-3 80 M318 331l-2 70", "#ad6d61", 1.2, .72),
    shape("M35 314V261H32V256H52V261H48V314Z M33 253h18l-2-5h-14Z"),
    shape("M282 313v-9h-4v-5h17v5h-4v9Z"),
    line("M43 268v40 M287 305v7", "#bc8066", 1),
    line("M0 285Q19 294 40 275", "#482b3b", 5),
  );
}

function hull(x: number, y: number, departure: number) {
  return vector.group({ ...label("ferry", "hull", 121), transform: { x, y } },
    shape("M345 313H713L741 305Q732 335 705 354Q675 370 629 373H416Q376 370 358 350Q350 339 345 313Z"),
    shape("M355 326H713L727 321Q716 342 693 352Q671 361 625 363H419Q380 361 359 339Z", "#4c2a3c"),
    line("M356 322H712L731 314M362 335H701Q716 331 724 323M403 357Q427 361 459 361H628Q689 360 715 339", "#b57665", 1.55),
    ...Array.from({ length: 12 }, (_, index) => {
      const x = 397 + index * 25;
      return shape(`M${x} 339l5 4l-5 4l-5-4Z`, "#d39475");
    }),
    line("M688 344q13-13 22-10q4 2-1 6q-4 2-6 0 M378 343q-7-7-13-6", "#d39475", 1),
    line(`M${407 - departure * 44} 377q86 5 237 0 M${429 - departure * 58} 384q53 4 139 0`, "#d7a092", 1.2, .5),
  );
}

function leg(stride: number, side: number, pilot: boolean) {
  const hipY = pilot ? -48 : -34;
  const kneeY = pilot ? -25 : -18;
  const spread = stride * side * (pilot ? 8 : 17);
  const lift = Math.max(0, -stride * side) * (pilot ? 3 : 9);
  const shoeX = side * 6 + spread;
  const kneeX = side * 6 + spread * .51 + lift * .5;
  const fill = side > 0 ? INK : "#543244";
  return vector.group({},
    line(`M${side * 6} ${hipY}L${kneeX} ${kneeY - lift * .62}L${shoeX} ${-5 - lift}`, fill, pilot ? 8 : 6),
    shape(`M${shoeX - 4} ${-7 - lift}q5 1 6 2l6 2q2 1 2 3h-14Z`, fill),
  );
}

function arm(start: Point, end: Point, direction: number, pilot: boolean) {
  const elbowX = start.x + (end.x - start.x) * .47 - direction * 4;
  const elbowY = start.y + (end.y - start.y) * .48 + 4;
  const wristX = end.x + (elbowX - end.x) * .12;
  const wristY = end.y + (elbowY - end.y) * .12;
  const sleeve = `M${start.x} ${start.y}Q${elbowX} ${elbowY} ${wristX} ${wristY}`;
  return vector.group({},
    line(sleeve, INK, pilot ? 11 : 8.5),
    line(`M${start.x} ${start.y - 2}Q${elbowX} ${elbowY - 2} ${wristX} ${wristY - 2}`, "#a76451", 1.1, .73),
    line(`M${wristX} ${wristY}L${end.x} ${end.y}`, "#3c2130", 5),
    vector.ellipse({ cx: end.x, cy: end.y, rx: pilot ? 4.6 : 3.8, ry: pilot ? 3.4 : 2.9, fill: "#4d2b37", stroke: "#bc7d61", strokeWidth: .7 }),
  );
}

function child(point: Point, hand: Point, stride: number, wind: number) {
  const lean = Math.abs(stride) * 5;
  return vector.group({ ...label("child", "child", 163), transform: point },
    leg(stride, -1, false),
    leg(stride, 1, false),
    line(`M${lean - 9} -52q-6 7 ${-4 - stride * 8} 19`, "#523043", 7),
    vector.group({ transform: { x: lean } },
      shape(`M-10 -60Q-19 -60 ${-24 - wind * 11} ${-56 - wind * 5}Q-26 -50 -19 -49Q-13 -48 -8 -53Z`, "#713b4b", "#a9685b"),
      shape("M-8 -61Q0 -58 8 -61Q13 -48 15 -31Q6 -25 -15 -31Q-12 -49 -8 -61Z", INK, PAPER_EDGE, .6),
      shape("M-7 -59v-4q-6-3-7-10q-1-8 7-9q9-2 14 4l2 6l5 3q0 2-5 2q0 5-5 6v5Z", INK),
      shape("M-12 -72q2-4 5-4q-3 5-1 10l-4 1Z", "#72454a"),
      line("M-6 -56q4 4 12 2M-11 -35q10 3 20 0", "#bb795f", .9),
      vector.circle({ cx: 1, cy: -49, r: 1, fill: "#d3936a" }),
      vector.circle({ cx: 2, cy: -44, r: 1, fill: "#d3936a" }),
    ),
    arm({ x: lean + 6, y: -51 }, { x: hand.x - point.x, y: hand.y - point.y }, 1, false),
  );
}

function pilot(point: Point, hand: Point, departure: number) {
  const mirror = { scaleX: -1 };
  return vector.group({ ...label("pilot", "pilot", 182), transform: point },
    vector.group({ transform: mirror },
      leg(departure * .38, -1, true),
      leg(departure * .38, 1, true),
      line("M-10 -68q-10 12-10 24q6 6 13 4", "#543244", 9),
      shape("M-10 -81Q-2 -85 10 -79Q19 -69 19 -44Q18 -37 23 -30Q6 -22 -18 -31Q-16 -52 -17 -68Q-16 -77 -10 -81Z", INK, PAPER_EDGE, .7),
      shape("M-8 -82l2-5q-10-4-11-15q2-12 13-13q13-1 17 10l-1 4l7 6q0 2-6 2l1 4q-3 7-11 7v6Z"),
      shape("M-14 -106q2-7 15-7q8 0 11 5q-10-2-16 1q-4 3-5 9l-4 2Z", "#6c3a46"),
      shape("M7 -92q2 3 6 2l-1 3q-5 3-9 0Z", "#73454a"),
      shape("M-10 -80q7 6 15 0l5 9q-13 8-21-3Z", "#743b46"),
      line("M-11 -76q7 7 20 3M-12 -35q12 7 31 2M0 -68l1 27", "#ae6a58", 1.05),
      ...[-65, -58, -51].map((y) => vector.circle({ cx: 3, cy: y, r: 1.25, fill: "#d18c67" })),
    ),
    arm({ x: -7, y: -67 }, { x: hand.x - point.x, y: hand.y - point.y }, -1, true),
  );
}

function cap(point: Point & { angle: number }) {
  return vector.group({ ...label("cap", "cap", 201), transform: { x: point.x, y: point.y, rotate: point.angle, originX: 0, originY: 0 } },
    shape("M-13-1L-12-7Q-10-15-2-16Q8-17 13-10L15-4Q22-4 25-1Q22 3 13 2L3 0Q-7 2-13-1Z", "#dd3f31", "#472032", 1.6),
    shape("M-11-5q12 4 25-1l1 3q-13 4-26 1Z", "#ffba69"),
    line("M-8 -9Q-5 -14 3 -14Q9 -13 11 -10 M1 -14q4 4 4 8", "#ff9361", 1.3),
  );
}

function curtain() {
  return vector.group({ id: "paper-proscenium" },
    vector.rect({ width: WIDTH, height: HEIGHT, fill: vignette }),
    shape("M0 0H768V40Q746 34 727 22Q688 38 631 14Q589 27 548 10Q504 24 462 7Q424 20 384 8Q344 20 306 7Q266 22 220 10Q179 28 137 14Q81 38 41 22Q21 35 0 40Z", "#241724"),
    line("M0 35Q23 29 41 17Q80 33 137 10Q179 24 220 7Q266 17 306 4M462 4Q503 19 548 7Q589 23 631 10Q688 33 727 17Q744 29 768 35", "#9d5c54", 1.4, .8),
    shape("M0 17H16Q14 85 4 149Q13 241 0 311Z M768 17H752Q754 85 764 149Q755 241 768 311Z", "#241724"),
    shape("M0 416Q206 408 384 418Q562 408 768 416V432H0Z", "#281b2b"),
    line("M0 418Q195 410 384 420Q573 410 768 418", "#98635d", 1, .75),
  );
}

export default video({
  size: { width: WIDTH, height: HEIGHT },
  fps: 24,
  duration: "8s",
  render(ctx) {
    const s = ferryShot(ctx.timeline.seconds, ctx.director(ferryTiming));

    return Vector({ width: WIDTH, height: HEIGHT },
      scrim(),
      waterfront(),
      water(ctx.timeline.seconds, s.gust),
      hull(s.boat.x, s.boat.y, s.depart),
      pier(),
      child(s.child, s.childHand, s.stride, s.gust),
      pilot(s.pilot, s.pilotHand, s.depart),
      curtain(),
      cap(s.cap),
    );
  },
});
