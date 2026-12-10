import { Vector, vector, video } from "@foxworth/superimg";
import { ferryShot, ferryTiming } from "../shot";

type Point = { x: number; y: number };

const source = "examples/showcase/ferry-studies/applique/applique.media.ts";
const shadow = "#3d3444";
const thread = "#fff0c9";
const skin = "#e7a278";
const hair = "#422e40";

function part(entity: string) {
  return {
    id: entity,
    entity,
    sourceRef: source + "#" + entity,
    semantic: { origin: { file: source, blockId: entity } },
  };
}

function cut(d: string, fill: string, opacity = 1) {
  return vector.path({ d, fill, opacity });
}

function cord(d: string, stroke: string, strokeWidth: number, opacity = 1, dash?: string) {
  return vector.path({
    d, fill: "none", stroke, strokeWidth, opacity,
    ...(dash ? { strokeDasharray: dash } : {}),
    strokeLinecap: "round", strokeLinejoin: "round",
  });
}

function stitch(d: string, color = thread, dash = "2.8 4.4") {
  return vector.group({},
    vector.group({ transform: { x: .7, y: 1.1 } }, cord(d, shadow, 1.55, .64, dash)),
    cord(d, color, 1.18, .9, dash),
  );
}

function patch(d: string, color: string, grain = linen, seam?: string, seamColor = thread) {
  return vector.group({},
    vector.group({ transform: { x: 1.5, y: 2.6 } }, cut(d, shadow, .56)),
    cut(d, color),
    cut(d, grain),
    seam ? stitch(seam, seamColor) : null,
  );
}

const linen = vector.ref("linen-weave");
const twill = vector.ref("diagonal-twill");
const check = vector.ref("cut-gingham");
const fleck = vector.ref("wool-fleck");

function fabrics() {
  return vector.defs(
    vector.pattern({ id: linen, width: 7, height: 7, patternUnits: "userSpaceOnUse" },
      cord("M0 1.5H7M0 5H7", "#fff3db", .72, .25),
      cord("M1 0V7M5 0V7", shadow, .72, .19),
      cord("M0 1.5H2M3.5 5H5.5", "#fff3db", .82, .35),
    ),
    vector.pattern({ id: twill, width: 8, height: 8, patternUnits: "userSpaceOnUse" },
      cord("M-4 4L4-4M-4 12L12-4M4 12L12 4", "#fff3dc", 1.25, .3),
      cord("M-2 4L4-2M-2 12L12-2M6 12L12 6", shadow, .8, .29),
    ),
    vector.pattern({ id: check, width: 13, height: 13, patternUnits: "userSpaceOnUse" },
      vector.rect({ width: 6, height: 13, fill: "#fff0b1", opacity: .3 }),
      vector.rect({ width: 13, height: 6, fill: "#fff0b1", opacity: .26 }),
      cord("M0 1H13M0 7H13M1 0V13M7 0V13", "#723d49", .55, .32),
    ),
    vector.pattern({ id: fleck, width: 9, height: 9, patternUnits: "userSpaceOnUse" },
      cord("M1 2l2 1m3 2 2-1m-4 4 1-.8", "#fff3dc", .92, .39),
      cord("M1 6l1 1m3-6 2 1", shadow, .9, .35),
    ),
  );
}

function cloud(x: number, y: number, scale: number) {
  return vector.group({ transform: { x, y, scale } },
    patch("M-47 0Q-43-13-27-13Q-23-31-6-29Q6-31 14-19Q26-22 38-13Q47-9 46 0Q0 8-47 0Z",
      "#fff1d6", linen, "M-41-2Q-37-10-24-9Q-19-28-6-25Q4-27 12-15Q25-19 36-10Q43-7 42-2Q0 4-41-2Z", "#b39293"),
  );
}

