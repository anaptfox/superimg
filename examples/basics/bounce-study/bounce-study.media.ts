import { Frame } from "@foxworth/superimg";
import { study } from "@foxworth/superimg/interactive";

export default study({
  id: "bounce-weight",
  size: { width: 640, height: 360 },
  duration: "1.5s",
  trials: [
    { id: "two", label: "2 inbetweens", stimulus: 2 },
    { id: "eight", label: "8 inbetweens", stimulus: 8 },
  ],
  shuffle: "bounce-weight-1",
  blind: true,
  ask: {
    prompt: "How heavy did the ball look?",
    choices: ["Light", "Medium", "Heavy"],
  },
  reveal: (trial) => `This bounce used ${trial.stimulus} inbetweens.`,
  render(ctx, inbetweens) {
    const flight = ctx.director({ flight: "80%", settle: "20%" }).in("flight");
    const intervals = inbetweens + 1;
    const sample = Math.floor(flight * intervals) / intervals;
    const rise = 4 * sample * (1 - sample) * 176;
    return Frame({ width: "fill", height: "fill", fill: "#121d33" },
      Frame({ x: 100, y: 292, width: 440, height: 3, fill: "#8195b5" }),
      Frame({ x: 287, y: 226 - rise, width: 66, height: 66, radius: 33, fill: "#f9c65d" }),
    );
  },
});
