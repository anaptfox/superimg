import { studyPart } from "../study-part";
import { Frame, Vector, vector, video } from "@foxworth/superimg";

const width = 768;
const height = 432;

const ink = "#171729";
const cloth = "#405967";
const clothShadow = "#253042";
const rim = "#e8a679";
const skin = "#efb387";
const skinShadow = "#a95158";
const scarlet = "#d95b51";
const scarletShadow = "#78364b";

function plane(d: string, fill: string) {
  return vector.path({ d, fill });
}

function contour(d: string, fill: string, strokeWidth = 2.6) {
  return vector.path({ d, fill, stroke: ink, strokeWidth, strokeLinejoin: "round", strokeLinecap: "round" });
}

function line(d: string, stroke: string, strokeWidth = 2) {
  return vector.path({ d, fill: "none", stroke, strokeWidth, strokeLinecap: "round", strokeLinejoin: "round" });
}

function sky() {
  const dusk = vector.ref("dusk");
  return vector.group({},
    vector.defs(vector.linearGradient({ id: dusk, x1: "0%", y1: "100%", x2: "48%", y2: "0%" },
      vector.stop({ offset: 0.14, stopColor: "#e8a084" }),
      vector.stop({ offset: 0.45, stopColor: "#9d6579" }),
      vector.stop({ offset: 1, stopColor: "#28364e" }),
    )),
    vector.rect({ width, height, fill: dusk }),
    vector.circle({ cx: 135, cy: 217, r: 51, fill: "#ffcf9b" }),
    plane("M0 117L105 133L243 130L277 136L126 137L57 128L0 128Z M0 190L69 183L158 188L134 191L46 188L0 198Z M491 129L589 136L768 121V135L617 143Z", "#bc7c88"),
    plane("M27 247L77 242L189 246L161 251L50 250Z M191 212L268 209L318 212L293 215Z", "#d6978b"),
    plane("M0 294L36 270L77 265L119 278L157 247L217 274L266 269L310 302L419 305L439 271L530 283L613 240L676 258L768 240V432H0Z", "#74576c"),
    plane("M0 321L75 316L154 287L224 301L285 285L397 307L485 276L543 279L638 245L768 237V432H0Z", "#4d475e"),
    plane("M0 367L103 355L232 371L317 346L402 341L509 310L586 317L697 279L768 276V432H0Z", "#313346"),
    line("M8 321L73 315L149 287 M488 274L547 277L636 244L758 237", "#9f6e79", 1),
  );
}

function scarf(wind: number) {
  const lift = 43 * wind;
  const tip = 612 + 70 * wind;
  return vector.group({ ...studyPart("graphic-cel", "scarf", "scarf") },
    contour(`M432 191Q472 195 507 ${206 - lift * .45}Q544 ${214 - lift} ${tip} ${241 - lift}
      Q${tip - 35} ${242 - lift} ${tip - 57} ${262 - lift}
      Q533 ${251 - lift * .46} 501 ${243 - lift * .48}L438 220Z`, scarlet),
    plane(`M432 204Q483 216 532 ${227 - lift * .64}L${tip - 57} ${262 - lift}
      Q534 ${250 - lift * .48} 501 ${243 - lift * .48}L438 220Z`, scarletShadow),
    line(`M472 203Q533 ${210 - lift * .81} ${tip - 14} ${238 - lift}`, "#f28a70", 1.4),
    contour(`M442 212Q510 ${231 - lift * .55} 563 ${275 - lift * .92}
      L536 ${270 - lift * .74}Q492 244 440 231Z`, scarletShadow),
  );
}

