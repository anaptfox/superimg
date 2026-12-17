import { createHash } from "node:crypto";
import { canonicalizeToJson, inspectTrajectories } from "@superimg/core";
import { selectMediaDefinition } from "@superimg/core/runtime";
import type { MediaOriginRef } from "@superimg/types";
import {
  assertMovieReviewSelection,
  decodeNodeMovieFrames,
  type MovieReviewClock,
} from "../runtime/movie-review.js";
import { prepareMediaInput } from "../runtime/owned-media-input.js";
import { extractWaveform, type WaveformBin } from "../runtime/media-preparation.js";
import type { LoadedNodeMediaValue } from "./source.js";
import { constructionSites, type ConstructionSite } from "./construction-sites.js";
import { readBoundedReviewFile } from "./review-file.js";
import type { ReviewPacket } from "./review.js";

export type { MovieReviewClock } from "../runtime/movie-review.js";
export type { ConstructionSite } from "./construction-sites.js";

const sha = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const fail = (message: string): never => {
  throw Object.assign(new Error(message), { code: "REVIEW_MOVIE_STALE" });
};

/** CLI export --review result. The review identifies retained bytes, not the mutable publication path. */
export interface MovieReceipt {
  readonly targetId: string;
  readonly publicationId: string;
  readonly manifestDigest: string;
  readonly manifest: unknown;
  readonly review: {
    readonly path: string;
    readonly selectionPath?: string;
    readonly captureSelectionDigest: string;
    readonly mediaBundleHash?: string;
  };
}
export interface OpenMovieOptions {
  readonly signal?: AbortSignal;
}
export interface RawMovie {
  readonly kind: "bytes";
  readonly bytes: Uint8Array;
  readonly clock: MovieReviewClock;
}
export interface MovieRange {
  readonly from: number;
  readonly until: number;
  readonly signal?: AbortSignal;
}
export interface MovieFrame {
  readonly frame: number;
  readonly pts: number;
  readonly duration: number;
  readonly png: Uint8Array;
}
export type MovieWaveform =
  | { readonly status: "available"; readonly bins: readonly WaveformBin[] }
  | { readonly status: "missing" | "ambiguous" | "incomplete"; readonly reason: string };
export interface MovieWindow {
  readonly sha256: string;
  readonly clock: MovieReviewClock;
  readonly range: { readonly from: number; readonly until: number };
  readonly frames: readonly MovieFrame[];
  /** Null means unavailable; a null bin means incomplete coverage, not silence. */
  readonly peaks: readonly (number | null)[] | null;
  readonly waveform: MovieWaveform;
}
export interface MovieCandidate {
  readonly entity?: string;
  readonly id?: string;
  readonly occurrence?: string;
  readonly sourceRef?: string;
  readonly origin?: MediaOriginRef;
  readonly site?: ConstructionSite;
  /** Sampled bounds extend beyond the canvas. Nested masks and occlusion remain unverified. */
  readonly clippedByCanvas: boolean;
  /** Bounding-box navigation hint; it does not establish visibility or authorize an edit. */
  readonly evidence: "bounds";
}
export type MovieLocation =
  | { readonly status: "candidate"; readonly match: MovieCandidate }
  | { readonly status: "ambiguous"; readonly matches: readonly MovieCandidate[] }
  | { readonly status: "unknown"; readonly reason: string };
export interface OpenedMovie {
  readonly sha256: string;
  readonly clock: MovieReviewClock;
  window(range: MovieRange): Promise<MovieWindow>;
  dispose(): Promise<void>;
}
export interface OpenedDeliveryMovie extends OpenedMovie {
  locate(
    point: { readonly frame: number; readonly x: number; readonly y: number },
    trustedSource: LoadedNodeMediaValue,
  ): Promise<MovieLocation>;
}

