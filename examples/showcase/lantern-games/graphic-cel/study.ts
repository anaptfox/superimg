import { Frame, Text, Vector, vector } from "@foxworth/superimg";
import type { GameEvent, Study } from "../game";

const shield = "Raise shield";
const warning = 2.4;
const opens = 3.75;
const closes = 4.42;
const ink = "#161225";
const violet = "#342348";
const plum = "#552e58";
const red = "#ed4d61";
const pale = "#ffe3a3";
const gold = "#ffc857";
const mint = "#a5ffe0";

function part(entity: string) {
  const file = "examples/showcase/lantern-games/graphic-cel/study.ts";
  return { entity, sourceRef: `${file}#${entity}`, semantic: { origin: { file, blockId: entity } } };
}

const cut = (fill: string, d: string, opacity = 1) => vector.path({ fill, d, opacity });
const line = (stroke: string, strokeWidth: number, d: string, opacity = 1) =>
  vector.path({ fill: "none", stroke, strokeWidth, d, opacity });
const dot = (fill: string, cx: number, cy: number, r: number, opacity = 1) =>
  vector.circle({ fill, cx, cy, r, opacity });
const clamp = (value: number) => Math.max(0, Math.min(1, value));

function encounter(t: number, events: readonly GameEvent[]) {
  const catches = events.find(event => event.action === shield && event.at <= t && event.at >= opens && event.at <= closes);
  const moment = catches === undefined ? Infinity : t - catches.at;
  const early = events.some(event => event.action === shield && event.at < opens && event.at <= t && t - event.at < 0.34);
  return {
    warning: t >= warning && t < opens,
    open: t >= opens && t <= closes && catches === undefined,
    caught: catches !== undefined,
    missed: t > closes && catches === undefined,
    moment,
    early,
  };
}

function ridge(calm: number) {
  return vector.group(part("storm-pass"),
    cut("#261834", "M0 0H768V432H0Z"),
    cut("#743858", "M0 0H768V318L0 346Z"),
    cut("#b84963", "M0 72L768 16V180L0 218Z"),
    cut("#d45e6f", "M0 130L768 59V155L0 242Z"),
    cut("#3b6c73", "M0 0H768V319L0 345Z", calm),
    cut("#5f9995", "M0 153L768 46V194L0 274Z", calm),
    dot("#ffa269", 490, 137, 109),
    dot("#f8d994", 490, 137, 109, calm),
    cut("#ce5269", "M376 99L598 72V82L374 108ZM371 140L603 114V120L371 148ZM395 200L583 172V178L401 207Z", 0.72 - calm * 0.62),
    cut("#86445d", "M0 166L43 172 103 130 134 171 184 163 226 190 293 170 333 228 412 229 492 188 531 219 614 172 639 187 709 97 768 149V355H0Z"),
    cut("#614057", "M0 219L101 179 126 204 149 193 217 254 281 211 320 264 437 254 501 235 547 267 604 223 630 251 707 201 768 219V378H0Z"),
    cut(violet, "M0 239L62 234 87 256 128 252 102 285 168 265 184 285 224 279 200 310 300 316 365 305 432 322 561 298 627 306 671 266 768 248V432H0Z"),
    cut("#992f50", "M0 335L89 314 223 321 268 306 401 322 517 304 768 317V432H0Z"),
    cut("#48666e", "M0 335L89 314 223 321 268 306 401 322 517 304 768 317V432H0Z", calm * 0.76),
    cut(ink, "M0 352L125 334 201 345 274 326 310 333 273 357 355 349 465 345 577 334 554 351 656 343 768 318V432H0Z"),
    cut(plum, "M0 360L125 339 178 349 126 349 40 364ZM332 357L514 343 484 353 441 354 463 362 404 367ZM647 350L768 324V338L679 357Z"),
    cut("#6f3b55", "M0 392L181 369 177 377 69 401 110 383ZM252 386L411 366 363 383 319 385 297 399ZM576 376L768 353V365L701 368 728 376Z"),
  );
}

