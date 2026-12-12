import type { AcceptedMediaFrame } from "@superimg/media";
import type { AcceptedFrame, PlayerFrameOptions } from "./player-types.js";

/** Only publish the final visible frame of a candidate load. Intermediate
 * mount and preserve-time paints are private to the candidate session. */
export class AcceptedFrames {
  private source: AcceptedMediaFrame | null = null;
  private current: AcceptedFrame | null = null;
  private published: AcceptedFrame | null = null;

  constructor(private readonly callback: PlayerFrameOptions["onFrameAccepted"]) {}

  read(source: AcceptedMediaFrame | null, generation: number): AcceptedFrame | null {
    if (source !== this.source) {
      this.source = source;
      this.current = source && Object.freeze({ ...source, generation });
    }
    return this.current;
  }

  publish(source: AcceptedMediaFrame | null, generation: number, report: (error: Error) => void): void {
    if (!this.callback) return;
    const frame = this.read(source, generation);
    if (!frame || frame === this.published) return;
    this.published = frame;
    try { this.callback(frame); }
    catch (error) { report(error instanceof Error ? error : new Error(String(error))); }
  }

  clear(): void {
    this.source = this.current = this.published = null;
  }
}
