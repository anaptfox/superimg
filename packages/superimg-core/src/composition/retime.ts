/** Piecewise source-frame mapping for an editorial hold with an explicit rejoin. */
export interface RetimeOptions {
  readonly at: number;
  readonly hold: number;
  readonly rejoin: number;
  readonly locked?: readonly (readonly [number, number])[];
  readonly maxRate?: number;
}

export interface RetimeMap {
  readonly duration: number;
  picture(outputFrame: number): number;
}

export function retime(duration: number, options: RetimeOptions): RetimeMap {
  const { at, hold, rejoin } = options;
  const maxRate = options.maxRate ?? 2;
  if (![duration, at, hold, rejoin].every(Number.isSafeInteger) || !Number.isFinite(maxRate) || duration < 0 || at < 0 || hold <= 0 || rejoin <= at || rejoin > duration || maxRate < 1)
    throw new RangeError("invalid retime interval");
  const end = at + hold;
  const available = rejoin - end;
  if (available <= 0 || hold / available + 1 > maxRate) throw new RangeError("retime catch-up rate exceeds limit or has no room");
  for (const [start, stop] of options.locked ?? []) {
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(stop) || start < 0 || stop <= start || stop > duration) throw new RangeError("invalid locked range");
    if (start < end && stop > at) throw new RangeError("retime hold overlaps a locked range");
    if (start < rejoin && stop > end) throw new RangeError("retime catch-up overlaps a locked range");
  }
  return Object.freeze({ duration, picture(frame: number) {
    if (!Number.isSafeInteger(frame) || frame < 0 || frame >= duration) throw new RangeError("frame outside retime duration");
    if (frame < at) return frame;
    if (frame < end) return at;
    if (frame < rejoin) return Math.floor(at + (frame - end) * ((rejoin - at) / available));
    return frame;
  } });
}
