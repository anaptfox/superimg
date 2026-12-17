import { itemTiming } from "../../_item-timing.js";
import {
  define,
  Fill,
  Frame,
  googleFont,
  Image,
  layoutTimeline,
  Stack,
  Text,
  Vector,
  vector,
  type MediaMotionValue,
  type MediaNode,
  type RenderContext,
} from "@foxworth/superimg";

export interface Reaction {
  emoji: string;
  sender: "user" | "contact";
}

export interface Message {
  id: string;
  text: string;
  sender: "user" | "contact";
  typingHesitation?: boolean;
  reactions?: Reaction[];
}

export interface iMessageData extends Record<string, unknown> {
  contactName: string;
  contactAvatar?: string;
  messages: Message[];
  theme: "light" | "dark";
  timingPreset: "rapid" | "natural" | "dramatic";
  showHeader: boolean;
  showTypingIndicator: boolean;
}

const FONT = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

function messageWeight(m: Message): number {
  const base = Math.max(1.2, m.text.length / 40);
  return base + (m.typingHesitation ? 0.6 : 0);
}

function estimateIMessageTimeline(data: iMessageData) {
  const pace =
    data.timingPreset === "rapid" ? 0.85 : data.timingPreset === "dramatic" ? 1.25 : 1;
  const weights = data.messages.map(messageWeight);
  const messagesS = Math.max(3, weights.reduce((a, w) => a + w, 0) * 1.7 * pace);
  const holdS = Math.max(1.6, messagesS / 9);
  return layoutTimeline({ messages: messagesS, hold: holdS });
}