async function receiptData(
  receipt: MovieReceipt,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; packet: ReviewPacket }> {
  if (!receipt?.review || typeof receipt.review.captureSelectionDigest !== "string")
    return fail("A completed movie review receipt is required");
  const manifest = receipt.manifest as {
    renditions?: readonly {
      sha256: string;
      bytes: number;
      mimeType: string;
      coordinates: { editionId: string; variantId: string };
    }[];
    runtime?: { programDigest?: string };
  };
  if (
    !manifest ||
    !Array.isArray(manifest.renditions) ||
    manifest.renditions.length !== 1 ||
    sha(canonicalizeToJson(receipt.manifest)) !== receipt.manifestDigest
  )
    return fail("Export manifest identity is invalid");
  const packet = JSON.parse(
    Buffer.from(
      await readBoundedReviewFile(
        receipt.review.selectionPath ?? receipt.review.path,
        { limit: 4 * 1024 * 1024 },
        signal,
      ),
    ).toString("utf8"),
  ) as ReviewPacket;
  const delivery = packet?.delivery,
    rendition = manifest.renditions[0]!;
  if (
    !packet ||
    !packet.coordinates ||
    !packet.sourceIdentity ||
    typeof packet.sourceIdentity.valueDigest !== "string" ||
    !packet.config ||
    !delivery?.clock ||
    !delivery.publication ||
    !rendition?.coordinates ||
    !["video/mp4", "video/webm"].includes(rendition.mimeType) ||
    packet.kind !== "superimg-review-packet" ||
    packet.schemaVersion !== 1 ||
    delivery.kind !== "encoded-movie" ||
    packet.captureSelectionDigest !== receipt.review.captureSelectionDigest ||
    delivery.publication.manifestDigest !== receipt.manifestDigest ||
    delivery.publication.targetId !== receipt.targetId ||
    delivery.publication.publicationId !== receipt.publicationId ||
    delivery.sha256 !== rendition.sha256 ||
    delivery.byteLength !== rendition.bytes ||
    delivery.mimeType !== rendition.mimeType ||
    packet.coordinates.editionId !== rendition.coordinates.editionId ||
    packet.coordinates.variantId !== rendition.coordinates.variantId ||
    !("mediaBundleHash" in packet.sourceIdentity) ||
    (receipt.review.mediaBundleHash !== undefined &&
      packet.sourceIdentity.mediaBundleHash !== receipt.review.mediaBundleHash) ||
    packet.sourceIdentity.valueDigest !== manifest.runtime?.programDigest ||
    packet.config.fps !== delivery.clock.fps ||
    packet.config.totalFrames !== delivery.clock.totalFrames
  )
    return fail("Movie review does not match the export receipt and selection");
  const bytes = await readBoundedReviewFile(delivery.path, delivery.byteLength, signal);
  if (sha(bytes) !== delivery.sha256) return fail("Retained movie bytes changed");
  return { bytes, packet };
}

