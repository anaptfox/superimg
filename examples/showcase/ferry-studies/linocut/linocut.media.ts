import { Vector, vector, video } from "@foxworth/superimg";
import { ferryShot, ferryTiming } from "../shot";

const paper = "#f3e7c6";
const ink = "#181e24";
const riverInk = "#263840";
const fadedInk = "#637a7b";
const vermilion = "#ce4029";
const source = "examples/showcase/ferry-studies/linocut/linocut.media.ts";

function part(entity: string, blockId = entity) {
  return { id: entity, entity, sourceRef: source + "#" + blockId, semantic: { origin: { file: source, blockId } } };
}

function cut(d: string, fill = ink) {
  return vector.path({ d, fill });
}

function line(d: string, stroke: string, strokeWidth: number) {
  return vector.path({ d, stroke, strokeWidth, fill: "none", strokeLinecap: "round", strokeLinejoin: "round" });
}

type Point = { x: number; y: number };

// The sleeve and exposed fingers share one pose, in the figure's local coordinates.
function reach(feet: Point, hand: Point, shoulder: Point, elbowDrop: number, sleeve: number, coat: string) {
  const x = hand.x - feet.x;
  const y = hand.y - feet.y;
  const ex = (shoulder.x + x) / 2;
  const ey = (shoulder.y + y) / 2 + elbowDrop;
  const wx = (ex + x * 4) / 5;
  const wy = (ey + y * 4) / 5;
  return vector.group({},
    line(`M${shoulder.x} ${shoulder.y}Q${ex} ${ey} ${wx} ${wy}`, paper, sleeve + 2),
    line(`M${shoulder.x} ${shoulder.y}Q${ex} ${ey} ${wx} ${wy}`, coat, sleeve),
    line(`M${wx} ${wy}L${x} ${y}`, ink, 7),
    line(`M${wx} ${wy}L${x} ${y}`, paper, 4.4),
  );
}

function child(feet: Point, hand: Point, stride: number, gust: number) {
  const bounce = Math.abs(stride);
  const a = stride * 16;
  const b = -stride * 13;
  return vector.group({ ...part("child"), transform: feet },
    line(`M-8 -33L${b * .42 - 9} -17L${b - 9} ${-3 - 7 * bounce}`, riverInk, 8),
    line(`M${b - 13} ${-4 - 7 * bounce}l9 0`, riverInk, 6),
    line(`M4 -34L${a * .5 + 5} -17L${a + 5} -3`, ink, 9),
    line(`M${a + 5} -3l7 0`, ink, 6),
    line(`M${a + 5} -2l8 0`, paper, 1),
    line(`M-8 -53Q${-20 + a * .4} -40 ${-12 + a * .7} -32`, riverInk, 8),
    cut(`M-10-56Q-22-56 ${-31 - 14 * gust} ${-52 - 8 * gust}L${-28 - 15 * gust} ${-47 - 8 * gust}Q-22-47-11-51Z`, fadedInk),
    cut("M-10-55Q0-61 10-51L12-36L16-30Q0-25-16-32L-14-48Z"),
    cut("M-10-53L-8-38L-11-34L-12-47ZM-6-34Q1-31 12-33L9-31Q0-29-6-34Z", paper),
    cut("M-12-76Q-6-86 5-82Q14-82 15-74L22-69L17-66L15-59Q9-55 4-58L3-53L-7-53L-6-60Q-17-63-12-76Z"),
    cut("M-6-73Q0-70 5-77Q13-78 14-73L19-69L15-68L13-61Q8-59 3-61L0-56L-5-57L-3-63Q-11-66-6-73Z", paper),
    cut("M8-72L14-72L10-69ZM12-66L16-66L13-64Z"),
    cut("M-10-77l5-4-3 7ZM-5-77l6-4-4 6Z", fadedInk),
    reach(feet, hand, { x: 1, y: -48 }, 12, 9, ink),
  );
}

function pilot(feet: Point, hand: Point) {
  return vector.group({ ...part("pilot"), transform: feet },
    cut("M-13-46L18-46L19-8L24-4L24 0H7L3-26L-2-6L-12 0H-25V-4L-17-8Z"),
    cut("M1-43L5-29L3-21L0-33ZM9-6L22-3L21-2H9Z", fadedInk),
    line("M18-68Q28-49 18-39", ink, 11),
    cut("M-13-79Q3-84 18-74Q25-61 23-43L27-35Q8-28-19-36L-18-60Z"),
    cut("M-13-73L-17-42L-13-39L-7-72ZM-4-40Q8-35 21-39Q10-33-4-37Z", paper),
    cut("M-3-102Q12-106 17-94L17-84L11-77L12-70L-2-71L-4-78L-12-81L-14-87L-21-89L-17-95Z"),
    cut("M-9-97Q4-100 10-94L10-87L5-83L6-76L-1-74L-3-80L-10-82L-11-89L-17-90Z", paper),
    cut("M-12-91L-8-93L-5-91L-9-89ZM-12-86L-7-85L-10-83Z"),
    cut("M-22-98L-15-99Q-14-111 3-113Q15-113 18-103L21-100Q0-94-22-95Z", riverInk),
    cut("M-12-101Q1-105 15-103L17-101L-13-98ZM-5-108L7-109L4-107L-9-105Z", paper),
    reach(feet, hand, { x: -9, y: -65 }, 13, 13, ink),
  );
}

