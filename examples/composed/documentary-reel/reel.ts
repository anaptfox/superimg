import { Fill, Frame, Text, Vector, vector, svgFragment, type MediaElement } from "@foxworth/superimg";
import type { AudioClip, Duration } from "@foxworth/superimg";

// Shared film stock for "The Persistence of Vision": one palette, one set of
// gate furniture, and one recurring figure. Every chapter is struck from this
// stock, so the reel reads as a single film rather than three slides.

export const INK = "#0C0A07";
export const INK_LIT = "#18120C";
export const BONE = "#EDE3D0";
export const AMBER = "#E2A64A";
export const RUST = "#B3563A";
export const DUST = "#7A6C5C";

export const FILM_TITLE = "THE PERSISTENCE OF VISION";

/** Deterministic hash → 0..1. Same frame, same grain, every render. */
function noise(n: number): number {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Projector gate weave: sub-pixel drift applied to the whole frame. Real prints
 * never sit perfectly still, and the tiny motion keeps static holds alive.
 */
function gateWeave(frame: number) {
  const x = (noise(frame) - 0.5) * 2.2;
  const y = (noise(frame + 97) - 0.5) * 1.6;
  return { x, y };
}

// ---------------------------------------------------------------------------
// The figure — an articulated runner, carried through every chapter.
// ---------------------------------------------------------------------------

const RAD = Math.PI / 180;

/** Walk a joint chain. Angles are degrees from straight-down, forward positive. */
function chain(
  x: number,
  y: number,
  segments: readonly { angle: number; len: number }[],
): string {
  const pts: string[] = [`${x.toFixed(1)},${y.toFixed(1)}`];
  let cx = x;
  let cy = y;
  for (const seg of segments) {
    cx += Math.sin(seg.angle * RAD) * seg.len;
    cy += Math.cos(seg.angle * RAD) * seg.len;
    pts.push(`${cx.toFixed(1)},${cy.toFixed(1)}`);
  }
  return pts.join(" ");
}

export type RunnerOpts = {
  /** Gait phase; 1.0 is a full stride cycle. */
  phase: number;
  /** Overall figure height in user units (nominal 140). */
  scale?: number;
  color?: string;
  width?: number;
  opacity?: number;
};

/**
 * A running figure in silhouette, posed parametrically from a single phase.
 * Mid-stance falls at phase 0.5 with a straight support leg; the swing leg
 * tucks hardest at phase 0 — the same read as a Muybridge gait plate.
 */
export function runner(opts: RunnerOpts): string {
  const { phase, scale = 1, color = BONE, width = 5, opacity = 1 } = opts;
  const p = ((phase % 1) + 1) % 1;
  const phi = p * Math.PI * 2;

  const s = scale;
  const hipX = 50 * s;
  // Two hip dips per cycle, one for each foot's stance.
  const hipY = (72 + 4 * Math.cos(2 * phi)) * s;

  const lean = 14;
  const spine = 46 * s;
  const shX = hipX + Math.sin(lean * RAD) * spine;
  const shY = hipY - Math.cos(lean * RAD) * spine;

  const leg = (f: number) => {
    const thigh = 42 * Math.sin(f) - 4;
    // Knee tucks hardest just after toe-off and straightens through stance.
    const knee = thigh - (8 + 78 * (0.5 + 0.5 * Math.cos(f)));
    return chain(hipX, hipY, [
      { angle: thigh, len: 34 * s },
      { angle: knee, len: 32 * s },
      { angle: knee + 78, len: 11 * s },
    ]);
  };

  const arm = (f: number) => {
    const upper = 26 * Math.sin(f) - 8;
    return chain(shX, shY, [
      { angle: upper, len: 25 * s },
      { angle: upper + 88, len: 23 * s },
    ]);
  };

  const headR = 9.5 * s;
  const headX = shX + Math.sin(lean * RAD) * (14 * s);
  const headY = shY - Math.cos(lean * RAD) * (14 * s);

  const stroke = `fill="none" stroke="${color}" stroke-width="${(width * s).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"`;

  // Trailing limbs first so the near side reads on top.
  return `<g opacity="${opacity.toFixed(3)}">
    <polyline points="${leg(phi + Math.PI)}" ${stroke} opacity="0.55"/>
    <polyline points="${arm(phi)}" ${stroke} opacity="0.55"/>
    <line x1="${hipX.toFixed(1)}" y1="${hipY.toFixed(1)}" x2="${shX.toFixed(1)}" y2="${shY.toFixed(1)}" ${stroke}/>
    <polyline points="${leg(phi)}" ${stroke}/>
    <polyline points="${arm(phi + Math.PI)}" ${stroke}/>
    <circle cx="${headX.toFixed(1)}" cy="${headY.toFixed(1)}" r="${headR.toFixed(1)}" fill="${color}"/>
  </g>`;
}

// ---------------------------------------------------------------------------
// Gate furniture — sprockets, slate, grain, vignette.
// ---------------------------------------------------------------------------

/**
 * Perforations down both edges. `travel` scrolls them, so the film reads as
 * running through a gate; pass a constant to park it.
 */
function sprockets(height: number, width: number, travel: number) {
  const pitch = 76;
  const inset = 26;
  const holeW = 22;
  const holeH = 34;
  const offset = ((travel % 1) + 1) % 1;
  const rows = Math.ceil(height / pitch) + 2;

  const holes: string[] = [];
  for (let i = -1; i < rows; i++) {
    const y = i * pitch + offset * pitch;
    for (const x of [inset, width - inset - holeW]) {
      holes.push(
        `<rect x="${x}" y="${y.toFixed(1)}" width="${holeW}" height="${holeH}" rx="5" fill="${BONE}" opacity="0.16"/>`,
      );
    }
  }
  return `<g>
    <rect x="0" y="0" width="${inset + holeW + 14}" height="${height}" fill="${BONE}" opacity="0.03"/>
    <rect x="${width - inset - holeW - 14}" y="0" width="${inset + holeW + 14}" height="${height}" fill="${BONE}" opacity="0.03"/>
    ${holes.join("")}
  </g>`;
}

/** A few hundred deterministic flecks in one path, repeated over five frames. */
function grain(width: number, height: number, seed: number) {
  const marks = Array.from({ length: 420 }, (_, i) => {
    const n = seed * 1000 + i * 2;
    return `M${Math.floor(noise(n) * width)} ${Math.floor(noise(n + 1) * height)}h2v1h-2Z`;
  });
  return Vector({ width, height, opacity: 0.12 }, vector.path({ d: marks.join(""), fill: BONE }));
}

export function stock(width: number, height: number, timeline: { frame: number; seconds: number },
  picture: string, ...titles: (MediaElement | null)[]) {
  return Frame({ width, height, fill: INK, overflow: "hidden" },
    Fill({ gradient: { kind: "radial", at: "50% 38%", stops: [`${INK_LIT} 0%`, `${INK} 85%`] } }),
    Frame({ ...gateWeave(timeline.frame), width, height },
      Vector({ width, height }, ...svgFragment(sprockets(height, width, timeline.seconds * 1.6) + picture)),
      ...titles,
      Fill({ gradient: { kind: "radial", at: "50% 46%", stops: ["rgba(0,0,0,0) 40%", "rgba(0,0,0,0.62) 100%"] } }),
      grain(width, height, timeline.frame % 5 + 1),
    ),
  );
}

/** The clip window stays fixed while the type rises from its baseline. */
export function line(x: number, y: number, width: number, text: string, size: number, progress: number,
  options: { fontFamily?: string; weight?: number; color?: string; tracking?: number; rise?: number; height?: number; opacity?: number; align?: "right" | "left" } = {}) {
  const height = options.height ?? size * 1.32;
  const p = clamp(progress);
  return Frame({ x, y, width, height, overflow: "hidden", opacity: (options.opacity ?? 1) * p },
    Frame({ width, height, y: (1 - p) * (options.rise ?? height) },
      Text({ fontFamily: options.fontFamily ?? "Inter", color: options.color ?? BONE, weight: options.weight ?? 400,
        size, letterSpacing: (options.tracking ?? 0) * size, lineHeight: 1.2, align: options.align ?? "left" }, text)));
}

export const serif = { fontFamily: "Fraunces", weight: 600, tracking: -0.025 };
export const mono = { fontFamily: "JetBrains Mono", weight: 500, tracking: 0.2 };

export function slate(width: number, height: number, chapter: string, year: string, progress: number) {
  return Frame({ width, height, opacity: progress },
    line(118, 74, 240, chapter, 17, 1, { weight: 600, tracking: 0.34, color: AMBER }),
    line(333, 76, 710, year, 15, 1, { tracking: 0.28, color: DUST }),
    Frame({ x: 118, y: 108, width: (width - 236) * progress, height: 1, fill: BONE, opacity: 0.22 }),
    line(118, height - 84, 920, FILM_TITLE, 14, 1, { tracking: 0.3, color: DUST, opacity: 0.75 }));
}

export function clamp(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

export type Word = { text: string; start: number; end: number };

/**
 * Lay a sentence across a time window, weighting each word by its length so the
 * caption tracks a plausible reading cadence. Chapter scripts stay prose, and
 * these illustrative reading timings are not speech alignment or measured audio.
 */
export function narrate(sentence: string, start: number, end: number): Word[] {
  const parts = sentence.split(/\s+/).filter(Boolean);
  const weights = parts.map((w) => w.length + 2);
  const total = weights.reduce((a, b) => a + b, 0);
  const span = end - start;
  let cursor = start;
  return parts.map((text, i) => {
    const dur = ((weights[i] ?? 1) / total) * span;
    const word = {
      text,
      start: Number(cursor.toFixed(3)),
      // Leave a sliver of gap so the active word reads as a discrete beat.
      end: Number((cursor + dur * 0.9).toFixed(3)),
    };
    cursor += dur;
    return word;
  });
}

/**
 * Placeholder audio, not narration. One music asset stands in for all three chapters — the point of
 * this example is the multi-track timeline, not the voice — but each chapter
 * draws a different slice so the tracks are genuinely distinct.
 */
export const NARRATION_SRC = "../../_assets/lofi-bg.mp3";

export type Script = {
  id: string;
  label: string;
  text: string;
  words: Word[];
  trim: { in: Duration; out: Duration };
};

/**
 * Chapter scripts live here so a chapter and the composition agree on the word
 * timings without importing each other.
 */
export const SCRIPTS: Record<"ch1" | "ch2" | "ch3", Script> = {
  ch1: {
    id: "ch1-voice",
    label: "Chapter I placeholder audio",
    text: "Twelve drawings on a paper band. Spin the drum, look through the slots, and the drawings begin to walk.",
    words: narrate(
      "Twelve drawings on a paper band. Spin the drum, look through the slots, and the drawings begin to walk.",
      1.9,
      8.1,
    ),
    trim: { in: "0s", out: "10s" },
  },
  ch2: {
    id: "ch2-voice",
    label: "Chapter II placeholder audio",
    text: "Twelve exposures shown along a track, revealed in turn. Motion held still enough to count.",
    words: narrate(
      "Twelve exposures shown along a track, revealed in turn. Motion held still enough to count.",
      1.6,
      7.4,
    ),
    trim: { in: "10s", out: "20s" },
  },
  ch3: {
    id: "ch3-voice",
    label: "Chapter III placeholder audio",
    text: "Below sixteen frames a second the eye counts pictures. Above it, the eye gives up and calls it motion.",
    words: narrate(
      "Below sixteen frames a second the eye counts pictures. Above it, the eye gives up and calls it motion.",
      1.7,
      8.2,
    ),
    trim: { in: "20s", out: "30s" },
  },
};

/** Exercise voice-track mixing with explicitly labelled placeholder music. */
export function voiceClip(script: Script): AudioClip {
  return {
    id: script.id,
    label: script.label,
    src: NARRATION_SRC,
    role: "voice" as const,
    trim: script.trim,
    volume: 0.9,
    fadeIn: "0.3s",
    fadeOut: "0.5s",
    transcript: script.words,
  };
}

/**
 * The film's one caption treatment: a left-aligned lower third with the spoken
 * word in amber. Held on the same axis in every chapter, which keeps the right
 * of frame free for each chapter's picture.
 */
export function caption(
  words: readonly { text: string; active: boolean }[],
  op: number,
  height: number,
) {
  if (op <= 0.004) return null;
  const lines: (typeof words[number])[][] = [[]];
  let length = 0;
  for (const word of words) {
    if (length && length + word.text.length > 38) {
      lines.push([]);
      length = 0;
    }
    lines[lines.length - 1]!.push(word);
    length += word.text.length + 1;
  }
  return Frame({ x: 176, y: height - 126 - lines.length * 47, width: 740, height: lines.length * 47, opacity: op },
    ...lines.map((row, i) => Frame({ width: 740, height: 47, y: i * 47 },
      Text({ fontFamily: "Inter", size: 31, weight: 500, lineHeight: 1.5,
        runs: row.map((word, n) => ({ text: (n ? " " : "") + word.text, color: word.active ? AMBER : "rgba(237,227,208,0.46)" })) }))));
}
