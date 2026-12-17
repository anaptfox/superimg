"""Summarize LaunchCard callback, Metal completion and optional presentation timings."""
from collections import Counter
import json
import math
import sys

with open(sys.argv[1], encoding="utf8") as source:
    run = json.load(source)
if run["failure"]:
    sys.exit(run["failure"])
all_rows = run.pop("rows")
if not all_rows or run["seconds"] <= 0:
    sys.exit("Missing callbacks or invalid measurement interval")
start = all_rows[0]["tick"] + run["warmup"]
has_presentation = any("presented" in r for r in all_rows)
requested_hz = run.get("requestedHz")
if requested_hz is not None and requested_hz <= 0:
    sys.exit("Invalid requested callback frequency")


def distribution(values):
    ordered = sorted(values)
    if not ordered:
        return {}
    return {f"p{p}": round(ordered[math.ceil(len(ordered) * p / 100) - 1], 3)
            for p in (50, 95, 99, 100)}


def submit_phases(rows):
    acquired = [r for r in rows if "acquired" in r]
    return {
        "acquireMs": distribution([1000 * (r["acquired"] - r["sampled"]) for r in acquired]),
        "encodeAndSubmitMs": distribution([1000 * (r["submitted"] - r["acquired"]) for r in acquired]),
    }


def pacing(rows, completed, duration):
    # Callback cadence can differ from both submitted scene cadence and
    # physical display refresh. Stress mode measures only its timer.
    hz = len(rows) / duration
    period = 1 / requested_hz
    result = {
        "callbackHz": round(hz, 3),
        "targetPassedAtEntry": sum(r["target"] <= r["tick"] for r in rows),
        "callbackHzWithin2Percent": abs(hz - requested_hz) <= 0.02 * requested_hz,
        "scheduledToTickMs": distribution([1000 * (r["tick"] - r["scheduled"]) for r in rows
                                            if "scheduled" in r]),
        "skipReasons": dict(Counter(r.get("skip") or "unspecified" for r in rows if "submitted" not in r)),
        "overRequestedBudget": sum(r["completed"] > r["tick"] + period for r in completed),
        **submit_phases(completed),
    }
    # Count holes within the observed slot span, including known skips at
    # either edge. Unwrapped slots distinguish successive loops of the scene.
    slots = [r["slot"] for r in rows if "slot" in r]
    submitted = [r["slot"] for r in rows if "slot" in r and "submitted" in r]
    unique = len(set(submitted))
    if len(slots) == len(rows):
        result.update({
            "uniqueSubmittedSlots": unique,
            "repeatedSlots": len(submitted) - unique,
            "skippedSlots": max(slots) - min(slots) + 1 - unique if slots else 0,
        })
    return result


def summarize(begin, duration):
    rows = [r for r in all_rows if begin <= r["tick"] < begin + duration]
    completed = [r for r in rows if "completed" in r]
    intervals = [1000 * (b["tick"] - a["tick"]) for a, b in zip(rows, rows[1:])]
    summary = {
        "callbacks": len(rows), "submitted": sum("submitted" in r for r in rows),
        "completed": len(completed), "completedPerSecond": round(len(completed) / duration, 3),
        "callbackGapMs": distribution(intervals),
        "callbackGapsOver25ms": sum(x > 25 for x in intervals),
        "sampleMs": distribution([1000 * (r["sampled"] - r["tick"]) for r in completed]),
        "throughSubmitMs": distribution([1000 * (r["submitted"] - r["tick"]) for r in completed]),
        "throughObservedCompletionMs": distribution([1000 * (r["completed"] - r["tick"]) for r in completed]),
        "observedAfterTarget": sum(r["completed"] > r["target"] for r in completed),
        "over16_67ms": sum(r["completed"] - r["tick"] > 1 / 60 for r in completed),
    }
    work = [1000 * (r["callbackEnd"] - r["tick"]) for r in rows if "callbackEnd" in r]
    if work:
        summary["callbackWorkMs"] = distribution(work)
    if requested_hz is not None:
        summary.update(pacing(rows, completed, duration))
    for key, late in (("afterTarget", True), ("byTarget", False)):
        group = [r for r in completed if (r["completed"] > r["target"]) == late]
        if group:
            summary[key] = {
                "sampleToSubmitMs": distribution([1000 * (r["submitted"] - r["sampled"]) for r in group]),
                "submitToObservedCompletionMs": distribution([1000 * (r["completed"] - r["submitted"]) for r in group]),
            }
            if requested_hz is not None:
                summary[key].update(submit_phases(group))
    # Attribute presentation to the originating callback's window, even if the
    # drawable appears after the boundary. A zero timestamp is not a display.
    if has_presentation:
        shown = [r for r in rows if (r.get("presented") or 0) > 0]
        times = sorted(r["presented"] for r in shown)
        gaps = [1000 * (b - a) for a, b in zip(times, times[1:])]
        summary.update({
            "presented": len(shown),
            "presentedPerSecond": round(len(shown) / duration, 3),
            "presentationGapMs": distribution(gaps),
            "presentationGapsOver25ms": sum(x > 25 for x in gaps),
            "throughPresentationMs": distribution([1000 * (r["presented"] - r["tick"]) for r in shown]),
        })
    thermal = [r["thermal"] for r in rows if r.get("thermal")]
    if thermal:
        summary["thermalSamples"] = dict(Counter(thermal))
    return summary


run["measured"] = summarize(start, run["seconds"])
run["windows"] = [summarize(start + t, min(15, run["seconds"] - t)) for t in range(0, int(run["seconds"]), 15)]
rss = [round(r["rss"] / 2**20, 2) for r in all_rows if r["tick"] >= start and "rss" in r]
if rss:
    run["residentMiB"] = {"start": rss[0], "last": rss[-1], "max": max(rss)}
run["submittedIncludingWarmup"] = sum("submitted" in r for r in all_rows)
print(json.dumps(run, indent=2))
if (run["pending"] or not run["measured"]["completed"]
        or run["measured"]["completed"] != run["measured"]["submitted"]
        or sum("completed" in r for r in all_rows) != run["submittedIncludingWarmup"]
        or run["mapped"] != run["submittedIncludingWarmup"]):
    sys.exit("Missing command completions or video fallback")
