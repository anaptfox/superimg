import { studyPart } from "../study-part";
import { Frame, Image, video } from "@foxworth/superimg";

const paintings = [
  "sky", "far", "middle", "mist", "ground", "scarf", "traveler", "halo", "lantern", "flame", "arm",
] as const;

type Painting = (typeof paintings)[number];

const assets = Object.fromEntries(
  paintings.map((name) => [name, { url: `./assets/${name}.webp`, type: "image" as const }]),
);

const size = { width: 768, height: 432 };

export default video({
  size,
  duration: "4s",
  fps: 24,
  poster: "2.25s",
  assets,
  render(ctx) {
    const d = ctx.director({
      carry: "1.36s",
      wind: "0.52s",
      reach: "0.37s",
      shield: "0.53s",
      release: "0.74s",
      rest: "0.48s",
    });
    const drift = ctx.timeline.progress;
    const wind = d.tween(0, 1, { id: "gust-builds", during: "wind", easing: "easeInOutCubic" })
      - d.tween(0, 1, { id: "gust-dies", during: "release", easing: "easeOutCubic" });
    const cover = d.tween(0, 1, { id: "hand-raises", during: "reach", easing: "easeOutCubic" })
      - d.tween(0, 1, { id: "hand-lowers", during: "release", easing: "easeInOutCubic" });
    const gait = d.tween(0, 1, { id: "carry-step", during: "carry", easing: "easeOutCubic" });
    const gustFlutter = Math.sin(drift * Math.PI * 43);
    const breath = Math.sin(drift * Math.PI * 7);
    const x = 460 - 12 * gait + 2 * cover;
    const y = 151 - Math.sin(gait * Math.PI * 3) * (1 - gait) * 4 + 2 * cover;
    const lampSwing = (1 - cover) * (2 * breath + wind * 5);
    const flameFlicker = 1 + (1 - cover) * wind * (gustFlutter * 0.26 - 0.33) + breath * 0.06;

    function paint(
      name: Painting,
      x: number,
      y: number,
      width: number,
      height: number,
      style: NonNullable<Parameters<typeof Image>[0]["style"]> = {},
    ) {
      return Image({
        id: name,
        ...studyPart("painterly", name, "paint"),
        src: ctx.asset(name),
        x,
        y,
        width,
        height,
        fit: "fill",
        style,
      });
    }

    return Frame({ id: "hillside", ...size, overflow: "hidden" },
      paint("sky", -32 + 2 * drift, -9, 832, 456),
      paint("far", -32 + 4 * drift, -11, 832, 456),
      paint("middle", -33 + 9 * drift, -11, 832, 456),
      paint("mist", -43 + 13 * drift + 24 * wind, -13, 832, 456, { opacity: 0.7 + 0.25 * wind }),
      paint("ground", -43 + 18 * drift, -12, 832, 456),
      Frame({ id: "traveler-performance", x, y, width: 180, height: 180, overflow: "visible" },
        paint("scarf", 77, 38, 97, 42, {
          transform: `rotate(${5 - 17 * wind + gustFlutter * (1.2 + 4 * wind)}deg) scaleX(${0.53 + 0.46 * wind})`,
          transformOrigin: "5% 28%",
        }),
        paint("traveler", 0, 0, 145, 180, {
          transform: `rotate(${-3.5 * cover + breath * 0.4}deg)`,
          transformOrigin: "48% 97%",
        }),
        paint("halo", -39 + lampSwing, 55, 124, 100, {
          opacity: 0.61 + 0.19 * flameFlicker,
        }),
        Frame({
          id: "hanging-lantern",
          x: 9,
          y: 86,
          width: 32,
          height: 46,
          origin: "50% 0%",
          style: { transform: `rotate(${lampSwing * 2}deg)` },
        },
          paint("lantern", 0, 0, 32, 46),
          paint("flame", 10 + (1 - cover) * wind * 2, 15, 12, 20, {
            transform: `scaleY(${flameFlicker}) rotate(${wind * (1 - cover) * -19}deg)`,
            transformOrigin: "50% 86%",
          }),
        ),
        paint("arm", 49, 44, 56, 72, {
          transform: `rotate(${94 * cover + (1 - cover) * breath * 2}deg)`,
          transformOrigin: "35.7% 25%",
        }),
      ),
    );
  },
});
