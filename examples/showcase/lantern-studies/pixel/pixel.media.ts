import { Frame, Raster, video } from "@foxworth/superimg";
import { onN } from "@foxworth/superimg/stdlib";

const width = 192;
const height = 108;
const cell = 4;
const source = "examples/showcase/lantern-studies/pixel/pixel.media.ts";

const colors = {
  clear: "rgba(0,0,0,0)",
  zenith: "#24253f",
  violet: "#393251",
  mauve: "#56405b",
  haze: "#79536a",
  rose: "#ae7076",
  apricot: "#db947d",
  gold: "#f5bd91",
  ice: "#d4a5ab",
  far: "#614f69",
  farFace: "#7a5c71",
  middle: "#3a445b",
  middleFace: "#51546a",
  forest: "#30384b",
  turf: "#202f40",
  turfLight: "#39464e",
  grass: "#5d6559",
  shale: "#293244",
  stone: "#49505b",
  ink: "#161a2a",
  coatShadow: "#3a2d46",
  coat: "#67364e",
  seam: "#99526a",
  scarf: "#bd605c",
  scarfLight: "#e3926b",
  leather: "#423647",
  lampRim: "#a96352",
  glass: "#b96539",
  amber: "#f6a54f",
  flame: "#ffda82",
  core: "#fff1bb",
  face: "#d18a6a",
  glint: "#e3b394",
  wind: "rgba(203,166,177,0.55)",
  halo1: "rgba(245,136,68,0.11)",
  halo2: "rgba(255,174,81,0.17)",
};

type Pigment = keyof typeof colors;
type Point = readonly [x: number, y: number];

const names = Object.keys(colors) as Pigment[];
const palette = names.map(name => colors[name]);
const index = new Map(names.map((name, i) => [name, i]));

function pixelBoard(columns: number, rows: number) {
  const data = new Uint8Array(columns * rows);

  function rect(x: number, y: number, w: number, h: number, ink: Pigment) {
    const left = Math.max(0, x);
    const right = Math.min(columns, x + w);
    if (right <= left) return;
    for (let row = Math.max(0, y); row < Math.min(rows, y + h); row++) {
      data.fill(index.get(ink)!, row * columns + left, row * columns + right);
    }
  }

  function shape(ink: Pigment, points: readonly Point[]) {
    const top = Math.max(0, Math.min(...points.map(point => point[1])));
    const bottom = Math.min(rows, Math.max(...points.map(point => point[1])));
    for (let row = top; row < bottom; row++) {
      const y = row + 0.5;
      const stops: number[] = [];
      for (let i = 0; i < points.length; i++) {
        const [a, b] = points[i]!;
        const [c, d] = points[(i + 1) % points.length]!;
        if ((b <= y && y < d) || (d <= y && y < b)) {
          stops.push(a + (y - b) * (c - a) / (d - b));
        }
      }
      stops.sort((a, b) => a - b);
      for (let i = 0; i < stops.length; i += 2) {
        const from = Math.ceil(stops[i]! - 0.5);
        const to = Math.ceil(stops[i + 1]! - 0.5);
        rect(from, row, to - from, 1, ink);
      }
    }
  }

  return { data, rect, shape };
}

