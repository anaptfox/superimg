import { itemTiming } from "../../_item-timing.js";
import {
  define,
  Fill,
  Frame,
  googleFont,
  layoutTimeline,
  Stack,
  Text,
  Vector,
  vector,
  type MediaMotionValue,
  type MediaNode,
  type RenderContext,
} from "@foxworth/superimg";

export interface ClaudeMessage {
  id: string;
  text: string;
  role: "user" | "assistant";
}

export interface ClaudeData extends Record<string, unknown> {
  messages: ClaudeMessage[];
  model: "claude-4-opus" | "claude-4-sonnet" | "claude-3.5-sonnet";
  theme: "dark" | "light";
  timingPreset: "rapid" | "natural" | "dramatic";
  showHeader: boolean;
  showThinkingIndicator: boolean;
}

const FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

function messageWeight(text: string): number {
  return Math.max(1.2, text.length / 45);
}

function estimateChatTimeline(data: ClaudeData) {
  const pace =
    data.timingPreset === "rapid" ? 0.85 : data.timingPreset === "dramatic" ? 1.25 : 1;
  const weights = data.messages.map((m) => messageWeight(m.text));
  const messagesS = Math.max(2, weights.reduce((a, w) => a + w, 0) * 1.55 * pace);
  const holdS = Math.max(1.6, messagesS / 9);
  return layoutTimeline({ messages: messagesS, hold: holdS });
}

function slideFade(y: number, opacity: number): MediaMotionValue {
  return {
    y,
    opacity,
    phase: "steady",
    style: `opacity:${opacity};transform:translateY(${y}px)`,
  };
}

