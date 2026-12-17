import { describe, expect, it } from "vitest";
import { renderTemplateFrame } from "../packages/superimg-core/src/rendering/render-frame";
import { createPreparedStdlibForTemplate } from "../packages/superimg-core/src/shared/stdlib-capabilities";
import { lowerDisplayList } from "../packages/superimg-stdlib/src/tree/index";
import { itemTiming } from "./_item-timing";
import documentary from "./composed/documentary-reel/documentary-reel.media";
import zoetrope from "./composed/documentary-reel/zoetrope.media";
import changelog from "./data/changelog/changelog.media";
import faq from "./data/faq/faq.media";
import list from "./data/list/list.media";
import chatgpt from "./interfaces/chatgpt/chatgpt.media";
import claude from "./interfaces/claude/claude.media";
import claudeCode from "./interfaces/claude-code/claude-code.media";
import grokBuild from "./interfaces/grok-build/grok-build.media";
import imessage from "./interfaces/imessage/imessage.media";
import testimonial from "./marketing/testimonial-split/testimonial-split.media";
import thread from "./social/thread/thread.media";
import sine from "./vector/explainer-focus/explainer-focus.media";
import aperture from "./vector/lottie-logo/lottie-logo.media";

describe("catalog rendering", () => {
  it("allocates weighted reading time and holds revealed items", () => {
    const at = (progress: number) => itemTiming([1, 3], progress, { lead: 0, trail: 0, enter: 0.5 });
    expect(at(0.0625)[0]).toMatchObject({ state: "entering", slot: 0.25, enter: 0.875 });
    expect(at(0.2)[1]?.state).toBe("hidden");
    expect(at(0.625)[0]).toMatchObject({ state: "revealed", slot: 1, enter: 1 });
    expect(at(0.625)[1]?.slot).toBe(0.5);
    expect(at(1)[1]?.slot).toBe(1);
  });

  it("keeps standalone chapter audio while the reel owns each track once", () => {
    expect(zoetrope.config?.audio).toMatchObject({ clips: [{ id: "ch1-voice" }] });
    expect(documentary.config?.audio).toMatchObject({
      clips: [{ id: "bed" }, { id: "ch1-voice" }, { id: "ch2-voice" }, { id: "ch3-voice" }],
    });
  });

  const templates = { documentary, changelog, faq, list, chatgpt, claude, claudeCode, grokBuild, imessage, testimonial, thread, sine, aperture };
  for (const [name, template] of Object.entries(templates)) {
    it(`renders ${name} across phase changes`, async () => {
      const preparedStdlib = await createPreparedStdlibForTemplate(template);
      for (const progress of [0, 0.05, 0.3, 0.6, 0.8, 1]) {
        const { tree } = renderTemplateFrame({ template, data: template.sample ?? {}, progress, composite: false, preparedStdlib });
        expect(tree).toBeDefined();
        if (template === aperture || template === sine) {
          const { ops } = lowerDisplayList(tree!, { width: 1920, height: 1080, strict: true });
          // Both marks fade from a solid opening frame.
          expect(ops.length).toBeGreaterThan(progress === 0 ? 0 : 1);
          if (progress === 1) {
            const ids = ops.map(op => op.id);
            expect(ids).toContain(template === sine ? "cosine" : "core");
          }
        }
      }
    });
  }
});
