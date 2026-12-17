import { Frame, Raster } from "@foxworth/superimg";
import type { GameEvent, Study } from "../game";

const columns = 192;
const rows = 108;
const cell = 4;
const floorY = 77;
const leftEdge = 88;
const rightEdge = 116;
const gateX = 157;
const startX = 17;
const speed = 28;
const flight = 1.55;
const launchEdge = (leftEdge - startX) / speed;
const signalTime = (gateX - startX) / speed;

const ink = {
  clear: "rgba(0,0,0,0)",
  night: "#131635",
  deep: "#1c2345",
  dusk: "#28325a",
  violet: "#3e4670",
  cloud: "#565681",
  glow: "#817398",
  moon: "#e7beaf",
  rock: "#211f3c",
  face: "#333051",
  slate: "#504567",
  rim: "#8c6f87",
  pale: "#c198a2",
  black: "#141427",
  copper: "#c76c73",
  coral: "#fa9785",
  cloth: "#9d4269",
  coat: "#923e73",
  skin: "#f4b194",
  jade: "#58bbae",
  cream: "#fff0c4",
  gold: "#ffc77b",
  ember: "#e89163",
  halo: "#ffc98020",
  aura: "#ffc98038",
  blueHalo: "#89ecd122",
  blueAura: "#89ecd146",
} as const;

type Color = keyof typeof ink;
type Point = readonly [x: number, y: number];

const colors = Object.keys(ink) as Color[];
const palette = Object.values(ink);
const pigment = Object.fromEntries(colors.map((name, index) => [name, index])) as Record<Color, number>;

function board(width: number, height: number) {
  const data = new Uint8Array(width * height);
  function rect(x: number, y: number, w: number, h: number, color: Color) {
    const left = Math.max(0, x);
    const right = Math.min(width, x + w);
    if (left >= right) return;
    for (let row = Math.max(0, y); row < Math.min(height, y + h); row++) {
      data.fill(pigment[color], row * width + left, row * width + right);
    }
  }
  function shape(color: Color, points: readonly Point[]) {
    for (let row = 0; row < height; row++) {
      const center = row + 0.5;
      const crossings: number[] = [];
      for (const [index, [x, y]] of points.entries()) {
        const [nextX, nextY] = points[(index + 1) % points.length]!;
        if ((y <= center && nextY > center) || (nextY <= center && y > center)) {
          crossings.push(Math.ceil(x + (center - y) * (nextX - x) / (nextY - y) - 0.5));
        }
      }
      crossings.sort((a, b) => a - b);
      for (let index = 0; index < crossings.length; index += 2) {
        const start = crossings[index]!;
        rect(start, row, crossings[index + 1]! - start, 1, color);
      }
    }
  }
  function sprite(id: string, x = 0, y = 0, entity?: string) {
    const file = "examples/showcase/lantern-games/pixel/study.ts";
    return Raster({ id, x: x * cell, y: y * cell, width, height, cell, data, palette,
      ...(entity === undefined ? {} : { entity }),
      sourceRef: file, semantic: { origin: { file, blockId: id } },
    });
  }
  return { rect, shape, sprite };
}

function landscape() {
  const { rect, shape, sprite } = board(columns, rows);
  rect(0, 0, columns, rows, "night");
  rect(0, 18, columns, 90, "deep");
  rect(0, 37, columns, 71, "dusk");
  rect(0, 51, columns, 57, "violet");
  rect(0, 63, columns, 45, "cloud");
  for (let i = 0; i < 71; i++) {
    const x = (i * 149 + 11) % columns;
    const y = (i * 19 + 7) % 46;
    rect(x, y, i % 11 === 0 ? 2 : 1, 1, i % 7 === 0 ? "moon" : "glow");
  }
  shape("moon", [[46, 14], [58, 14], [64, 18], [67, 24], [67, 31], [63, 37], [58, 41], [47, 41], [41, 37], [37, 31], [37, 24], [40, 18]]);
  rect(39, 25, 10, 1, "pale");
  rect(48, 27, 18, 2, "pale");
  rect(39, 33, 21, 1, "pale");
  rect(43, 37, 15, 1, "pale");
  shape("dusk", [[0, 58], [11, 52], [19, 53], [30, 44], [42, 51], [48, 54], [60, 56], [66, 53], [74, 49], [88, 60], [97, 62], [120, 50], [136, 58], [149, 48], [162, 45], [172, 53], [192, 50], [192, 108], [0, 108]]);
  shape("violet", [[22, 51], [30, 44], [40, 50], [44, 54], [34, 51], [31, 49], [29, 51]]);
  shape("violet", [[138, 55], [151, 48], [162, 45], [172, 53], [174, 56], [163, 51], [159, 51], [151, 54]]);
  shape("deep", [[0, 68], [19, 61], [27, 62], [39, 59], [50, 63], [57, 69], [75, 74], [88, 79], [109, 79], [121, 73], [132, 69], [145, 63], [160, 63], [172, 59], [182, 61], [192, 63], [192, 108], [0, 108]]);
  // Remote viaduct piers disappear into the sea mist.
  for (let i = 0; i < 6; i++) {
    const x = 68 + i * 11;
    const y = 79 + Math.abs(2 - i);
    rect(x, y, 9, 3, "violet");
    rect(x, y + 3, 2, 13, "violet");
    rect(x + 7, y + 3, 2, 16, "violet");
    rect(x, y + 3, 9, 1, "violet");
  }
  return sprite("observatory-landscape");
}