function beast(t: number, state: ReturnType<typeof encounter>, calm: number) {
  const crouch = state.warning ? clamp((t - warning) / 0.7) : 0;
  const recoil = state.caught ? Math.sin(Math.PI * clamp(state.moment / 0.85)) : 0;
  return vector.group({ ...part("storm-hound"), transform: {
    x: -crouch * 13 + recoil * 27 - calm * 10,
    y: crouch * 20 - recoil * 11 + calm * 26 + Math.sin(t * 3.2) * 2,
  } },
    // The horn, roofline and first leg establish the silhouette before its face is lit.
    cut(ink, "M384 242L399 215 425 203 439 172 437 107 469 160 488 148 507 91 512 156 536 160 577 128 605 159 646 147 672 172 710 155 742 126 732 166 751 151 735 204 709 229 694 282 722 308 694 330 629 330 621 316 637 291 631 259 594 254 567 275 552 318 566 330 500 335 487 327 502 299 506 255 475 256 457 279 431 269 422 255 394 254Z"),
    cut(plum, "M500 170L537 171 576 141 598 171 644 160 674 181 709 164 733 145 709 191 675 223 645 245 590 228 551 249 521 251 489 230Z"),
    cut("#75415f", "M527 181L574 144 597 175 640 165 619 191 585 190 561 219 537 213Z"),
    cut("#a35169", "M535 178L578 143 585 153 556 175 551 195 534 203Z"),
    cut("#402845", "M524 241L564 226 585 235 552 272 538 313 549 328 504 329 520 298Z"),
    cut("#af5b74", "M535 248L559 236 541 271 518 302Z"),
    cut("#402845", "M645 251L674 224 698 226 684 282 705 310 691 321 639 323 654 298Z"),
    cut("#98516e", "M659 256L692 233 676 273 670 292 653 303Z"),
    cut("#9d5874", "M410 219L441 210 455 179 447 133 472 168 494 156 506 115 504 165 521 178 510 207 470 242 431 247 398 247 394 240Z"),
    cut("#623c61", "M433 225L456 210 485 204 511 181 502 218 473 243 448 254 425 251 413 246Z"),
    cut(ink, "M428 233L449 232 466 220 477 221 455 239 431 240ZM439 207L455 191 484 182 477 201 459 214Z"),
    cut(calm > 0.45 ? mint : state.warning || state.open ? pale : red, "M447 205L474 192 465 204 449 209Z"),
    cut(calm > 0.45 ? "#719b91" : "#c07080", "M401 233L427 224 423 230 405 237Z"),
    cut(ink, "M426 246L442 248 450 247 469 241 454 252 438 254Z"),
    cut("#e0968a", "M476 168L488 156 482 169 472 177ZM452 173L447 135 459 157Z"),
    line("#b36e82", 2.2, "M587 193L577 211 590 210M608 192L600 203 617 202M637 188L628 198 649 192"),
    line(ink, 2, "M521 318L518 327M531 317L531 327M650 315L648 322M662 315L661 322"),
  );
}