function water(seconds: number, gust: number, depart: number, boat: Point) {
  const rows = [
    { d: "M0 221Q135 215 285 221T571 221Q672 216 768 218V432H0Z", color: "#77aaa3" },
    { d: "M0 258Q80 244 187 256T377 260T572 255Q662 245 768 257V432H0Z", color: "#53928e" },
    { d: "M0 295Q113 282 238 296T458 294Q604 281 768 295V432H0Z", color: "#427c82" },
    { d: "M0 357Q111 344 257 358T528 354Q669 336 768 353V432H0Z", color: "#346572" },
    { d: "M0 410Q132 391 278 407T562 402Q663 390 768 404V432H0Z", color: "#285361" },
  ];
  return vector.group(part("river"),
    ...rows.map(({ d, color }, i) => patch(d, color, i % 2 ? twill : linen)),
    ...[237, 277, 337, 388, 420].map((y, row) =>
      vector.group({}, ...Array.from({ length: 13 }, (_, i) => {
        const x = i * 65 - 38 + (row % 2) * 28 + (4 + 10 * gust) * Math.sin(i + seconds * 2);
        const dy = Math.sin(i * .9 + row) * 5;
        return vector.group({ transform: { x, y: y + dy }, opacity: .58 },
          row % 2
            ? stitch("M0 0l5-3 5 3 5 3 5-3 5-3 5 3", "#cde1c8", "5 1.2")
            : stitch("M0 0q8-5 16 0t16 0", "#e5e7c4"),
          cord("M41-2l4 4m0-4-4 4", "#cde1c8", 1.05),
        );
      })),
    ),
    vector.group({ ...part("wake"), opacity: depart, transform: { x: boat.x * .65, y: boat.y } },
      stitch("M240 364Q314 384 375 372T483 371M267 381Q309 393 348 386T460 386", "#ffefd0", "4 3"),
    ),
  );
}

function pier() {
  return vector.group(part("pier"),
    ...[34, 119, 215, 327].map((x, i) => vector.group({ transform: { x, y: 314 } },
      patch(`M-8 0H8L7 ${54 + i * 7}Q0 ${58 + i * 7}-10 ${53 + i * 7}Z`, "#704550", twill,
        `M-4 4L-5 ${50 + i * 7}M4 4L3 ${50 + i * 7}`, "#e0aa81"),
    )),
    patch("M0 298L92 297L171 300L267 302L348 313L338 328L215 324L108 323L0 325Z",
      "#aa6861", check, "M0 304L91 302L172 305L267 307L341 315L335 322L215 319L107 318H0"),
    cord("M86 302l-4 16m89-13-5 15m104-12-6 13", "#714655", 1.4, .75),
  );
}

function ferry(offset: Point) {
  return vector.group({ ...part("ferry"), transform: offset },
    patch("M604 314V253L617 245H677L694 255V314Z", "#f2c382", linen,
      "M609 311V255L619 250H675L689 258V311", "#9d5d63"),
    patch("M597 248L609 237H679L700 249Q679 254 596 252Z", "#69455e", twill,
      "M605 249L612 242H678L690 249", "#e7b5aa"),
    patch("M623 264H675V283H623Z", "#2c5768", twill, "M626 267H672V280H626Z", "#a7d1bf"),
    cord("M649 268V280", "#e7ae78", 2),
    patch("M346 313H721Q709 334 689 346Q651 360 542 359H412Q367 351 346 313Z",
      "#793b62", twill, "M353 318Q372 347 412 353H542Q651 355 687 341Q705 330 713 318Z", "#edb9bd"),
    patch("M363 332Q464 341 557 337Q661 339 704 329L698 337Q647 349 551 347Q466 352 373 339Z",
      "#bc667d", linen, "M379 336Q472 344 548 342Q640 345 689 335"),
    patch("M343 311Q533 307 725 311L720 318H346Z", "#eab482", linen,
      "M349 314Q531 310 718 314", "#fff0c9"),
    vector.circle({ cx: 585, cy: 307, r: 13, fill: "#bc667d", stroke: "#693e59", strokeWidth: 1.8 }),
    vector.circle({ cx: 585, cy: 307, r: 7, fill: "#793b62", stroke: thread, strokeWidth: 1.25 }),
    cord("M576 299l4 4m14-4-4 4m-14 13 4-4m14 4-4-4", thread, 1.4),
  );
}

