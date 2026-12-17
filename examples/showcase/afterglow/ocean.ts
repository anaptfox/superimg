import {
  pixelPen,
  palette,
  type createPixelTools,
} from "@foxworth/superimg/pixel";
export const W = 320,
  H = 180;
// deep to shallow water, sky, light, clouds, whale, spray and lantern
export const names = ["Noon", "Ember", "Eclipse", "Aurora"];
const codes = [
  "071830 0c2b4a 104768 14618a 177ea1 1ea6bc 52ced4 94eee0 1664a3 2486c2 44acda 75cde6 a0e2e9 cdf3e1 fff7ce fffff0 649fc4 88cadd c0e5e6 effae7 07152a 102745 193c62 295581 487ca1 70a5bd 99c4cd cde3d9 f5fff4 83edeb ffc655 ffffac",
  "0f0c29 211339 3a1b4b 542454 903462 c74b65 ff8367 ffba72 432467 783477 af4177 e75a6a ff8757 ffbc62 ffdf7a ffffce 883767 c94862 ff8050 ffd083 110e29 211733 332345 523154 7b4563 b5626b f99170 ffd29a fff5c6 fda77c ff7335 ffffac",
  "050921 0a1133 111d48 162f5d 194879 2469a1 55a7cf 8ae0f3 05071f 0e1035 1c1c50 333273 654599 b975be f9b6f6 fff4ff 221a51 3a2973 724eaa bf85dd 06091d 0d1030 191d47 272d65 414788 606caa 929ed8 d3dafa f6ffff 6aeeff ff9e40 ffffac",
  "021427 052436 093849 085463 0d757b 16a598 56e6be b7ffd7 0b0e30 102346 103952 14645c 2ea883 7ae6aa c6ffbe f9ffdb 124051 156761 30bf8e 99f4ae 030d21 091933 152849 203e5f 28677a 4b9a99 66d8ac b3ffcb f1ffe8 65ffef ff9046 ffffac",
];

