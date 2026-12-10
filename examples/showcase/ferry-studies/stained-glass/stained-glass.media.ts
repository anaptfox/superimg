import { Vector, vector, video } from "@foxworth/superimg";
import { ferryShot, ferryTiming } from "../shot";

const WIDTH = 768;
const HEIGHT = 432;
const LEAD = "#242337";
const SOURCE = "examples/showcase/ferry-studies/stained-glass/stained-glass.media.ts";
const grain = vector.ref("seeded-glass");
const veining = vector.ref("glass-veining");

type Point = { x: number; y: number };
type Paint = string | ReturnType<typeof vector.ref>;

const glass = {
  ivory: vector.ref("ivory"),
  straw: vector.ref("straw"),
  peach: vector.ref("peach"),
  amethyst: vector.ref("amethyst"),
  lavender: vector.ref("lavender"),
  cobalt: vector.ref("cobalt"),
  lagoon: vector.ref("lagoon"),
  bottle: vector.ref("bottle"),
  brass: vector.ref("brass"),
  walnut: vector.ref("walnut"),
  ochre: vector.ref("ochre"),
  copper: vector.ref("copper"),
  amber: vector.ref("amber"),
  ruby: vector.ref("ruby"),
};

function grainAt(i: number, salt: number) {
  const n = Math.sin(i * 110.73 + salt * 39.9) * 43758.5453;
  return n - Math.floor(n);
}

function line(d: string, stroke: string, strokeWidth = 1, opacity = 1) {
  return vector.path({ d, fill: "none", stroke, strokeWidth, opacity, strokeLinecap: "round", strokeLinejoin: "round" });
}

function enamel(d: string, fill: Paint, strokeWidth = 2.5) {
  return vector.path({ d, fill, stroke: LEAD, strokeWidth, strokeLinejoin: "round" });
}

function pane(d: string, fill: Paint, strokeWidth = 3.2) {
  return vector.group({},
    enamel(d, fill, strokeWidth),
    vector.path({ d, fill: veining }),
    vector.path({ d, fill: grain }),
    line(d, "#bfabac", .65, .62),
  );
}

function provenance(entity: string, line: number) {
  return { id: entity, entity, sourceRef: `${SOURCE}:${line}`, semantic: { origin: { file: SOURCE, line, blockId: entity } } };
}

function materials() {
  const blends = [
    [glass.ivory, "#fffcde", "#fff5d7", "#dcbb95"],
    [glass.straw, "#fff4b2", "#f1d599", "#bb9776"],
    [glass.peach, "#ffe0b3", "#edbb9d", "#b98289"],
    [glass.amethyst, "#a58ebf", "#74608e", "#463852"],
    [glass.lavender, "#e2d2e9", "#baafd1", "#7d789f"],
    [glass.cobalt, "#6e97bd", "#4b719f", "#3b486d"],
    [glass.lagoon, "#8fdbcf", "#5eb4ae", "#33788b"],
    [glass.bottle, "#58bca9", "#328179", "#174e57"],
    [glass.brass, "#ffd58f", "#d39a61", "#8a5461"],
    [glass.walnut, "#af7985", "#7f535e", "#533747"],
    [glass.ochre, "#fff194", "#eeb251", "#bd6a3d"],
    [glass.copper, "#d99376", "#b16f56", "#794958"],
    [glass.amber, "#fff1cf", "#eab389", "#b57667"],
    [glass.ruby, "#ffaaa3", "#dc365e", "#870b49"],
  ] as const;
  return vector.defs(
    ...blends.map(([id, shine, base, shade]) =>
      vector.linearGradient({ id, x1: "8%", y1: "1%", x2: "88%", y2: "95%" },
        vector.stop({ offset: 0, stopColor: shade }),
        vector.stop({ offset: .22, stopColor: base }),
        vector.stop({ offset: .4, stopColor: shine }),
        vector.stop({ offset: .58, stopColor: base }),
        vector.stop({ offset: 1, stopColor: shade }),
      )),
    vector.pattern({ id: grain, width: 89, height: 71, patternUnits: "userSpaceOnUse" },
      ...Array.from({ length: 66 }, (_, i) =>
        vector.ellipse({
          cx: grainAt(i, 1) * 89, cy: grainAt(i, 2) * 71,
          rx: .35 + grainAt(i, 3) * 1.3, ry: .24 + grainAt(i, 4) * .72,
          fill: i % 3 === 0 ? "#482745" : "#fffae5", opacity: .09 + grainAt(i, 5) * .14,
        })),
      ...Array.from({ length: 12 }, (_, i) =>
        vector.ellipse({
          cx: grainAt(i, 7) * 89, cy: grainAt(i, 8) * 71,
          rx: 1 + grainAt(i, 9) * 2, ry: .63 + grainAt(i, 10),
          fill: "none", stroke: "#fffae5", strokeWidth: .55, opacity: .25,
        })),
    ),
    vector.pattern({ id: veining, width: 138, height: 89, patternUnits: "userSpaceOnUse" },
      line("M-9 47Q24 17 47 28T104 16 M39 88Q65 55 130 55 M73 90Q96 65 143 66", "#fffae5", 2.2, .13),
      line("M-9 50Q24 20 47 31T104 19 M39 92Q65 59 130 59 M73 94Q96 69 143 70", "#392440", .84, .09),
      line("M2 18Q22 3 53 0 M14 58Q31 50 48 49 M87 39L112 33", "#fffae5", 1, .21),
    ),
  );
}

