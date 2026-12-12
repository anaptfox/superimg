import { Fill, Frame, Text, Vector, image, svg, vector, video } from "@foxworth/superimg";
import { defineInteractive, recordPath } from "@foxworth/superimg/interactive";

export type Ticket = { title: string; venue: string; evening: boolean };
export const ticket: Ticket = { title: "Open studio", venue: "PRINT ROOM  /  MAY 08", evening: false };
const stage = { width: 640, height: 360 };
const ink = "#182147";
const paper = "#fff3da";

function arch(color: string, reveal: number, x = 0, y = 0, size = 200) {
  return vector.group({ transform: { x, y, scale: size / 200 } },
    ...Array.from({ length: 6 }, (_, i) => {
      const x = 8 + i * 15;
      const radius = 100 - x;
      const foot = 100 + 98 * reveal;
      return vector.path({
        d: `M${x} ${foot} V100 A${radius} ${radius} 0 0 1 ${200 - x} 100 V${foot}`,
        stroke: color, strokeWidth: 9, fill: "none",
      });
    }),
  );
}

function poster(data: Ticket, width: number, height: number, reveal = 1) {
  const tall = height > width;
  const square = width === height;
  const inset = 32;
  const size = tall ? width - 2 * inset : square ? 165 : 245;
  const color = data.evening ? paper : ink;
  const titleY = tall ? 390 : square ? 255 : 145;
  return Frame({ width, height },
    Fill({ color: data.evening ? ink : paper }),
    Vector({ width, height },
      arch(data.evening ? "#fdaf54" : "#de503a", reveal,
        tall || square ? inset : width - size - inset, tall ? 50 : square ? 32 : 58, size)),
    Frame({ x: inset, y: titleY - 34, width: 290, height: 24 },
      Text({ size: 14, letterSpacing: 2, color }, data.venue)),
    Frame({ x: inset, y: titleY, width: 295, height: 70 },
      Text({ entity: "title", size: 48, weight: 700, letterSpacing: -2, color }, data.title)),
    Frame({ x: inset, y: height - 60, width: 290, height: 32 },
      Text({ entity: "doors", size: 20, color }, data.evening ? "Evening  /  7 pm" : "Matinee  /  2 pm")),
  );
}

export const film = video({
  sample: ticket, size: stage, duration: "8s", fps: 24,
  editions: { vertical: { size: { width: 360, height: 640 } } },
  render(ctx) {
    const reveal = ctx.director({ open: "50%", hold: "50%" }).tween(0, 1, { during: "open" });
    return poster(ctx.data, ctx.width, ctx.height, reveal);
  },
});

export const still = image({
  sample: ticket, size: { width: 400, height: 400 },
  render: ctx => poster(ctx.data, ctx.width, ctx.height),
});

export const mark = svg({
  sample: ticket, size: { width: 200, height: 200 },
  render: ctx => Vector({ width: ctx.width, height: ctx.height }, arch(ctx.data.evening ? "#fdaf54" : "#de503a", 1)),
});

export const picker = defineInteractive<Ticket>({
  sample: ticket, size: stage,
  guide: { id: "tickets", steps: [{ id: "show", label: "Choose a time", duration: "4s", scene: {} }] },
  render: ctx => poster(ctx.data, ctx.width, ctx.height),
});

export const replay = recordPath(picker, [
  { atSeconds: 0, data: { evening: false } },
  { atSeconds: 2, data: { evening: true } },
], { durationSeconds: 4, fps: 24 });