function cap(x: number, y: number, rotate: number) {
  return vector.group({ ...part("vermilion-cap", "cap"), transform: { x, y, rotate } },
    cut("M-15-3Q-16-15-4-19Q10-21 15-8L25-6Q30-4 25-2Q15 2 3 0L-15-1Z"),
    cut("M-13-4Q-14-13-3-17Q8-19 13-7L24-5Q15-1 4-2Z", vermilion),
    cut("M-10-8Q-7-15 2-15L-4-11ZM-13-5L12-7L10-5L-11-3Z", paper),
  );
}

function cloud(x: number, y: number, scale: number) {
  return vector.group({ transform: { x, y, scale } },
    cut("M-93 11Q-61 4-40 7Q-28-4-14-3Q-17-18 0-26Q23-37 38-18Q44-10 37-3Q31 3 22-2Q13-7 17-13Q20-18 28-14Q22-23 11-17Q1-11 9-2Q24 10 43 1Q56-5 74 2Q88 8 105 6Q84 16 59 11Q43 8 27 13Q-1 19-22 12Q-46 16-64 13Q-78 12-93 11Z", fadedInk),
    cut("M-52 15Q-17 13 3 22Q32 23 54 16Q50 25 22 27Q1 27-19 20Z", fadedInk),
  );
}

function river(seconds: number, gust: number) {
  return vector.group(part("river"),
    cut("M0 218Q169 212 339 222Q516 231 768 213V432H0Z", riverInk),
    cut("M0 237Q146 227 256 232Q385 242 520 230Q648 225 768 232L768 246Q638 234 520 242Q392 250 260 242Q116 234 0 249Z", fadedInk),
    cut("M0 250Q164 230 355 258Q478 270 615 247Q691 237 768 244V252Q688 249 615 258Q478 281 354 267Q154 244 0 263Z", ink),
    ...Array.from({ length: 77 }, (_, i) => {
      const row = Math.floor(i / 11);
      const length = 18 + ((i * 23) % 42) + row * 6;
      const x = ((i % 11) * 82 + row * 29 + Math.sin(seconds * 1.3 + i) * (3 + gust * 7)) % 850 - 35;
      const y = 229 + row * row * 4.5 + ((i * 13) % 17);
      const lift = 3 + row;
      return cut(`M${x} ${y}q${length * .51} ${-lift} ${length} -2q${-length * .48} ${lift * .40} ${-length} 2Z`, i % 3 === 0 ? fadedInk : paper);
    }),
    cut("M374 415Q468 395 548 411T768 397V432H258Q320 428 374 415Z"),
    cut("M468 427Q529 414 586 417Q621 419 677 409Q646 425 602 426Q528 420 468 427Z", paper),
  );
}

function dock() {
  return vector.group(part("dock"),
    cut("M0 297L84 300L157 294L258 301L348 313L330 331L213 324L100 329L0 325Z"),
    cut("M0 302L86 304L156 299L248 305L342 313L327 317L222 312L98 319L0 313Z", paper),
    cut("M0 319L92 324L220 316L329 322L326 338L223 331L90 338L0 332Z", riverInk),
    cut("M12 322L94 326L216 318L210 321L105 330L13 326ZM167 327L229 322L310 325L284 327L218 326Z", fadedInk),
    ...[42, 153, 270, 325].map((x, i) => vector.group({ transform: { x, y: 318 + (i % 2) * 4 } },
      cut(`M-6-18L5-20L8 41L4 ${52 + i * 3}L-9 ${49 + i * 3}Z`),
      cut("M-4-16L0-17L-2 27L-5 31ZM3 18L5 14L4 43L2 46Z", fadedInk),
    )),
    cut("M0 352L23 349L39 357L55 354L93 371L113 369L162 393L181 391L222 411L285 432H0Z"),
    ...Array.from({ length: 21 }, (_, i) => {
      const x = ((i * 71) % 170) - 13;
      const y = 390 + x * .15 + ((i * 13) % 30);
      return cut(`M${x} ${y}l22 8-18-3Z`, i % 2 ? riverInk : fadedInk);
    }),
    cut("M0 374Q8 345 8 327Q19 343 15 367Q28 342 38 337Q38 359 28 374Q48 348 68 350Q54 371 38 384L19 391Z"),
    cut("M0 378Q12 363 12 345L14 352L10 376ZM21 381Q35 368 48 361L41 370Z", paper),
  );
}

