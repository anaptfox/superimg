import type { TextMeasurer } from "../svg/measure.js";
import { h, isMediaElement } from "../tree/h.js";
import { layoutTree } from "../tree/layout.js";
import type { MediaElement, MediaLayout } from "../tree/node-types.js";
import { resolvePaint } from "../tree/svg-paint.js";
import { typographyForPaint } from "../tree/typography.js";
import { vector } from "../tree/vector.js";
import { isStructuredCodeProps, type CodeRun, type StructuredCodeProps } from "../tree/structured-code.js";
import { stringCellWidth } from "./wcwidth.js";

const opacityProps = (opacity?: number) => opacity === undefined ? {} : { opacity };
const radiusProps = (rx?: number) => rx === undefined ? {} : { rx };
const strokeProps = (stroke?: string, strokeWidth?: number) =>
  stroke === undefined ? {} : { stroke, ...(strokeWidth === undefined ? {} : { strokeWidth }) };

function baseline(
  size: number, lineHeight: number, family: string, weight: number,
  measurer: TextMeasurer | undefined,
) {
  const metrics = measurer?.measure("Mg", { fontSize: size, fontFamily: family, fontWeight: weight });
  return (lineHeight + (metrics?.ascent ?? size * 0.8) - (metrics?.descent ?? size * 0.2)) / 2;
}

function codeVector(
  p: StructuredCodeProps, box: MediaLayout, measurer: TextMeasurer | undefined,
): MediaElement[] {
  const padding = typeof p.pad === "number" ? { x: p.pad, y: p.pad } : p.pad;
  const left = padding?.left ?? padding?.x ?? 0;
  const top = padding?.top ?? padding?.y ?? 0;
  const lineHeight = p.fontSize * p.lineHeight;
  const weight = p.fontWeight ?? 400;
  const offset = baseline(p.fontSize, lineHeight, p.fontFamily, weight, measurer);
  const runs = (run: CodeRun) => h("tspan", {
    fill: run.color ?? p.foreground,
    "font-weight": run.bold ? 700 : weight,
    ...(run.italic ? { "font-style": "italic" } : {}),
    ...(run.underline || run.strikethrough
      ? { "text-decoration": [run.underline && "underline", run.strikethrough && "line-through"].filter(Boolean).join(" ") }
      : {}),
    ...(run.opacity === undefined ? {} : { "fill-opacity": run.opacity }),
  }, run.text);
  const text = (x: number, y: number, content: readonly CodeRun[], opacity?: number) =>
    h("text", {
      x, y: y + offset, "font-family": p.fontFamily, "font-size": p.fontSize,
      "font-weight": weight, "xml:space": "preserve",
      ...(opacity === undefined ? {} : { opacity }),
    }, ...content.map(runs));
  const overlays = (layer: "under" | "over") => [
    ...(p.rects ?? []).filter((rect) => (rect.layer ?? "under") === layer).flatMap((rect) => [
      vector.rect({
        x: rect.x, y: rect.y, width: rect.width, height: rect.height, ...radiusProps(rect.radius),
        fill: rect.fill ?? "none", ...strokeProps(rect.stroke, rect.strokeWidth), ...opacityProps(rect.opacity),
      }),
      ...(rect.borderLeft ? [vector.rect({
        x: rect.x, y: rect.y, width: rect.borderLeft.width, height: rect.height,
        fill: rect.borderLeft.color, ...opacityProps(rect.opacity),
      })] : []),
    ]),
    ...(p.paths ?? []).filter((path) => (path.layer ?? "under") === layer).map((path) => vector.path({
      d: path.d, fill: path.fill ?? "none", ...strokeProps(path.stroke, path.strokeWidth), ...opacityProps(path.opacity),
    })),
  ];
  const glyphs = p.tokens?.length
    ? p.tokens.map(({ opacity, ...token }) => vector.group({
        transform: { x: token.x + (token.tx ?? 0), y: token.y + (token.ty ?? 0), scale: token.scale ?? 1 },
        ...opacityProps(opacity),
      }, ...(token.background ? [vector.rect({
        width: stringCellWidth(token.text) * p.cellWidth, height: lineHeight, fill: token.background,
      })] : []), text(0, 0, [token])))
    : (p.lines ?? []).map((line) => {
        const x = p.gutter?.width ?? 0;
        let column = 0;
        const backgrounds = line.runs.flatMap((run) => {
          const start = column;
          column += stringCellWidth(run.text);
          return run.background && column > start ? [vector.rect({
            x: x + start * p.cellWidth, y: line.y, width: (column - start) * p.cellWidth,
            height: lineHeight, fill: run.background,
          })] : [];
        });
        return vector.group(opacityProps(line.opacity), ...backgrounds, text(x, line.y, line.runs));
      });
  const hits = (p.hitRegions ?? []).map(({ nodeId, actions, ...rect }) => h("rect", {
    ...rect, fill: "transparent", "pointer-events": "all", "data-si-node": nodeId,
    "data-si-actions": actions.join(" "),
    ...(actions.some((action) => ["hover", "focus", "scrub"].includes(action)) ? { tabindex: 0 } : {}),
    ...(actions.includes("scrub") ? { style: "touch-action:none" } : {}),
  }));
  const camera = p.camera ?? { x: 0, y: 0, zoom: 1 };
  return [
    vector.rect({ ...box, fill: p.background }),
    vector.group({ transform: { x: box.x + camera.x, y: box.y + camera.y, scale: camera.zoom } },
      vector.group({ transform: { x: left, y: top } },
        ...overlays("under"),
        ...(p.gutter?.cells ?? []).map((cell) =>
          text(0, cell.y, [{ text: cell.text, color: cell.color ?? p.gutter?.color ?? p.foreground }], cell.opacity ?? p.gutter?.opacity)),
        ...glyphs, ...overlays("over"), ...hits,
      ),
    ),
  ];
}

