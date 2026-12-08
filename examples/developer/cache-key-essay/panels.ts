import { Frame, Text, vector } from "@foxworth/superimg";
import { layout, type CodeFold } from "@foxworth/superimg/code";
import { firstTitle, type LessonStep } from "./lesson.mts";

export const stage = { width: 1280, height: 720 };
export const paper = "#101827";
export const ink = "#E3ECFE";

export function panel(
  fence: LessonStep, width: number, height: number, ttl: number,
  options: { live?: boolean; measurer?: Parameters<typeof layout>[1]["measurer"] } = {},
) {
  const fontSize = Math.round(width * 0.026);
  const common = {
    id: `snippet-${fence.id}`, width, height, fontSize,
    ...(options.measurer === undefined ? {} : { measurer: options.measurer }),
  };
  if (fence.language === "terminal") return layout({ text: fence.source, title: "verify-cache.mjs" }, {
    ...common, chrome: "window",
  });
  const folds: CodeFold[] = fence.fold ? [{ id: "details", startLine: fence.fold[0], endLine: fence.fold[1], open: 0 }] : [];
  return layout({
    code: fence.source, lang: "typescript", theme: "midnight",
    ...(fence.focus !== undefined ? { focus: fence.focus } : {}),
    folds,
    ...(fence.id === "expire" ? {
      params: {
        ttl: {
          value: ttl, range: [30, 300], color: "#89B4FA", semanticId: "lifetime",
        },
      },
    } : {}),
  }, {
    ...common, chrome: "window", lineNumbers: true, semanticHits: options.live ?? false,
  });
}

export function essayFrame(
  width: number, height: number, title: string, content: ReturnType<typeof panel>["artwork"],
  note?: string,
) {
  const inset = Math.round(width * 0.07);
  return Frame({ id: "essay", width, height, fill: paper },
    Frame({ x: inset, y: height * 0.08, width: width - 2 * inset },
      Text({ size: width * 0.039, weight: 700, color: ink }, title)),
    Frame({ x: inset, y: height * 0.22, width: width - 2 * inset }, content),
    ...(note ? [Frame({ x: inset, y: height * 0.83, width: width - 2 * inset },
      Text({ size: width * 0.021, color: "#ACBDD9" }, note))] : []),
  );
}

export function filmPanel(fence: LessonStep, caption: string) {
  const result = panel(fence, 1100, 380, 90);
  return [
    vector.text({ x: 90, y: 102, size: 48, weight: 700, fill: ink }, firstTitle),
    vector.group({ transform: { x: 90, y: 158 } }, result.toVisualFrame().parts[0]!.content),
    vector.text({ x: 90, y: 645, size: 27, fill: "#ACBDD9" }, caption),
  ];
}
