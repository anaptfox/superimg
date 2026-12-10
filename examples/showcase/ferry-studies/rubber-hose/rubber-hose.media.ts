import { video, Vector, vector } from "@foxworth/superimg";
import { ferryShot, ferryTiming } from "../shot";

const ink = "#212121";
const ivory = "#f5f4ee";
const mid = "#9c9c98";
const dark = "#555553";
const accent = "#d97c3d";
const source = "examples/showcase/ferry-studies/rubber-hose/rubber-hose.media.ts";

type Point = { x: number; y: number };

const shape = (d: string, fill: string, stroke = ink, strokeWidth = 2.4) =>
  vector.path({ d, fill, stroke, strokeWidth, strokeLinejoin: "round", strokeLinecap: "round" });

const stroke = (d: string, color = ink, width = 2) =>
  shape(d, "none", color, width);

const oval = (cx: number, cy: number, rx: number, ry: number, fill: string, outline = "none", weight = 2) =>
  vector.ellipse({ cx, cy, rx, ry, fill, stroke: outline, strokeWidth: weight });

const rect = (x: number, y: number, width: number, height: number, fill: string) =>
  vector.rect({ x, y, width, height, fill });

function glove(x: number, y: number, angle: number, scale = 1) {
  return vector.group({ transform: { x, y, rotate: angle, scale } },
    shape("M-9 1Q-12-1 -10-5Q-8-8 -4-4Q-4-10 0-10Q3-10 3-6Q6-10 9-7Q10-6 9-3Q13-5 14-2Q16 3 11 7Q6 12-2 8L-8 6Z", ivory, ink, 1.8),
    stroke("M-1 2l4 2m0-4 4 2m0-4 3 2", ink, 0.95),
  );
}

function shoe(x: number, y: number, angle: number) {
  return vector.group({ transform: { x, y, rotate: angle } },
    shape("M-6-3Q-5-9 1-7Q3-6 6-6Q15-9 19-3Q25 6 11 7H-2Q-9 7-6-3Z", ink),
    stroke("M-4 4Q6 8 17 4", "#acaca8", 1.4),
    stroke("M8-4Q14-6 17-2", "#6b6b67", 1.25),
  );
}

function pieEye(x: number, y: number, scale: number, blink: number) {
  return vector.group({ transform: { x, y, scaleX: scale, scaleY: scale * blink } },
    oval(0, 0, 6.4, 10.5, ivory, ink, 1.4),
    shape("M5-1L.5-5Q4.7-8 5.6-3Q7 3 4 7Q.7 10-.3 4L-.4 2Z", ink, "none", 0),
  );
}

function performer(foot: Point, hand: Point, pilot: boolean, stride: number, time: number) {
  const mirror = pilot ? -1 : 1;
  const size = pilot ? 1.19 : 1;
  const x = (hand.x - foot.x) * mirror / size;
  const y = (hand.y - foot.y) / size;
  const step = pilot ? 0 : stride;
  const bounce = (pilot ? 1.6 : 1.1) * Math.sin(time * Math.PI * 4) - Math.abs(step) * 2;
  const freeX = -26 - step * 8;
  const freeY = -30 + Math.sin(time * Math.PI * 4) * 5;
  const curl = 9 + Math.sin(time * Math.PI * 4) * 6;
  const rearX = -9 - step * 13;
  const frontX = 6 + step * 13;
  const rearY = -7 - Math.max(step, 0) * 10;
  const frontY = -7 - Math.max(-step, 0) * 10;
  const blink = Math.cos(time * Math.PI * 2 / 2.7) > 0.995 && time > 0.1 ? 0.23 : 1;
  const entity = pilot ? "pilot" : "child";
  return vector.group({
    entity, sourceRef: source, semantic: { origin: { file: source, blockId: entity } },
    transform: { x: foot.x, y: foot.y, scaleX: size * mirror, scaleY: size },
  },
    oval(4, -1, 24, 3, "#00000026"),
    stroke(`M-6 ${-23 + bounce}Q${rearX + 10} -14 ${rearX} ${rearY} M5 ${-25 + bounce}Q${frontX - 8} -14 ${frontX} ${frontY}`, ink, pilot ? 6 : 4.8),
    shoe(rearX, rearY, step * -12), shoe(frontX, frontY, step * 12),
    stroke(`M-8 ${-44 + bounce}C-23 -45 -15 ${freeY - 1} ${freeX} ${freeY}`, ink, 5),
    glove(freeX, freeY, -80 + step * 12, 0.65),
    vector.group({ transform: { y: bounce } },
      shape("M-7-52Q-15-45-14-36Q-12-21-2-20Q13-19 14-33Q15-45 7-52Z", pilot ? dark : "#c1c1bc"),
      shape(pilot ? "M-9-48Q0-43 9-49L12-37Q8-38 2-32Q-2-39-12-38Z" : "M-10-46Q1-38 12-47L13-38Q4-30-13-37Z", ivory),
      pilot ? shape("M0-44L5-41L2-34L-3-39Z", ink, "none", 0) : oval(3, -30, 2, 2, ink),
      oval(-13, -64, 6, 7, pilot ? "#c7c7c0" : "#d7d7d0", ink),
      shape("M-15-70Q-14-82 1-83Q13-83 16-73Q17-70 23-68Q27-63 19-61Q17-50 4-49Q-11-47-15-58Z", ivory),
      pilot
        ? shape("M-13-72Q-18-78-13-84Q-11-88 0-88Q14-88 15-80Q24-78 22-74Q19-71 10-74Q1-77-13-72Z", dark)
        : shape("M-16-64Q-20-71-14-78Q-8-85 1-83Q-1-76-8-73L-9-64Z", ink, "none", 0),
      pieEye(4, -71, 0.99, blink), pieEye(13, -70, 0.74, blink),
      pilot
        ? shape("M11-61Q16-64 22-59Q17-54 12-57Q8-54 5-59Z", ink, "none", 0)
        : shape("M7-59Q12-57 18-59Q15-51 9-54Z", ink, "none", 0),
      stroke("M-14-64Q-11-68-9-63", ink, 1.25),
    ),
    stroke(`M8 ${-42 + bounce}C${17 + curl} ${-34 + bounce} ${x - curl - 6} ${y + 16} ${x} ${y}`, ink, 5),
    glove(x, y, y < -55 ? -20 : 15, 0.71),
  );
}

