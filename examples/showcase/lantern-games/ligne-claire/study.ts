import { Frame, Vector, vector } from "@foxworth/superimg";
import type { GameEvent, Study } from "../game";

const ink = "#26383e";
const paper = "#f3dfb7";
const amber = "#ffce75";
const teal = "#55797d";
const red = "#a94f42";
const reveal = "Lift lantern";
const sites = [
  { name: "North Pier", mark: "ring", x: 54 },
  { name: "Salt Gate", mark: "fork", x: 191 },
  { name: "Ferry Slip", mark: "cross", x: 327 },
] as const;
const destination = sites[1];

function path(d: string, fill = "none", stroke = ink, strokeWidth = 1.6) {
  return vector.path({ d, fill, stroke, strokeWidth, strokeLinecap: "round", strokeLinejoin: "round" });
}

function box(x: number, y: number, width: number, height: number, fill: string, stroke = ink) {
  return vector.rect({ x, y, width, height, fill, stroke, strokeWidth: 1.6 });
}

function label(x: number, y: number, content: string, size = 14, fill = ink, weight = 700) {
  return vector.text({ x, y, size, fill, weight, family: "system-ui" }, content);
}

function mark(kind: typeof sites[number]["mark"], color = ink, width = 2.6) {
  if (kind === "ring") return path("M0-8a8 8 0 1 0 0 16A8 8 0 0 0 0-8Z", "none", color, width);
  if (kind === "fork") return path("M0 9v-7m0 0-8-10m8 10 8-10", "none", color, width);
  return path("M-7-7 7 7M7-7-7 7", "none", color, width);
}

function state(events: readonly GameEvent[]) {
  let lifted: GameEvent | undefined;
  let lastChoice: GameEvent | undefined;
  for (const event of events) {
    if (!lifted) {
      if (event.action === reveal) lifted = event;
    } else if (sites.some(site => site.name === event.action)) {
      lastChoice = event;
      if (event.action === destination.name) break;
    }
  }
  return { lifted, lastChoice, solved: lastChoice?.action === destination.name };
}

function harbor(t: number, solved: boolean) {
  const flagX = 8 + Math.sin(t * 6) * 2;
  return vector.group({ entity: "ligne-harbor" },
    box(24, 100, 440, 264, "#b9a2a5"),
    vector.circle({ cx: 365, cy: 145, r: 28, fill: "#ffe0a4" }),
    path("M24 166q38-6 72-3m13 0h39m101-31q28-5 52-2m89 43h53", "none", "#e0bbaf"),
    path("M24 189l42-24 38 6 36 13 58-22 31 9 52 25 36-16 32 5 45-17 70 10v52H24Z", "#7a8289"),
    path("M24 205l73-5 39 4 78-17 56 12 78 7 65-15 51 2v51H24Z", "#60777e"),
    path("M24 230h440v134H24Z", teal),
    path("M29 246h49m21 7h46m-111 48h30m104-43h36m-11 54h47m57-73h37m65 15h48m-2 52h-40m-172 16h30m81-49h34", "none", "#a0a9a1", 1.1),
    path("M29 200l19-1v-16l12-9 11 7v14h9v-18l13-10 17 10v15h10v23H29Z", "#9d9690"),
    path("M53 198v-8m9 7v-9m22 6v-12m18 10v-12", "none", ink, 1),
    path("M340 207v-14l15-4v-16l19-11 16 10v30m5 6v-25l17-13 17 13v21h35", "#9d9690"),
    path("M365 183v11m10-13v13m8-10v12m22-9v12m14-13v12", "none", ink, 1),
    path("M24 302h440v62H24Z", "#9a8070"),
    path("M24 302h440v11H24Z", "#d3ae8a"),
    path("M27 327h432m-425 15h419m-421 12h424m-411-42-4 13m30 3-5 13m37 3-4 9m37-40-3 12m58 3v13m104 3 4 9m30-40 4 13m26 2 4 13m55 3 4 9", "none", "#68594f", 1.1),
    // The three landmarks deliberately share the same sign scale.
    path("M39 285v-41l48-21 64 14v46l-12 18H60Z", "#a28577"),
    path("M39 244l48-21 64 14-6 9-57-12-49 19Z", "#d8b296"),
    path("M58 299v-38l21-8 18 4v44m18-2v-38l22 1v38", "#526b70"),
    path("M63 283l14-3m42 4 12-1m-59 7 14-3m32 6 12-1", "none", "#adc0b4", 1.2),
    path("M174 300v-55l13-7v-19h17v9h18v-9h18v9h18v-9h17v19l12 7v55h-28v-25q-7-17-28-19-21 1-27 19v25Z", "#b5a08a"),
    path("M175 246h112m-105 10h29m42 0h28m-101 14h21m62 0h19m-101 15h20m61 0h19m-84-40v11m76-11v11m-82 15v14m81-15v15", "none", "#79665a", 1.1),
    path("M204 300v-23q8-18 27-20 19 1 28 20v23Z", solved ? "#ffd58b" : "#314c55"),
    path("M216 299v-18q4-10 15-13 13 3 17 13v18", "none", solved ? "#ab6b4c" : "#68818a"),
    path("M313 289l17-23h80l21 11-14 24h-83Z", "#b56f59"),
    path("M333 268v-15l14-9h37l12 9v15Z", "#e0bf9c"),
    path("M356 249h25l9 7h-34Zm-15 8h8m-23 32 91 2m-76-21v9m15-9v9m18-9v9m18-9v9"),
    path("M367 244v-37"),
    path(`M367 208q${flagX} 6 25 4l-8 10q-${flagX} 1-17-3Z`, "#c06e57"),
    ...sites.map(site => vector.group({ transform: `translate(${site.x} 320)` },
      box(0, 0, 106, 28, solved && site === destination ? amber : paper),
      vector.group({ transform: "translate(13 14) scale(.63)" }, mark(site.mark)),
      label(25, 19, site.name, 12),
    )),
    box(24, 100, 440, 264, "none"),
  );
}

