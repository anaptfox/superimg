import { studyPart } from "../study-part";
import { Vector, vector, video } from "@foxworth/superimg";

const ink = "#253c40";
const ridgeInk = "#637483";
const coat = "#7baaa3";
const scarf = "#bd5948";
const skin = "#edb88e";

function path(d: string, fill = "none", stroke = ink) {
  return vector.path({
    d, fill, stroke, strokeWidth: 1.35, strokeLinecap: "round", strokeLinejoin: "round",
  });
}

function stoneWall() {
  return vector.group({},
    path("M-8 337Q46 317 93 312T211 303L251 306 253 328Q173 327 112 336T-8 371Z", "#bda885"),
    path("M-8 333Q56 310 93 308T209 298L253 301 253 307Q179 305 114 316T-8 342Z", "#dfc7a0"),
    path("M0 354Q63 334 116 327T251 317M11 338l4 10m17-16 5 10m17-15 4 10m16-15 4 10m22-14 3 10m20-13 3 10m22-13 2 10m21-13 1 10m21-11 1 10m20-9 1 10m20-9-1 10M26 346l4 11m23-18 3 10m27-16 3 9m26-15 2 10m26-14 1 10m27-13v10m25-12v11m27-12v11m17-10v10"),
    path("M209 302l3-15 10-3 8 4 1 13M213 290l8 2 7-2", "#c4ae8b"),
    path("M244 307l3-37 8-5 9 4 3 59-12 5-8-5Z", "#c6af88"),
    path("M245 271l11 4 8-4m-8 4v58m-9-34 8 4 9-3m-17 15 8 4 11-3"),
  );
}

function village() {
  return vector.group({},
    path("M68 254v-15l14-11 15 10v14l-13 5Z", "#ddd0b5", ridgeInk),
    path("M62 240l20-16 19 13-6 4-13-10-14 11Z", "#a58489", ridgeInk),
    path("M99 252v-12l12-9 15 7v16m-9-24v-13l5-5 5 5v15", "#ddd0b5", ridgeInk),
    path("M111 240v12m-9-14 9-8 16 8m-54 3v7m9-8v-4m7 6v7m35-29v3M120 217l4-1", "none", ridgeInk),
    path("M34 267q30-10 49-8m30 2q33-4 59 3m-102 7 22-3m37 2 23-1", "none", ridgeInk),
  );
}