function sky() {
  return vector.group({ id: "window-sky" },
    vector.rect({ width: WIDTH, height: 310, fill: glass.ivory }),
    pane("M0 0H211L195 53Q123 74 79 133L0 112Z", glass.amethyst),
    pane("M211 0H368L365 37Q280 35 195 53Z", glass.lavender),
    pane("M368 0H531L541 55Q465 32 365 37Z", glass.cobalt),
    pane("M531 0H672L664 110Q610 77 541 55Z", glass.lavender),
    pane("M672 0H768V135L719 161Q695 126 664 110Z", glass.amethyst),
    pane("M0 112L79 133Q47 166 33 228L0 241Z", glass.cobalt),
    pane("M719 161L768 135V252L741 226Q738 189 719 161Z", glass.cobalt),
    pane("M0 241L33 228L49 306H0Z", glass.lavender),
    pane("M741 226L768 252V306H723Z", glass.lavender),
    pane("M79 133Q123 74 195 53L211 80Q153 103 109 149Z", glass.brass),
    pane("M195 53Q280 35 365 37L367 63Q268 63 211 80Z", glass.peach),
    pane("M365 37Q465 32 541 55L534 82Q457 59 367 63Z", glass.brass),
    pane("M541 55Q610 77 664 110L649 134Q596 103 534 82Z", glass.peach),
    pane("M664 110Q695 126 719 161Q738 189 741 226L715 233Q703 177 649 134Z", glass.brass),
    pane("M79 133L109 149Q71 181 60 229L33 228Q47 166 79 133Z", glass.peach),
    pane("M33 228L60 229L73 300L49 306Z", glass.brass),
    pane("M741 226L715 233L696 303L723 306Z", glass.peach),
    pane("M109 149Q153 103 211 80L260 137Q169 156 60 229Q71 181 109 149Z", glass.peach, 2.2),
    pane("M211 80Q268 63 367 63L363 115L260 137Z", glass.straw, 2.2),
    pane("M367 63Q457 59 534 82L492 132L363 115Z", glass.ivory, 2.2),
    pane("M534 82Q596 103 649 134L610 155L492 132Z", glass.straw, 2.2),
    pane("M649 134Q703 177 715 233L610 155Z", glass.peach, 2.2),
    pane("M60 229Q169 156 260 137L363 115L492 132L610 155L715 233L696 303L73 300Z", glass.ivory, 2.2),
    line("M74 253Q160 225 235 219M103 269Q167 251 188 253 M614 208Q655 223 703 259 M592 196Q625 202 643 213", "#fff7dd", 2.6, .74),
    pane("M18 40l13-20 13 20-13 20Z M724 40l13-20 13 20-13 20Z", glass.brass),
    enamel("M25 40l6-10 6 10-6 10Z M731 40l6-10 6 10-6 10Z", glass.lagoon, 1.4),
  );
}

function harbor(time: number, departure: number) {
  return vector.group({ id: "harbor" },
    pane("M0 285L45 286L76 278L106 285L142 274L176 284L225 276L264 284L315 278L358 284L396 277L446 284L498 280L534 286L583 278L615 283L670 274L704 282L768 275V432H0Z", glass.lagoon),
    pane("M0 314Q62 300 109 307L170 300L229 310L286 300L347 309L394 302L461 310L527 304L590 314L658 301L768 310V432H0Z", glass.cobalt),
    pane("M0 373L87 357L141 368L208 356L261 365L304 356L399 374L454 363L526 376L592 363L654 376L708 366L768 372V432H0Z", glass.lagoon),
    pane("M0 373L87 357L141 368L119 397L44 402L0 404Z", glass.bottle),
    pane("M141 368L208 356L261 365L247 394L119 397Z", glass.lavender),
    pane("M261 365L304 356L399 374L352 400L247 394Z", glass.bottle),
    pane("M399 374L454 363L526 376L495 404L420 395L352 400Z", glass.cobalt),
    pane("M526 376L592 363L654 376L632 395L495 404Z", glass.bottle),
    pane("M654 376L708 366L768 372V399L632 395Z", glass.cobalt),
    pane("M0 404L119 397L247 394L352 400L420 395L495 404L632 395L768 399V432H0Z", glass.cobalt),
    pane("M219 395L247 394L352 400L325 432H191Z", glass.lagoon),
    pane("M495 404L568 399L607 432H473Z", glass.lagoon),
    ...Array.from({ length: 22 }, (_, i) => {
      const x = 16 + grainAt(i, 11) * 735;
      const y = 292 + grainAt(i, 12) * 127;
      const dx = Math.sin(time * 1.8 + i) * (2 + departure * 5);
      const length = 10 + grainAt(i, 13) * 22;
      return line(`M${x + dx} ${y}q${length / 2} -2 ${length} 0`, "#d7fff0", .85 + grainAt(i, 16), .33 + grainAt(i, 14) * .3);
    }),
    line(`M${345 + departure * 23} 357q-23 3-57 1m24 13q-28 1-69-2`, "#c1ffde", 1.65, departure),
  );
}

