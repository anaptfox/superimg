import { Frame, Text, Vector, vector } from "@foxworth/superimg";
import type { GameEvent, Study } from "../game";

const title = "The Blink Club";
const tap = "Tap";
const beats = [2.5, 4.75, 6.25];
const hitWindow = 0.25;
const finale = 6.9;

const paper = "#f4e5bd";
const cream = "#fff4cf";
const ink = "#252637";
const teal = "#226d6d";
const sea = "#62a79a";
const red = "#bf503d";
const peach = "#efa072";
const gold = "#ffce4c";
const muted = "#aa654e";

function part(entity: string) {
  const file = "examples/showcase/lantern-games/upa/study.ts";
  return { entity, sourceRef: `${file}#${entity}`, semantic: { origin: { file, blockId: entity } } };
}

function readRound(t: number, events: readonly GameEvent[]) {
  const taps = events.filter(event => event.action === tap && event.at <= t);
  const hits = beats.map(beat =>
    taps.find(event => Math.abs(beat - event.at) <= hitWindow),
  );
  const score = hits.filter(Boolean).length;
  const next = beats.findIndex((beat, index) => t <= beat + hitWindow && !hits[index]);
  const open = next >= 0 && t >= beats[next]! - hitWindow;
  const anticipate = next >= 0 && t >= beats[next]! - 1;
  const playing = hits.findIndex(hit => hit !== undefined && t - hit.at < 0.5);
  const stumbled = beats.some((beat, index) => !hits[index] && t > beat + hitWindow && t < beat + hitWindow + 0.36);
  const early = taps.some(event =>
    t - event.at < 0.3 && beats.every(beat => Math.abs(beat - event.at) > hitWindow),
  );
  return { hits, score, next, open, anticipate, playing, stumbled, early };
}

const path = (fill: string, d: string, opacity = 1) => vector.path({ fill, d, opacity });
const line = (stroke: string, strokeWidth: number, d: string) =>
  vector.path({ fill: "none", stroke, strokeWidth, d });
const oval = (fill: string, cx: number, cy: number, rx: number, ry: number) =>
  vector.ellipse({ fill, cx, cy, rx, ry });
const dot = (fill: string, cx: number, cy: number, r: number) => vector.circle({ fill, cx, cy, r });

function spark(x: number, y: number, scale: number, fill: string) {
  return vector.group({ transform: { x, y, scale } },
    path(fill, "M0-21 4-5 19 0 4 4 0 19-5 4-19 0-5-5Z"),
  );
}

const wall = vector.group({},
  path(paper, "M0 0H768V432H0Z"),
  path("#dfc796", "M0 12L340 1 360 7 26 27ZM0 306L291 353 333 362 137 349 0 326Z"),
  path(ink, "M311 16L768 0V375L285 397Z"),
  path(teal, "M335 36L748 18 731 334 316 349Z"),
  path("#318079", "M339 40L558 31 609 336 320 345Z"),
  line(sea, 2, "M366 64L343 311M393 51L381 297M720 43L693 296"),
  path(red, "M316 17L447 13 409 47 364 56 328 113 303 130Z"),
  path("#8d403b", "M315 26L342 24 330 69 309 105Z"),
  path(red, "M647 6L768 0V153L728 126 706 78 687 47Z"),
  path("#8d403b", "M724 9L752 4 768 88V144L743 102Z"),
  path("#97533d", "M306 325L768 308V385L276 404Z"),
  path(peach, "M305 325L768 302V325L297 355Z"),
  path("#e9b474", "M302 333L768 307V313L293 345Z"),
  line("#6e4038", 2, "M306 370L768 345M317 389L768 365"),
  path("#dfc796", "M0 410L177 396 279 411 308 432H0Z"),
  path(ink, "M528 432Q538 405 564 400Q568 383 587 383Q604 382 613 405Q620 395 640 400Q642 377 668 375Q691 374 698 400Q723 387 739 394Q750 375 768 380V432Z"),
  dot("#f29266", 323, 352, 4), dot("#f29266", 386, 351, 4), dot("#f29266", 449, 347, 4),
  dot("#f29266", 512, 343, 4), dot("#f29266", 575, 339, 4), dot("#f29266", 638, 335, 4),
  dot("#f29266", 701, 331, 4),
  spark(46, 48, 0.65, red), spark(251, 92, 0.55, red),
);

