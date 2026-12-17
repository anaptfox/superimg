import { Frame, video } from "@foxworth/superimg";
import { Pixels } from "@foxworth/superimg/pixel";
import { H, W, colors, lighting, paint } from "./ocean";

export default video({
  size: { width: 1280, height: 720 },
  fps: 24,
  duration: "42s",
  poster: "16.5s",
  audio: {
    id: "score",
    src: "./assets/score.wav",
    role: "music",
    duration: "42s",
  },
  render(ctx) {
    const director = ctx.director({
      eye: "3s",
      reveal: "8s",
      freeze: "9s",
      dive: "2.5s",
      beneath: "8s",
      return: "11.5s",
    });
    const t = ctx.time.seconds;
    const grid = { width: W, height: H, scale: 4 };
    const sea = Pixels(ctx, {
      ...grid,
      id: "ocean",
      director,
      palette: lighting(t),
      names: colors.names,
      render(p) {
        paint(p, p.data, p.time.seconds, p.time.pauseDuring("freeze").seconds);
      },
    });
    // Keep typography outside the protected ocean. It can change throughout the hold.
    const captions = Pixels(ctx, {
      ...grid,
      id: "type",
      director,
      palette: ["transparent", "#080f26", "#fff6d9", "#ffda72"],
      render({ draw }) {
        function say(text: string, y = 159, ink = 2) {
          const width = draw.measureText(text);
          draw.rect(Math.round((W - width) / 2) - 6, y - 4, width + 12, 15, 1);
          draw.text(160, y, text, ink, { align: "center" });
        }
        switch (director.active) {
          case "eye":
            if (t > 0.22 && t < 2.12) say("ONE PIXEL.", 125, 3);
            break;
          case "reveal":
            if (t > 3.8 && t < 6.45) say("THE GLINT IN HER EYE.");
            if (t > 8.2) say("HOW MANY WHALES DO YOU SEE?", 10);
            break;
          case "freeze":
            if (t < 13.5) say("FREEZE ALL 57,600 CELLS.", 10);
            else if (t < 16.2) say("CHANGE ONLY THE COLORS.", 10);
            else if (t > 16.55) say("HER CALF WAS THERE ALL ALONG.", 10, 3);
            break;
          case "beneath":
            if (t > 26.6 && t < 29.9) say("TWO WHALES. ONE SHARED LIGHT.", 154);
            break;
          case "return":
            if (t > 31.4 && t < 34.8) say("LOOK AT THE MAST.", 10);
            if (t > 35 && t < 37.9) say("THE SAME LIGHT.", 154);
            if (t > 38.65) {
              draw.text(160, 124, "AFTERGLOW", 3, {
                align: "center",
                scale: 2,
              });
              draw.text(160, 147, "SUPERIMG", 2, { align: "center" });
            }
        }
      },
    });
    return Frame({ width: ctx.width, height: ctx.height }, sea, captions);
  },
});