function pier() {
  return vector.group(provenance("pier", 162),
    pane("M19 317L53 320L45 432H12Z M149 319L171 319L178 432H149Z M303 317L330 319L339 432H308Z", glass.walnut),
    pane("M0 313H348L345 328L0 334Z", glass.brass),
    pane("M0 329L345 325L339 342L0 347Z", glass.copper),
    line("M1 315h344M4 335l337-6M28 350l-4 71M159 349l3 75M317 346l6 75", "#ffdc9f", 1.2, .8),
    enamel("M44 312V280l-6-5 7-8h11l7 8-5 5v32Z", glass.walnut),
    pane("M34 280l15-6 20 3-10 6H40Z", glass.brass, 1.5),
  );
}

function ferry(boat: Point) {
  return vector.group({ ...provenance("ferry", 173), transform: boat },
    pane("M345 313H713l29-10q-15 47-65 59q-73 15-245 9q-65-2-87-58Z", glass.bottle),
    pane("M368 340Q410 362 472 356H625Q686 355 722 330Q701 359 667 364Q599 378 432 371Q388 369 368 340Z", glass.cobalt),
    pane("M345 313H713l29-10-8 16-18 9H353Z", glass.brass),
    ...[401, 450, 499, 548, 597, 646, 689].map((x, i) => {
      const y = 342 + Math.sin(i / 6 * Math.PI) * 3;
      return pane(`M${x - 15} ${y}l15-8 15 8-15 8Z`, i % 2 ? glass.lagoon : glass.ochre, 1.8);
    }),
    line("M355 316h355l22-7M408 362q96 16 241 0", "#ffe2a4", 1.55, .88),
  );
}

function limb(d: string, fill: string, width: number) {
  return vector.group({},
    line(d, LEAD, width + 3),
    line(d, fill, width),
  );
}

function leg(x: number, stride: number, pilot: boolean, far: boolean) {
  const hip = pilot ? -48 : -31;
  const strideX = stride * 18;
  const lift = Math.max(0, -stride * 9);
  const shoeX = x + strideX;
  const toe = shoeX + (pilot ? -12 : 13);
  return vector.group({},
    limb(`M${x} ${hip}L${x + strideX * .55 + lift} ${hip * .48 - lift * .7}L${shoeX} ${-5 - lift}`,
      pilot ? (far ? "#4d436c" : "#77628c") : (far ? "#386c7f" : "#55949d"), pilot ? 9 : 6.5),
    enamel(`M${shoeX - 3.5} ${-7 - lift}H${shoeX + 3.5}L${toe} ${-3 - lift}V${-lift}H${shoeX + (pilot ? 3.5 : -3.5)}Z`, glass.walnut, 1.8),
  );
}

function arm(shoulder: Point, hand: Point, width: number, sleeve: string) {
  const elbowX = shoulder.x * .53 + hand.x * .47;
  const elbowY = shoulder.y * .55 + hand.y * .45 + 7;
  const sleevePath = `M${shoulder.x} ${shoulder.y}Q${elbowX} ${elbowY} ${hand.x} ${hand.y}`;
  return vector.group({},
    limb(sleevePath, sleeve, width),
    line(`M${shoulder.x} ${shoulder.y - 1.5}Q${elbowX} ${elbowY - 1.8} ${hand.x} ${hand.y - 1.5}`, "#fce0bb", 1.05, .7),
    vector.ellipse({ cx: hand.x, cy: hand.y, rx: width * .51 + .3, ry: width * .4 + .25, fill: glass.amber, stroke: LEAD, strokeWidth: 1.65 }),
  );
}

