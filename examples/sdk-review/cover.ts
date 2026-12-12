import { Fill, Frame, Text, video } from "@foxworth/superimg";
import { planOutputs } from "@foxworth/superimg/runtime";

export function covers(headline: string) {
  const cover = video({
    size: { width: 800, height: 420 },
    fps: 24, duration: "2s",
    sample: { headline, night: false },
    editions: { square: { size: { width: 520, height: 520 } } },
    variants: { paper: { night: false }, night: { night: true } },
    render({ width, height, data, director }) {
      const ink = data.night ? "#e3f6f3" : "#142522";
      const accent = data.night ? "#f5bd82" : "#125f50";
      const mono = { fontFamily: "monospace", color: ink };
      const stamp = data.night ? "LATE ED." : "AM";
      const stampWidth = data.night ? 114 : 48;
      const clock = director();
      return Frame({ width, height },
        Fill({ color: data.night ? "#112629" : "#fff7e8" }),
        Frame({ x: 30, y: 26 }, Text({ ...mono, size: 18, weight: 700 }, "THE COAST LINE   /   07")),
        Frame({ x: 30, y: 72, width: width - 60, height: 2 }, Fill({ color: ink })),
        Frame({ x: 30, y: 107, entity: "headline", sourceRef: "#headline" },
          Text({ ...mono, size: 36, weight: 700 }, data.headline)),
        Frame({ x: width - stampWidth - 30, y: 110, width: stampWidth, height: 40, entity: "stamp" },
          Fill({ color: accent }),
          Frame({ x: 10, y: 7 }, Text({ ...mono, size: 20, weight: 700, color: data.night ? "#112629" : "#fff" }, stamp))),
        Frame({ x: 30, y: height - 120, width: width - 60, height: 2 }, Fill({ color: ink })),
        Frame({ x: 30 + clock.tween(0, width - 92), y: height - 139, width: 32, height: 18 },
          Fill({ color: accent })),
        Frame({ x: 30, y: height - 88 },
          Text({ ...mono, size: 22 }, "NORTH PIER   →   WEST BAY")),
      );
    },
  });
  return planOutputs(cover, { editions: ["root", "square"], variants: ["paper", "night"] });
}
