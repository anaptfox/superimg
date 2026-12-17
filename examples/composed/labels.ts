import { Frame, Text } from "@foxworth/superimg";

/** Position a line by its parent box so Web and native use the same text origin. */
export function label(
  text: string,
  box: { x: number; y: number; width: number; height?: number },
  style: { size: number; color: string; weight?: number; letterSpacing?: number; align?: "left" | "center" | "right" },
) {
  return Frame(
    { height: Math.ceil(style.size * 1.2), ...box },
    Text({ fontFamily: "system-ui", weight: 700, ...style }, text),
  );
}
