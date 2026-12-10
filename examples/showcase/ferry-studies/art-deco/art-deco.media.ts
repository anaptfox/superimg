import { h, Vector, vector, video } from "@foxworth/superimg";
import { ferryShot, ferryTiming } from "../shot";

const midnight = "#101e51";
const cobalt = "#294993";
const blue = "#6289b1";
const ivory = "#fff0ce";
const gold = "#e6c78e";
const coral = "#ef735a";
const rust = "#a73a42";
const source = "examples/showcase/ferry-studies/art-deco/art-deco.media.ts";

type Point = { x: number; y: number };

function part(entity: string) {
  return { id: entity, entity, sourceRef: source + "#" + entity, semantic: { origin: { file: source, blockId: entity } } };
}

function shape(d: string, fill: string, opacity = 1) {
  return vector.path({ d, fill, opacity });
}

function stroke(d: string, color: string, width: number, opacity = 1) {
  return vector.path({ d, stroke: color, strokeWidth: width, fill: "none", opacity, strokeLinecap: "round", strokeLinejoin: "round" });
}

function disc(x: number, y: number, r: number, fill: string, opacity = 1) {
  return vector.circle({ cx: x, cy: y, r, fill, opacity });
}

function wash(id: string, start: string, end: string, angle: "horizontal" | "vertical" | "diagonal") {
  return h("linearGradient", { id, x1: "0%", y1: "0%", x2: angle === "vertical" ? "0%" : "100%", y2: angle === "horizontal" ? "0%" : "100%" },
    h("stop", { offset: "0%", "stop-color": start }),
    h("stop", { offset: "100%", "stop-color": end }),
  );
}

function terminal() {
  return vector.group(part("terminal"),
    shape("M0 171H24V116H37V98H50V83H91V98H103V116H114V178H158V309H0Z", "url(#ferry-deco-stone)"),
    shape("M70 83H91V98H103V116H114V178H158V309H70Z", cobalt, .19),
    shape("M37 115H104V123H37ZM24 144H114V150H24Z", midnight, .83),
    shape("M47 133V169H54V133ZM59 133V169H63V133ZM76 133V169H82V133ZM87 133V169H94V133Z", blue),
    shape("M0 180H199Q249 180 272 206H0Z", "url(#ferry-deco-stone)"),
    shape("M0 197H252L272 206H0Z", cobalt),
    stroke("M5 191H236M5 185H207", ivory, 1.7, .8),
    shape("M0 206H239L227 218H0Z", midnight, .86),
    ...[19, 53, 87, 121, 155, 189, 223].map((x) => vector.group({ transform: { x } },
      shape("M-4 216H3V307H-4Z", gold),
      shape("M0 216H3V307H0Z", blue),
    )),
    shape("M0 294H240L276 302H0Z", ivory, .74),
    stroke("M0 301H274", cobalt, 2),
  );
}

function hull(at: Point) {
  return vector.group({ ...part("ferry"), transform: at },
    // Smokestack, wheelhouse and saloon sit behind the open boarding deck.
    shape("M607 173L615 130H651L642 173Z", "url(#ferry-deco-stack)"),
    shape("M614 137L616 128H652L650 137Z", midnight),
    shape("M610 154L612 146H648L646 154Z", ivory),
    shape("M570 220L576 197Q584 181 609 180H650Q666 180 674 195L688 224Z", "url(#ferry-deco-stone)"),
    shape("M584 200Q593 189 611 189H651Q659 189 664 200Z", midnight),
    stroke("M609 190V199M630 190V199M649 190V199", blue, 2),
    shape("M558 228Q562 208 586 208H661Q685 208 699 226H728L733 231H558Z", ivory),
    shape("M566 232H705L715 284L701 308H566Z", "url(#ferry-deco-stone)"),
    shape("M576 242H691Q699 242 701 253V261H576Z", midnight),
    stroke("M591 244V259M609 244V259M627 244V259M645 244V259M663 244V259M681 244V259", blue, 2),
    stroke("M566 271H710M566 280H714", cobalt, 2, .61),
    stroke("M378 289H499M578 289H723M391 289V307M419 289V307M447 289V307M475 289V307M593 289V307M619 289V307M646 289V307M675 289V307", cobalt, 1.8, .7),
    // The hard keel and the curved facets share one cut-paper silhouette.
    shape("M344 313H602Q666 312 713 299L755 276Q744 330 694 371L667 386H405Q361 367 344 313Z", "url(#ferry-deco-hull)"),
    shape("M344 313H602Q666 312 713 299L755 276Q747 297 732 309Q674 333 591 335H354Z", ivory),
    shape("M352 330H585Q673 330 738 302L729 316Q681 341 593 342H359Z", "url(#ferry-deco-stack)"),
    shape("M755 276Q741 338 694 371L667 386H606Q699 352 755 276Z", midnight),
    shape("M755 276Q742 323 698 352Q673 369 636 381Q704 339 755 276Z", blue, .48),
    shape("M387 373H593Q647 374 690 357Q673 377 653 386H405Z", rust),
    stroke("M397 375H589Q641 375 672 366", coral, 2, .9),
    ...[395, 429, 463, 497, 531, 565, 599].map((x) => vector.group({ transform: { x } },
      disc(0, 352, 4.2, midnight),
      stroke("M-3 354Q0 357 3 354", blue, 1.2),
    )),
  );
}