function head(hair: number, braced: number, watching: number) {
  const clenched = braced > .53;
  return vector.group({
    ...studyPart("graphic-cel", "traveler.face", "head"),
    transform: { x: -10 * braced, y: 6 * braced + 4 * watching, rotate: -7 * braced - 6 * watching, originX: 414, originY: 168 },
  },
    contour("M359 115Q357 128 352 144L335 157Q331 161 342 166L347 166L348 176L355 181Q351 194 366 196L389 193L394 211L442 200L434 161L427 113Z", skin),
    plane("M352 142L371 146L397 130L419 121L432 154L435 168L425 177L432 193L394 209L389 192L368 196L356 190L356 181L374 181L393 160L388 148L368 156L350 154Z", skinShadow),
    plane("M340 157L350 151L349 159L342 162Z M356 184L367 184L362 191L356 189Z", "#ffce98"),
    contour(`M349 140Q342 129 349 109L336 118Q342 96 364 85L350 84Q365 68 395 75
      Q415 59 451 ${78 - 11 * hair}L434 ${81 - 10 * hair}Q462 ${79 - 14 * hair} ${478 + 22 * hair} ${101 - 17 * hair}
      L452 ${98 - 13 * hair}Q474 ${104 - 14 * hair} ${478 + 14 * hair} ${122 - 15 * hair}
      L451 ${115 - 9 * hair}L461 ${138 - 8 * hair}L443 130Q442 156 430 174L420 159L427 135L410 148L415 126L384 145L395 131L360 135L354 148Z`, "#242237"),
    plane(`M347 110Q369 82 396 83Q423 68 446 ${79 - 11 * hair}L430 ${86 - 10 * hair}
      Q456 ${81 - 13 * hair} ${467 + 15 * hair} ${98 - 16 * hair}Q432 89 410 108L419 90Q378 94 353 132Z`, "#434056"),
    line(`M347 109Q369 83 396 83Q422 67 445 ${78 - 11 * hair} M353 134Q365 111 393 103`, rim, 1.7),
    contour("M412 150Q418 135 427 140Q435 145 424 159L415 165L410 160Z", skinShadow, 1.8),
    line("M416 156Q423 146 426 146", "#ec936f", 1.4),
    line(clenched ? "M352 147L363 152L377 145" : "M352 145Q363 140 378 143", ink, 2.8),
    clenched
      ? line("M352 151Q360 156 367 155", ink, 1.7)
      : vector.group({},
        plane("M352 150Q361 146 374 150L369 156L356 155Z", "#f7dbc4"),
        plane(watching > .4 ? "M359 149L366 149L367 155L361 156Z" : "M355 149L362 149L362 155L357 155Z", "#493443"),
        line("M352 150Q363 146 374 150", ink, 2),
      ),
    line(clenched ? "M350 176L357 174L365 175" : "M350 175L358 176L364 173", ink, 1.6),
  );
}

function coat() {
  return vector.group({ ...studyPart("graphic-cel", "traveler.coat", "coat") },
    contour("M390 201L438 188Q475 196 500 228L511 293L511 356L535 434H320L327 397L332 339L353 242Q356 214 390 201Z", cloth),
    plane("M395 209L414 230L400 269L396 324L370 355L376 399L353 432H518L500 359L507 291L494 232L447 207Z", clothShadow),
    plane("M358 236Q369 224 391 217L382 249L364 278L352 328L334 350Z", "#71818a"),
    plane("M333 365L390 375L457 364L511 344V360L454 384L386 389L327 379Z", "#191f32"),
    line("M337 367L390 376L455 367L508 346", "#a16e63", 1.4),
    contour("M372 218L393 198L432 187L461 200L456 222L418 241L399 228L380 235Z", scarlet),
    plane("M376 219L400 213L414 220L456 200L451 217L418 236L400 224L381 230Z", scarletShadow),
    line("M384 217L396 203L429 192L445 194", "#ffad80", 2),
    line("M368 245L362 272 M339 376L331 419", rim, 1.8),
    line("M385 246L370 303L367 323 M391 382L388 410", "#202741", 2.1),
    vector.circle({ cx: 381, cy: 273, r: 3.1, fill: "#d3a176" }),
  );
}

function lantern(wind: number, cover: number, flicker: number) {
  const glass = vector.ref("glass");
  const halo = vector.ref("lantern-halo");
  const bent = 5 + wind * (1 - cover) * 17 + flicker * 2;
  const tip = -13 + wind * (1 - cover) * 8;
  return vector.group({ ...studyPart("graphic-cel", "lantern", "lantern") },
    vector.defs(
      vector.linearGradient({ id: glass, x1: "10%", y1: "70%", x2: "90%", y2: "0%" },
        vector.stop({ offset: 0, stopColor: "#f5a153" }),
        vector.stop({ offset: 1, stopColor: "#713a49" }),
      ),
      vector.radialGradient({ id: halo },
        vector.stop({ offset: 0, stopColor: "#ffb45f", stopOpacity: .27 }),
        vector.stop({ offset: 1, stopColor: "#ffb45f", stopOpacity: 0 }),
      ),
    ),
    vector.circle({ cx: 0, cy: 0, r: 74, fill: halo }),
    line("M-19 -28Q-24 -63 0 -62Q24 -61 19 -28", ink, 4.4),
    line("M-19 -33Q-21 -62 0 -61", "#ebb075", 1.25),
    contour("M-22 -27L22 -27L19 24L-18 24Z", glass),
    plane("M5 -24L19 -24L15 22L8 22Z", "#4b3745"),
    plane("M-18 -22L-11 -22L-10 20L-15 20Z", "#ffc67c"),
    vector.group({ ...studyPart("graphic-cel", "lantern.flame", "lantern") },
      plane(`M-6 17Q-15 7 -4 -1Q5 -8 ${bent} ${tip}Q${bent - 6} -2 9 3Q14 15 5 18Z`, "#ffc565"),
      plane(`M-3 16Q-5 11 0 7L${bent * .42} ${tip * .55 + 7}Q7 9 4 17Z`, "#fff6c3"),
    ),
    contour("M-25 -25L-21 -32L-12 -33L-9 -42L10 -42L16 -32L24 -30L27 -25Z", "#55404b"),
    line("M-23 -26L-17 -30L-10 -31L-6 -39L7 -39", "#ffc17a", 1.7),
    line("M-20 -24L-16 22M19 -24L16 22", ink, 2.5),
    contour("M-19 23L18 23L24 28L21 34L-22 34L-25 28Z", "#4c3c47"),
    line("M-22 27L-15 25L17 25", "#f7af73", 1.75),
  );
}