/** Project a laid-out code or terminal panel to native vector elements for a Scene part. */
export function projectPanelVector(
  artwork: MediaElement, width: number, height: number, measurer?: TextMeasurer,
): MediaElement {
  const root = layoutTree({ ...artwork, props: { ...artwork.props, x: 0, y: 0 } }, { width, height, ...(measurer === undefined ? {} : { measurer }) });
  const definitions: MediaElement[] = [];
  const visit = (node: MediaElement): MediaElement[] => {
    const box = node.layout;
    if (!box) return [];
    const paint = resolvePaint(node);
    if (node.type === "Text") {
      const type = typographyForPaint(node, width);
      const lineHeight = type.lineHeight * type.fontSize;
      const offset = baseline(type.fontSize, lineHeight, type.fontFamily, type.fontWeight, measurer);
      const anchor = type.textAlign === "center" ? "middle" : type.textAlign === "right" ? "end" : "start";
      const x = box.x + box.width * (anchor === "middle" ? 0.5 : anchor === "end" ? 1 : 0);
      return (type.lines ?? [node.children.join("")]).map((line, i) => vector.text({
        x, y: box.y + offset + i * lineHeight, anchor, size: type.fontSize,
        family: type.fontFamily, weight: type.fontWeight,
        ...(type.letterSpacing === undefined ? {} : { letterSpacing: type.letterSpacing }),
        fill: typeof node.props.color === "string" ? node.props.color : "#111827",
        ...opacityProps(paint.opacity),
      }, line));
    }
    const isCode = node.type === "Code" && isStructuredCodeProps(node.props);
    const children = isCode ? codeVector(node.props as StructuredCodeProps, box, measurer) : [
      ...(paint.fill ? [vector.rect({ ...box, ...radiusProps(paint.radius), fill: paint.fill })] : []),
      ...node.children.filter(isMediaElement).flatMap(visit),
    ];
    if (paint.border) children.push(vector.rect({
      ...box, ...radiusProps(paint.radius), fill: "none", stroke: paint.border.color, strokeWidth: paint.border.width,
    }));
    const needsClip = paint.clip || isCode;
    const clip = needsClip ? `panel-clip-${definitions.length}` : undefined;
    if (clip) definitions.push(vector.clip({ id: clip }, vector.rect({ ...box, ...radiusProps(paint.radius) })));
    return clip || paint.opacity !== undefined
      ? [vector.group({ ...(clip ? { clip } : {}), ...opacityProps(paint.opacity) }, ...children)]
      : children;
  };
  const contents = visit(root);
  return vector.group({}, ...(definitions.length ? [vector.defs(...definitions)] : []), ...contents);
}