function traveler(shield: number, gust: number) {
  const scarfRise = gust * 28;
  const lampAngle = -gust * 13 + shield * 8;
  const palmX = 18 + shield * 63;
  const palmY = -33 - shield * 18;
  const elbowX = 23 + shield * 24;
  const elbowY = -59 + shield * 11;
  return vector.group({ transform: "translate(390 343)", ...studyPart("ligne-claire", "traveler") },
    path("M-34 2q46-8 99-4l10 4q-38 8-114 7Z", "#8d8760", "none"),
    path("M-10-49q12-3 26 8L8-3l6 4-4 5-25-1-3-7Z", "#4c6871"),
    path("M-14-2l23 1m-21-13 10-23"),
    path("M10-53l18 3 6 18-2 23q14 2 17 10l-1 4-31 1-2-9-1-23-13-22Z", "#6f8990"),
    path("M16-6l17-3m-15 8 20-2m-16-37 8 13-1 10m-12 20 30-2"),
    vector.group({ transform: `rotate(${shield * 9} 9 -51)` },
      path(`M1-112q-25 3-50 ${-3 - scarfRise / 2}l-22 ${-1 - scarfRise / 3} 6 9-5 7q30 ${2 + scarfRise / 4} 71 0Z`, scarf),
      path(`M-3-108q-35 4-62 ${-3 - scarfRise / 2}`),
      path("M-12-100q-9-3-13 6l-6 26q5 10 21 4l10-31Z", "#9c7358"),
      path("M-26-86l16 4m-19 10 16 4m-12-22 3-5 10 2m-13 21-1 5"),
      path("M-9-105q12-9 28-5l13 13-4 14q-7 10-4 32-15 9-41 2l4-21-2-23Z", coat),
      path("M-10-94q1 8-3 17m29-23-2 26 2 21m-32 0q18 5 37 0m-12-23-13 3 1 10 12-1Zm-13 5 13-1m-1-26-1 4m0 4-1 4"),
      path("M-15-98q8-13 14-8l1 13m-18 8 8 3 9-15", "#9c7358"),
      path("M3-117v12l16 2 4-12", skin),
      path("M0-110q13 4 22-2l3 7-9 7-19-6Z", scarf),
      path("M2-106l14 4 5-4"),
      path("M1-138q11-10 25-1l3 12 6 9-8 2-1 8q-9 5-19-2l-3-10-6-5Z", skin),
      path("M18-126q5-3 8-1m1 12 4 1m-18-9q-6-5-7 1l4 5m12-6h2"),
      path("M-5-129q-3-18 13-23 15-7 24 9l-6 9-16 2-5 12Z", "#4d656d"),
      path("M-5-134q17 1 35-4l10 2q-19 10-44 7Zm9-8q9-1 16-6", "#6f8588"),
      path("M23-98q10-1 14 9l7 25 22 3-2 12-29-3-10-9-9-24", "#6a9796"),
      path("M37-61l5-3m14 3-2 11"),
      path("M65-60l10 1 5 6-3 5-8-3-6-3Z", skin),
      vector.group({ transform: `translate(74 -51) rotate(${lampAngle})`, ...studyPart("ligne-claire", "lantern") },
        path("M-5 7q-3-10 4-11 9 0 7 12m-7 0q-3-3 0-5l2 4"),
        vector.circle({ cx: 2, cy: 21, r: 25, fill: "#ffce75", opacity: 0.12 + shield * 0.12 }),
        path("M-9 11l3-5h13l4 5-3 21H-7Z", "#ffcf78"),
        path(`M-5 26q1-4 ${3 - gust * 7} ${-12 + gust * 4}q1 7 6 12Z`, "#ffedaa", "none"),
        path("M-10 12h22m-22 17h22m-17-16 1 15m11-15-1 15M-8 32h17l2 3h-22Z", "#745642"),
      ),
      path(`M21-97q12-2 16 9L${elbowX + 7} ${elbowY - 5}L${palmX} ${palmY - 5}l2 10L${elbowX - 3} ${elbowY + 10}q-5 1-8-5L17-81`, coat),
      vector.group({ transform: `translate(${palmX} ${palmY}) rotate(${65 * (1 - shield)})` },
        path("M0-5q5-2 10 1l6 6 1 9-3 1-3-8 1 10-3 1-4-10-3 1Z", skin),
        path("M8-1l5 5"),
      ),
    ),
  );
}

const meadow = [
  [37, 393], [74, 414], [97, 377], [124, 389], [154, 365], [180, 422],
  [222, 373], [257, 395], [279, 351], [323, 379], [356, 421], [402, 390],
  [445, 409], [485, 379], [513, 348], [537, 413], [565, 366], [598, 389],
  [637, 357], [656, 413], [678, 371], [710, 390], [733, 349], [755, 417],
];

