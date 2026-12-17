import { describe, expect, it } from "vitest";
import { applyTemplateResolve } from "../packages/superimg-core/src/index";
import { renderTemplateFrame } from "../packages/superimg-core/src/rendering/render-frame";
import { createPreparedStdlibForTemplate } from "../packages/superimg-core/src/shared/stdlib-capabilities";
import { checkNativePortability, lowerDisplayList } from "../packages/superimg-stdlib/src/tree/index";
import race from "./data/bar-race/bar-race.media";
import stats from "./data/stats-card/stats-card.media";
import timeline from "./data/timeline/timeline.media";
import contributors from "./data/contributors/contributors.media";
import meetup from "./events/meetup-announcement/meetup-announcement.media";
import medal from "./events/member-of-month/member-of-month.media";
import story from "./composed/story-kit/parts/opener.media";
import schedule from "./data/schedule/schedule.media";
import tierList from "./data/tier-list/tier-list.media";
import wrapped from "./developer/github-wrapped/github-wrapped.media";
import trace from "./developer/http-trace/http-trace.media";
import countdown from "./marketing/countdown/countdown.media";
import spotlight from "./marketing/http-spotlight/http-spotlight.media";
import lockup from "./marketing/lockup-tour/lockup-tour.media";
import tweet from "./social/tweet/tweet.media";
import fourier from "./vector/wow-demo/wow-demo.media";

const catalog = { race, stats, timeline, contributors, meetup, medal, story, schedule, tierList, wrapped, trace, countdown, spotlight, lockup, tweet, fourier };
type Media = (typeof catalog)[keyof typeof catalog];

async function sample(media: Media, data: Record<string, unknown> = {}) {
  const resolved = await applyTemplateResolve(media as Parameters<typeof applyTemplateResolve>[0], { data });
  const { template } = resolved;
  const { width = 1920, height = 1080 } = template.config ?? {};
  const preparedStdlib = await createPreparedStdlibForTemplate(template);
  return (progress: number) => {
    const { tree } = renderTemplateFrame({
      template, data: resolved.data, progress, composite: false, preparedStdlib,
    });
    expect(checkNativePortability(tree!, { ...template.config, background: typeof template.config?.background === "string" ? template.config.background : undefined }).reasons).toEqual([]);
    return lowerDisplayList(tree!, { width, height, strict: true }).ops;
  };
}

describe("typed catalog scenes", () => {
  it.each(Object.entries(catalog))(
    "%s paints text and geometry without browser nodes",
    async (_id, media) => {
      const at = await sample(media);
      const ops = [0.13, 0.5, 0.83].flatMap(at);
      expect(ops.some(op => op.kind === "text")).toBe(true);
      expect(ops.some(op => op.kind === "rect" || op.kind === "path")).toBe(true);
    },
  );

  it("retains quoted authors and poster images on the typewriter path", async () => {
    const at = await sample(tweet, {
      reveal: "type",
      quote: { author: { name: "Alice", handle: "alice" }, text: "Quoted #post" },
      media: [{ kind: "video", src: "video.mp4", poster: "cover.png" }],
    });
    const ops = at(0.8);
    expect(ops.some(op => op.kind === "image" && op.asset === "cover.png")).toBe(true);
    expect(ops.some(op => op.kind === "text" && op.lines[0]?.text === "Alice")).toBe(true);
  });

  it("keeps both halves of the final countdown word clipped to the hinge", async () => {
    const at = await sample(countdown, { moment: "ready" });
    const halves = at(0.95).filter(op => op.kind === "text" && op.lines[0]?.text === "READY");
    expect(halves.length).toBeGreaterThanOrEqual(2);
    expect(halves.every(op => op.clips?.length)).toBe(true);
  });

  it("keeps the Fourier series and its six rotating arms on reverse seeks", async () => {
    const at = await sample(fourier);
    const wave = at(0.8);
    expect(wave.some(op => op.kind === "text" && op.lines[0]?.text === "sin((2k+1)x)")).toBe(true);
    expect(wave.filter(op => op.kind === "ellipse").length).toBeGreaterThanOrEqual(6);
    expect(at(0.2)).not.toEqual(wave);
    expect(at(0.8)).toEqual(wave);
  });
});
