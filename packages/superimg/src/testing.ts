//! Browser-independent semantic assertions, plus an opt-in DOM review control.
//! No test runner, renderer, or DOM access at import time.
import type { CheckEditReport, TrajectoryDiffChange, TrajectoryDiffReport } from "@superimg/core/runtime";

/** Fail a test on the first known edit mismatch or a gap in the requested evidence. */
export function assertEdit(report: CheckEditReport): void {
  if (report.status === "pass") return;
  const { firstMismatch, firstGap } = report;
  const problem = firstMismatch ?? firstGap;
  const where = [problem?.editionId, problem?.renditionId, problem?.frame === undefined ? undefined : "frame " + problem.frame]
    .filter(Boolean).join(" / ");
  const why = firstMismatch
    ? [firstMismatch.occurrence, firstMismatch.id, firstMismatch.field, firstMismatch.sourceRef].filter(Boolean).join(" ")
    : firstGap?.reason;
  throw new Error(["Edit " + report.status, where, why].filter(Boolean).join(" · "), { cause: report });
}

export interface MediaExpectation {
  toHaveMoved(entity: string): MediaExpectation;
  toHavePreservedPosition(entity: string): MediaExpectation;
  toHaveNoNewClipping(): MediaExpectation;
  toHaveNoNewOverlaps(): MediaExpectation;
}

/** Fails closed for incomplete comparisons. Position means visible bounds at the selected sample times. */
export function expectMedia(report: TrajectoryDiffReport): MediaExpectation {
  if (report.status !== "changed" && report.status !== "unchanged-at-samples") {
    throw new Error("Incomplete media comparison: " + JSON.stringify(report.missing?.[0] ?? "missing schedule"));
  }
  function reject(change: TrajectoryDiffChange): never {
    const ref = change.sourceRef ?? change.origin?.file;
    throw new Error(change.summary + (ref ? " (" + ref + ")" : ""));
  }
  function noChange(kind: TrajectoryDiffChange["kind"]) {
    const hit = report.changes.find(change => change.kind === kind);
    if (hit) reject(hit);
    return assertion;
  }
  const assertion: MediaExpectation = {
    toHaveMoved(entity) {
      if (!report.changes.some(c => c.entity === entity && c.kind === "moved")) {
        throw new Error(`Expected "${entity}" to move in the sampled frames`);
      }
      return assertion;
    },
    toHavePreservedPosition(entity) {
      const hit = report.changes.find(c => c.entity === entity &&
        (c.kind === "moved" || c.kind === "added" || c.kind === "removed"));
      if (hit) reject(hit);
      if (!report.matched.some(pair => report.before.trajectories.some(t =>
        t.entity === entity && t.samples.some(s => s.seconds === pair.before && s.opacity > 0.05)
      ) && report.after.trajectories.some(t =>
        t.entity === entity && t.samples.some(s => s.seconds === pair.after && s.opacity > 0.05)
      ))) {
        throw new Error(`No paired visible observations of "${entity}"`);
      }
      return assertion;
    },
    toHaveNoNewClipping: () => noChange("new-clip"),
    toHaveNoNewOverlaps: () => noChange("new-overlap"),
  };
  return assertion;
}

export interface TrajectoryReviewOptions {
  /** The host seeks both views. Use the signal to cancel superseded requests. */
  readonly seek: (times: Readonly<{ before: number; after: number }>, signal: AbortSignal) => void | Promise<void>;
  /** Optional transparent, positioned layers fitted to each media canvas. */
  readonly overlays?: { readonly before: HTMLElement; readonly after: HTMLElement };
  /** Navigation is always host-controlled. No source is opened implicitly. */
  readonly openSource?: (change: TrajectoryDiffChange) => void;
}

/** Mount a change navigator next to existing players. The returned function removes only owned DOM. */
export function mountTrajectoryReview(
  container: HTMLElement,
  report: TrajectoryDiffReport,
  options: TrajectoryReviewOptions,
): () => void {
  const doc = container.ownerDocument;
  const root = doc.createElement("div");
  const status = doc.createElement("output");
  status.setAttribute("aria-live", "polite");
  status.textContent = `${report.status} · ${report.changes.length} changes · ${report.missing.length} gaps`;
  root.append(status);
  for (const gap of report.missing) {
    const message = doc.createElement("div");
    message.textContent = [gap.side, gap.reason, gap.entity, gap.seconds !== undefined ? gap.seconds + "s" : ""].filter(Boolean).join(" · ");
    root.append(message);
  }
  const marks: HTMLElement[] = [];
  let active: AbortController | undefined;
  function clear() {
    active?.abort();
    for (const mark of marks.splice(0)) mark.remove();
  }
  async function select(change: TrajectoryDiffChange) {
    clear();
    active = new AbortController();
    const { signal } = active;
    try {
      await options.seek({ before: change.beforeSeconds, after: change.afterSeconds }, signal);
      if (signal.aborted) return;
      for (const side of ["before", "after"] as const) {
        const layer = options.overlays?.[side];
        if (!layer) continue;
        const { width, height } = report[side];
        const samples = side === "before" ? [change.beforeSample, change.otherBeforeSample] :
          [change.afterSample, change.otherAfterSample];
        samples.forEach((sample, i) => {
          if (!sample) return;
          const b = sample.bounds;
          const mark = doc.createElement("div");
          mark.setAttribute("aria-hidden", "true");
          Object.assign(mark.style, {
            position: "absolute", pointerEvents: "none", outline: "2px solid " + (i ? "#10b981" : "#f43f5e"),
            top: b.y / height * 100 + "%", left: b.x / width * 100 + "%",
            width: b.width / width * 100 + "%", height: b.height / height * 100 + "%",
          });
          marks.push(mark);
          layer.append(mark);
        });
      }
    } catch (error) {
      if (!signal.aborted) status.textContent = "Seek failed: " + String(error);
    }
  }
  const groups = new Map<string, HTMLDetailsElement>();
  for (const change of report.changes) {
    const sample = change.afterSample ?? change.beforeSample;
    const name = [sample?.occurrence, sample?.group ?? change.entity].filter(Boolean).join(" / ");
    let group = groups.get(name);
    if (!group) {
      group = doc.createElement("details");
      const summary = doc.createElement("summary");
      summary.textContent = name;
      group.append(summary);
      root.append(group);
      groups.set(name, group);
    }
    const row = doc.createElement("div");
    const seek = doc.createElement("button");
    seek.type = "button";
    seek.textContent = change.summary;
    seek.onclick = () => void select(change);
    row.append(seek);
    const source = change.origin ? [change.origin.file, change.origin.line].filter(Boolean).join(":") : change.sourceRef;
    if (source && options.openSource) {
      const open = doc.createElement("button");
      open.type = "button";
      open.textContent = source;
      open.onclick = () => options.openSource?.(change);
      row.append(open);
    } else row.append(" · " + (source ?? "Unknown source"));
    group.append(row);
  }
  container.append(root);
  return () => { clear(); root.remove(); };
}