export function openMovie(input: MovieReceipt, options?: OpenMovieOptions): Promise<OpenedDeliveryMovie>;
export function openMovie(input: RawMovie, options?: OpenMovieOptions): Promise<OpenedMovie>;
export async function openMovie(
  input: MovieReceipt | RawMovie,
  options: OpenMovieOptions = {},
): Promise<OpenedMovie | OpenedDeliveryMovie> {
  const { signal } = options;
  signal?.throwIfAborted();
  const raw = "kind" in input && input.kind === "bytes";
  if (raw && input.bytes.byteLength > 512 * 1024 * 1024) throw new RangeError("Movie input exceeds 512 MiB");
  // Copy raw input before the first await: the caller cannot mutate the inspected subject.
  const initial = raw
    ? { bytes: new Uint8Array(input.bytes), packet: undefined }
    : await receiptData(input as MovieReceipt, signal);
  let bytes = initial.bytes;
  const packet = initial.packet;
  const { width, height, fps, totalFrames } = raw ? input.clock : packet!.config;
  const clock = Object.freeze({ width, height, fps, totalFrames });
  assertMovieReviewSelection(clock, []);
  const hash = packet?.delivery?.sha256 ?? sha(bytes);
  const prepared = await prepareMediaInput({ kind: "bytes", bytes }, signal ? { signal } : {});
  try {
    const info = await prepared.inspect();
    const video = info.tracks.filter((track) => track.kind === "video");
    const audio = info.tracks.filter((track) => track.kind === "audio");
    if (info.sha256 !== hash || video.length !== 1)
      return fail("Movie identity or video track selection is ambiguous");
    // The entire presentation sequence must agree with the supplied clock, even for a small window.
    for await (const _ of decodeNodeMovieFrames({
      bytes,
      sha256: hash,
      byteLength: bytes.length,
      clock,
      frames: [],
      ...(signal ? { signal } : {}),
    })) {
      /* validate clock */
    }
    let closed = false;
    const active = new Set<Promise<unknown>>();
    const run = <T>(operation: () => Promise<T>): Promise<T> => {
      if (closed) return Promise.reject(new Error("Movie is disposed"));
      const pending = operation();
      active.add(pending);
      void pending.finally(() => active.delete(pending)).catch(() => {});
      return pending;
    };
    let disposal: Promise<void> | undefined;
    const movie: OpenedMovie = {
      sha256: hash,
      clock,
      window(range) {
        return run(async () => {
          const { from, until, signal } = range;
          signal?.throwIfAborted();
          if (
            !Number.isSafeInteger(from) ||
            !Number.isSafeInteger(until) ||
            from < 0 ||
            until > clock.totalFrames ||
            from >= until ||
            until - from > 512 ||
            clock.width * clock.height * (until - from) > 128 * 1024 * 1024
          )
            throw new RangeError("Invalid or excessive movie window");
          const requested = Array.from({ length: until - from }, (_, i) => from + i);
          const frames: MovieFrame[] = [];
          for await (const frame of decodeNodeMovieFrames({
            bytes,
            sha256: hash,
            byteLength: bytes.length,
            clock,
            frames: requested,
            ...(signal ? { signal } : {}),
          })) {
            frames.push({
              frame: frame.frame,
              pts: frame.timestamp,
              duration: frame.duration,
              png: frame.png,
            });
            // Opening validated the entire immutable movie. Close the decoder at the end of this interval.
            if (frame.frame + 1 === until) break;
          }
          signal?.throwIfAborted();
          if (frames.length !== requested.length) throw new Error("Decoded movie window is incomplete");
          let waveform: MovieWaveform;
          let peaks: (number | null)[] | null = null;
          if (!audio.length) waveform = { status: "missing", reason: "Movie has no audio track" };
          else if (audio.length !== 1)
            waveform = { status: "ambiguous", reason: "Movie has multiple audio tracks" };
          else {
            try {
              const result = await extractWaveform(prepared, {
                trackId: audio[0]!.id,
                startSeconds: from / clock.fps,
                endSeconds: until / clock.fps,
                bins: requested.length,
                ...(signal ? { signal } : {}),
              });
              if (result.sourceSha256 !== hash) return fail("Waveform source identity changed");
              waveform = { status: "available", bins: result.bins };
              peaks = result.bins.map((bin) => (bin.complete ? bin.peak : null));
            } catch (error) {
              signal?.throwIfAborted();
              if (!(error instanceof RangeError)) throw error;
              waveform = { status: "incomplete", reason: "Audio does not cover the requested interval" };
            }
          }
          return { sha256: hash, clock, range: { from, until }, frames, waveform, peaks };
        });
      },
      dispose() {
        if (!disposal) {
          closed = true;
          disposal = (async () => {
            await Promise.allSettled([...active]);
            bytes = new Uint8Array(0);
            await prepared.dispose();
          })();
        }
        return disposal;
      },
    };
    if (!packet) return movie;
    return {
      ...movie,
      locate(point, trustedSource) {
        return run(async () => {
          if (
            !Number.isSafeInteger(point.frame) ||
            point.frame < 0 ||
            point.frame >= clock.totalFrames ||
            !Number.isFinite(point.x) ||
            !Number.isFinite(point.y) ||
            point.x < 0 ||
            point.y < 0 ||
            point.x >= clock.width ||
            point.y >= clock.height
          )
            throw new RangeError("Invalid movie location");
          if (
            !("mediaBundleHash" in packet.sourceIdentity) ||
            sha(trustedSource.bundle.code) !== packet.sourceIdentity.mediaBundleHash
          )
            return { status: "unknown", reason: "Source bundle does not match the retained review" };
          if (trustedSource.value.kind === "collection" || trustedSource.value.kind === "interactive")
            return { status: "unknown", reason: "Unsupported source kind" };
          try {
            const selected = selectMediaDefinition(trustedSource.value, {
              editionId: packet.coordinates.editionId,
              variantId: packet.coordinates.variantId,
            });
            if (selected.resolve !== undefined)
              return { status: "unknown", reason: "Dynamic source data cannot be verified" };
            const observed = inspectTrajectories(selected, {
              times: [point.frame / clock.fps],
              width: clock.width,
              height: clock.height,
              fps: clock.fps,
            });
            const observation = observed.observations.find((item) => item.frame === point.frame);
            if (!observation) return { status: "unknown", reason: "Source frame could not be observed" };
            if (observation.inTransition) {
              return { status: "unknown", reason: "An active transition can change the sampled bounds" };
            }
            // Hints are optional: missing source maps or parser failures cannot hide observed bounds.
            let sites: ReturnType<typeof constructionSites> = new Map();
            try {
              sites = constructionSites(trustedSource, observed);
            } catch {
              /* no verified construction hint */
            }
            const matches: MovieCandidate[] = observed.trajectories.flatMap((trajectory) =>
              trajectory.samples
                .filter((sample) => {
                  const b = sample.bounds;
                  return (
                    sample.frame === point.frame &&
                    sample.opacity > 0 &&
                    point.x >= b.x &&
                    point.x < b.x + b.width &&
                    point.y >= b.y &&
                    point.y < b.y + b.height
                  );
                })
                .map((sample) => ({
                  entity: trajectory.entity,
                  ...(sample.id ? { id: sample.id } : {}),
                  ...(sample.occurrence ? { occurrence: sample.occurrence } : {}),
                  ...((sample.sourceRef ?? trajectory.sourceRef)
                    ? { sourceRef: sample.sourceRef ?? trajectory.sourceRef }
                    : {}),
                  ...((sample.origin ?? trajectory.origin)
                    ? { origin: sample.origin ?? trajectory.origin }
                    : {}),
                  ...(sites.get(sample) ? { site: sites.get(sample)! } : {}),
                  clippedByCanvas: sample.clipped,
                  evidence: "bounds" as const,
                })),
            );
            return matches.length === 0
              ? { status: "unknown", reason: "No attributed bounds contain the point" }
              : matches.length === 1
                ? { status: "candidate", match: matches[0]! }
                : { status: "ambiguous", matches };
          } catch {
            return { status: "unknown", reason: "Source selection or observation could not be verified" };
          }
        });
      },
    };
  } catch (error) {
    await prepared.dispose();
    throw error;
  }
}