function detective(t: number, liftedAt: number | undefined) {
  const progress = liftedAt === undefined ? 0 : Math.min(1, Math.max(0, (t - liftedAt) / .7));
  const lift = progress * (2 - progress) * 33;
  const flicker = Math.sin(t * 13) * 1.3;
  return vector.group({ entity: "ligne-detective" },
    path("M31 310q14-38 51-43l28 1q17 7 30 24l33-9 6 16-45 14-17-11 8 10v4H28Z", "#324b56"),
    path("M38 305q10-21 29-29l16 10m-32 27 23-21m7-10 3 22m4-22 17-8m2 1 10 10-8 8 9 18"),
    path("M82 267l30-5 8 7-9 16-29-7Z", "#a74f44"),
    path("M78 236q10-15 28-10l12 10 1 8 8 7-8 4-3 12q-12 8-25 0l-5-9-8-2Z", "#d8a37e"),
    path("M99 247q-8-5-9 3l4 6m18-12 4 1m-3 16 5-1"),
    path("M71 243l4-8q-1-23 20-23 12-3 18 8l8 6 9 2-1 4q-30 3-51 15Z", "#355464"),
    path("M77 235q18-7 43-9m-39 2q12-10 27-9", "none", "#acb2a4"),
    path(`M119 286q16 9 24 2l24 ${-lift - 8} 11 7-24 ${lift + 15}q-15 10-32-2`, "#52727a"),
    vector.group({ transform: `translate(176 ${280 - lift})`, entity: "ligne-lantern" },
      vector.circle({ cx: 0, cy: 15, r: 28 + flicker, fill: amber, opacity: .20 }),
      vector.circle({ cx: 0, cy: 15, r: 23, fill: amber, opacity: .20 }),
      path("M-7 5v-4q7-12 14 0v4"),
      path("M-13 8l4-4H9l4 4-3 23h-20Z", "#ffc66c"),
      path(`M-5 25q-1-5 4 ${-10 + flicker} 0 5 4 6t0 4Z`, "#fff2b0", "none"),
      path("M-14 9h28m-25 20h22m-18-18 1 16m13-16-1 16m-10 4h12l3 4h-18Z", "#744b3d"),
      path("M-10-2q2-5 9-4l8 4-2 5-10 1Z", "#d8a37e"),
    ),
  );
}