function masonry() {
  const { rect, shape, sprite } = board(columns, rows);
  shape("rock", [[0, floorY], [leftEdge, floorY], [leftEdge, 83], [84, 83], [84, 89], [78, 89], [78, 94], [73, 94], [73, 108], [0, 108]]);
  shape("rock", [[rightEdge, floorY], [192, floorY], [192, 108], [132, 108], [132, 102], [127, 102], [127, 94], [121, 94], [121, 87], [rightEdge, 87]]);
  for (const [from, to] of [[0, leftEdge], [rightEdge, columns]] as const) {
    rect(from, floorY, to - from, 2, "pale");
    rect(from, floorY + 2, to - from, 1, "slate");
    for (let x = from + 4; x < to - 2; x += 8) {
      rect(x, floorY, 1, 2, "slate");
    }
  }
  for (let row = 0; row < 5; row++) {
    const y = 81 + row * 6;
    const leftEnd = [88, 84, 78, 73, 73][row]!;
    const rightStart = [116, 121, 127, 132, 132][row]!;
    for (const [from, to] of [[0, leftEnd], [rightStart, columns]] as const) {
      for (let x = from - row % 2 * 4; x < to; x += 12) {
        const start = Math.max(x, from);
        const width = Math.min(to, x + 11) - start;
        rect(start, y, width, 4, "face");
        rect(start, y, Math.min(4, width), 1, "slate");
        if (width > 6) rect(start + 4, y + 3, 3, 1, "rock");
      }
    }
  }
  for (const x of [77, 81, 85, 117, 121]) {
    rect(x, floorY, 3, 2, "gold");
  }

  // Observatory plinth and two forked stone uprights.
  rect(148, 73, 31, 4, "black");
  rect(150, 73, 27, 1, "rim");
  rect(151, 71, 25, 2, "slate");
  rect(153, 57, 3, 14, "face");
  rect(153, 57, 1, 13, "rim");
  rect(156, 53, 2, 14, "slate");
  rect(158, 51, 2, 7, "rim");
  rect(171, 57, 3, 14, "face");
  rect(171, 57, 1, 13, "rim");
  rect(169, 53, 2, 14, "slate");
  rect(167, 51, 2, 7, "rim");
  rect(159, 58, 9, 3, "black");
  rect(160, 61, 7, 10, "slate");
  rect(159, 69, 9, 2, "rim");
  rect(162, 65, 3, 4, "deep");
  return sprite("broken-viaduct", 0, 0, "bridge");
}

const sky = landscape();
const bridge = masonry();

function stateAt(time: number, events: readonly GameEvent[]) {
  let fallAt = launchEdge;
  let readyAt = 0;
  let cleared = false;
  for (const event of events) {
    if (event.at > time || event.at > launchEdge) break;
    if (event.action !== "Jump" || event.at < readyAt) continue;

    const landingTime = event.at + flight;
    const landingX = startX + speed * landingTime;
    if (time < landingTime) {
      const progress = (time - event.at) / flight;
      return { x: startX + speed * time, y: floorY - 104 * progress * (1 - progress), pose: "air" } as const;
    }
    readyAt = landingTime;
    if (landingX >= leftEdge) {
      cleared = landingX >= rightEdge;
      fallAt = landingTime;
      break;
    }
  }
  if (!cleared && time > fallAt) {
    const drop = time - fallAt;
    return { x: startX + speed * fallAt + Math.min(drop, 0.85) * 8, y: floorY + 54 * drop ** 2, pose: "fall" } as const;
  }
  if (cleared && time >= signalTime) return { x: gateX, y: 71, pose: "lit" } as const;
  const x = startX + speed * time;
  return { x, y: x > 150 && x < 178 ? 71 : floorY, pose: "run" } as const;
}

