// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { video } from "@superimg/types";
import { Frame, Fill, Text } from "@superimg/stdlib/tree";
import { mountMediaScrubber } from "./scrubber.js";

describe("mountMediaScrubber", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("mounts transport controls, steps frames, switches editions, and disposes cleanly", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);

    const media = video({
      duration: "1s",
      fps: 10,
      size: { width: 320, height: 180 },
      temporal: "loop",
      editions: {
        square: {
          size: { width: 200, height: 200 },
          render: (ctx) =>
            Frame({ width: "fill", height: "fill" }, Fill({ color: "#111" }), Text({ color: "#fff" }, `sq:${ctx.timeline.frame}`)),
        },
      },
      render: (ctx) =>
        Frame({ width: "fill", height: "fill" }, Fill({ color: "#000" }), Text({ color: "#fff" }, `def:${ctx.timeline.frame}`)),
    });

    const editionsChanged: string[] = [];
    const controller = mountMediaScrubber(host, media, {
      title: "Hero Preview",
      onEditionChange: (id) => editionsChanged.push(id),
    });

    const loaded = await controller.ready;
    expect(loaded.status).toBe("success");
    expect(host.querySelector(".si-scrubber-title")?.textContent).toBe("Hero Preview");
    expect(host.querySelector('[data-role="size"]')?.textContent).toBe("320×180");

    await controller.seek({ frame: 3 });
    expect(controller.player.getState().currentFrame).toBe(3);

    const nextBtn = host.querySelector<HTMLButtonElement>('[data-role="next"]');
    nextBtn?.click();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(controller.player.getState().currentFrame).toBe(4);

    const squareResult = await controller.setEdition("square");
    expect(squareResult.status).toBe("success");
    expect(controller.getEdition()).toBe("square");
    expect(editionsChanged).toEqual(["square"]);
    expect(host.querySelector('[data-role="size"]')?.textContent).toBe("200×200");

    controller.dispose();
    expect(host.querySelector(".si-scrubber")).toBeNull();
  });
});
