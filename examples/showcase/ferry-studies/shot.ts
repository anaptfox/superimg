import type { RenderContext } from "@foxworth/superimg";
import { lerp } from "@foxworth/superimg/stdlib";

type Point = { x: number; y: number };

function between(a: Point, b: Point, t: number): Point {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

export const ferryTiming = {
  cues: {
    board: [0, 3.2],
    slow: [2.6, 3.2],
    wind: [0.82, 1.42],
    lull: [2.4, 3.75],
    flight: [1.35, 2.95],
    catchReach: [2.03, 2.85],
    offer: [3.5, 4.65],
    accept: [3.85, 4.65],
    lift: [4.95, 5.85],
    letGo: [4.95, 5.52],
    lowerArm: [6.0, 6.7],
    sail: [5.95, 8],
  },
} as const;

/** World-space feet, hands and prop anchors for the nine performances. */
export function ferryShot(t: number, d: Pick<ReturnType<RenderContext["director"]>, "span">) {
  const board = d.span("board", "inOutQuad");
  const run = 1 - d.span("slow", "outCubic");
  const stride = Math.sin(board * Math.PI * 11) * run;
  const depart = d.span("sail", "inOutQuad");
  const boat = { x: 94 * depart, y: 1.8 * Math.sin(depart * Math.PI * 3) };
  const child = { x: lerp(125, 465, board) + boat.x, y: 313 + boat.y - Math.abs(stride) * 4 };
  const pilot = { x: 539 + boat.x, y: 313 + boat.y };
  const head = { x: child.x + 2, y: child.y - 82 };
  const pilotRest = { x: pilot.x - 15, y: pilot.y - 53 };
  const catchPoint = { x: pilot.x - 33, y: pilot.y - 107 };
  const exchange = { x: 494 + boat.x, y: 247 + boat.y };
  const pilotHand = between(
    between(between(pilotRest, catchPoint, d.span("catchReach", "outCubic")), exchange, d.span("offer", "inOutCubic")),
    pilotRest, d.span("letGo", "inOutCubic"),
  );
  const runningHand = { x: child.x + 16 - stride * 12, y: child.y - 43 - stride * 5 };
  const receive = between(runningHand, exchange, d.span("accept", "inOutCubic"));
  const raisedHand = between(receive, head, d.span("lift", "inOutCubic"));
  const childHand = between(raisedHand, runningHand, d.span("lowerArm", "inOutCubic"));
  const flight = d.span("flight", "linear");
  const airborne = between(head, catchPoint, flight);
  airborne.y -= 90 * Math.sin(Math.PI * flight);
  const owner = t < 1.35 ? "head" : t < 2.95 ? "wind" : t < 4.95 ? "pilot" : t < 5.85 ? "child" : "head";
  const anchor = owner === "wind" ? airborne : owner === "pilot" ? pilotHand : owner === "child" ? childHand : head;
  const cap = { ...anchor, angle: -53 * Math.sin(flight * Math.PI * 2) };
  const gust = d.span("wind", "inOutCubic") * (1 - d.span("lull", "inOutCubic"));
  return { boat, child, pilot, childHand, pilotHand, cap, owner, stride, gust, depart };
}