function hillside() {
  const { data, rect, shape } = pixelBoard(width, height);
  rect(0, 0, width, height, "zenith");
  rect(0, 14, width, 94, "violet");
  rect(0, 25, width, 83, "mauve");
  rect(0, 36, width, 72, "haze");
  rect(0, 47, width, 61, "rose");
  rect(0, 56, width, 52, "apricot");
  rect(0, 62, width, 46, "gold");

  shape("gold", [[32, 33], [34, 30], [40, 30], [44, 34], [44, 41], [40, 45], [34, 45], [30, 41], [30, 36]]);
  rect(31, 38, 12, 1, "apricot");
  rect(32, 42, 10, 1, "apricot");
  for (const [x, y] of [[17, 9], [55, 12], [73, 7], [106, 13], [142, 5], [158, 15], [179, 8]]) {
    rect(x!, y!, 1, 1, "ice");
  }

  shape("mauve", [[0, 28], [13, 28], [21, 25], [40, 25], [48, 27], [64, 28], [54, 30], [15, 31], [0, 33]]);
  shape("haze", [[129, 39], [139, 39], [143, 37], [155, 37], [161, 40], [178, 41], [164, 43], [124, 42]]);
  rect(8, 53, 34, 1, "apricot");
  rect(142, 54, 31, 1, "apricot");
  rect(152, 57, 40, 1, "gold");

  shape("far", [[0, 66], [24, 61], [39, 55], [53, 46], [59, 43], [65, 45], [75, 52], [89, 61], [112, 57], [136, 50], [147, 44], [154, 36], [163, 40], [174, 48], [192, 50], [192, 86], [0, 86]]);
  shape("farFace", [[58, 45], [54, 51], [47, 54], [45, 58], [32, 62], [65, 57], [70, 53], [64, 47]]);
  shape("farFace", [[154, 38], [149, 47], [140, 49], [133, 54], [148, 51], [156, 47], [168, 47], [161, 42]]);
  shape("middle", [[0, 70], [19, 68], [43, 63], [52, 61], [69, 63], [85, 68], [97, 68], [116, 64], [139, 62], [165, 54], [180, 57], [192, 56], [192, 96], [0, 96]]);
  shape("middleFace", [[4, 69], [50, 63], [65, 65], [58, 66], [40, 67], [21, 72]]);
  shape("middleFace", [[129, 66], [165, 56], [176, 58], [163, 59], [151, 63], [141, 64]]);
  shape("forest", [[0, 75], [24, 72], [41, 72], [55, 75], [74, 77], [97, 77], [126, 71], [144, 68], [173, 68], [192, 65], [192, 102], [0, 102]]);

  const ridge: Point[] = [[0, 94], [13, 92], [21, 93], [38, 90], [50, 91], [67, 86], [83, 85], [101, 81], [111, 82], [128, 79], [139, 77], [152, 77], [169, 73], [181, 73], [width, 69]];
  shape("turf", [...ridge, [width, height], [0, height]]);
  const lowerEdge = ridge.map(([x, y]) => [x, y + 2] as const).reverse();
  shape("turfLight", [...ridge, ...lowerEdge]);
  shape("shale", [[0, 106], [25, 101], [42, 102], [53, 97], [69, 96], [90, 100], [104, 96], [118, 96], [142, 88], [162, 84], [178, 84], [192, 81], [192, 108], [0, 108]]);

  for (const [x, y, w] of [[8, 99, 8], [26, 96, 4], [37, 103, 10], [61, 92, 6], [75, 91, 10], [82, 97, 5], [112, 91, 6], [132, 86, 9], [145, 83, 5], [162, 89, 11], [178, 94, 7], [183, 79, 5]] as const) {
    rect(x, y, w, 1, "stone");
    rect(x - 2, y + 1, w, 1, "ink");
  }
  return Raster({ id: "dusk-hillside", width, height, cell, data, palette });
}

const landscape = hillside();
const travelerOrigin = { x: 92, y: 32 };

type Pose = "walk" | "hit" | "shelter" | "rest";

const poses = {
  walk: { head: 0, duck: 0, lantern: [5, 23], reach: 0 },
  hit: { head: 2, duck: 1, lantern: [9, 25], reach: 15 },
  shelter: { head: -3, duck: 4, lantern: [10, 23], reach: 4 },
  rest: { head: -1, duck: 0, lantern: [7, 24], reach: 0 },
} as const;