export default define<ClaudeData>({
  sample: {
    messages: [
      { id: "1", text: "What's the best way to learn programming?", role: "user" },
      {
        id: "2",
        text: "Start with a project you care about. The motivation to build something real will carry you through the frustrating parts.",
        role: "assistant",
      },
    ],
    model: "claude-4-sonnet",
    theme: "light",
    timingPreset: "natural",
    showHeader: true,
    showThinkingIndicator: true,
  },
  config: {
    width: 1920,
    height: 1080,
    fps: 30,
    duration: "8s", // AST fallback; resolve() overrides
    fonts: [googleFont("Inter:wght@400;500;600")],
  },
  resolve({ data }) {
    const { totalSeconds, phases } = estimateChatTimeline(data);
    return { duration: `${totalSeconds}s`, phases };
  },
  render(ctx: RenderContext<ClaudeData>) {
    const { std, width, height, data, timeline } = ctx;
    const {
      messages,
      model,
      theme,
      timingPreset,
      showHeader,
      showThinkingIndicator,
    } = data;

    const msgCount = messages.length;
    const seqEnter = timingPreset === "rapid" ? 0.25 : timingPreset === "dramatic" ? 0.45 : 0.35;
    const { phases } = estimateChatTimeline(data);
    const t = ctx.director(phases);
    const weights = messages.map((m) => messageWeight(m.text));
    const stk = itemTiming(weights, t.in("messages"), { lead: 0.05, trail: 0.05, enter: seqEnter });

    const THEME =
      theme === "dark"
        ? {
            bg: "#1a1a1a",
            userBg: "#2d2d2d",
            text: "#f5f5f5",
            mutedText: "#a0a0a0",
            accent: "#D97757",
            border: "#3d3d3d",
            headerBg: "#1a1a1a",
            inputBg: "#2d2d2d",
          }
        : {
            bg: "#FAF9F5",
            userBg: "#F0EDE6",
            text: "#1a1a1a",
            mutedText: "#6b6b6b",
            accent: "#D97757",
            border: "#E5E2DB",
            headerBg: "#FAF9F5",
            inputBg: "#F0EDE6",
          };

    const baseFontSize = Math.min(width, height) * 0.03;
    const headerHeight = showHeader ? height * 0.08 : 0;
    const footerHeight = height * 0.1;
    const contentPadding = width * 0.06;
    const maxContentWidth = Math.min(width * 0.85, Math.max(680, Math.round(width * 0.48)));
    const logoSize = baseFontSize * 1.4;
    const assistantGap = baseFontSize * 0.6;
    const assistantTextWidth = Math.max(120, maxContentWidth - logoSize - assistantGap);
    const userBubbleMaxText = Math.max(120, maxContentWidth * 0.8 - baseFontSize * 2);

    const claudeLogo = (id?: string) =>
      Frame(
        {
          ...(id ? { id } : {}),
          width: logoSize,
          height: logoSize,
          radius: logoSize * 0.3,
          fill: THEME.accent,
        },
        Stack(
          { width: logoSize, height: logoSize, align: "center", justify: "center" },
          Vector(
            {
              width: logoSize * 0.6,
              height: logoSize * 0.6,
              viewBox: { x: 0, y: 0, width: 24, height: 24 },
            },
            vector.path({
              d: "M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5",
              fill: "#ffffff",
            }),
          ),
        ),
      );

    function renderThinkingIndicator(progress: number): MediaNode {
      const shimmerPos = (progress * 200) % 100;

      return Stack(
        {
          id: "thinking-indicator",
          direction: "row",
          width: maxContentWidth,
          height: Math.round(logoSize + baseFontSize),
          align: "center",
          gap: baseFontSize * 0.6,
          pad: { y: baseFontSize * 0.5 },
        },
        claudeLogo(),
        Frame(
          {
            width: baseFontSize * 6,
            height: baseFontSize * 0.3,
            radius: baseFontSize * 0.15,
            overflow: "hidden",
          },
          Fill({
            gradient: {
              kind: "linear",
              angle: 90,
              stops: [
                `${THEME.border} 0%`,
                `${THEME.accent} ${shimmerPos.toFixed(1)}%`,
                `${THEME.border} 100%`,
              ],
            },
          }),
        ),
      );
    }

    const messageNodes: MediaNode[] = [];
    let currentThinkingNode: MediaNode | null = null;

    for (let i = 0; i < msgCount; i++) {
      const msg = messages[i]!;
      const item = stk[i]!;
      if (item.state === "hidden") continue;

      const isAssistant = msg.role === "assistant";

      if (isAssistant) {
        if (showThinkingIndicator && item.slot < 0.5) {
          currentThinkingNode = renderThinkingIndicator(item.slot * 2);
          continue;
        }

        // `enter` only describes arrival. `slot` keeps advancing after the
        // stack item is revealed, leaving time for thinking, typing, and reading.
        const typeP = std.interpolate(item.slot, [showThinkingIndicator ? 0.5 : 0, 0.9], [0, 1]);
        if (typeP <= 0) continue;

        const { visible: displayText, typing } = std.text.type(msg.text, typeP);
        const showCursor = typing && std.text.cursor(timeline.seconds, 2);
        const opacity = item.state === "entering" ? item.enter : 1;

        const textNode = showCursor
          ? Text({
              fontFamily: FONT,
              size: baseFontSize,
              lineHeight: 1.6,
              color: THEME.text,
              maxWidth: assistantTextWidth,
              runs: [
                { text: displayText, color: THEME.text },
                { text: "|", color: THEME.accent },
              ],
            })
          : Text(
              {
                fontFamily: FONT,
                size: baseFontSize,
                lineHeight: 1.6,
                color: THEME.text,
                maxWidth: assistantTextWidth,
              },
              displayText,
            );

        messageNodes.push(
          Stack(
            {
              id: `msg-${msg.id}`,
              direction: "row",
              width: maxContentWidth,
              align: "start",
              gap: assistantGap,
              pad: { y: baseFontSize * 0.8 },
              opacity,
            },
            claudeLogo(),
            Frame({ width: assistantTextWidth }, textNode),
          ),
        );
      } else {
        const opacity = item.enter;
        const translateY =
          item.state === "entering"
            ? std.interpolate(item.enter, [0, 1], [10, 0], "easeOutCubic")
            : 0;

        messageNodes.push(
          Stack(
            {
              id: `msg-${msg.id}`,
              direction: "row",
              width: maxContentWidth,
              justify: "end",
              pad: { y: baseFontSize * 0.5 },
              motion: slideFade(translateY, opacity),
            },
            Frame(
              {
                fill: THEME.userBg,
                radius: baseFontSize * 1.2,
                pad: { x: baseFontSize, y: baseFontSize * 0.7 },
              },
              Text(
                {
                  fontFamily: FONT,
                  size: baseFontSize,
                  lineHeight: 1.5,
                  color: THEME.text,
                  maxWidth: userBubbleMaxText,
                },
                msg.text,
              ),
            ),
          ),
        );
      }
    }

    const modelDisplay =
      model === "claude-4-opus"
        ? "Claude 4 Opus"
        : model === "claude-4-sonnet"
          ? "Claude 4 Sonnet"
          : "Claude 3.5 Sonnet";

    const chevronDown = Vector(
      {
        width: baseFontSize * 0.45,
        height: baseFontSize * 0.45,
        viewBox: { x: 0, y: 0, width: 12, height: 12 },
      },
      vector.path({ d: "M2 4L6 8.5L10 4Z", fill: THEME.mutedText }),
    );

    const headerNode = showHeader
      ? Frame(
          { id: "header", x: 0, y: 0, width, height: headerHeight, fill: THEME.headerBg },
          Stack(
            {
              direction: "row",
              width,
              height: headerHeight,
              align: "center",
              justify: "space-between",
              pad: { x: contentPadding },
            },
            Stack(
              { direction: "row", height: logoSize, align: "center", gap: baseFontSize * 0.5 },
              claudeLogo("header-logo"),
              Text(
                {
                  fontFamily: FONT,
                  size: baseFontSize * 1.1,
                  weight: 600,
                  color: THEME.text,
                },
                "Claude",
              ),
            ),
            Stack(
              {
                direction: "row",
                height: Math.round(baseFontSize * 1.75),
                align: "center",
                gap: baseFontSize * 0.35,
                fill: THEME.userBg,
                radius: baseFontSize * 0.5,
                pad: { x: baseFontSize * 0.6, y: baseFontSize * 0.3 },
              },
              Text(
                {
                  fontFamily: FONT,
                  size: baseFontSize * 0.8,
                  color: THEME.mutedText,
                },
                modelDisplay,
              ),
              chevronDown,
            ),
          ),
          Frame({ x: 0, y: headerHeight - 1, width, height: 1, fill: THEME.border }),
        )
      : null;

    const sendButtonSize = baseFontSize * 1.5;
    const sendArrow = Vector(
      {
        width: baseFontSize * 0.8,
        height: baseFontSize * 0.8,
        viewBox: { x: 0, y: 0, width: 16, height: 16 },
      },
      vector.path({
        d: "M8 12.5V3.5M8 3.5L4.5 7M8 3.5L11.5 7",
        fill: "none",
        stroke: "#ffffff",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      }),
    );

    const footerNode = Frame(
      {
        id: "footer",
        x: 0,
        y: height - footerHeight,
        width,
        height: footerHeight,
        fill: THEME.bg,
      },
      Stack(
        {
          direction: "row",
          width,
          height: footerHeight,
          align: "center",
          justify: "center",
          pad: { x: contentPadding },
        },
        Stack(
          {
            direction: "row",
            width: maxContentWidth,
            height: Math.round(sendButtonSize + baseFontSize * 1.15),
            align: "center",
            justify: "space-between",
            fill: THEME.inputBg,
            border: `1px solid ${THEME.border}`,
            radius: baseFontSize * 1.5,
            pad: { x: baseFontSize, y: baseFontSize * 0.5 },
          },
          Text(
            {
              fontFamily: FONT,
              size: baseFontSize * 0.9,
              color: THEME.mutedText,
            },
            "Reply to Claude...",
          ),
          Frame(
            {
              width: sendButtonSize,
              height: sendButtonSize,
              radius: baseFontSize * 0.4,
              fill: THEME.accent,
            },
            Stack(
              { width: sendButtonSize, height: sendButtonSize, align: "center", justify: "center" },
              sendArrow,
            ),
          ),
        ),
      ),
    );

    const messagesAreaH = Math.max(0, height - headerHeight - footerHeight);
    const columnX = Math.round((width - maxContentWidth) / 2);

    return Frame(
      {
        id: "claude-conversation",
        width,
        height,
        fill: THEME.bg,
        overflow: "hidden",
      },
      headerNode,
      Frame(
        {
          id: "messages-viewport",
          x: columnX,
          y: headerHeight,
          width: maxContentWidth,
          height: messagesAreaH,
          overflow: "hidden",
        },
        Stack(
          {
            direction: "column",
            width: maxContentWidth,
            height: messagesAreaH,
            justify: "end",
            pad: { y: baseFontSize },
          },
          ...messageNodes,
          currentThinkingNode,
        ),
      ),
      footerNode,
    );
  },
});