function courier(t: number, state: ReturnType<typeof encounter>) {
  const raised = state.early || state.caught && state.moment < 1.12;
  const fall = state.missed ? clamp((t - closes) / 0.22) : 0;
  const settle = state.caught ? clamp((state.moment - 1.12) / 0.7) : 0;
  const x = -32 * fall + 38 * settle;
  return vector.group({ ...part("lantern-courier"), transform: { x, y: fall * 14 } },
    cut("#0b0b1a", "M89 349L146 330 208 327 234 335 195 351 132 365 74 362Z"),
    cut(ink, "M141 297L163 300 163 316 143 337 123 347 108 344 111 335 126 328ZM164 295L187 292 191 311 206 326 230 335 229 343 202 343 182 333 166 318Z"),
    cut("#5f5b7a", "M129 327L145 308 154 310 140 332 123 340 117 339ZM175 309L187 304 195 321 211 333 200 332 185 324Z"),
    cut(ink, "M132 226L161 216 184 231 198 268 185 315 161 316 148 305 123 320 107 312 116 279Z"),
    cut("#e65757", "M135 232L158 223 177 237 182 258 166 283 163 306 148 292 119 308 126 265Z"),
    cut("#923f58", "M132 251L153 244 170 255 155 266 146 294 120 306 129 276Z"),
    cut("#fa8a67", "M133 236L152 226 152 235 137 244 129 262Z"),
    cut("#ffc06f", "M124 281L165 273 169 278 123 286Z"),
    cut(ink, "M131 225L128 192 146 178 168 177 181 189 178 199 190 208 178 213 171 228 154 235Z"),
    cut("#ffaf79", "M150 194L169 191 174 202 182 207 174 211 171 225 156 227 148 218Z"),
    cut("#b45f63", "M148 208L155 204 156 219 171 221 168 229 152 226Z"),
    cut("#403048", "M130 194L146 181 164 179 175 181 180 190 165 196 151 193 152 210 142 218 132 214Z"),
    cut(ink, "M164 201L175 201 171 205 165 205Z"),
    cut(red, `M147 222Q109 ${226 + Math.sin(t * 7) * 8} 79 215L92 227 62 227 86 244Q123 246 152 231Z`),
    cut("#fc9674", "M141 225L112 232 91 230 116 239 145 232Z"),
    line(ink, 18, raised ? "M168 245L190 237 218 213" : "M168 244L182 267 208 258"),
    line("#e06962", 10, raised ? "M168 245L190 237 218 213" : "M168 244L182 267 208 258"),
    lantern(raised ? 229 : 208, raised ? 211 : 266, raised),
  );
}

function lantern(x: number, y: number, raised: boolean) {
  return vector.group({ ...part("lantern-shield"), transform: { x, y, scale: raised ? 1.19 : 0.75 } },
    cut("#ffc857", "M0-49L23-38 38-12 33 20 12 38-14 37-35 13-33-15-19-39Z", raised ? 0.28 : 0.12),
    cut(ink, "M0-37L22-25 30 0 19 24-3 32-24 16-30-7-19-28Z"),
    cut(gold, "M0-30L18-20 23 0 15 19-3 25-18 13-23-6-15-22Z"),
    cut("#cf6452", "M0-27L18-18 18 3 9 16-3 22-17 10-9 10 4 2Z"),
    cut(pale, "M0-22L5-6 16 0 5 5 0 17-5 5-16 0-5-6Z"),
    dot("#fff9df", 0, 0, 3.2),
  );
}

const strikePoints = [[416, 229], [379, 204], [357, 227], [325, 206], [296, 237], [264, 218], [230, 211], [184, 245], [135, 271], [50, 287]] as const;

function storm(t: number, state: ReturnType<typeof encounter>) {
  const active = state.open || state.missed && t - closes < 0.46;
  if (active) {
    const phase = clamp((t - opens) / (closes - opens)) * 6 + clamp((t - closes) / 0.3) * 3;
    const completed = Math.min(strikePoints.length - 2, Math.floor(phase));
    const [fromX, fromY] = strikePoints[completed]!;
    const [toX, toY] = strikePoints[completed + 1]!;
    const fraction = phase - completed;
    const route = `M${strikePoints.slice(0, completed + 1).map(point => point.join(" ")).join("L")}L${fromX + (toX - fromX) * fraction} ${fromY + (toY - fromY) * fraction}`;
    const opacity = 1 - clamp((t - closes - 0.28) / 0.18);
    return vector.group(part("storm-strike"),
      line(red, 13, route, opacity),
      line(pale, 3, route, opacity),
    );
  }
  if (!state.caught || state.moment >= 1.2) return vector.group({});
  const p = clamp(state.moment / 0.64);
  const opacity = 1 - clamp((state.moment - 0.46) / 0.74);
  const head = 215 + p * 290;
  return vector.group(part("returned-light"),
    cut("#60ffd9", `M212 205L${head - 3} ${234 - p * 46} ${head + 32} ${220 - p * 46} ${head} ${250 - p * 35} 230 236Z`, opacity * 0.75),
    line(mint, 3, `M215 219L${head} ${232 - p * 34} ${head + 23} ${223 - p * 34}`, opacity),
    ...Array.from({ length: 14 }, (_, i) => {
      const angle = i * 2.4;
      const distance = 14 + p * (40 + i * 6);
      const dx = 232 + Math.cos(angle) * distance;
      const dy = 212 + Math.sin(angle) * distance;
      return cut(i % 2 === 0 ? mint : pale, `M${dx} ${dy}l${8 + i % 4} -3 -5 6Z`, opacity);
    }),
  );
}

