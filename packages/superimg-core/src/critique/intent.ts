import type { CraftFinding, EntityFrameSample, EntityTrajectory } from "./craft-review.js";

export interface EntityIntent {
  readonly visibleBy?: number;
  readonly settledBy?: number;
  readonly near?: { readonly entity: string; readonly within: number };
}

function distance(a: EntityFrameSample, b: EntityFrameSample) {
  const x = a.bounds, y = b.bounds;
  return Math.hypot(x.x + x.width/2 - y.x - y.width/2, x.y + x.height/2 - y.y - y.height/2);
}

export function checkIntent(tracks: readonly EntityTrajectory[], expected: Readonly<Record<string, EntityIntent>>): CraftFinding[] {
  const findings: CraftFinding[] = [];
  const visible = (name:string) => {
    const matches = tracks.filter(t => t.entity === name);
    return matches.length === 1 ? matches[0]!.samples.filter(s => s.opacity > .05) : [];
  };
  for (const [entity, rule] of Object.entries(expected)) {
    const fail = (code:string, message:string) => findings.push({entity, code, message, source:"temporal", severity:"error", suggestion:"Inspect the named entity at the requested frames."});
    for (const n of [rule.visibleBy, rule.settledBy, rule.near?.within]) {
      if (n !== undefined && (!Number.isFinite(n) || n < 0)) throw new RangeError("Expected a nonnegative finite threshold");
    }
    const samples = visible(entity);
    const last = samples.at(-1);
    if (!last) { fail("INTENT_MISSING", entity+" is missing, ambiguous or hidden"); continue; }
    if (rule.visibleBy !== undefined && samples[0]!.seconds > rule.visibleBy) fail("INTENT_VISIBLE", entity+" appeared late");
    if (rule.settledBy !== undefined) {
      const tail = samples.filter(s => s.seconds >= rule.settledBy!);
      if (tail.length < 2 || tail.some(s=>distance(s,last)>1)) fail("INTENT_SETTLED", entity+" needs two or more stable observations after the deadline");
    }
    if (rule.near) {
      const other = visible(rule.near.entity).find(s=>s.frame===last.frame);
      if (!other || distance(last,other)>rule.near.within) fail("INTENT_NEAR", entity+" is outside the requested distance from "+rule.near.entity);
    }
  }
  return findings;
}

/** Consecutive frame positions only. Distances are in canvas pixels. */
export function detectMotion(tracks: readonly EntityTrajectory[], diagonal: number): CraftFinding[] {
  if (!Number.isFinite(diagonal) || diagonal <= 0) throw new RangeError("Invalid canvas diagonal");
  const findings: CraftFinding[] = [];
  for (const {entity,samples} of tracks) {
    for(let i=1;i<samples.length-1;i++){
      const a=samples[i-1]!, b=samples[i]!, c=samples[i+1]!;
      if(a.frame+1!==b.frame || b.frame+1!==c.frame || a.partId!==b.partId || b.partId!==c.partId ||
        a.text!==b.text || b.text!==c.text || Math.min(a.opacity,b.opacity,c.opacity)<=.05 ||
        Math.max(Math.abs(a.opacity-b.opacity),Math.abs(b.opacity-c.opacity))>.4) continue;
      const incoming=distance(a,b), outgoing=distance(b,c), net=distance(a,c);
      const code=incoming>diagonal*.08 && net<1 ? "GLITCH"
        : incoming>diagonal*.45 ? "TELEPORT"
        : incoming>diagonal*.04 && outgoing<.1 ? "HARD_STOP"
        : incoming<.1 && outgoing>diagonal*.02 ? "STEP"
        : Math.min(incoming,outgoing)>2 && net<1 ? "JITTER" : undefined;
      if(code) findings.push({entity,code:"MOTION_"+code,source:"motion",severity:code==="GLITCH"?"error":"warning",
        atSeconds:b.seconds,message:entity+" "+code.toLowerCase()+" at frame "+b.frame,suggestion:"Inspect the previous and next frame."});
    }
  }
  return findings;
}
