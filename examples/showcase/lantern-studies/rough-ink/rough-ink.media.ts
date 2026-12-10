import { Vector, vector, video } from "@foxworth/superimg";

const source = "examples/showcase/lantern-studies/rough-ink/rough-ink.media.ts";
const ink = "#242938";
const graphite = "#635e79";
const paper = "#e1c5b1";
const air = "#a39aab";

function origin(entity: string, line: number) {
  return { entity, sourceRef: `${source}:${line}`, semantic: { origin: { file: source, line } } };
}

function wash(fill: string, d: string, opacity = 1) {
  return vector.path({ d, fill, opacity });
}

function pencil(d: string, stroke = ink, strokeWidth = 1.5, opacity = 1) {
  return vector.path({ d, fill: "none", stroke, strokeWidth, strokeLinecap: "round", strokeLinejoin: "round", opacity });
}

function hatch(count: number, x: number, y: number, span: number, depth: number, stroke: string) {
  return pencil(Array.from({ length: count }, (_, i) => {
    const px = x + i * span / count;
    const py = y + (i * 11 % 7);
    const reach = depth * (0.48 + (i * 7 % 11) / 18);
    return `M${px} ${py}q${reach * 0.31} ${reach * 0.47} ${reach * 0.58} ${reach}`;
  }).join(""), stroke, 0.85, 0.66);
}

const hoodContours = [
  "M459 122Q469 95 500 91Q524 94 534 123L529 144 M521 152L503 162L480 155 M462 129L453 141L465 143L468 154L479 156",
  "M458 122Q470 94 500 90Q525 95 533 124L530 144 M520 153L503 161L480 156 M462 128L453 141L465 142L469 155L478 155",
  "M460 122Q469 96 500 92Q524 94 535 124L528 145 M521 152L503 163L479 157 M461 130L452 141L465 143L467 154L479 156",
];

const coatContours = [
  "M484 156Q467 171 463 193L465 213 M470 229Q477 251 469 268L462 281Q489 294 526 284L536 275 M540 259L534 239L532 203Q529 165 512 158",
  "M484 156Q468 171 462 193L465 212 M469 228Q476 251 470 269L463 282Q489 293 525 285L536 274 M541 258L533 239L533 202Q528 166 513 159",
  "M485 157Q466 172 464 194L464 213 M470 230Q476 251 469 267L461 281Q490 295 526 283L536 276 M539 259L535 238L531 203Q529 166 512 157",
];