export default video({
  size: { width: 768, height: 432 },
  fps: 24,
  duration: "4s",
  render(ctx) {
    const d = ctx.director({ quiet: "0.6s", build: "1.05s", brace: "1.05s", settle: "1.3s" });
    const gust = d.tween(0.08, 1, { id: "wind.build", during: "build", easing: "easeInOutCubic" })
      - d.tween(0, 0.86, { id: "wind.fade", during: "settle", easing: "easeOutCubic" });
    const shield = d.tween(0, 1, { id: "hand.cover", during: "brace", easing: "easeOutCubic" })
      - d.tween(0, 0.82, { id: "hand.relax", during: "settle", easing: "easeInOutCubic" });
    const sweep = d.tween(0, 76, { id: "gust.approach", during: "build" })
      + d.tween(0, 110, { id: "gust.cross", during: "brace" });
    return Vector({ width: ctx.width, height: ctx.height, viewBox: { x: 0, y: 0, width: 768, height: 432 } },
      vector.rect({ width: 768, height: 432, fill: "#d8adb0" }),
      path("M0 144Q193 127 399 148t369 0v187H0Z", "#ebc2aa", "none"),
      vector.circle({ cx: 625, cy: 144, r: 54, fill: "#f5d6ac" }),
      path("M39 103q29-8 55-7m16 0h87m11-2 35-1m220 7q36-12 69-8m31 2 119 2m-134 52 157-1m-520-8 73-2m20 1 34 1", "none", "#b78996"),
      path("M0 214l46-11 54 12 53-17 54-27 29 6 23-12 73 33 44 28 86 1 65-24 51-10 42-20 36 4 45-22 67-5v169H0Z", "#a7a3b1", ridgeInk),
      path("M164 204l43-25 18 10 13-7 30 9 21 12m347-26-31 23 34-10 15-9 16 4 34-17 41-7m-222 51 29-5 29-1", "none", ridgeInk),
      path("M0 248q69-15 110-8 61 9 102 24 43 13 92-5 114-52 207-19 76 27 116 7t141-31v119H0Z", "#99a8a6", ridgeInk),
      village(),
      path("M0 287q54-14 104-7t100 8q43 1 76-11 54-19 108-16 88 9 160 11 123-4 220-36v111H0Z", "#839c91", ridgeInk),
      path("M12 293q47-11 78-7m67 8q77 9 133-8m218-2q83 3 141-13m63-13 33-9", "none", ridgeInk),
      path("M0 344q160-22 281-36 88-11 142-6 168 9 345-38v168H0Z", "#9ba078"),
      path("M0 384q163-38 311-55 93-11 154-9 141 1 303-39v38q-171 29-299 23-68-4-149 11Q125 383 0 432Z", "#c6b684"),
      path("M0 400q108-30 224-43m43-6 77-10m126-9 39 2q116 0 204-18m18-6 37-7", "none", "#86795c"),
      stoneWall(),
      path("M582 310l4-42 5-3 7 4-5 39m56-11 5-48 7-2 5 3-6 44m56-14 6-48 7-2 4 4-6 43", "#c5a782"),
      path("M592 280q32-2 68-15 31-9 67-25m-136 51q27-2 67-14 40-13 67-25"),
      path("M594 268l-4 36m73-54-5 41m72-58-5 41"),
      traveler(shield, gust),
      vector.group({ opacity: gust * 0.63, transform: `translate(${-sweep} 0)`, ...studyPart("ligne-claire", "gust") },
        path("M778 193q-40 11-104 8m-17 0-33-2m142 19q-58 14-118 12m-22-1h-19m186 92q-41 9-98 5", "none", "#f6dcc0"),
      ),
      ...meadow.map(([x = 0, y = 0], i) => {
        const height = 6 + (i * 7) % 13;
        const bend = 3 + gust * (6 + i % 4);
        return path(
          `M${x} ${y}q-3 -${height * 0.66} -${bend + 2} -${height}m${bend + 2} ${height}q0 -${height / 2} ${4 - bend} -${height + 3}m${bend - 4} ${height + 3}q2 -5 7 -7`,
          "none", i % 3 === 0 ? "#6d7455" : ink,
        );
      }),
      path("M18 411l9-5 12 3-3 5-18 1Zm110-10 6-5 12 1 4 4-10 3Zm114 19 7-5 10 2 4 5-14 2Zm254-10 8-7 11 2 7 5-13 5Zm156-24 9-7 11 1 7 5-10 5Z", "#b6af83"),
    );
  },
});
