import { checkNativePortability, type BrowserReason } from "@superimg/core";
import { stageBackground } from "@superimg/core/validation";
import { blocksNativePaint, TRANSFORM_GUIDANCE } from "../runtime/native-support.js";
import type { CheckIssue } from "./source-check.js";
import type { IrEvalResult } from "./source-evaluate.js";

function nativeUnportableIssue(
  entry: BrowserReason,
  loc: { frame: number; progress: number },
): CheckIssue {
  const { nodeId, reason } = entry;
  const nodeLabel = nodeId ? ` (#${nodeId})` : "";
  let message: string;
  let suggestion: string;

  switch (reason) {
    case "tailwind":
      message = "Native target does not support Tailwind CSS (config.tailwind)";
      suggestion = "Remove config.tailwind and express styling with typed Frame, Stack, Text, and Fill props.";
      break;
    case "stylesheets":
      message = "Native target does not support external stylesheets (config.stylesheets)";
      suggestion = "Remove config.stylesheets and express styling with typed Frame, Stack, Text, and Fill props.";
      break;
    case "inlineCss":
      message = "Native target does not support inline CSS (config.inlineCss)";
      suggestion = "Remove config.inlineCss and express styling with typed Frame, Stack, Text, and Fill props.";
      break;
    case "background":
      message = "Native target only supports plain color config.background values";
      suggestion = "Use a plain color string for config.background or paint backgrounds with Fill()/Image() nodes.";
      break;
    case "Html":
    case "Video":
    case "Plate":
    case "foreignObject":
      message = `Native target does not support browser-only node ${reason}${nodeLabel}`;
      suggestion = `Replace ${reason} with native-portable Frame, Stack, Text, Fill, Image, or Vector primitives, or target --target web.`;
      break;
    case "className":
      message = `Native target does not support CSS class/className${nodeId ? ` on #${nodeId}` : ""}`;
      suggestion = "Remove class/className and express styling with typed Frame, Stack, Text, or Fill props.";
      break;
    case "style:transform":
    case "style:transformOrigin":
    case "style:transform-origin":
      message = `Native target does not support CSS ${reason}${nodeLabel}`;
      suggestion = TRANSFORM_GUIDANCE;
      break;
    case "style":
      message = `Native target does not support raw style strings${nodeId ? ` on #${nodeId}` : ""}`;
      suggestion = "Replace raw style strings with typed Frame, Stack, Text, or Fill props.";
      break;
    default:
      if (reason.startsWith("style:")) {
        message = `Native target does not support CSS ${reason}${nodeId ? ` on #${nodeId}` : ""}`;
        suggestion = `Replace ${reason} with typed Frame, Stack, Text, or Fill props.`;
      } else {
        message = `Native target does not support ${reason}${nodeId ? ` on #${nodeId}` : ""}`;
        suggestion = `Replace or remove unsupported ${reason}${nodeId ? ` on #${nodeId}` : ""} for native target portability.`;
      }
      break;
  }

  return {
    severity: "error",
    code: "NATIVE_UNPORTABLE",
    message,
    frame: loc.frame,
    progress: loc.progress,
    suggestion,
    ...(nodeId !== undefined ? { nodeId } : {}),
    details: { target: "native", reason },
  };
}

// Runtime-only programs have no full-frame compiler pass. Inspect the captures
// already requested by check instead of replaying author code.
function sampledReasons(evaluation: IrEvalResult) {
  const cfg = evaluation.template.config;
  const background = stageBackground(cfg?.background);
  const config = {
    ...(cfg?.tailwind !== undefined ? { tailwind: cfg.tailwind } : {}),
    ...(cfg?.stylesheets !== undefined ? { stylesheets: cfg.stylesheets } : {}),
    ...(cfg?.inlineCss !== undefined ? { inlineCss: cfg.inlineCss } : {}),
    ...(background !== undefined ? { background } : {}),
  };
  const seen = new Set<string>();
  const entries: (BrowserReason & { frame: number })[] = [];
  for (const [frame, capture] of evaluation.captures ?? []) {
    if (!capture.tree) continue;
    for (const entry of checkNativePortability(capture.tree, config).reasons) {
      const key = `${entry.nodeId ?? ""}\0${entry.reason}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({ ...entry, frame });
    }
  }
  return entries;
}

export function nativeCheckIssues(evaluation: IrEvalResult, renderer: "native" | "blitz"): CheckIssue[] {
  const reasons = evaluation.mode === "ir" ? evaluation.nativeReasons ?? [] : sampledReasons(evaluation);
  const lastFrame = evaluation.config.totalFrames - 1;
  return reasons.filter(entry => blocksNativePaint(entry, renderer === "blitz"))
    .map(entry => nativeUnportableIssue(entry, {
      frame: entry.frame,
      progress: lastFrame > 0 ? entry.frame / lastFrame : 0,
    }));
}