function drawTraveler(pose: Pose, step: number) {
  const { data, rect, shape } = pixelBoard(62, 53);
  const { head, duck, lantern, reach } = poses[pose];
  const walking = pose === "walk";
  const lead = walking ? step : 0;

  // Boots and the dark leg on the far side of the coat.
  shape("ink", [[28, 35], [36, 35], [35, 40], [39 - lead, 46], [42 - lead, 47], [42 - lead, 49], [35 - lead, 49], [31, 43], [27, 41]]);
  shape("ink", [[24, 32], [31, 34], [29, 42], [25 + lead, 48], [25 + lead, 50], [16 + lead, 50], [16 + lead, 48], [20 + lead, 47], [22, 40]]);
  shape("leather", [[24, 36], [28, 37], [26, 42], [22 + lead, 47], [20 + lead, 47], [23, 40]]);
  rect(17 + lead, 48, 5, 1, "lampRim");

  // Tail of the scarf and windward cut of the coat.
  const tail = pose === "hit" ? 2 : pose === "shelter" ? 4 : 10 - step;
  shape("ink", [[31, 13], [38, 14], [47, 16], [59, tail + 4], [57, tail + 8], [52, tail + 12], [44, 20], [37, 19], [31, 17]]);
  shape("scarf", [[31, 14], [40, 15], [47, 17], [58, tail + 5], [55, tail + 8], [47, 19], [40, 18], [31, 17]]);
  shape("scarfLight", [[35, 14], [45, 17], [49, 16], [58, tail + 5], [54, tail + 7], [47, 18], [40, 16]]);

  const hem = pose === "hit" ? 42 : pose === "shelter" ? 40 : 38;
  shape("ink", [[24, 12], [34, 12], [39, 19], [37, 27], [hem, 36], [hem + 1, 40], [32, 42], [27, 38], [20, 40], [18, 37], [21, 29], [20, 24], [21, 17]]);
  shape("coat", [[24, 14], [33, 13], [37, 19], [35, 27], [hem - 1, 37], [hem, 39], [33, 40], [27, 35], [20, 38], [22, 31], [23, 24], [22, 19]]);
  shape("coatShadow", [[31, 18], [37, 19], [35, 27], [hem - 1, 37], [hem, 39], [33, 40], [29, 36], [30, 28]]);
  shape("seam", [[24, 16], [27, 15], [25, 23], [25, 29], [22, 35], [21, 37], [23, 28], [23, 22]]);
  rect(25, 26, 3, 2, "lampRim");

  // Profile, wind hood and amber reflected at the brow and cheek.
  shape("ink", [[18 + head, 7 + duck], [22 + head, 2 + duck], [32 + head, 2 + duck], [36 + head, 6 + duck], [36 + head, 11 + duck], [33 + head, 15 + duck], [25 + head, 17 + duck], [21 + head, 14 + duck], [17 + head, 13 + duck], [16 + head, 11 + duck]]);
  shape("coat", [[19 + head, 7 + duck], [23 + head, 3 + duck], [31 + head, 3 + duck], [35 + head, 7 + duck], [34 + head, 11 + duck], [31 + head, 14 + duck], [24 + head, 14 + duck], [25 + head, 10 + duck], [22 + head, 7 + duck]]);
  shape("seam", [[19 + head, 7 + duck], [23 + head, 3 + duck], [30 + head, 3 + duck], [31 + head, 4 + duck], [23 + head, 5 + duck], [21 + head, 8 + duck]]);
  shape("face", [[20 + head, 8 + duck], [24 + head, 9 + duck], [25 + head, 12 + duck], [23 + head, 14 + duck], [20 + head, 13 + duck], [20 + head, 12 + duck], [17 + head, 11 + duck]]);
  rect(20 + head, 9 + duck, 2, 1, "ink");
  rect(18 + head, 11 + duck, 2, 1, "glint");
  shape("scarf", [[21, 14], [26, 15], [33, 13], [34, 15], [29, 18], [24, 18]]);
  rect(23, 16, 4, 1, "scarfLight");

  const [lx, ly] = lantern;
  shape("ink", [[23, 19], [28, 22], [23, 27], [lx + 4, ly + 1], [lx + 4, ly - 3], [lx + 9, ly - 3], [21, 22]]);
  shape("seam", [[23, 20], [25, 22], [22, 25], [lx + 8, ly], [lx + 7, ly - 2], [21, 23]]);
  rect(lx + 4, ly - 2, 4, 2, "face");

  // The free hand opens across the top of the lamp as the torso ducks.
  if (pose === "shelter" || pose === "hit") {
    const palmX = lx + reach;
    const palmY = pose === "shelter" ? ly - 5 : ly - 10;
    shape("ink", [[30, 19], [29, 24], [24, 25], [palmX + 4, palmY + 4], [palmX + 1, palmY + 4], [palmX - 2, palmY + 2], [palmX - 2, palmY], [palmX + 3, palmY], [24, 20], [26, 17]]);
    shape("coat", [[27, 18], [29, 20], [27, 23], [24, 24], [palmX + 4, palmY + 3], [palmX + 4, palmY + 1], [24, 21]]);
    shape("face", [[palmX - 1, palmY], [palmX + 3, palmY + 1], [palmX + 4, palmY + 3], [palmX + 1, palmY + 3], [palmX - 1, palmY + 2]]);
    rect(palmX, palmY, 3, 1, "glint");
  } else {
    shape("ink", [[29, 18], [33, 21], [33, 28], [29, 33], [26, 32], [26, 30], [29, 27], [27, 22]]);
    shape("coat", [[29, 19], [32, 21], [32, 27], [28, 31], [27, 30], [30, 27], [28, 22]]);
    rect(27, 31, 2, 1, "face");
  }

  return Raster({
    id: "traveler-sprite", entity: "traveler",
    sourceRef: `${source}:148`, semantic: { origin: { file: source, line: 148, blockId: "drawTraveler" } },
    x: travelerOrigin.x * cell, y: travelerOrigin.y * cell,
    width: 62, height: 53, cell, data, palette,
  });
}