const poses = {
  idle: { angle: -3, rise: 0, face: 0, arms: "M-44-127Q-57-103-33-77M21-122Q36-95 60-104", hands: [-33, -77, 60, -104] },
  ready: { angle: 10, rise: 5, face: -6, arms: "M-44-127Q-68-115-51-87M21-122Q56-117 62-148", hands: [-51, -87, 62, -148] },
  snap: { angle: -18, rise: 22, face: 13, arms: "M-44-127Q-69-151-92-132M21-122Q50-148 58-195", hands: [-92, -132, 58, -195] },
  kick: { angle: 15, rise: 16, face: -13, arms: "M-44-127Q-82-105-95-145M21-122Q70-109 89-128", hands: [-95, -145, 89, -128] },
  flourish: { angle: -7, rise: 28, face: 9, arms: "M-44-127Q-85-113-102-144M21-122Q44-130 89-168", hands: [-102, -144, 89, -168] },
  stumble: { angle: 22, rise: -5, face: -16, arms: "M-44-127Q-58-123-85-143M21-122Q46-85 85-101", hands: [-85, -143, 85, -101] },
  bow: { angle: 52, rise: -17, face: 4, arms: "M-44-127Q-68-117-96-143M21-122Q52-109 77-78", hands: [-96, -143, 77, -78] },
  slump: { angle: 13, rise: -13, face: 16, arms: "M-44-127Q-64-103-64-73M21-122Q40-101 35-70", hands: [-64, -73, 35, -70] },
};
const accents = ["snap", "kick", "flourish"] as const;
type Pose = keyof typeof poses;

function performer(pose: Pose, x: number, bob: number) {
  const { angle, rise, face, arms, hands: [leftX, leftY, rightX, rightY] } = poses[pose];
  const happy = pose === "snap" || pose === "kick" || pose === "flourish" || pose === "bow";
  const hurting = pose === "stumble" || pose === "slump";
  return vector.group({ ...part("bandleader"), transform: { x, y: 328 } },
    oval("#a46a51", -3, 3, 88, 8),
    line(ink, 8, pose === "kick"
      ? "M-18-77Q-8-47-24-8M14-75Q38-75 72-56"
      : pose === "snap" || pose === "flourish"
        ? "M-18-91Q-47-47-39-8M14-91Q27-55 41-11"
        : "M-18-72Q-28-39-25-8M14-72Q13-39 22-10"),
    path(ink, pose === "kick"
      ? "M-30-12L-18-9-12-1-51 0-49-7ZM66-60L73-62 92-57 94-50 77-46 69-49Z"
      : pose === "snap" || pose === "flourish"
        ? "M-45-13L-34-11-28-4-65 0-65-7ZM36-14L47-13 55-9 65-7 62-1 40 0Z"
        : "M-31-13L-19-11-13-4-50 0-51-6ZM17-14L28-13 35-9 45-7 42-1 21 0Z"),
    vector.group({ transform: { y: -rise + bob, rotate: angle, originX: 0, originY: -77 } },
      line(ink, 9, arms),
      oval(cream, leftX!, leftY!, 10, 7),
      oval(cream, rightX!, rightY!, 10, 7),
      path(red, "M-42-142Q-11-158 22-143L39-90-50-73-63-105Z"),
      path("#933f38", "M-42-142L-34-85-50-73-63-105Z"),
      path(cream, "M-26-145L16-145 1-102Z"),
      path(ink, "M-15-139L-2-132 14-143 15-127-2-129-16-125Z"),
      dot(paper, 6, -112, 2), dot(paper, 11, -102, 2),
      vector.group({ transform: { rotate: face, originX: -1, originY: -154 } },
        path(peach, "M-28-182Q-10-199 15-184L24-174 39-169 27-160 22-150Q10-138-15-145L-26-157Q-38-154-40-166Q-42-179-28-182Z"),
        path(ink, "M-32-178L-39-205Q-10-223 14-211L21-194 43-194 38-186-49-176-54-184Z"),
        path(sea, "M-37-193L19-204 21-195-36-184Z"),
        line(ink, 2.6, hurting ? "M5-168L14-173M6-155Q12-162 20-157" : "M6-171L13-170"),
        ...(happy ? [path(cream, "M3-160L23-164Q22-151 13-151Q6-151 3-160Z")] : []),
        ...(!happy && !hurting ? [line(ink, 2.6, "M6-157Q14-154 20-159")] : []),
      ),
    ),
  );
}

function lantern(t: number, glow: boolean, charging: boolean) {
  const rocking = Math.round(Math.sin(t * 4) * (charging ? 7 : 3));
  return vector.group({ ...part("firefly-lantern"), transform: { x: 633, y: 88, rotate: rocking, originX: 0, originY: -55 } },
    line(ink, 3, "M0-87L0-13"),
    ...(glow ? [oval("#ffc759", 0, 11, 61, 44), oval("#ffda63", 0, 11, 46, 34)] : []),
    path(ink, "M-18-8L-10-16 9-16 20-7 17 25-17 27Z"),
    path(glow ? cream : "#ca8b4e", "M-12-5L13-5 11 20-12 21Z"),
    line(ink, 2, "M-15-4L13 19M11-5L-14 20"),
    path(ink, "M-19 22L18 21 22 27-20 31Z"),
    oval(glow ? gold : "#f5ad53", -2, 7, 5, 6),
    ...(glow ? [spark(-38, -5, 0.6, cream), spark(40, 28, 0.7, cream)] : []),
    ...(charging && !glow ? [spark(31, 1, 0.41, gold), spark(-34, 21, 0.28, gold)] : []),
  );
}

