import { Frame, Image, Vector, vector } from "@foxworth/superimg";
import type { GameEvent, Study } from "../game";
import { paint } from "./paint";

const east = "Take east bank";
const west = "Take west bank";
const deadline = 6.25;
const file = "examples/showcase/lantern-games/painterly/study.ts";
const size = { width: 768, height: 432 };

function origin(entity: string) {
  return { entity, sourceRef: `${file}#${entity}`, semantic: { origin: { file, blockId: entity } } };
}

function choice(t: number, events: readonly GameEvent[]) {
  return events.find(event => event.at <= t && event.at < deadline && (event.action === east || event.action === west));
}

function ease(value: number) {
  const p = Math.max(0, Math.min(1, value));
  return p * p * (3 - 2 * p);
}

function plate(name: keyof typeof paint, x: number, y: number, width: number, height: number, opacity = 1, entity: string = name) {
  return Image({ ...origin(entity), src: paint[name], x, y, width, height, fit: "fill", style: { opacity } });
}

function light(x: number, y: number, strength: number, color: string, radius = 31) {
  return vector.group({ transform: { x, y } },
    vector.ellipse({ cx: 0, cy: 0, rx: radius, ry: radius * 0.66, fill: color, opacity: strength * 0.06 }),
    vector.circle({ cx: 0, cy: 0, r: radius * 0.38, fill: color, opacity: strength * 0.12 }),
    vector.circle({ cx: 0, cy: 0, r: radius * 0.18, fill: color, opacity: strength * 0.35 }),
    vector.circle({ cx: 0, cy: 0, r: radius * 0.064, fill: "#fff3bd", opacity: strength }),
  );
}

const eastWay = [[397, 366], [390, 319], [449, 281], [508, 255], [582, 232], [641, 210]] as const;
const westWay = [[397, 366], [385, 321], [317, 290], [239, 267], [157, 250], [108, 233]] as const;

function position(way: typeof eastWay | typeof westWay, progress: number) {
  const distance = progress * (way.length - 1);
  const index = Math.min(Math.floor(distance), way.length - 2);
  const [x0, y0] = way[index]!;
  const [x1, y1] = way[index + 1]!;
  const fraction = distance - index;
  return { x: x0 + (x1 - x0) * fraction, y: y0 + (y1 - y0) * fraction };
}