function cutIn(t: number, lit: boolean) {
  const slide = 108 * (1 - clamp((t - warning) / 0.14));
  return vector.group({ ...part("eye-cut-in"), transform: { y: -slide } },
    cut(ink, "M18 108L61 16H407L343 107Z"),
    cut(lit ? "#ffe18b" : "#d74e67", "M27 102L66 22H392L339 101Z"),
    cut(plum, "M31 95L100 71 169 65 212 40 311 22H392L350 68 279 84 202 101Z"),
    cut("#c47184", "M91 78L171 60 224 30 315 22 262 46 205 68 123 87Z"),
    cut(ink, "M114 91L174 68 238 43 291 39 269 59 251 79 192 94Z"),
    cut(lit ? "#fffae1" : red, "M145 87L190 69 258 51 237 74 192 87Z"),
    cut(lit ? red : ink, "M218 61L232 57 220 79 205 82Z"),
    line(lit ? pale : "#e99689", 1.6, "M55 87L98 72M292 56L344 36M294 71L350 55"),
  );
}

function draw(t: number, events: readonly GameEvent[]) {
  const state = encounter(t, events);
  const calm = state.caught ? clamp((state.moment - 0.54) / 1.4) : 0;
  const flash = state.caught ? 0.65 * (1 - clamp(state.moment / 0.19)) : 0;
  const prompt = state.open ? "SHIELD NOW" : state.warning ? "WATCH ITS EYE" : "";
  const result = state.caught && state.moment > 1.3 ? "THE PASS IS QUIET" : state.missed && t - closes > 0.52 ? "THE STORM HOLDS THE PASS" : "";
  return Frame({ width: 768, height: 432 },
    Vector({ width: 768, height: 432, viewBox: { x: 0, y: 0, width: 768, height: 432 } },
      ridge(calm),
      ...Array.from({ length: 21 }, (_, i) => {
        const x = ((i * 113 + t * (82 + (i % 5) * 41) * (1 - 0.86 * calm)) % 895) - 122;
        const y = 82 + i * 63 % 282;
        return line(calm > 0.48 ? mint : pale, i % 4 === 0 ? 1.4 : 0.8, `M${x} ${y}l${30 + i % 8 * 8} -${3 + i % 8}`, 0.12 + (i % 3) * 0.08);
      }),
      beast(t, state, calm),
      storm(t, state),
      courier(t, state),
      cut(mint, "M0 0H768V432H0Z", flash),
      state.warning || state.open ? cutIn(t, state.open) : vector.group({}),
      cut(ink, "M0 0H768V6H0ZM0 426H768V432H0Z"),
      cut(ink, result ? "M36 368H386L371 412H22Z" : prompt ? "M36 368H247L232 412H22Z" : "M0 0Z"),
      cut(state.open ? gold : result && state.caught ? mint : red, result || prompt ? "M27 405H127L125 408H26Z" : "M0 0Z"),
    ),
    ...(prompt || result ? [Frame({ x: 44, y: 375, width: result ? 321 : 190, height: 30 },
      Text({ fontFamily: "system-ui", size: result ? 19 : 22, weight: 800,
        color: state.open ? pale : state.caught ? mint : "#fff5e8",
      }, result || prompt),
    )] : []),
  );
}

export default {
  title: "Eye of the Squall",
  instruction: "Watch the storm hound’s eye. Raise your shield when it flashes gold to return the lightning.",
  controls: [shield],
  demo: [{ at: 4.08, action: shield }],
  outcome(t, events) {
    const state = encounter(t, events);
    if (state.caught) return "You returned the lightning. The hound opened the pass.";
    if (state.missed) return "The lightning got past your shield. Try again.";
    if (state.open) return "Raise your shield now!";
    if (state.early) return "Too early. Wait until its eye flashes gold.";
    return "Watch the hound’s eye.";
  },
  draw,
} satisfies Study;