function arm(feet: Point, hand: Point, shoulder: Point, width: number, jacket: string, seam: string) {
  const x = hand.x - feet.x;
  const y = hand.y - feet.y;
  const dx = x - shoulder.x;
  const dy = y - shoulder.y;
  const wx = x - dx * .19;
  const wy = y - dy * .19 + 2;
  const sleeve = `M${shoulder.x} ${shoulder.y}Q${shoulder.x + dx * .5} ${shoulder.y + dy * .5 + 9} ${wx} ${wy}`;
  return vector.group({},
    cord(sleeve, shadow, width + 2, .65),
    cord(sleeve, jacket, width),
    stitch(sleeve, seam, "2 3.5"),
    cord(`M${wx} ${wy}L${x} ${y}`, skin, 5.3),
    vector.circle({ cx: x, cy: y, r: 3.6, fill: skin, stroke: "#8f554e", strokeWidth: .75 }),
  );
}

function child(feet: Point, hand: Point, stride: number, gust: number) {
  const front = stride * 16;
  const back = -stride * 15;
  const lift = 7 * Math.abs(stride);
  return vector.group({ ...part("child"), transform: feet },
    cord(`M-7-34L${back * .5 - 8}-18L${back - 9} ${-4 - lift}`, "#573c64", 8.5),
    cord(`M${back - 10} ${-4 - lift}h8`, "#392f4b", 6),
    cord(`M5-33L${front * .48 + 6}-18L${front + 6}-3`, "#6f537e", 8.5),
    stitch(`M6-31L${front * .48 + 7}-18L${front + 7}-5`, "#c2a6b9", "1.8 3"),
    cord(`M${front + 5}-3h9`, "#392f4b", 6),
    cord(`M-9-49Q${-20 + front * .5}-41 ${-14 + front * .6}-31`, "#aa694d", 8.3),
    patch("M-11-55Q-1-63 10-53L16-31Q0-25-16-31L-14-46Z", "#dfa344", check,
      "M-10-52L-12-34Q0-29 12-33L8-50", "#fff2bc"),
    patch(`M-9-59Q0-58 5-54L2-50Q-8-51-12-53Q-26-50 ${-32 - 12 * gust} ${-50 - 9 * gust}L${-32 - 12 * gust} ${-56 - 9 * gust}Q-18-52-9-59Z`,
      "#487b78", fleck),
    patch("M-12-74Q-10-84 2-83Q15-83 16-74L21-70L16-67Q15-57 5-58L2-53L-5-55L-6-61Q-15-63-12-74Z",
      skin, linen),
    cut("M-13-70Q-17-75-11-81Q-3-89 8-83L14-78Q10-75 5-78Q2-72-5-73L-7-66Z", hair),
    cord("M-10-76q4-5 9-5", "#9d6571", 1.05),
    vector.circle({ cx: 12, cy: -72, r: 1.5, fill: "#422e40" }),
    cord("M12-64q2 1 4 0", "#8f4d51", 1.05),
    arm(feet, hand, { x: 3, y: -47 }, 9, "#d99b42", "#fff2bc"),
  );
}

function pilot(feet: Point, hand: Point) {
  return vector.group({ ...part("pilot"), transform: feet },
    patch("M-14-44H18L18-8L24-5V0H8L3-24L-3-7L-10 0H-23V-5L-17-9Z",
      "#354757", twill, "M-13-36L-14-13M13-37L15-9", "#b3c1a9"),
    cord("M15-65Q26-52 19-40", "#405865", 11),
    patch("M-14-75Q4-83 15-73Q23-65 23-40L26-35Q4-28-21-36L-18-61Z",
      "#527e76", twill, "M-12-69L-16-39Q4-33 21-38L19-63Q17-70 10-72", "#bfe0bb"),
    cord("M-3-65L-1-37", "#345363", 1.5),
    ...[-60, -51, -42].map((y) => vector.circle({ cx: -4, cy: y, r: 1.4, fill: "#ecc887" })),
    patch("M-12-99Q1-108 12-99Q19-94 15-81L9-77L11-72Q4-68-6-73L-7-79L-14-84L-15-88L-21-90L-16-95Z",
      skin, linen),
    cut("M-15-86Q-8-87-6-83Q0-87 4-93L12-92L16-85L10-77Q6-74-5-77L-12-81Z", "#594253"),
    cord("M-11-89l2-.4", "#493247", 1.4),
    cord("M-9-82l4 2m5 0 4-2", "#a77b80", .9),
    patch("M-23-99L-15-103Q-12-113 1-113Q14-115 19-104L23-101Q5-94-21-96Z",
      "#3c5367", fleck, "M-15-101Q1-99 18-103", "#deb9a2"),
    arm(feet, hand, { x: -10, y: -65 }, 12, "#527e76", "#cae3bd"),
  );
}