function sleeve(feet: Point, hand: Point, shoulder: Point, bend: number, fabric: string, width: number) {
  const x = hand.x - feet.x;
  const y = hand.y - feet.y;
  const elbowX = (shoulder.x + x) / 2;
  const elbowY = (shoulder.y + y) / 2 + bend;
  const wristX = x * .86 + elbowX * .14;
  const wristY = y * .86 + elbowY * .14;
  const path = `M${shoulder.x} ${shoulder.y}Q${elbowX} ${elbowY} ${wristX} ${wristY}`;
  return vector.group({},
    stroke(path, midnight, width + 1.5),
    stroke(path, fabric, width),
    stroke(`M${wristX} ${wristY}L${x} ${y}`, midnight, 7),
    stroke(`M${wristX} ${wristY}L${x} ${y}`, gold, 5),
  );
}

function child(feet: Point, hand: Point, stride: number, gust: number) {
  const step = stride * 16;
  const lift = Math.abs(stride) * 7;
  return vector.group({ ...part("child"), transform: feet },
    stroke(`M-7 -33L${-8 - step * .35} -20L${-10 - step} ${-3 - lift}h6`, midnight, 7.5),
    stroke(`M4 -34L${7 + step * .55} ${-18 + lift * .6}L${6 + step} -3h7`, cobalt, 8),
    stroke(`M4 -34L${7 + step * .55} ${-18 + lift * .6}L${6 + step} -3h7`, midnight, 2.5),
    stroke(`M-9 -51L${-15 + step * .42} -41L${-17 + step * .65} -35`, rust, 7),
    shape(`M-4 -57Q-18 -53 ${-29 - gust * 20} ${-59 - gust * 8}L${-25 - gust * 22} ${-50 - gust * 8}Q-15 -45 -4 -52Z`, ivory),
    shape("M-8 -57H6L14 -47L13 -27L-15 -29L-13 -46Z", "url(#ferry-deco-stack)"),
    shape("M-8 -57H3L1 -47L-8 -44Z", ivory),
    stroke("M-6 -43L-7 -31", rust, 1.7),
    shape("M-7 -80Q4 -87 13 -77L15 -74L21 -69L16 -67L15 -62Q13 -57 3 -58L2 -53H-6V-61Q-13 -63 -13 -70Q-13 -77 -7 -80Z", gold),
    shape("M-13 -77Q-9 -86 4 -83Q13 -83 15 -78L9 -75L4 -76L0 -67L-5 -68L-7 -62Q-15 -65 -13 -77Z", midnight),
    stroke("M11 -72h2", midnight, 1.5),
    sleeve(feet, hand, { x: 5, y: -47 }, 11, coral, 8),
  );
}

function pilot(feet: Point, hand: Point) {
  return vector.group({ ...part("pilot"), transform: feet },
    stroke("M7 -43L11 -22L12 -3H5", cobalt, 10),
    stroke("M-6 -43L-8 -20L-9 -3H-19", midnight, 10),
    shape("M-8 -88L11 -87L21 -74L17 -43L-17 -44L-15 -73Z", "url(#ferry-deco-uniform)"),
    shape("M-8 -88L-8 -79L-1 -66L5 -86Z", ivory),
    shape("M-4 -79L-1 -76L-2 -66L-5 -74Z", rust),
    shape("M-10 -112L5 -114L13 -105L12 -93L4 -87L4 -82L-8 -85L-8 -93L-15 -96L-14 -101L-18 -102L-14 -107Z", gold),
    shape("M-16 -110L-12 -120Q3 -126 17 -117L15 -109L5 -105H-21L-23 -108Z", midnight),
    shape("M-14 -116Q1 -124 15 -116L13 -112H-16Z", ivory),
    stroke("M-12 -103h3", midnight, 1.4),
    stroke("M14 -75L17 -53L12 -47", cobalt, 7),
    disc(1, -57, 1.4, gold),
    disc(1, -50, 1.4, gold),
    sleeve(feet, hand, { x: -12, y: -75 }, 10, cobalt, 10),
  );
}