function drawLight(pose: Pose, flicker: number) {
  const { data, rect, shape } = pixelBoard(28, 28);
  shape("halo1", [[8, 2], [19, 2], [26, 8], [26, 20], [19, 26], [8, 26], [1, 19], [1, 9]]);
  shape("halo2", [[10, 5], [17, 5], [22, 9], [22, 19], [18, 23], [9, 23], [5, 19], [5, 9]]);
  rect(12, 6, 4, 1, "ink");
  rect(11, 7, 1, 3, "ink");
  rect(16, 7, 1, 3, "ink");
  shape("ink", [[10, 9], [17, 9], [20, 12], [19, 19], [17, 21], [10, 21], [8, 19], [8, 12]]);
  shape("lampRim", [[10, 10], [17, 10], [19, 12], [18, 19], [17, 20], [10, 20], [9, 19], [9, 12]]);
  rect(10, 12, 8, 7, "glass");
  const leaning = pose === "hit";
  shape("amber", [[11, 18], [11, 16], [leaning ? 16 + flicker : 13 + flicker, leaning ? 15 : 12], [16, 16], [17, 18]]);
  rect(12, 17, 4, 1, "flame");
  rect(13, 16, 2, 1, leaning ? "amber" : "core");
  rect(10, 12, 1, 6, "flame");
  rect(10, 19, 7, 1, "amber");
  rect(17, 12, 1, 7, "ink");

  const [x, y] = poses[pose].lantern;
  return Raster({
    id: "lantern-sprite", entity: "lantern",
    sourceRef: `${source}:210`, semantic: { origin: { file: source, line: 210, blockId: "drawLight" } },
    x: (travelerOrigin.x + x - 8) * cell, y: (travelerOrigin.y + y - 8) * cell,
    width: 28, height: 28, cell, data, palette,
  });
}

const posesForFilm = ["walk", "hit", "shelter", "rest"] as const;
const travelers = Object.fromEntries(posesForFilm.map(pose => [pose, [0, 2, 4, 2].map(step => drawTraveler(pose, step))]));
const lamps = Object.fromEntries(posesForFilm.map(pose => [pose, [0, 1].map(flicker => drawLight(pose, flicker))]));

const grassClumps = [[4, 94], [12, 92], [36, 91], [48, 91], [63, 87], [88, 85], [138, 78], [147, 78], [159, 76], [174, 74], [188, 71]] as const;

function drawWind(frame: number, pressure: number) {
  const { data, rect, shape } = pixelBoard(width, height);
  const exposure = onN(frame, 2) / 2;
  for (const [i, [x, y]] of grassClumps.entries()) {
    const bend = 2 + Math.round(pressure * 3) + ((exposure + i) % 3 === 0 ? 1 : 0);
    shape("turfLight", [[x, y], [x + 1, y - 4], [x + bend, y - 6], [x + 2, y - 3], [x + 2, y]]);
    shape("grass", [[x + 1, y - 1], [x + 3, y - 4], [x + bend + 3, y - 5], [x + 4, y - 3], [x + 3, y]]);
    rect(x - 1, y, 7, 1, "turfLight");
  }

  const count = 3 + Math.floor(pressure * 10);
  for (let i = 0; i < count; i++) {
    const x = (43 * i + exposure * (3 + i % 3)) % (width + 24) - 12;
    const y = 24 + (13 * i % 47) - Math.floor(exposure / 12);
    const length = 2 + i % 4 + Math.round(pressure * 6);
    rect(x, y, length, 1, "wind");
    rect(x - 4, y + 1, 2, 1, "wind");
  }
  return Raster({ id: "wind-over-ridge", width, height, cell, data, palette });
}

export default video({
  size: { width: width * cell, height: height * cell },
  fps: 24,
  duration: "4s",
  poster: "2.25s",
  render(ctx) {
    const director = ctx.director({
      cues: {
        approach: [0, 1.48],
        build: [0.7, 1.85],
        impact: [1.45, 1.8],
        shelter: [1.8, 2.1],
        quiet: [2.48, 3.57],
        recover: [2.85, 3.3],
      },
    });
    const frame = ctx.timeline.frame;
    const stride = onN(frame, 6) / 6 % 4;
    const flicker = onN(frame, 3) / 3 % 2;
    const pressure = 0.16 + 0.84 * director.span("build", "inOutCubic") * (1 - director.span("quiet", "outCubic"));
    let pose: Pose = "walk";
    if (director.span("impact") > 0.2) pose = "hit";
    if (director.span("shelter") > 0.45) pose = "shelter";
    if (director.span("recover") > 0.45) pose = "rest";

    const approach = Math.ceil(7 * (1 - director.span("approach")));
    return Frame({ id: "lantern-in-the-wind-pixel-art", width: ctx.width, height: ctx.height },
      landscape,
      drawWind(frame, pressure),
      Frame({ id: "travelers-position", x: approach * cell, y: -Math.floor(approach / 3) * cell, width: ctx.width, height: ctx.height },
        lamps[pose]![flicker]!,
        travelers[pose]![stride]!,
      ),
    );
  },
});