function cap({ x, y, angle }: Point & { angle: number }) {
  return vector.group({ ...part("cap"), transform: { x, y, rotate: angle } },
    patch("M-16-3Q-17-15-6-19Q8-24 15-8L24-7Q29-6 28-3Q18 1 5 0L-15-1Z",
      "#dd5340", fleck, "M-13-5Q-13-14-4-17Q6-21 12-8M-12-4Q1-3 12-6L24-5", "#ffe0a1"),
    stitch("M0-18Q-8-14-7-5", "#ffbe8b", "1.8 2.4"),
    vector.circle({ cx: -1.5, cy: -19.6, r: 1.9, fill: "#eaa06a", stroke: "#a64543", strokeWidth: 1 }),
  );
}

export default video({
  size: { width: 768, height: 432 },
  fps: 24,
  duration: "8s",
  poster: "4.65s",
  render(ctx) {
    const s = ferryShot(ctx.timeline.seconds, ctx.director(ferryTiming));
    const seconds = ctx.timeline.seconds;
    return Vector({ width: ctx.width, height: ctx.height, viewBox: { x: 0, y: 0, width: 768, height: 432 } },
      fabrics(),
      cut("M0 0H768V432H0Z", "#e6b9ac"),
      cut("M0 0H768V432H0Z", linen),
      vector.group({ transform: { x: 632, y: 90 } },
        patch("M0-39C23-40 41-21 40 0S22 39 0 39-39 21-40 0-23-38 0-39Z",
          "#edc27a", check, "M0-34C19-35 36-19 35 0S19 34 0 34-34 18-35 0-19-33 0-34Z", "#fff1be"),
      ),
      cloud(107 + seconds * 2, 86, 1.34),
      cloud(238 + seconds * 2.5, 60, .72),
      cloud(676 + seconds * 2, 129, 1.08),
      patch("M0 172Q48 175 84 157Q141 120 195 170T339 188Q379 178 430 190T561 183Q604 175 645 158T768 159V252H0Z",
        "#af8d9e", twill, "M0 177Q49 179 85 162Q145 126 192 175T339 193Q381 183 430 195T562 188Q603 180 647 163T768 164", "#f6d3c4"),
      patch("M0 199Q45 190 98 197Q154 210 205 192T316 199Q375 216 450 205T548 212Q619 204 650 189T768 194V252H0Z",
        "#967b94", linen, "M0 204Q48 195 98 202Q155 215 205 197T316 204Q375 221 451 210T548 217Q622 209 652 194T768 199", "#dcc2c7"),
      water(seconds, s.gust, s.depart, s.boat),
      pier(),
      ferry(s.boat),
      pilot(s.pilot, s.pilotHand),
      child(s.child, s.childHand, s.stride, s.gust),
      vector.group({ opacity: .78 * s.gust, transform: { x: 8 * Math.sin(seconds * 2), y: 0 } },
        stitch("M147 172q43 3 66-7t5-15q-8 2-2 6M263 149q57 3 79-11t2-16q-11 3-4 8M349 180q39-3 53-12", "#fff1cf", "3 4"),
      ),
      cap(s.cap),
      cut("M0 0H768V432H0ZM7 7V425H761V7Z", "#734862"),
      stitch("M4 4H764V428H4Z", "#e8b6a8", "3 4"),
    );
  },
});