function child(anchor: Point, hand: Point, stride: number, gust: number) {
  return vector.group({ ...provenance("child", 217), transform: anchor },
    leg(-6, -stride, false, true),
    leg(5, stride, false, false),
    limb(`M-7 -54L${-13 + stride * 6} -45L${-6 + stride * 9} -41`, "#cb8149", 6.5),
    pane("M-7-62Q1-58 8-62Q15-47 15-29L4-26-15-29Q-13-48-7-62Z", glass.ochre),
    pane("M-8-60Q-14-58-22-61L-25-56Q-17-49-9-54L-1-51 8-56 7-61Z", glass.lagoon, 1.7),
    pane(`M-14 -58Q-24 -55 ${-31 - gust * 16} ${-59 - gust * 6}l-3 5q10 9 24 0Z`, glass.lagoon, 1.65),
    pane("M-10-76Q-7-83 1-82Q10-81 12-73L17-70L13-67Q13-62 7-61L6-57H-5V-63Q-13-66-10-76Z", glass.amber),
    pane("M-11-67Q-19-80-6-83Q4-86 10-79Q5-76 0-76Q-3-73-3-69L-6-72-8-67Z", glass.walnut, 1.65),
    line("M5-72l3-.6 M10-65l3-.1M-11-32q12 4 23 0", "#624147", 1.4, .9),
    arm({ x: 8, y: -52 }, { x: hand.x - anchor.x, y: hand.y - anchor.y }, 7, "#d78e48"),
  );
}

function pilot(anchor: Point, hand: Point) {
  return vector.group({ ...provenance("ferryperson", 232), transform: anchor },
    leg(8, 0, true, true),
    leg(-6, 0, true, false),
    limb("M12-76Q18-63 21-47L15-43", "#685880", 10),
    pane("M-12-85Q0-90 12-86Q19-66 21-38L13-34-19-37Q-17-61-12-85Z", glass.amethyst),
    pane("M-13-84L-2-71 2-80 13-83 12-89-6-91Z", glass.brass, 1.7),
    pane("M-16-107Q-10-121 6-116Q16-110 12-100L9-94-16-93-16-99-21-101Z", glass.amber),
    pane("M-17-107Q-18-118-6-121Q8-126 15-114L18-104 12-98Q13-110 4-110L1-106-6-113-9-108Z", glass.walnut, 2),
    pane("M-17-97Q-8-100-3-98L5-102 11-104Q11-91 5-87Q-6-84-13-89Z", glass.lavender, 1.9),
    line("M-15-103h3M-14-95l4 .5 M1-71l1 30M-16-42q17 3 34 1", "#e9c3ad", 1.15, .82),
    ...[-66, -57, -48].map(y =>
      vector.circle({ cx: 5, cy: y, r: 1.65, fill: "#f1c887", stroke: LEAD, strokeWidth: .65 })),
    arm({ x: -9, y: -73 }, { x: hand.x - anchor.x, y: hand.y - anchor.y }, 10, "#827099"),
  );
}

function cap(anchor: Point & { angle: number }) {
  return vector.group({
    ...provenance("cap", 249),
    transform: { x: anchor.x, y: anchor.y, rotate: anchor.angle, originX: 0, originY: 0 },
  },
    pane("M-16-2Q-16-12-7-17Q3-21 12-15Q15-11 16-5L23-4Q29-2 23 1L-13 1Z", glass.ruby, 2.1),
    pane("M-16-4q15 1 32-3l1 4Q1 2-15 0Z", glass.ruby, 1.2),
    line("M-11-10q4-8 13-7M3-17q5 4 6 10M18-4l5 1", "#ffccc1", 1.3, .94),
  );
}

function frame() {
  return vector.group({ id: "window-frame" },
    vector.rect({ x: 4, y: 4, width: 760, height: 424, fill: "none", stroke: LEAD, strokeWidth: 8 }),
    vector.rect({ x: 10, y: 10, width: 748, height: 412, fill: "none", stroke: "#d9b38c", strokeWidth: 1.5 }),
    line("M11 413h746 M11 18h746", "#342739", 3, .95),
    ...[22, 746].map(x =>
      vector.group({ transform: { x, y: 411 } },
        pane("M-11 0L0-11 11 0 0 11Z", glass.brass, 1.8),
        enamel("M-5 0L0-5 5 0 0 5Z", glass.lagoon, 1.1))),
  );
}

export default video({
  size: { width: WIDTH, height: HEIGHT },
  fps: 24,
  duration: "8s",
  render(ctx) {
    const s = ferryShot(ctx.timeline.seconds, ctx.director(ferryTiming));
    return Vector({ width: WIDTH, height: HEIGHT },
      materials(),
      sky(),
      harbor(ctx.timeline.seconds, s.depart),
      ferry(s.boat),
      pier(),
      child(s.child, s.childHand, s.stride, s.gust),
      pilot(s.pilot, s.pilotHand),
      cap(s.cap),
      frame(),
    );
  },
});