function boat(x: number, y: number, depart: number) {
  return vector.group({ ...part("ferry", "boat"), transform: { x, y } },
    cut("M345 313H715L698 334Q672 357 612 365L411 361Q360 352 345 313Z"),
    cut("M354 319Q493 323 707 318L699 325Q534 337 360 325Z", paper),
    cut("M376 340Q455 354 529 348Q626 349 676 336Q629 359 529 356Q433 361 376 340Z", fadedInk),
    cut("M573 311L576 257H658L671 311ZM563 256L574 246L655 245L670 256Z"),
    cut("M583 263L608 263V284L581 284ZM615 263L646 263L652 283L615 284Z", paper),
    cut("M587 268L604 267L597 270L587 273ZM620 268L642 267L625 273Z", fadedInk),
    cut("M625 247V206H631V246ZM638 247L639 227H646L647 246Z"),
    cut(`M626 208Q${609 - 12 * depart} 201 ${594 - 10 * depart} 209Q610 214 626 219Z`, ink),
    cut("M561 307H696L691 311H561ZM574 290H695V294H574ZM585 293H589V311H585ZM614 292H618V311H614ZM646 292H650V311H646ZM674 292H678V311H674Z"),
  );
}

export default video({
  size: { width: 768, height: 432 },
  fps: 24,
  duration: "8s",
  poster: "3.6s",
  render(ctx) {
    const s = ferryShot(ctx.timeline.seconds, ctx.director(ferryTiming));
    const seconds = ctx.timeline.seconds;
    const drift = Math.sin(seconds * 1.7) * s.gust;
    return Vector({ width: ctx.width, height: ctx.height, viewBox: { x: 0, y: 0, width: 768, height: 432 } },
      cut("M0 0H768V432H0Z", paper),
      cloud(135 + seconds * 2, 83, 1.6),
      cloud(470 + seconds * 3, 126, .78),
      cloud(677 + seconds * 2, 68, 1.25),
      cut("M0 196L28 185L55 190L81 179L104 181L126 163L155 155L177 177L206 181L230 199L265 196L315 215L379 220L456 209L489 214L533 199L570 198L611 169L647 173L683 151L706 159L730 152L768 161V231H0Z", fadedInk),
      cut("M0 210L57 203L95 211L137 196L170 194L213 208L249 213L306 209L350 221L413 214L460 222L507 215L544 212L584 203L630 189L664 191L707 172L743 181L768 175V233H0Z"),
      cut("M11 214L55 208L77 212L57 213ZM129 213L165 202L185 207L167 207ZM613 201L647 194L666 197L644 198ZM688 188L706 177L745 186L712 183Z", paper),
      cut("M0 222Q87 211 146 221Q239 215 308 224Q365 229 470 224Q565 224 620 212Q680 201 768 209V237H0Z", riverInk),
      river(seconds, s.gust),
      dock(),
      vector.group({ ...part("wake"), opacity: s.depart, transform: { x: s.boat.x * .65, y: s.boat.y } },
        cut("M270 357Q330 368 380 357Q412 353 467 357Q414 363 381 366Q329 378 270 357Z", paper),
        cut("M337 382Q402 372 459 380Q515 383 553 371Q517 390 457 386Q408 380 337 382Z", paper),
        cut("M308 390Q338 388 370 394Q338 396 308 390Z", fadedInk),
      ),
      boat(s.boat.x, s.boat.y, s.depart),
      pilot(s.pilot, s.pilotHand),
      child(s.child, s.childHand, s.stride, s.gust),
      vector.group({ transform: { x: drift * 12, y: drift * 4 }, opacity: .66 * s.gust },
        cut("M269 191Q314 188 337 176Q346 171 342 167Q338 164 334 168Q333 171 337 173Q328 172 332 166Q338 161 345 166Q352 172 340 178Q312 194 269 191Z", fadedInk),
        cut("M365 159Q401 151 419 151Q444 151 446 143Q448 137 440 137Q434 138 438 144Q432 144 434 137Q437 132 445 134Q453 137 450 144Q447 155 417 154Q393 154 365 159Z", fadedInk),
        cut("M198 213Q213 207 236 207L223 211Z", fadedInk),
      ),
      cap(s.cap.x, s.cap.y, s.cap.angle),
      cut("M0 0H768V8H0ZM0 424H768V432H0ZM0 8H8V424H0ZM760 8H768V424H760Z", paper),
      cut("M9 8L759 9L757 11L10 10ZM8 421L749 422L759 421L758 424L9 423Z"),
    );
  },
});