function runner(t: number, x: number, y: number, pose: ReturnType<typeof stateAt>["pose"]) {
  const { rect, shape, sprite } = board(34, 29);
  const airborne = pose === "air" || pose === "fall";
  const stride = pose === "run" ? Math.floor(t * 12) % 4 - 1 : airborne ? 2 : 0;
  const head = airborne ? -1 : Math.abs(stride) % 2;
  const lampX = pose === "lit" ? 23 : 24;
  const lampY = pose === "lit" ? 11 : 17 + head;

  const flame = pose !== "fall" || y < 87;
  if (flame) {
    shape("halo", [[lampX - 5, lampY - 8], [lampX + 5, lampY - 8], [lampX + 9, lampY - 3], [lampX + 9, lampY + 4], [lampX + 3, lampY + 8], [lampX - 5, lampY + 8], [lampX - 10, lampY + 2], [lampX - 10, lampY - 4]]);
    rect(lampX - 4, lampY - 4, 9, 8, "aura");
  }

  shape("cloth", [[13, 13 + head], [8, 13 + head], [5, 12], [2, 8 + Math.abs(stride)], [0, 10 + Math.abs(stride)], [3, 15], [9, 17], [14, 16 + head]]);
  rect(4, 13, 5, 1, "coral");
  shape("black", [[9, 19], [18, 20], [17, 24], [17 + stride, 27], [20 + stride, 27], [20 + stride, 29], [15 + stride, 29], [12, 24], [11 - stride, 28], [7 - stride, 29], [5 - stride, 27], [8 - stride, 26]]);
  rect(14 + stride, 27, 4, 1, "rim");
  shape("black", [[9, 13 + head], [17, 12 + head], [20, 15 + head], [19, 20], [21, 23], [16, 25], [10, 23], [7, 24], [8, 18]]);
  shape("coat", [[10, 14 + head], [16, 13 + head], [18, 16 + head], [17, 20], [19, 23], [16, 24], [11, 22], [9, 23], [10, 18]]);
  rect(11, 17 + head, 2, 3, "copper");
  shape("black", [[9, 8 + head], [11, 5 + head], [16, 5 + head], [19, 7 + head], [19, 10 + head], [21, 12 + head], [19, 14 + head], [13, 15 + head], [9, 13 + head]]);
  shape("copper", [[10, 8 + head], [12, 6 + head], [16, 6 + head], [18, 8 + head], [15, 10 + head], [14, 13 + head], [10, 12 + head]]);
  rect(12, 6 + head, 4, 1, "coral");
  rect(14, 12 + head, 5, 2, "skin");
  rect(16, 10 + head, 3, 2, "skin");
  rect(17, 10 + head, 1, 1, "black");
  rect(10, 14 + head, 7, 2, "coral");
  shape("copper", [[15, 16 + head], [17, 15 + head], [20, lampY - 2], [lampX, lampY - 2], [lampX, lampY], [19, lampY], [16, 20 + head]]);
  rect(lampX - 2, lampY - 1, 5, 6, "black");
  rect(lampX - 1, lampY, 3, 4, flame ? "ember" : "slate");
  if (flame) rect(lampX, lampY + 1, 1, 2, Math.floor(t * 12) % 3 ? "cream" : "gold");
  return sprite("lantern-courier", x - 14, y - 29, "courier");
}

function atmosphere(t: number, pose: ReturnType<typeof stateAt>["pose"]) {
  const { rect, shape, sprite } = board(columns, rows);
  const clock = Math.floor(t * 12);
  for (let i = 0; i < 17; i++) {
    const x = ((i * 53 + clock * (1 + i % 2)) % (columns + 24)) - 24;
    const y = 42 + i * 17 % 62;
    const width = 2 + i * 7 % 11;
    if (y < 70 || (x >= leftEdge && x + width < rightEdge)) {
      rect(x, y, width, 1, i % 4 === 0 ? "glow" : "cloud");
    }
  }
  if (pose === "lit") {
    const age = t - signalTime;
    const pulse = Math.floor(age * 10) % 5;
    const beamTop = Math.max(0, 53 - Math.floor(age * 110));
    shape("blueHalo", [[156, 57], [159, beamTop], [169, beamTop], [172, 57]]);
    rect(161, beamTop, 6, 58 - beamTop, "blueAura");
    const wave = Math.floor(age * 13);
    for (let i = 0; i < 7; i++) {
      const y = ((53 - wave * 2 + i * 8) % 56 + 56) % 56;
      if (y >= beamTop) rect(162 + i % 3, y, 2, 1, i % 2 === 0 ? "cream" : "jade");
    }
    shape("jade", [[164, 49 - pulse], [169, 54], [164, 60], [159, 54]]);
    shape("cream", [[164, 51 - pulse], [166, 54], [164, 57], [162, 54]]);
  } else {
    rect(163, 53, 3, 3, "slate");
    rect(164, 54, 1, 1, "rim");
  }
  return sprite("mist-and-signal", 0, 0, "signal");
}

export default {
  title: "The Last Signal",
  instruction: "Jump from the gold stones. Carry your flame to the observatory.",
  controls: ["Jump"],
  demo: [{ at: 2.3, action: "Jump" }],
  outcome(time, events) {
    const { pose, y } = stateAt(time, events);
    if (pose === "lit") return "Win · Observatory lit";
    if (pose === "fall" && y > 102) return "Miss · Flame lost in the ravine";
    return "Reach the observatory";
  },
  draw(time, events) {
    const { x, y, pose } = stateAt(time, events);
    return Frame({ id: "the-last-signal", width: columns * cell, height: rows * cell },
      sky,
      atmosphere(time, pose),
      bridge,
      y < 124 ? runner(time, Math.round(x), Math.round(y), pose) : null,
    );
  },
} satisfies Study;