function cap(at: Point & { angle: number }) {
  return vector.group({ ...part("cap"), transform: { x: at.x, y: at.y, rotate: at.angle } },
    shape("M-14 -2L-12 -11Q-9 -17 1 -17Q9 -17 12 -12L13 -5L24 -3Q23 0 16 0H-14Z", midnight),
    shape("M-14 -4L-12 -12Q-8 -17 0 -17Q9 -17 12 -12L13 -5Z", coral),
    shape("M-13 -9Q0 -8 13 -8V-5H-14Z", rust),
    stroke("M-9 -13Q-5 -15 0 -15", ivory, 1.2),
    stroke("M11 -2h10", coral, 1),
  );
}

export default video({
  size: { width: 768, height: 432 },
  fps: 24,
  duration: "8s",
  poster: "4.2s",
  render(ctx) {
    const s = ferryShot(ctx.timeline.seconds, ctx.director(ferryTiming));
    const wake = Math.sin(s.depart * Math.PI * .75);
    return Vector({ ...part("ferry-poster"), width: ctx.width, height: ctx.height, viewBox: { x: 0, y: 0, width: 768, height: 432 } },
      vector.defs(
        wash("ferry-deco-sky", "#365991", ivory, "vertical"),
        wash("ferry-deco-water", "#557da8", midnight, "vertical"),
        wash("ferry-deco-stone", ivory, "#acb3af", "diagonal"),
        wash("ferry-deco-hull", cobalt, midnight, "diagonal"),
        wash("ferry-deco-uniform", blue, midnight, "diagonal"),
        wash("ferry-deco-stack", coral, rust, "horizontal"),
      ),
      shape("M0 0H768V432H0Z", "url(#ferry-deco-sky)"),
      disc(641, 112, 74, ivory, .14),
      disc(641, 112, 64, ivory, .74),
      shape("M0 171L485 121L0 208ZM768 45L675 80L768 60ZM768 180L648 150L768 190Z", ivory, .22),
      stroke("M280 152L451 133M306 157L376 150M469 119L528 111M644 73L730 54M724 145L765 153", ivory, 1.5, .45),
      shape("M0 254H144L182 240L220 246L248 231H307L336 244L358 235L413 251H454L503 241L557 255H768V289H0Z", blue, .58),
      shape("M0 265Q158 240 300 263Q416 248 492 266H768V432H0Z", "url(#ferry-deco-water)"),
      stroke("M249 277H453M290 282H421M260 291H309M672 268H768M739 284H768", ivory, 1.4, .64),
      terminal(),
      shape("M0 303H322L348 313H0Z", ivory),
      shape("M0 313H348L320 345L0 385Z", "url(#ferry-deco-hull)"),
      shape("M0 320H342L338 326H0Z", cobalt),
      stroke("M0 333H327M0 343L321 336M0 353L308 341", blue, 1.6, .66),
      shape("M0 365L318 347L290 358L0 411Z", midnight, .34),
      hull(s.boat),
      stroke("M337 389Q449 395 552 388M556 395Q666 397 733 367M287 408H464M12 420H195M503 411H630M652 409H766", blue, 2, .7),
      stroke(`M${375 + s.boat.x * .56} 387Q${529 + s.boat.x * .72} 401 ${689 + s.boat.x} 369M${273 - wake * 45} 398H${435 + s.boat.x * .52}M${303 - wake * 54} 403H${389 + s.boat.x * .39}`, ivory, 1.5, .42 + .45 * wake),
      stroke(`M${291 - s.gust * 24} 201Q367 185 420 186M${339 - s.gust * 21} 208Q392 199 449 200M265 218L${310 + 35 * s.gust} 214`, ivory, 1.7, s.gust * .71),
      child(s.child, s.childHand, s.stride, s.gust),
      pilot(s.pilot, s.pilotHand),
      cap(s.cap),
    );
  },
});