function carrier(x: number, y: number) {
  return vector.group({ ...studyPart("graphic-cel", "traveler.carrying-arm", "carrier") },
    contour(`M379 229Q393 239 379 265L347 282Q328 283 ${x + 5} ${y - 65}
      L${x + 8} ${y - 82}L335 246L355 228Z`, cloth),
    plane(`M376 253L347 278Q325 280 ${x + 5} ${y - 65}L${x + 7} ${y - 73}L339 265Z`, clothShadow),
    line(`M358 231L337 249L${x + 10} ${y - 81}`, rim, 1.7),
    vector.group({ transform: { x, y }, entity: "traveler.carrying-hand" },
      contour("M9 -79L-1 -76L-10 -68L-8 -61L-5 -54L0 -54L1 -65L4 -59L8 -60L8 -69L14 -70Z", skin, 1.8),
      plane("M-6 -67L-8 -63L-5 -55L-1 -55L0 -65L4 -60L7 -62L4 -68Z", skinShadow),
      line("M-5 -67L-2 -68", "#ffd399", 1),
    ),
  );
}

function shieldingArm(x: number, y: number, cover: number) {
  const elbowX = 467 - 80 * cover;
  const elbowY = 353 - 45 * cover;
  return vector.group({ ...studyPart("graphic-cel", "traveler.shielding-arm", "shieldingArm") },
    contour(`M449 233Q479 225 489 253Q491 271 484 297
      L${elbowX + 18} ${elbowY}Q${elbowX + 16} ${elbowY + 20} ${elbowX - 8} ${elbowY + 19}
      Q${elbowX - 24} ${elbowY + 15} ${x - 4} ${y + 13}L${x + 7} ${y - 9}
      L${elbowX - 11} ${elbowY - 13}L439 273Q431 247 449 233Z`, cloth),
    plane(`M448 256L470 266L${elbowX + 14} ${elbowY}Q${elbowX + 10} ${elbowY + 17} ${elbowX - 8} ${elbowY + 16}
      L${x - 3} ${y + 11}L${x + 5} ${y + 2}L${elbowX - 6} ${elbowY + 1}Z`, clothShadow),
    line(`M449 237Q469 230 479 248 M${x + 8} ${y - 8}L${elbowX - 12} ${elbowY - 13}`, rim, 1.7),
    vector.group({
      ...studyPart("graphic-cel", "traveler.shielding-hand", "shieldingArm"),
      transform: { x, y, rotate: -67 * (1 - cover), originX: 0, originY: 0 },
    },
      contour("M9 -8Q0 -11 -9 -17L-29 -20Q-35 -19 -40 -14L-49 -5Q-51 1 -45 2L-33 -6L-25 -5L-36 4L-41 12Q-41 17 -35 15L-26 7L-16 4L-20 15Q-18 21 -13 16L-5 5Q0 9 5 8Z", skin, 2),
      plane("M-46 -1L-34 -9L-23 -8L-26 -4L-36 4L-40 12L-35 13L-24 4L-13 0L-16 12L-13 14L-6 2L4 4L7 -3L0 -5L-12 -10L-27 -13Z", skinShadow),
      line("M-44 -2L-34 -8L-26 -8 M-37 11L-30 6 M-15 13L-10 5", "#ffd293", 1.15),
    ),
  );
}

function windStrokes(travel: number, wind: number, impact: boolean) {
  const strokes = [
    [46, 89, 113], [18, 142, 82], [110, 296, 93], [546, 104, 123],
    [580, 225, 145], [564, 304, 108], [93, 387, 125],
  ] as const;
  return vector.group({ opacity: wind * .61 },
    strokes.map(([baseX, y, length], i) => {
      const x = baseX + ((travel + i * 37) % 180) - 90;
      return plane(`M${x} ${y}L${x + length} ${y - 11}L${x + 14} ${y + 2}Z`, impact ? "#fff1cb" : "#f4c4ad");
    }),
  );
}