function evidence(t: number, events: readonly GameEvent[]) {
  const { lifted, lastChoice, solved } = state(events);
  const fade = lifted ? Math.min(1, Math.max(0, (t - lifted.at) / .65)) : 0;
  const chosen = sites.find(site => site.name === lastChoice?.action);
  return vector.group({ entity: "ligne-evidence" },
    box(478, 100, 266, 264, "#ddc39d"),
    box(487, 109, 248, 246, paper, "#826c5a"),
    label(504, 135, "THE COURIER’S SEAL", 13),
    path("M504 146h214", "none", "#af9273", 1),
    path("M530 172l178 4-7 96-182-4Z", "#bda382"),
    path("M525 167l177 3-6 95-176-3Z", "#edcf9f"),
    path("M525 168l85 57 92-54M522 260l64-53m112 54-58-54", "none", "#a48166", 1.1),
    vector.circle({ cx: 610, cy: 222, r: 25, fill: "#a24c42", stroke: ink, strokeWidth: 1.4 }),
    vector.circle({ cx: 610, cy: 222, r: 20, fill: "#bd6555", stroke: "#dc9277", strokeWidth: 1 }),
    vector.group({ opacity: fade },
      vector.circle({ cx: 610, cy: 222, r: 31, fill: amber, opacity: .24 }),
      vector.group({ transform: "translate(610 222) scale(2.15)" }, mark(destination.mark, "#722d30", 3.3)),
    ),
    label(504, 294, !lifted ? "The seal is too dark to read." : "The seal bears a fork.", 15),
    label(504, 317, "Which harbor sign matches?", 13, "#57493c", 500),
    path("M504 327h214", "none", "#af9273", 1),
    label(504, 346, solved ? "MATCH · ROUTE FOUND" : chosen ? `NO MATCH · ${chosen.mark.toUpperCase()}` : "MATCH THE IMPRESSION", 11, solved ? "#365c52" : chosen ? "#843b34" : "#69604d"),
  );
}

export default {
  title: "The Saltwater Seal",
  instruction: "Lift the lantern, read the courier’s seal, and choose the harbor site with the matching sign.",
  controls: [reveal, ...sites.map(site => site.name)],
  demo: [{ at: 1.6, action: reveal }, { at: 5.3, action: destination.name }],
  outcome(t, events) {
    const { lifted, lastChoice, solved } = state(events);
    if (solved) return "Win · The courier is at Salt Gate.";
    if (t >= 191 / 24) return "The tide came in. The courier slipped away.";
    if (lastChoice) return `Wrong site · ${lastChoice.action} has a different sign. Try again.`;
    if (lifted) return "Match the fork on the seal to a harbor sign.";
    return "Lift the lantern to read the wax seal.";
  },
  draw(t, events) {
    const { lifted, solved } = state(events);
    return Frame({ width: 768, height: 432 },
      Vector({ width: 768, height: 432, viewBox: { x: 0, y: 0, width: 768, height: 432 } },
        box(0, 0, 768, 432, paper, "none"),
        box(10, 10, 748, 412, "none", "#a48769"),
        label(25, 38, "HARBOR INVESTIGATIONS", 13, red),
        label(24, 78, "The Saltwater Seal", 34),
        label(625, 76, "LOW TIDE", 14, red),
        path("M24 89h720", "none", "#9b7b61", 1.1),
        harbor(t, solved),
        detective(t, lifted?.at),
        evidence(t, events),
        box(24, 375, 720, 32, solved ? "#325552" : ink),
        label(38, 397, solved ? "SALT GATE  /  The courier answers from the arch." :
          lifted ? "COMPARE  /  Follow the sign on the wax." :
          "INVESTIGATE  /  Bring lantern light to the wax seal.", 15, paper),
      ),
    );
  },
} satisfies Study;