// Each hidden cell keeps its original hue at noon. At night the same slots
// become the calf's silhouette, outline and tiny bioluminescent markings.
const themes = codes.map((code, i) => {
  const base = code.split(" ").map((c) => "#" + c);
  const hidden = (hex: string) => (i < 2 ? base : base.map(() => hex));
  return [
    ...base,
    ...hidden(i === 2 ? "#271957" : "#063550"),
    ...hidden(i === 2 ? "#99baff" : "#3debc2"),
    ...hidden("#ffffc5"),
  ];
});
export const inks = { glint: 31, foam: 29 };
export const colors = palette(
  {
    Noon: themes[0]!,
    Ember: themes[1]!,
    Eclipse: themes[2]!,
    Aurora: themes[3]!,
  },
  inks,
);
export function lighting(t: number) {
  return colors.track(t, [
    { at: 12.2, value: "Noon" },
    { at: 13.8, value: "Ember", ease: "smooth" },
    { at: 14.5, value: "Ember" },
    { at: 15.9, value: "Eclipse", ease: "smooth" },
    { at: 17.6, value: "Eclipse" },
    { at: 19.1, value: "Aurora", ease: "smooth" },
  ]);
}
const { sin, cos, round, floor, abs, pow, sqrt, PI } = Math;
function hash(i: number) {
  let x = Math.imul(i ^ 17831, 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
export const sat = (u: number) => Math.min(1, Math.max(0, u));
export function ease(t: number, a: number, b: number) {
  const q = sat((t - a) / (b - a));
  return q * q * (3 - 2 * q);
}
function sprite() {
  const a = new Uint8Array(240 * 150),
    { poly, line, oval, dot, rect } = pixelPen(a, 240, 150, 104, 68);
  // Far flipper and flukes
  poly(20, -22, 8, 1, 39, 32, 58, 42, 59, 32, 48, 16, 21, 3, 9);
  poly(23, 1, 30, 27, 48, 40, 58, 27, 53);
  poly(
    21,
    76,
    9,
    95,
    6,
    108,
    -4,
    128,
    -9,
    119,
    7,
    110,
    14,
    101,
    17,
    112,
    28,
    119,
    47,
    104,
    39,
    92,
    27,
    85,
    15,
  );
  poly(24, 82, 9, 109, -5, 128, -9, 112, -2, 100, 10);
  poly(26, 103, 0, 111, -5, 128, -9, 113, -5);
  poly(23, 89, 15, 108, 26, 117, 44, 103, 31);
  // Nose, arched back, dorsal fin and tail stock
  poly(
    20,
    -90,
    -4,
    -87,
    -12,
    -77,
    -19,
    -56,
    -25,
    -25,
    -30,
    0,
    -30,
    28,
    -25,
    42,
    -22,
    55,
    -28,
    52,
    -17,
    66,
    -9,
    83,
    4,
    97,
    9,
    94,
    18,
    69,
    14,
    44,
    13,
    13,
    23,
    -12,
    29,
    -39,
    27,
    -64,
    21,
    -82,
    10,
    -89,
    3,
  );
  poly(
    22,
    -89,
    -5,
    -82,
    -15,
    -64,
    -21,
    -29,
    -29,
    0,
    -29,
    27,
    -24,
    44,
    -20,
    54,
    -26,
    51,
    -16,
    73,
    0,
    90,
    7,
    94,
    14,
    73,
    9,
    48,
    8,
    10,
    16,
    -31,
    19,
    -61,
    11,
  );
  poly(
    23,
    -87,
    -7,
    -74,
    -19,
    -50,
    -24,
    -20,
    -29,
    5,
    -28,
    34,
    -22,
    47,
    -17,
    63,
    -8,
    81,
    5,
    60,
    0,
    32,
    -8,
    12,
    -6,
    -28,
    -9,
    -39,
    -5,
    -69,
    -7,
  );
  poly(
    24,
    -83,
    -12,
    -68,
    -21,
    -26,
    -29,
    0,
    -29,
    28,
    -24,
    44,
    -19,
    57,
    -12,
    28,
    -19,
    1,
    -21,
    -9,
    -18,
    -27,
    -21,
    -54,
    -15,
    -71,
    -16,
  );
  poly(
    26,
    -78,
    -17,
    -60,
    -24,
    -25,
    -30,
    0,
    -30,
    28,
    -25,
    42,
    -22,
    54,
    -28,
    44,
    -19,
    11,
    -26,
    -14,
    -27,
    -37,
    -25,
    -59,
    -21,
  );
  line(-59, -24, -25, -30, 28);
  line(-25, -30, 0, -30, 28);
  line(0, -30, 26, -25, 27);
  for (let i = 0; i < 145; i++) {
    const x = floor(hash(i + 40) * 112) - 74,
      y = floor(hash(i + 477) * 14) - 17;
    if (a[(y + 68) * 240 + x + 104]! >= 22 && hash(i + 802) < 0.65)
      rect(x, y, 1 + floor(3 * hash(i)), 1, i % 6 ? 24 : 26);
  }
  // Pleated throat, a curved smile, barnacles
  poly(
    25,
    -88,
    0,
    -72,
    3,
    -50,
    3,
    -23,
    10,
    14,
    15,
    43,
    12,
    11,
    24,
    -13,
    28,
    -40,
    26,
    -62,
    21,
    -79,
    12,
  );
  poly(
    27,
    -86,
    2,
    -64,
    7,
    -36,
    12,
    -6,
    19,
    14,
    19,
    -2,
    25,
    -23,
    27,
    -53,
    22,
    -74,
    14,
  );
  for (let i = 0; i < 7; i++) {
    const x = -85 + i * 5;
    line(x, 3 + i * 0.68, x + 8, 10 + i, 24);
    line(x + 8, 10 + i, x + 24, 17 + i * 0.76, 24);
    line(x + 24, 17 + i * 0.76, x + 40, 21 + i * 0.65, 25);
  }
  line(-89, -2, -79, 1, 20);
  line(-79, 1, -62, 2, 20);
  line(-62, 2, -46, 0, 20);
  for (let i = 0; i < 19; i++)
    dot(
      -86 + floor(hash(i + 68) * 21),
      -10 + floor(hash(775 + i) * 9),
      i % 3 ? 25 : 27,
    );
  // Near flipper
  poly(
    20,
    -22,
    5,
    -5,
    3,
    9,
    9,
    29,
    27,
    48,
    38,
    65,
    46,
    54,
    48,
    29,
    44,
    6,
    35,
    -14,
    22,
  );
  poly(23, -21, 4, -4, 3, 13, 15, 28, 30, 57, 45, 32, 41, 9, 31, -8, 19);
  poly(25, -16, 4, -2, 4, 22, 25, 12, 20, -1, 11);
  poly(27, -12, 22, 12, 34, 35, 43, 64, 46, 54, 48, 31, 45, 4, 36);
  for (let i = 0; i < 12; i++) dot(i * 4 - 1, 26 + i * 1.6, i % 3 ? 26 : 28);
  oval(-42, 0, 10, 6, 21);
  oval(-42, 0, 7, 4, 20);
  oval(-42, 0, 4, 3, 30);
  oval(-42, 0, 3, 3, 20);
  line(-49, -5, -43, -7, 25);
  line(-43, -7, -36, -5, 24);
  line(-45, 5, -39, 5, 24);

  return { width: 240, height: 150, data: a };
}
const whale = sprite();
type Tools = ReturnType<typeof createPixelTools>;
const glint = colors.color("glint");
const small = new Uint8Array(W * H);
pixelPen(small, W, H).sprite(whale, {
  x: 247,
  y: 46,
  originX: 104,
  originY: 68,
  scale: 0.51,
  rotation: -0.19,
  transparent: 0,
});
function secret(data: Uint8Array) {
  for (let i = 0; i < small.length; i++) {
    if (!small[i]) continue;
    const edge =
      !small[i - 1] || !small[i + 1] || !small[i - W] || !small[i + W];
    const sparkle = hash(i + 10) > 0.968 || i === 49 * W + 225;
    data[i] = data[i]! + (sparkle ? 96 : edge || small[i]! >= 26 ? 64 : 32);
  }
}
export function paint(
  { draw, camera }: Pick<Tools, "draw" | "camera">,
  data: Uint8Array,
  t: number,
  world: number,
) {
  const { dot, rect, oval, line, poly } = draw;
  const u = Math.max(4.75, world - 8 * ease(t, 22.5, 30.5));
  if (t >= 22.5 && t < 30.5) {
    deep(draw, data, t - 22.5);
    return;
  }
  // Dither the sky in six bands
  for (let y = 0; y < 125; y++) {
    const v = 8 + (5 * y) / 122;
    for (let x = 0; x < W; x++)
      data[y * W + x] =
        floor(v) + Number(((x % 2) + 2 * (y % 2) + 0.4) / 4 < v % 1);
  }
  for (let i = 0; i < 140; i++) {
    let x = hash(i + 593) * 320,
      y = hash(i + 800) * 86;
    dot(x, y, i % 5 ? 11 : 14);
    if (i % 18 === 0 && sin(u * 2 + i) > 0.53) {
      line(x - 1, y, x + 1, y, 14);
      line(x, y - 1, x, y + 1, 14);
    }
  }
  oval(234, 66, 45, 45, 13);
  oval(234, 66, 42, 42, 14);
  oval(234, 66, 39, 39, 15);
  for (let k = 0; k < 14; k++) {
    const x = hash(k + 64) * 425 - 60 - u * (0.14 + k * 0.06),
      y = 45 + hash(k + 950) * 67;
    for (let i = 0; i < 6; i++) {
      const a = hash(40 * k + i) * 22 + 5;
      oval(x + i * 11, y - a * 0.22, round(a * 1.3), round(a * 0.55), 19);
      oval(
        x + i * 11 - 3,
        y - a * 0.22 + 3,
        round(a * 1.36),
        round(a * 0.54),
        k % 2 === 0 ? 17 : 18,
      );
    }
    rect(x - 31, y + 4, 117, 2, 18);
    rect(x + 36, y + 9, 63, 1, 19);
  }
  for (let j = 0; j < 3; j++)
    for (let x = 0; x < W; x++) {
      let y = round(
        116 +
          j * 3 -
          (6 + 5 * sin(x * 0.097 + j * 2) + 2 * sin(x * 0.31) + hash(x) * 2) *
            (1 + (1.6 * abs(x - 160)) / 160),
      );
      rect(x, y, 1, 125 - y, [16, 4, 2][j]!);
    }
  for (let y = 121; y < 180; y++) {
    const k = y - 121;
    rect(0, y, 320, 1, Math.max(0, 4 - floor(k / 10)));
    for (let i = 0; i < 31; i++) {
      const id = y * 85 + i,
        x =
          ((hash(id) * 340 + u * (4 + k * 0.065) + 11 * sin(id + u * 1.2)) %
            340) -
          15;
      const a = hash(id + 71),
        r =
          abs(x - 226) <
          (8 + hash(id + 812) * 43 + k * 0.39) * (0.8 + 0.2 * cos(y * 3.6 + u));
      rect(
        x,
        y,
        round(1 + a * (4 + k * 0.18)),
        1,
        r
          ? a < 0.46
            ? 14
            : a < 0.75
              ? 13
              : 19
          : Math.max(0, round(5 - k / 11 + 2 * sin(y * 0.85 + u * 2 + i))),
      );
    }
  }

  secret(data);
  draw.region("calf", 200, 23, 110, 52);
  const fall = Math.max(0, u - 11),
    up = ease(u, 4, 11);
  const theta = -0.28 + 0.46 * up - 1.48 * ease(fall, 0, 3.5),
    cx = 186 - 37 * up - 23 * fall,
    cy = 102 - 30 * up + 12.5 * fall * fall;
  const C = cos(theta),
    S = sin(theta);
  const ex = round(cx - 43 * C + S),
    ey = round(cy - 43 * S - C);

  draw.sprite(whale, {
    x: cx,
    y: cy,
    originX: 104,
    originY: 68,
    rotation: theta,
    transparent: 0,
    clip: { x: 0, y: 0, width: 320, height: 142 },
    warpY: (x) => 14 * sin(u * 1.4) * sat((x - 37) / 67) ** 2,
  });
  if (ey < 142) draw.pixel(ex, ey, glint, { id: "whale.eye" });
  // Spray arcs, breaking crests and rings
  for (let j = 0; j < 2; j++) {
    const start = j ? 12.43 : 7.36,
      age = u - start,
      base = j ? 57 : 229;
    if (age <= 0) continue;
    for (let i = 0; i < 690; i++) {
      const p = age - hash(i + 79) * 2.6;
      if (p < 0) continue;
      const x = base + (hash(i + 403) - 0.5) * (33 + p * 82),
        y = 144 - (25 + hash(i + 152) * 102) * p + 55 * p * p;
      if (y > 145 || p > 3) continue;
      if (i % 8 === 0) line(x, y, x + 1, y + 2, 29);
      else dot(x, y, i % 3 ? 28 : 7);
    }
    for (let i = 0; i < 96; i++) {
      const d = age - hash(i) * 3.6;
      if (d < 0 || d > 4) continue;
      const x = base + Math.sign(sin(i)) * (d * 26 + hash(i + 776) * 28);
      rect(
        x,
        141 + hash(i + 45) * 8 + d,
        round(2 + hash(i + 5) * 10),
        1,
        d < 1 ? 28 : d < 2 ? 7 : 4,
      );
    }
  }
  // A tiny fishing cutter
  const bx = 254 - round(1.7 * u),
    by = 154 + round(1.35 * sin(u * 2.4));
  poly(20, bx - 15, by - 3, bx + 13, by - 3, bx + 8, by + 3, bx - 10, by + 3);
  rect(bx - 7, by - 8, 12, 6, 21);
  rect(bx - 5, by - 7, 4, 3, 30);
  rect(bx + 1, by - 7, 3, 3, 31);
  line(bx - 1, by - 23, bx - 1, by - 8, 20);
  line(bx - 1, by - 20, bx + 11, by - 4, 21);
  line(bx - 1, by - 22, bx - 11, by - 4, 21);
  rect(bx - 1, by - 22, 7, 2, 30);
  draw.pixel(bx - 1, by - 23, glint, { id: "boat.lantern" });
  rect(bx - 14, by - 3, 26, 1, 30);
  for (let i = 0; i < 9; i++)
    rect(
      bx + sin(i + u * 4) * 3,
      by + 5 + i * 2,
      hash(i + 8) * 7,
      1,
      i % 2 ? 30 : 31,
    );

  const zoom = 28 ** (1 - ease(t, 1.85, 9.4)) * 36 ** ease(t, 34, 38.7);
  if (zoom > 1) {
    const [x, y] = t < 11 ? ([ex, ey] as const) : ([bx - 1, by - 23] as const);
    const fade = ease(t, 1.55, 2.6) * (1 - ease(t, 37.6, 39.15));
    camera.focus(t < 11 ? "whale.eye" : "boat.lantern", {
      zoom,
      follow: 1 - 1 / zoom ** 2,
      sample: (value, xx, yy) =>
        (xx !== x || yy !== y) && hash(xx + yy * W) >= fade ? 20 : value,
    });
  }
}

// Beneath the waterline, caustics and drifting plankton move independently of the pair.
function deep(draw: Tools["draw"], data: Uint8Array, t: number) {
  const { dot, line, rect, oval, sprite } = draw;
  const current = t * 9;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const w = x + y * 0.51 + current,
        strand =
          sin(w * 0.064 + t) +
          0.68 * cos(w * 0.113 - 0.6 * t) +
          0.3 * sin(w * 0.34);
      const glow =
        (1 - y / 176) ** 2 * (5.1 + 1.42 * strand) + 0.6 * hash(x + W * y);
      data[y * W + x] = Math.max(0, Math.min(7, floor(glow)));
    }
  for (let i = 0; i < 380; i++) {
    const x = ((hash(i + 45) * 365 + current * 0.6) % 350) - 10,
      y = (hash(i + 33) * 191 + 191 - t * (2 + (i % 4))) % 191;
    dot(x, y, i % 14 === 0 ? 29 : i % 3 === 0 ? 6 : 4);
  }
  for (let i = 0; i < 180; i++) {
    const x = ((hash(i) * 350 + current * 1.4) % 350) - 16;
    rect(
      x,
      hash(i + 513) * 10 + sin(t * 2 + x * 0.09) * 2,
      2 + hash(i + 18) * 11,
      1,
      i % 4 ? 7 : 14,
    );
  }
  for (let i = 0; i < 52; i++) {
    const x = ((hash(i + 153) * 92 + 426 - 32 * t) % 415) - 49,
      y = 88 + sin(x * 0.034 + t) * 17 + hash(i + 31) * 28;
    line(x, y, x + 4, y, 2);
    dot(x + 5, y + Math.sign(cos(t * 9 + i)), 2);
  }
  const pod = (x: number, y: number, k: number, angle: number, id: string) => {
    sprite(whale, {
      x,
      y,
      originX: 104,
      originY: 68,
      rotation: angle,
      scale: k,
      transparent: 0,
      warpY: (v) => 18 * sin(t * 2.18 + k * 4) * sat((v - 40) / 55) ** 2,
    });
    draw.pixel(x - 43 * k * cos(angle), y - 43 * k * sin(angle) - k, glint, {
      id,
    });
    for (let i = 0; i < 37; i++) {
      const p = (t * 0.45 + hash(i + 4)) % 1,
        xx = x + k * (-30 + 42 * p + 16 * sin(i + p * 4)),
        yy = y - k * (24 + p * 100);
      if (i % 5 === 0) oval(xx, yy, 1, 1, 7);
      else dot(xx, yy, 29);
    }
  };
  pod(
    210 - 20 * t,
    98 + 11 * sin(t * 1.22),
    0.93,
    0.17 * sin(t * 1.24 - 0.7),
    "whale.eye",
  );
  pod(
    382 - 28 * t - 64 * ease(t, 0, 3.8),
    47 + 9 * cos(t * 1.62),
    0.49,
    0.23 * sin(t * 1.68),
    "calf.eye",
  );
  for (let i = 0; i < 44; i++) {
    const x = ((hash(i + 92) * 400 + 38 * t) % 380) - 25;
    const len = 9 + hash(i + 7) * 34;
    for (let j = 0; j < len; j++) {
      const dx = x + 4 * sin(j * 0.16 + t * 2 + i) + j * 0.21;
      rect(dx, 179 - j, 2, 1, 0);
      if (j % 7 === 0) line(dx, 179 - j, dx + (j % 2 ? 4 : -4), 175 - j, 1);
    }
  }
}