function words(text: string, x: number, y: number, width: number, size: number, color: string, weight: 600 | 800 | 900) {
  return Frame({ x, y, width, height: size * 1.4 },
    Text({ color, size, weight, fontFamily: "system-ui", letterSpacing: size < 24 ? 0.7 : -1.2 }, text));
}

const study: Study = {
  title,
  instruction: "Tap when the lantern flashes. Hit all three cues to earn a final bow.",
  controls: [tap],
  demo: beats.map(at => ({ at, action: tap })),
  outcome(t, events) {
    const round = readRound(t, events);
    const total = `${round.score}/3`;
    if (t >= finale) return round.score === 3 ? "Encore! All three cues hit." : `Curtain. ${total} cues hit.`;
    if (round.open) return "Lantern lit. Tap now!";
    if (round.playing >= 0) return `On the beat. ${total} cues hit.`;
    if (round.stumbled) return `Missed the flash. ${total} cues hit.`;
    if (round.early) return "Wait for the flash.";
    return `Watch the lantern. ${total} cues hit.`;
  },
  draw(t, events) {
    const round = readRound(t, events);
    const ended = t >= finale;
    const won = round.score === 3;
    const onBeat = round.playing >= 0;
    const pose = ended ? (won ? "bow" : "slump")
      : accents[round.playing] ?? (round.stumbled ? "stumble" : round.anticipate ? "ready" : "idle");
    const glow = round.open || onBeat || (ended && won);
    const bob = pose === "idle" ? Math.round(Math.sin(Math.floor(t * 12) / 12 * 12) * 3) : 0;
    const cue = ended ? (won ? "ENCORE!" : "CURTAIN.") : round.open ? "TAP NOW!" : onBeat
      ? ["SNAP!", "KICK!", "TA-DA!"][round.playing]! : round.stumbled ? "MISSED!" : round.anticipate ? "GET READY" : "WATCH THE LIGHT";
    const banner = ended ? (won ? gold : ink) : round.open ? gold : onBeat ? teal : round.stumbled ? red : ink;
    return Frame({ width: 768, height: 432, ...part("blink-club") },
      Vector({ width: 768, height: 432, viewBox: { x: 0, y: 0, width: 768, height: 432 } },
        wall,
        path(glow ? "#ffe686" : "#f1cf7a", "M627 102L644 102 725 305 386 329Z", glow ? 0.55 : 0.08),
        lantern(t, glow, round.anticipate),
        performer(pose, pose === "kick" ? 475 : pose === "bow" ? 470 : 493, bob),
        ...(onBeat || (ended && won) ? [
          spark(390, 120, 1, cream), spark(610, 197, 0.72, gold), spark(549, 71, 0.65, gold),
          path(cream, "M374 160L404 146 397 158 374 165ZM659 212L678 194 676 207Z"),
        ] : []),
        ...(pose === "stumble" ? [
          line(cream, 3, "M594 183L604 173M600 197L617 192M597 210L610 214"),
          oval(red, 615, 213, 3, 3),
        ] : []),
        path(banner, "M31 218L265 210 259 274 32 282Z"),
        ...beats.map((beat, index) => {
          const x = 61 + index * 67;
          const hit = Boolean(round.hits[index]);
          const missed = !hit && t > beat + hitWindow;
          const waiting = index === round.next && round.anticipate;
          return vector.group({ ...part(`cue-${index + 1}`) },
            dot(hit ? teal : missed ? red : "#ddc79a", x, 310, 17),
            ...(hit ? [line(cream, 3, `M${x - 6} 310l4 5 8-11`)]
              : missed ? [line(cream, 3, `M${x - 5} 305l10 10m0-10l-10 10`)]
                : waiting ? [spark(x, 310, 0.58, ink)] : [dot(muted, x, 310, 3)]),
          );
        }),
        line(muted, 2, "M36 351L234 351"),
      ),
      words("THREE BEATS WITH", 68, 44, 208, 15, teal, 800),
      words("THE BLINK", 33, 77, 269, 47, ink, 900),
      words("CLUB", 33, 123, 230, 72, red, 900),
      words(cue, 47, 228, 225, cue === "WATCH THE LIGHT" ? 19 : 30, banner === gold ? ink : cream, 900),
      words(ended ? `${round.score} / 3 CUES HIT` : "1  /  TAP ON THE FLASH", 34, 366, 247, 16, ink, 800),
    );
  },
};

export default study;
