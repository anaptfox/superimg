import { describe, expect, it } from "vitest";
import { LatestSeekQueue } from "./seek-queue.js";

describe("LatestSeekQueue", () => {
  it("serializes rapid concurrent seeks and coalesces intermediate targets (latest-wins)", async () => {
    const queue = new LatestSeekQueue<number>();
    const executed: number[] = [];
    let releaseFirst!: () => void;
    let active = 0;
    let maxConcurrent = 0;

    const run = async (frame: number) => {
      active++;
      maxConcurrent = Math.max(maxConcurrent, active);
      executed.push(frame);
      if (frame === 1) {
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
      }
      active--;
    };

    const p1 = queue.enqueue(1, run);
    const p2 = queue.enqueue(2, run);
    const p3 = queue.enqueue(3, run);
    const p4 = queue.enqueue(10, run);

    releaseFirst();
    await Promise.all([p1, p2, p3, p4]);

    expect(maxConcurrent).toBe(1);
    expect(executed).toEqual([1, 10]);
  });

  it("isolates errors so subsequent seeks still succeed", async () => {
    const queue = new LatestSeekQueue<number>();
    await expect(
      queue.enqueue(1, async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");

    const executed: number[] = [];
    await queue.enqueue(5, async (frame) => {
      executed.push(frame);
    });
    expect(executed).toEqual([5]);
  });
});