function puff(x: number, y: number, scale: number, opacity: number) {
  return vector.group({ transform: { x, y, scale }, opacity },
    shape("M-30 7Q-41 4-35-3Q-32-9-23-7Q-18-21-7-13Q-1-22 9-13Q23-15 25-5Q38-4 34 5Q29 14-30 7Z", ivory, "none", 0),
    stroke("M-22 0Q-19-8-10-6M-2-9Q4-13 10-7", "#bcbcb7", 2),
  );
}

export default video({
  size: { width: 768, height: 432 },
  fps: 24,
  duration: "8s",
  poster: "2.1s",
  render(ctx) {
    const s = ferryShot(ctx.timeline.seconds, ctx.director(ferryTiming));
    const time = ctx.timeline.seconds;
    const rhythm = Math.sin(time * Math.PI * 4);
    return Vector({ width: 768, height: 432, viewBox: { x: 0, y: 0, width: 768, height: 432 } },
      rect(0, 0, 768, 432, "#d1d1cd"),
      oval(126, 112, 54, 54, "#ecece6"),
      ...Array.from({ length: 10 }, (_, index) => {
        const y = 77 + index * 7;
        const half = Math.sqrt(54 ** 2 - (y - 112) ** 2);
        return stroke(`M${126 - half} ${y}h${half * 2}`, "#dadad5", 0.75);
      }),
      puff(272 + time * 3, 95, 1.26, 0.78),
      puff(431 + time * 1.75, 70, 0.63, 0.75),
      puff(696 + time * 2, 126, 1.44, 0.66),
      stroke("M291 130q7-8 15 0q6-8 14 0M319 144q5-7 11 0q5-7 11 0", "#4c4c4b", 1.65),
      shape("M0 229Q33 209 63 222Q98 193 133 220Q159 208 190 220Q211 193 242 202Q263 210 278 226Q329 196 361 225Q389 207 427 232H0Z", "#b1b1ad", "none", 0),
      shape("M0 245H768V432H0Z", "#777774", "none", 0),
      shape("M0 248Q181 253 389 248T768 249V275Q513 266 323 280T0 277Z", "#999995", "none", 0),
      shape("M0 375Q156 348 340 374T768 363V432H0Z", "#636361", "none", 0),
      ...Array.from({ length: 44 }, (_, index) => {
        const phase = time * 8 + index * 29;
        const x = (phase * (index % 3 + 1) + index * 83) % 864 - 48;
        const y = 259 + (index * 47) % 168;
        const length = 13 + (index * 7) % 63;
        return stroke(`M${x} ${y}q${length / 2} -3 ${length} 0`, index % 3 ? "#b0b0ac" : "#4f4f4e", y < 320 ? 1 : 2);
      }),
      vector.group({ transform: { x: s.boat.x, y: s.boat.y } },
        vector.group({ opacity: s.depart },
          stroke("M311 372q39 7 98 2m-83 14q39 4 90-2m-89-24q19 3 45 0", ivory, 3),
          oval(357, 371, 3, 2, ivory),
        ),
        oval(539, 370, 191, 12, "#4a4a48"),
        shape("M344 313Q341 342 373 362Q414 378 644 370Q696 369 713 313Z", dark, ink, 4),
        shape("M353 326H703Q697 339 686 344H360Z", ivory, ink, 2.7),
        shape("M367 353Q478 360 679 350Q666 365 622 367H403Q379 364 367 353Z", "#363635", "none", 0),
        shape("M344 306Q449 303 538 306H705Q714 305 715 313L712 319H347Q343 318 344 306Z", "#a6a6a2", ink, 3),
        ...[395, 453, 510, 567, 624, 673].map((x) => oval(x, 337, 5.5, 5.5, dark, ink, 2)),
        shape("M594 306V253H607V245H674V306Z", "#b7b7b2", ink, 3),
        shape("M583 253Q593 237 619 235H667Q683 237 684 249Q680 254 674 254H590Z", ivory, ink, 3),
        shape("M604 262H626V279H604ZM638 262H663V279H638Z", ink, "none", 0),
        stroke("M609 274l11-8m24 8 11-8", "#bdbdb6", 1.35),
        stroke("M600 291h67M669 258v41", "#767673", 1.6),
        vector.group({ transform: { y: rhythm * 2, rotate: rhythm * 1.5, originX: 648, originY: 233 } },
          shape("M641 235L637 210H658L654 235Z", ink),
          shape("M634 208Q646 203 661 208V214H634Z", dark),
          stroke("M640 218h16", ivory, 1.5),
        ),
        ...[0, 1, 2].map((index) => {
          const cycle = (time * 0.7 + index / 3) % 1;
          return puff(648 + cycle * 53, 196 - cycle * 54, 0.22 + cycle * 0.59, (1 - cycle) * 0.72);
        }),
        vector.group({ transform: { x: 562, y: 294 + rhythm * 1.8 } },
          shape("M-19 13V1Q-16-10-8-10H9Q19-9 20 1V13Z", mid, ink, 2.5),
          oval(-4, 0, 9, 8, ivory, ink),
          stroke(`M-4 3l${Math.cos(time * 9) * 4} ${-3 - Math.sin(time * 9) * 2}M13-7V-19H19`, ink, 1.6),
          oval(20, -19, 4, 3, ink),
        ),
      ),
      shape("M0 311Q138 308 243 311H346L350 329Q193 335 0 333Z", "#979793", ink, 3.7),
      shape("M0 310H346L349 318H0Z", "#d3d3cb", ink, 2.3),
      ...[36, 104, 177, 245, 322].flatMap((x) => [
        shape(`M${x - 9} 332l2 61q7 7 20-2l1-60Z`, dark, ink, 3),
        stroke(`M${x - 2} 341v41m7-30v28`, "#b7b7af", 1.4),
        oval(x + 6, 327, 2.8, 2.8, ink),
      ]),
      stroke("M0 369l103-29 73 48 69-47 80 48", "#41413f", 6),
      shape("M43 310v-15q10-9 20 0v15Z", dark),
      oval(53, 294, 12, 3, ivory, ink),
      stroke("M53 302q29 12 36 1q6-11-5-13", dark, 3),
      vector.group({ opacity: s.gust, transform: { x: s.child.x - 126, y: 199 - 25 * s.gust } },
        stroke("M0 0q27 10 67-1q12-3 23 0M12 17q24 7 57-3M30-13q19 4 40-3", "#f5f5f0", 2.2),
      ),
      performer(s.child, s.childHand, false, s.stride, time),
      performer(s.pilot, s.pilotHand, true, 0, time),
      vector.group({
        entity: "cap", sourceRef: source, semantic: { origin: { file: source, blockId: "cap" } },
        transform: { x: s.cap.x, y: s.cap.y, rotate: s.cap.angle },
      },
        shape("M-18-2Q-18-16-5-18Q7-21 13-10L15-4Q25-6 26-2Q22 4 9 3H-17Z", accent, ink, 2.5),
        stroke("M-7-16Q-2-15 1-5M-15-3Q-1-1 13-5", "#633a24", 1.5),
        oval(-4, -18, 3, 2, accent, ink, 1.3),
      ),
    );
  },
});
