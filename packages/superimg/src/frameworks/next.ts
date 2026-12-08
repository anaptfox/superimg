//! Next.js App Router integration (`@foxworth/superimg/next`, client & shared surface).
"use client";

import React, { useState, type CSSProperties, type ReactNode } from "react";
import type { JsonObject, MediaIR } from "@superimg/types";
import {
  assertSerializablePayload,
  createMediaPoster,
  createSkeletonMarkup,
  mediaStageStyle,
  payloadFromMediaIR,
  renderPosterMarkup,
  type MediaPoster,
  type SerializableMediaPayload,
} from "@superimg/adapters";
import {
  PassivePlayer as Player,
  type PassivePlayerProps as PlayerProps,
  type PlayerRef,
} from "../react/components/PassivePlayer.js";
import type { LoadResult, PlayerInput } from "@superimg/player";

export {
  Player,
  type PlayerProps,
  type PlayerRef,
  type PlayerInput,
  type LoadResult,
  type MediaPoster,
  type SerializableMediaPayload,
  payloadFromMediaIR,
  createMediaPoster,
  renderPosterMarkup,
  assertSerializablePayload,
};

export const NEXT_CLIENT_FORBIDDEN = [
  "@foxworth/superimg-cli",
  "@superimg/playwright",
  "playwright",
  "sharp",
  "@mediabunny/server",
  "node:fs",
  "node:child_process",
] as const;

export const RSC_SAFE_PROP_KEYS = [
  "schemaVersion",
  "sourceId",
  "media",
  "poster",
  "data",
] as const;

export type CreateServerPayloadOptions = {
  data?: JsonObject;
  posterHtml?: string;
  imageUrl?: string;
  alt?: string;
  includeMedia?: boolean;
};

export function createServerPayload(
  ir: MediaIR,
  options?: CreateServerPayloadOptions,
): SerializableMediaPayload {
  return payloadFromMediaIR(ir, options);
}

export function posterHtml(payload: SerializableMediaPayload): string {
  return renderPosterMarkup(payload.poster);
}

export function posterHtmlFromPayload(
  payload: Pick<SerializableMediaPayload, "poster">,
): string {
  return renderPosterMarkup(payload.poster);
}

export function toClientProps(
  payload: SerializableMediaPayload,
): Pick<SerializableMediaPayload, "schemaVersion" | "sourceId" | "poster" | "media" | "data"> {
  return {
    schemaVersion: payload.schemaVersion,
    sourceId: payload.sourceId,
    poster: payload.poster,
    ...(payload.media !== undefined ? { media: payload.media } : {}),
    ...(payload.data !== undefined ? { data: payload.data } : {}),
  };
}

export type MediaPlayerIslandProps = {
  payload: Pick<
    SerializableMediaPayload,
    "schemaVersion" | "sourceId" | "poster" | "media" | "data"
  >;
  media: PlayerInput;
  data?: Record<string, unknown>;
  showPosterUntilReady?: boolean;
  skeletonFallback?: boolean;
  className?: string;
  style?: CSSProperties;
  controls?: PlayerProps["controls"];
  onLoad?: (result: LoadResult) => void;
  children?: ReactNode;
} & Omit<PlayerProps, "media" | "data" | "onLoad" | "style" | "controls">;

export function MediaPlayerIsland({
  payload,
  media,
  data,
  showPosterUntilReady = true,
  skeletonFallback = true,
  className,
  style,
  controls = "minimal",
  onLoad,
  children,
  ...rest
}: MediaPlayerIslandProps): React.ReactElement {
  const [ready, setReady] = useState(false);
  const width = payload.poster.width;
  const height = payload.poster.height;
  const hasCustomPoster = !!(
    payload.poster.imageUrl ||
    (payload.poster.html && !payload.poster.html.includes("data-superimg-skeleton"))
  );
  const shellHtml =
    showPosterUntilReady && !ready
      ? hasCustomPoster || !skeletonFallback
        ? renderPosterMarkup(payload.poster)
        : createSkeletonMarkup({
            width,
            height,
            alt: payload.poster.alt ?? "Loading media",
          })
      : null;

  return React.createElement(
    "div",
    {
      className,
      "data-superimg-next-island": "",
      "data-superimg-stage": "1",
      "data-source-id": payload.sourceId,
      style: { ...mediaStageStyle(width, height), ...style },
    },
    shellHtml
      ? React.createElement("div", {
          "data-superimg-poster-shell": "",
          "data-superimg-stage-fill": "",
          style: {
            position: "absolute",
            inset: 0,
            zIndex: 0,
            overflow: "hidden",
            opacity: ready ? 0 : 1,
            transition: "opacity 0.28s cubic-bezier(0.22, 1, 0.36, 1)",
            pointerEvents: "none",
          },
          dangerouslySetInnerHTML: { __html: shellHtml },
        })
      : null,
    React.createElement(
      "div",
      {
        "data-superimg-stage-player": "",
        style: {
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          zIndex: 1,
          opacity: ready ? 1 : 0,
          transition: "opacity 0.34s cubic-bezier(0.22, 1, 0.36, 1)",
        },
      },
      React.createElement(Player, {
        media,
        ...(data !== undefined
          ? { data }
          : payload.data !== undefined
            ? { data: payload.data }
            : {}),
        controls,
        style: {
          width: "100%",
          height: "100%",
          background: ready ? undefined : "transparent",
        },
        onLoad: (result: LoadResult) => {
          if (result.status === "success") setReady(true);
          onLoad?.(result);
        },
        ...rest,
      }),
    ),
    children,
  );
}