export default define<iMessageData>({
  sample: {
    contactName: "Alex",
    messages: [
      { id: "1", text: "Hey, did you see SuperImg?", sender: "contact" },
      { id: "2", text: "You can render HTML templates straight to MP4", sender: "contact" },
      { id: "3", text: "Just shipped my first dev reel with it", sender: "user" },
    ],
    theme: "light",
    timingPreset: "natural",
    showHeader: true,
    showTypingIndicator: true,
  },
  config: {
    width: 1920,
    height: 1080,
    fps: 30,
    duration: "11.4s", // AST fallback; resolve() overrides
    fonts: [googleFont("Inter:wght@400;500;600")],
  },
  resolve({ data }) {
    const { totalSeconds, phases } = estimateIMessageTimeline(data);
    return { duration: `${totalSeconds}s`, phases };
  },
  render(ctx: RenderContext<iMessageData>) {
    const { std, width, height, data } = ctx;
    const {
      contactName,
      contactAvatar,
      messages,
      theme,
      timingPreset,
      showHeader,
      showTypingIndicator,
    } = data;

    const msgCount = messages.length;
    const seqEnter = timingPreset === "rapid" ? 0.25 : timingPreset === "dramatic" ? 0.45 : 0.35;
    const { phases } = estimateIMessageTimeline(data);
    const t = ctx.director(phases);
    const weights = messages.map(messageWeight);
    const stk = itemTiming(weights, t.in("messages"), { lead: 0.05, trail: 0.05, enter: seqEnter });

    const THEME =
      theme === "dark"
        ? {
            bg: "#000000",
            headerBg: "#1C1C1E",
            userTop: "#007AFF",
            userBottom: "#0066DD",
            userText: "#ffffff",
            contactBubble: "#3A3A3C",
            contactText: "#ffffff",
            headerText: "#ffffff",
            mutedText: "#8E8E93",
            inputBg: "#1C1C1E",
            inputBorder: "#38383A",
            sendBtnBg: "#38383A",
            reactionBg: "#2C2C2E",
          }
        : {
            bg: "#ffffff",
            headerBg: "#F6F6F6",
            userTop: "#007AFF",
            userBottom: "#0066DD",
            userText: "#ffffff",
            contactBubble: "#E9E9EB",
            contactText: "#000000",
            headerText: "#000000",
            mutedText: "#8E8E93",
            inputBg: "#FFFFFF",
            inputBorder: "#C6C6C8",
            sendBtnBg: "#E5E5EA",
            reactionBg: "#ffffff",
          };

    const baseFontSize = Math.min(width, height) * 0.032;
    const headerHeight = showHeader ? height * 0.08 : 0;
    const footerHeight = height * 0.075;
    const chatPadding = width * 0.04;
    const bubbleMaxWidth = width * 0.75;
    const bubbleMaxText = Math.max(120, bubbleMaxWidth - baseFontSize * 2);
    const messageGap = baseFontSize * 0.8;

    function renderTypingIndicator(progress: number): MediaNode {
      const dotSize = baseFontSize * 0.4;
      const bounceOffsets = [0, 0.2, 0.4];
      const maxBounce = 5;

      const dots = bounceOffsets.map((offset) => {
        const dotProgress = (progress * 3 + offset) % 1;
        const bounce = Math.sin(dotProgress * Math.PI) * maxBounce;
        return Frame(
          { width: dotSize, height: dotSize + maxBounce },
          Frame({
            x: 0,
            y: maxBounce - bounce,
            width: dotSize,
            height: dotSize,
            radius: dotSize / 2,
            fill: THEME.mutedText,
          }),
        );
      });

      return Stack(
        {
          id: "typing-indicator",
          direction: "row",
          width,
          justify: "start",
          pad: { left: chatPadding },
        },
        Stack(
          {
            direction: "row",
            height: Math.round(baseFontSize * 2.1),
            align: "center",
            gap: dotSize * 0.5,
            fill: THEME.contactBubble,
            radius: baseFontSize,
            pad: { x: baseFontSize, y: baseFontSize * 0.6 },
          },
          ...dots,
        ),
      );
    }

    function bubbleMotion(enterProgress: number): MediaMotionValue {
      const scale = std.interpolate(enterProgress, [0, 1], [0.3, 1], "easeOutBack");
      const y = std.interpolate(enterProgress, [0, 1], [20, 0], "easeOutCubic");
      const opacity = std.interpolate(Math.min(enterProgress * 2, 1), [0, 1], [0, 1], "linear");
      return {
        y,
        scale,
        opacity,
        phase: "steady",
        style: `opacity:${opacity};transform:translateY(${y}px) scale(${scale})`,
      };
    }

    const messageNodes: MediaNode[] = [];
    let currentTypingNode: MediaNode | null = null;

    for (let i = 0; i < msgCount; i++) {
      const msg = messages[i]!;
      const item = stk[i]!;
      if (item.state === "hidden") continue;

      const isUser = msg.sender === "user";

      if (!isUser && showTypingIndicator && item.slot < 0.5) {
        const typingProgress = item.slot * 2;
        if (msg.typingHesitation) {
          const showTyping = typingProgress < 0.3 || typingProgress > 0.55;
          if (showTyping) {
            const adjustedProgress =
              typingProgress < 0.3
                ? typingProgress / 0.3
                : Math.min(((typingProgress - 0.55) / 0.45) * 1.3, 1);
            currentTypingNode = renderTypingIndicator(adjustedProgress);
          }
        } else {
          currentTypingNode = renderTypingIndicator(typingProgress);
        }
        continue;
      }

      // A revealed stack item still has sub-beats left in its slot.
      const bubbleP =
        isUser || !showTypingIndicator
          ? item.enter
          : std.interpolate(item.slot, [0.5, 0.75], [0, 1]);
      if (bubbleP <= 0) continue;

      const textNode = Text(
        {
          fontFamily: FONT,
          size: baseFontSize,
          lineHeight: 1.35,
          color: isUser ? THEME.userText : THEME.contactText,
          maxWidth: bubbleMaxText,
        },
        msg.text,
      );

      const bubbleNode = isUser
        ? Frame(
            { radius: baseFontSize, overflow: "hidden" },
            Fill({
              gradient: {
                kind: "linear",
                angle: 180,
                stops: [`${THEME.userTop} 0%`, `${THEME.userBottom} 100%`],
              },
            }),
            Frame({ pad: { x: baseFontSize, y: baseFontSize * 0.7 } }, textNode),
          )
        : Frame(
            {
              fill: THEME.contactBubble,
              radius: baseFontSize,
              pad: { x: baseFontSize, y: baseFontSize * 0.7 },
            },
            textNode,
          );

      const reactionRow =
        msg.reactions && msg.reactions.length > 0
          ? Stack(
              {
                direction: "row",
                gap: baseFontSize * 0.25,
                pad: { top: baseFontSize * 0.15 },
              },
              ...msg.reactions.map((r) =>
                Frame(
                  {
                    fill: THEME.reactionBg,
                    radius: baseFontSize * 0.8,
                    pad: { x: baseFontSize * 0.35, y: baseFontSize * 0.15 },
                    shadow: { offsetX: 0, offsetY: 1, blur: 3, color: "rgba(0,0,0,0.2)" },
                  },
                  Text(
                    { fontFamily: FONT, size: baseFontSize * 0.85, color: THEME.contactText },
                    r.emoji,
                  ),
                ),
              ),
            )
          : null;

      messageNodes.push(
        Stack(
          {
            id: `msg-${msg.id}`,
            direction: "row",
            width,
            justify: isUser ? "end" : "start",
            pad: { x: chatPadding, bottom: messageGap },
          },
          Stack(
            {
              direction: "column",
              align: "start",
              motion: bubbleMotion(bubbleP),
              origin: isUser ? "bottom right" : "bottom left",
            },
            bubbleNode,
            reactionRow,
          ),
        ),
      );
    }

    const avatarSize = baseFontSize * 2;
    const avatarNode = contactAvatar
      ? Frame(
          { width: avatarSize, height: avatarSize, radius: avatarSize / 2, overflow: "hidden" },
          Image({ width: avatarSize, height: avatarSize, src: contactAvatar, alt: contactName, fit: "cover" }),
        )
      : Frame(
          { width: avatarSize, height: avatarSize, radius: avatarSize / 2, overflow: "hidden" },
          Fill({
            gradient: {
              kind: "linear",
              angle: 135,
              stops: ["#A8A8AA 0%", "#8E8E93 100%"],
            },
          }),
          Stack(
            { width: avatarSize, height: avatarSize, align: "center", justify: "center" },
            Text(
              {
                fontFamily: FONT,
                size: baseFontSize * 0.9,
                weight: 600,
                color: "#ffffff",
                align: "center",
              },
              contactName.charAt(0).toUpperCase(),
            ),
          ),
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
              justify: "center",
              gap: baseFontSize * 0.5,
            },
            avatarNode,
            Text(
              {
                fontFamily: FONT,
                size: baseFontSize * 0.95,
                weight: 600,
                color: THEME.headerText,
              },
              contactName,
            ),
          ),
        )
      : null;

    const sendBtnSize = baseFontSize * 1.5;
    const inputHeight = baseFontSize * 2.1;
    const sendArrow = Vector(
      {
        width: baseFontSize * 0.85,
        height: baseFontSize * 0.85,
        viewBox: { x: 0, y: 0, width: 16, height: 16 },
      },
      vector.path({
        d: "M8 12.5V3.5M8 3.5L4.5 7M8 3.5L11.5 7",
        fill: "none",
        stroke: THEME.mutedText,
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
          pad: { x: baseFontSize * 0.5 },
        },
        Stack(
          {
            direction: "row",
            width: width - baseFontSize,
            height: inputHeight,
            align: "center",
            justify: "space-between",
            fill: THEME.inputBg,
            border: `1px solid ${THEME.inputBorder}`,
            radius: inputHeight / 2,
            pad: { left: baseFontSize * 0.7, right: baseFontSize * 0.35 },
          },
          Text(
            {
              fontFamily: FONT,
              size: baseFontSize * 0.95,
              color: THEME.mutedText,
            },
            "iMessage",
          ),
          Frame(
            {
              width: sendBtnSize,
              height: sendBtnSize,
              radius: sendBtnSize / 2,
              fill: THEME.sendBtnBg,
            },
            Stack(
              { width: sendBtnSize, height: sendBtnSize, align: "center", justify: "center" },
              sendArrow,
            ),
          ),
        ),
      ),
    );

    const messagesAreaH = Math.max(0, height - headerHeight - footerHeight);

    return Frame(
      {
        id: "imessage-conversation",
        width,
        height,
        fill: THEME.bg,
        overflow: "hidden",
      },
      headerNode,
      Frame(
        {
          id: "messages-viewport",
          x: 0,
          y: headerHeight,
          width,
          height: messagesAreaH,
          overflow: "hidden",
        },
        Stack(
          {
            direction: "column",
            width,
            height: messagesAreaH,
            justify: "end",
            pad: { bottom: baseFontSize },
          },
          ...messageNodes,
          currentTypingNode,
        ),
      ),
      footerNode,
    );
  },
});