function draw(t: number, events: readonly GameEvent[]) {
  const selected = choice(t, events);
  const safe = selected?.action === east;
  const crossed = selected ? ease((t - selected.at) / Math.min(2.65, 7.55 - selected.at)) : 0;
  const lost = selected && !safe ? ease((crossed - 0.75) / 0.25) : 0;
  const arrival = safe ? ease((crossed - 0.78) / 0.22) : 0;
  const hint = ease(t / 1.25);
  const flicker = 0.88 + Math.sin(t * 20) * 0.1;
  const { x, y } = position(safe ? eastWay : westWay, crossed);
  const gait = Math.sin(t * 31) * Math.sin(Math.PI * crossed);
  const scale = 0.58 - crossed * 0.27;
  const dim = 1 - lost * 0.89 - arrival * 0.9;
  const windowX = 606;
  const windowY = 198;
  const reflection = 0.27 + arrival * 0.73;

  return Frame({ ...size, overflow: "hidden" },
    plate("marsh", 0, 0, size.width, size.height),
    plate("halo", 560, 151, 155, 100, arrival * 0.68, "refuge-glow"),
    Vector({ ...size, viewBox: { x: 0, y: 0, ...size } },
      vector.group(origin("marsh-mist"),
        ...Array.from({ length: 9 }, (_, i) => {
          const phase = (t * 9 + 57 * i) % 825;
          const y = 206 + (i % 5) * 16;
          return vector.path({
            d: `M${phase - 110} ${y}q63 -8 181 1q-112 10 -181 -1Z`,
            fill: "#b9c3cb",
            opacity: (0.021 + (i % 3) * 0.009) * (1 + lost * 1.8),
          });
        }),
      ),
      vector.group(origin("bank-markers"),
        light(198 + 9 * Math.sin(t * 2.2), 254 + 3 * Math.cos(t * 9), hint * Math.pow(Math.abs(Math.sin(t * 4)), 4) * (1 - lost), "#849aa5", 18),
        light(113 + 4 * Math.cos(t * 5), 231, hint * Math.pow(Math.abs(Math.cos(t * 3)), 7) * (1 - lost), "#7f9fad", 13),
        light(448, 275, hint * (0.78 + 0.12 * Math.sin(t * 3)), "#ffb563", 21),
        light(527, 244, hint * (0.76 + 0.10 * Math.sin(t * 3 - 0.7)), "#ffb563", 19),
        light(576, 226, hint * (0.76 + 0.10 * Math.sin(t * 3 - 1.4)), "#ffb563", 16),
      ),
      vector.group(origin("refuge"),
        light(windowX, windowY, 0.37 * hint, "#edac59", 29),
        vector.path({ d: "M621 192h5v9h-5Z M647 193l6-1v13h-6Z", fill: "#f6c27d", opacity: arrival * 0.9 }),
        vector.path({ d: "M647 204l6 1-25 13-37 5Z", fill: "#efad6f", opacity: arrival * 0.23 }),
        vector.path({
          d: `M${windowX - 3} ${windowY + 4}h6v-9h-6Z`,
          fill: "#ffd899",
          opacity: 0.7 * hint + arrival * 0.3,
        }),
        ...Array.from({ length: 10 }, (_, i) => {
          const lineX = windowX - 41 + Math.sin(i * 2.2 + t * 2) * (3 + i * 1.4);
          const lineY = windowY + 57 + i * (2.9 + arrival);
          return vector.path({
            d: `M${lineX} ${lineY}q${6 + i * 2} -2 ${11 + i * 4} 0l-4 1Z`,
            fill: i % 3 === 0 ? "#ffe0a2" : "#d99662",
            opacity: reflection * (0.47 - i * 0.032),
          });
        }),
      ),
      vector.ellipse({ cx: x, cy: y + 1, rx: 35 * scale, ry: 5 * scale, fill: "#101727", opacity: dim * 0.68 }),
    ),
    Frame({ ...origin("wayfinder"), x: x - 68 * scale, y: y - (177 + gait * 3) * scale, width: 181 * scale, height: 186 * scale, overflow: "visible",
      style: { transform: selected?.action === west ? "scaleX(1)" : "scaleX(-1)", transformOrigin: "37.57% 50%" },
    },
      plate("scarf", 74 * scale, (37 + 2 * Math.sin(t * 7)) * scale, 74 * scale, 40 * scale, dim),
      plate("traveler", 0, 0, 145 * scale, 180 * scale, dim),
      plate("halo", (-37 + gait * 4) * scale, 52 * scale, 124 * scale, 100 * scale, dim * flicker),
      plate("lantern", (9 + gait * 4) * scale, 86 * scale, 32 * scale, 46 * scale, dim),
      plate("flame", (19 + gait * 4) * scale, (105 - 5 * flicker) * scale, 12 * scale, 20 * scale * flicker, dim),
      plate("arm", 49 * scale, 44 * scale, 56 * scale, 72 * scale, dim),
    ),
    Vector({ ...size, viewBox: { x: 0, y: 0, ...size } },
      vector.group(origin("refuge-drift"),
        ...Array.from({ length: 7 }, (_, i) => {
          const rise = (t * (9 + i) + i * 11) % 45;
          return vector.circle({
            cx: windowX + Math.sin(t * 2.2 + i) * rise / 3,
            cy: windowY - rise,
            r: 0.6 + (i % 3) * 0.25,
            fill: "#ffcb87",
            opacity: arrival * Math.sin(Math.PI * rise / 45) * 0.69,
          });
        }),
      ),
    ),
  );
}

export default {
  title: "The Salt Light",
  instruction: "Watch the lights on both banks. Follow the ones that hold steady.",
  controls: [west, east],
  demo: [{ at: 3.05, action: east }],
  outcome(t, events) {
    const selected = choice(t, events);
    if (selected) {
      const travelTime = Math.min(2.65, 7.55 - selected.at);
      if (t - selected.at < travelTime) return "Crossing the marsh…";
      return selected.action === east ? "You reached the salt refuge." : "The lights led into the fog.";
    }
    return t >= deadline ? "The tide covered the crossing." : "Watch the lights on both banks.";
  },
  draw,
} satisfies Study;