export default video({
  size: { width: 768, height: 432 },
  fps: 24,
  duration: "4s",
  poster: "2.25s",
  render(ctx) {
    const d = ctx.director({ gather: "1.2s", shelter: "1.05s", hold: "0.6s", ease: "1.15s" });
    // Two frames per drawing keep the contour changes distinct from the held pose.
    const drawing = Math.floor(ctx.timeline.frame / 2);
    const boil = drawing % hoodContours.length;
    const gust = d.tween(0.13, 1, { id: "wind.gather", during: "gather", easing: "easeInQuad" }) *
      (1 - d.tween(0, 0.83, { id: "wind.settle", during: "ease", easing: "easeOutCubic" }));
    const shield = d.tween(0, 1, { id: "hand.shelter", during: "shelter", easing: "easeInOutCubic" }) *
      (1 - d.tween(0, 0.47, { id: "hand.release", during: "ease", easing: "easeInOutCubic" }));
    const wave = Math.sin(drawing * 1.46) * gust;
    const lean = -6 * gust;
    const gripX = 399 + gust * 8 - shield * 3;
    const gripY = 220 + gust * 4 - shield * 7;
    const palmX = 483 - 94 * shield;
    const palmY = 265 - 67 * shield;
    const elbowX = 512 - 57 * shield;
    const elbowY = 236 - 21 * shield;

    return Vector({ width: ctx.width, height: ctx.height, viewBox: { x: 0, y: 0, width: 768, height: 432 } },
      vector.rect({ width: 768, height: 432, fill: air }),
      wash("#878498", "M0 0H768V79Q624 62 569 77Q467 104 296 78Q129 65 0 101Z"),
      wash(paper, "M0 189Q123 162 201 177T409 166Q568 134 768 133V233L0 259Z", 0.72),
      wash("#b9a9af", "M0 135Q79 123 146 127Q172 115 242 115Q205 126 151 131Q104 142 0 144ZM211 154Q279 138 398 136Q348 152 211 154ZM538 93Q589 79 670 85Q626 87 538 93Z"),
      pencil("M21 90Q101 75 166 80 M232 90Q357 101 420 95 M32 203Q130 179 212 185 M571 170Q668 152 747 154", "#625d75", 0.8, 0.52),
      pencil("M45 101Q97 92 137 97 M174 181Q233 188 267 183 M565 175Q615 164 643 163 M694 158L754 154", "#ecceba", 1.4, 0.73),
      wash("#8d8297", "M0 221L97 203L116 200L166 211L214 196L265 211L283 218L326 209L372 229L402 220L467 226L511 205L537 217L572 205L623 213L675 186L713 182L768 195V432H0Z"),
      pencil("M79 208L117 203L157 216L211 198 M216 200L254 211L282 220 M500 210L513 207L541 219L573 206 M650 204L677 190L706 185", "#6e687f", 1.2),
      wash("#615e77", "M0 230Q89 212 155 236Q224 263 282 263Q340 264 420 302Q523 330 574 325Q662 309 768 361V432H0Z"),
      wash("#434454", "M0 241L32 229L50 234L79 231L101 240Q180 250 221 275L284 286L324 305L358 303L399 316L423 315L444 327L489 332L520 346L545 348L575 358L649 361L684 375L720 377L768 395V432H0Z"),
      wash("#323746", "M0 342L41 332L91 346L126 345L155 359L210 351L268 369L319 371L363 389L419 388L454 402L527 402L575 422L640 416L700 426L768 426V432H0Z"),
      pencil("M3 240L32 228L53 235L81 231L100 240 M119 242Q170 252 220 275L256 281 M280 286L327 306L354 302L398 316 M408 318L424 315L444 327L490 332 M520 347L548 348L576 358L629 360 M650 361L680 376L718 378L768 395", ink, 2.2),
      hatch(19, 9, 249, 110, 31, "#8d8291"),
      hatch(22, 152, 274, 133, 48, "#80758a"),
      hatch(15, 339, 327, 74, 26, "#918291"),
      hatch(19, 572, 373, 117, 31, "#827687"),
      ...([[31,252], [103,267], [185,285], [253,302], [317,325], [592,366], [660,380], [718,398]] as const).map(([x, y], i) => {
        const flex = 8 + gust * 18 + wave * ((i % 3) + 1);
        return vector.group({ transform: { x, y } },
          pencil(`M-4 1Q0-6 ${flex} -12 M2 3Q7-10 ${flex + 7} -17 M8 3Q12-4 ${flex + 4} -6 M-9 1Q-8-11 ${flex - 11} -16`, ink, 1.55),
          pencil(`M1 2Q5-6 ${flex} -13 M8 5Q10-3 ${flex + 4} -7`, "#aa94a0", 0.7, 0.7),
        );
      }),
      ...[0, 1, 2, 3, 4, 5, 6].map((i) => {
        const flight = (ctx.timeline.seconds * (0.32 + i * 0.014) + i * 0.142) % 1;
        return vector.group({
          transform: { x: 55 + flight * 640, y: 107 + i * 23 + Math.sin(flight * 5 + i) * 13 },
          opacity: Math.sin(flight * Math.PI) * gust * 0.73,
        }, pencil(i % 2 ? "M0 2q16-7 41-6m6-1 17-1" : "M0 1q11-5 22-4m-8 4 19-3", "#e2cbbc", i % 2 ? 0.85 : 1.15));
      }),

      // Broad boots make a stable uphill stance while the upper body gives into the gust.
      vector.group(origin("planted-boots", 98),
        wash("#343543", "M476 265L506 277Q500 299 480 314L471 326L442 324L439 319L458 308L468 285ZM505 266L528 276L535 319L557 345L549 350L528 344L516 331L503 297Z"),
        pencil("M475 271L468 289L457 308L440 319L444 324L470 326L480 313L499 296 M519 276L533 320L558 345L550 350L528 344L514 328L505 301", ink, 3),
        pencil("M446 321L468 323 M530 338L544 344 M475 291L468 308 M518 300L526 327 M468 317L476 313", "#9c8795", 1.2),
        hatch(7, 505, 282, 22, 29, "#a8919b"),
      ),

      // The color plates stay centered while the pencil contour switches drawings.
      vector.group({ ...origin("traveler", 106), transform: { rotate: lean, originX: 502, originY: 276 } },
        wash("#6b657c", "M484 156Q469 170 463 193L465 214Q478 248 469 269L462 282Q488 294 526 284L539 273L539 256L533 239L533 203Q529 166 512 158Z"),
        wash("#4d4d64", "M485 163Q472 198 467 210Q482 253 469 274L465 282Q491 292 524 284L532 278L507 274Q498 252 502 219L499 176Z"),
        wash("#8a798c", "M511 165Q528 177 529 206L533 239L528 227Q516 211 517 196L503 169Z"),
        pencil(coatContours[boil]!, ink, 2.75),
        pencil("M470 207Q483 230 479 253 M481 264Q493 269 506 267 M500 280L519 279 M524 173Q536 187 536 207 M543 256L542 269", "#a99aab", 1.12, 0.81),
        pencil("M480 162Q470 172 468 185 M467 236L472 258L468 270 M475 286Q504 295 532 283", graphite, 1.05),
        hatch(12, 470, 248, 45, 27, "#a18c9d"),
        hatch(8, 512, 181, 13, 24, "#c0a2a5"),
        vector.group(origin("hood-profile", 115),
          wash("#35384d", "M459 124Q470 94 500 91Q524 94 534 124L529 145L522 152L503 163L480 156Q491 146 482 123Z"),
          wash("#c79988", "M481 119Q466 121 462 130L453 141L465 143L468 154L480 156L492 146L490 130Z"),
          wash("#b297a3", "M466 114Q477 101 499 96Q518 99 523 112Q508 105 490 109L478 117Z"),
          pencil(hoodContours[boil]!, ink, 2.36),
          pencil("M466 120Q477 111 486 118L493 139L489 149 M466 134L474 131L477 133 M469 147L475 147 M485 115Q499 106 513 111 M506 158Q520 154 523 145", ink, 1.3),
          pencil("M457 119Q461 104 482 94 M502 89Q526 92 535 111 M536 127L532 140 M473 159L487 158", "#6d657d", 1.08),
          hatch(11, 492, 110, 27, 20, "#aa98a7"),
        ),
        vector.group(origin("scarf-in-wind", 124),
          wash("#8f5c63", `M474 155Q488 151 515 145Q${548 + gust * 21} ${145 - gust * 13} ${566 + gust * 72} ${169 - gust * 54 + wave * 7}
             Q${544 + gust * 51} ${192 - gust * 57 + wave * 4} 531 ${167 - gust * 8}Q512 155 484 168Q474 166 474 155Z`),
          pencil(`M476 155Q492 154 515 146Q${548 + gust * 21} ${145 - gust * 13} ${566 + gust * 72} ${169 - gust * 54 + wave * 7}
             M${562 + gust * 58} ${176 - gust * 53 + wave * 5}Q${541 + gust * 37} ${163 - gust * 12} 514 157L483 168`, ink, 2.05),
          pencil(`M483 159L518 151Q${546 + gust * 21} ${152 - gust * 17} ${555 + gust * 70} ${166 - gust * 54 + wave * 6}`, "#d5a097", 1.4),
        ),
      ),

      vector.group(origin("lantern-arm", 133),
        wash("#51546b", `M483 ${177 + lean / 2}Q473 170 461 185L441 ${207 - shield * 8}L${gripX + 9} ${gripY - 6}
          L${gripX + 7} ${gripY + 6}L443 ${224 - shield * 6}Q464 ${225 - shield * 7} 483 ${196 + lean / 2}Z`),
        pencil(`M478 ${174 + lean / 2}Q465 173 461 185L441 ${207 - shield * 8}L${gripX + 9} ${gripY - 6}
          M${gripX + 7} ${gripY + 6}L443 ${224 - shield * 6}Q465 ${224 - shield * 7} 478 ${203 + lean / 2}`, ink, 2.5),
        pencil(`M${gripX + 14} ${gripY + 2}L443 ${219 - shield * 7}L455 ${213 - shield * 7}`, "#9e879e", 1.02),
        wash("#c79a88", `M${gripX + 10} ${gripY - 5}q-8-2-13 2l-2 5 8 3 6-2Z`),
        pencil(`M${gripX + 9} ${gripY - 5}q-8-2-13 2l-2 5 7 2`, ink, 1.45),
      ),
      vector.group({ ...origin("lantern", 142), transform: { x: gripX, y: gripY, rotate: (6 * gust + 8 * wave) * (1 - 0.77 * shield) } },
        vector.ellipse({ cx: 0, cy: 34, rx: 51, ry: 44, fill: "#ed9f75", opacity: 0.14 }),
        wash("#eab077", "M-34 24Q-32 8-13 5Q21 1 34 22Q46 46 24 63Q2 81-23 62Q-41 48-34 24Z", 0.19),
        pencil("M-6 18L-6 6Q-5-2 1-2Q7-2 7 7L6 17", ink, 2.15),
        wash("#f4b875", "M-10 20L10 20L13 43L8 52L-9 52L-14 44Z"),
        wash("#e39368", "M-10 20L-4 21L-7 44L-6 51L-12 47L-14 43Z"),
        wash("#fff1b4", `M-4 43Q-7 39 ${wave * 7} ${33 - shield * 4}Q${wave * 5 + 4} 37 4 43Q1 47-4 43Z`),
        pencil("M-13 20L-8 15L8 15L13 19 M-12 23L-15 43L-10 52L10 52L15 43L11 21 M-15 43L15 44 M-12 21L11 20 M-10 53L9 54", ink, 2.34),
        pencil("M-17 37L-15 30 M16 34L18 38 M-20 26L-23 24 M22 44L27 45 M-18 53L-22 57", "#f4bd82", 1.15),
      ),

      vector.group(origin("sheltering-hand", 153),
        wash("#777086", `M502 ${181 + lean / 2}Q512 183 518 200Q${elbowX + 13} ${elbowY - 2} ${elbowX} ${elbowY + 8}
          Q${palmX + 24} ${palmY + 14} ${palmX + 2} ${palmY + 6}L${palmX - 1} ${palmY - 4}
          Q${palmX + 21} ${palmY - 7} ${elbowX - 9} ${elbowY - 7}Q503 208 495 ${192 + lean / 2}Z`),
        pencil(`M502 ${181 + lean / 2}Q512 183 518 200Q${elbowX + 13} ${elbowY - 2} ${elbowX} ${elbowY + 8}
          Q${palmX + 21} ${palmY + 14} ${palmX + 2} ${palmY + 6}L${palmX - 1} ${palmY - 4}
          M${palmX + 5} ${palmY - 5}Q${palmX + 21} ${palmY - 7} ${elbowX - 9} ${elbowY - 7}Q503 208 496 ${194 + lean / 2}`, ink, 2.7),
        vector.group({ transform: { x: palmX, y: palmY, rotate: -42 * (1 - shield) } },
          wash("#d6a287", "M2-4Q-7-9-15-5L-21 1Q-22 5-18 5L-13 2L-9 4L-5 7L3 5Z"),
          pencil("M2-4Q-7-9-15-5L-21 1Q-22 5-18 5L-13 2 M-16-1L-11 0 M-9 4L-5 7L3 5", ink, 1.37),
          pencil("M-16-4L-11-5L-7-4", "#f5c293", 0.85),
        ),
      ),
    );
  },
});