const grasses = [
  [5, 395, 45], [31, 409, 57], [66, 423, 47], [106, 425, 37], [143, 432, 30],
  [566, 429, 33], [601, 422, 45], [640, 408, 66], [674, 405, 51], [719, 391, 46], [748, 387, 69],
] as const;

function foreground(wind: number) {
  return vector.group({},
    plane("M0 381L54 398L129 415L210 424L313 432H0Z M537 432L631 407L710 381L768 367V432Z", "#202237"),
    grasses.map(([x, y, tall], i) => {
      const lean = 10 + wind * 26 + i % 3 * 6;
      return plane(`M${x - 2} ${y + 8}Q${x + 2} ${y - 25} ${x + lean} ${y - tall}
        Q${x + 11} ${y - 16} ${x + 5} ${y + 8}Z`, i % 3 === 2 ? "#484051" : "#27263c");
    }),
  );
}

export default video({
  size: { width, height },
  fps: 24,
  duration: "4s",
  render(ctx) {
    const d = ctx.director({
      walk: "0.75s", swell: "0.9166666667s", hit: "0.0833333333s",
      catch: "0.5s", hold: "0.5s", ease: "1.25s",
    });
    const swell = d.tween(0, .72, { id: "swell.swell", during: "swell", easing: "easeInQuad" });
    const catchWind = d.tween(0, .26, { id: "catchWind.catch", during: "catch", easing: "easeOutCubic" });
    const dying = d.tween(0, .67, { id: "dying.ease", during: "ease", easing: "easeOutCubic" });
    const impact = d.active === "hit";
    const wind = impact ? 1 : .11 + swell - catchWind - dying * .82;
    const brace = d.tween(0, 1, { id: "brace.swell", during: "swell", easing: "easeInCubic" }) * .76
      + d.tween(0, .24, { id: "brace.hit", during: "hit" })
      - d.tween(0, .6, { id: "brace.catch", during: "catch", easing: "easeOutCubic" })
      - d.tween(0, .4, { id: "brace.ease", during: "ease", easing: "easeOutCubic" });
    const cover = d.tween(0, 1, { id: "cover.catch", during: "catch", easing: "easeOutCubic" })
      - d.tween(0, .84, { id: "cover.ease", during: "ease", easing: "easeInOutCubic" });
    const sight = d.tween(0, 1, { id: "sight.catch", during: "catch" })
      - d.tween(0, 1, { id: "sight.ease", during: "ease", easing: "easeOutCubic" });
    // Expose the character on twos while the landscape and gust continue on ones.
    const drawing = Math.floor(ctx.timeline.frame / 2);
    const stride = Math.sin(drawing * .32);
    const bob = stride * (2.1 - cover * 1.65);
    const lampX = 269 + stride * (5 - 4 * cover) + 11 * brace;
    const lampY = 313 + bob + 4 * brace - 9 * cover;
    const palmX = 450 + (lampX + 34 - 450) * cover;
    const palmY = 360 + (lampY - 23 - 360) * cover + 3 * brace;
    const camera = d.tween(0, .05, { id: "camera.swell", during: "swell", easing: "easeInQuad" })
      - d.tween(0, .018, { id: "camera.ease", during: "ease", easing: "easeOutCubic" });
    const travelerX = d.tween(-26, 9, { id: "travelerX.walk", during: "walk" }) + d.tween(0, 9, { id: "travelerX.swell", during: "swell" });
    return Frame({ width, height, fill: "#28364e" },
      Vector({ width, height },
        vector.group({ transform: { scale: 1 + camera, originX: 345, originY: 230 } },
          sky(),
          windStrokes(ctx.timeline.frame * (4 + 4 * wind), wind * .81, impact),
          vector.group({ transform: { x: travelerX - 9 * brace, y: bob + 3 * brace } },
            scarf(wind + Math.sin(drawing * .73) * .09),
            coat(),
            head(wind + Math.sin(drawing * .73 - 1) * .085, brace, sight),
            carrier(lampX, lampY),
            vector.group({ transform: { x: lampX, y: lampY } }, lantern(wind, cover, Math.sin(drawing * 1.8))),
            shieldingArm(palmX, palmY, cover),
          ),
          foreground(wind),
          impact ? vector.group({ opacity: ctx.timeline.frame % 2 === 0 ? .84 : .38 },
            plane("M0 177L237 159L35 180Z M34 335L232 313L23 344Z M534 178L768 149V153Z M549 250L768 223V230Z", "#ffdbab"),
            plane("M0 0H768V3L0 24Z M0 432H768V420L0 431Z", "#d3a08c"),
          ) : null,
        ),
      ),
    );
  },
});
