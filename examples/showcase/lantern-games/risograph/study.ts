import { Frame, Text, Vector, vector } from "@foxworth/superimg";
import { type GameEvent, type Study, size } from "../game";

const blue = "Slide blue";
const pink = "Slide pink";
const print = "Print";
const deadline = 7.5;
const columns = [109, 218, 327, 436] as const;
const rows = [147, 234, 321] as const;
const aim = { column: 3, row: 1 };
const targetX = columns[aim.column]!;
const targetY = rows[aim.row]!;
const paper = "#f5e5c4";
const navy = "#252950";
const teal = "#007b91";
const coral = "#c92b64";
const plum = "#4f286c";
const sky = "#76c7c2";
const rose = "#ef82a0";
const file = "examples/showcase/lantern-games/risograph/study.ts";

function origin(entity: string) {
  return { entity, sourceRef: file, semantic: { origin: { file, blockId: entity } } };
}

function stateAt(time: number, events: readonly GameEvent[]) {
  let row = 0;
  let column = 1;
  let movedRow = { from: row, at: -1 };
  let movedColumn = { from: column, at: -1 };
  let misprintAt = -1;
  let winAt = -1;

  for (const { at, action } of events) {
    if (at > time || at >= deadline) break;
    if (action === blue) {
      movedRow = { from: row, at };
      row = (row + 1) % rows.length;
    } else if (action === pink) {
      movedColumn = { from: column, at };
      column = (column + 1) % columns.length;
    } else if (action === print) {
      if (row === aim.row && column === aim.column) {
        winAt = at;
        break;
      }
      misprintAt = at;
    }
  }
  return { row, column, movedRow, movedColumn, misprintAt, winAt };
}

function rect(x: number, y: number, width: number, height: number, fill: string, opacity = 1) {
  return vector.rect({ x, y, width, height, fill, opacity });
}

function line(d: string, stroke: string, strokeWidth = 1, opacity = 1) {
  return vector.path({ d, fill: "none", stroke, strokeWidth, opacity });
}

function label(id: string, x: number, y: number, w: number, size: number, text: string, color = navy, display = false) {
  return Frame({ id, x, y, width: w, height: size + 12 },
    Text({ size, color, fontFamily: display ? "Georgia" : "monospace", weight: 700 }, text));
}

const land = "M28 108H116L143 128 135 151 101 161 87 191 53 196 28 218ZM521 262L492 272 477 298 449 305 437 329 398 340 384 372H521ZM248 267L270 252 294 259 302 273 287 287 251 290 233 281Z";
const texture = Array.from({ length: 430 }, (_, i) => {
  const x = ((i * 199 + 29) % 1499) / 2 + 9;
  const y = ((i * 293 + 93) % 823) / 2 + 8;
  return `M${x} ${y}h${i % 11 === 0 ? 2 : 0.7}`;
}).join("");
const harbor = vector.group({ ...origin("harbor-chart") },
  rect(28, 108, 493, 264, "#c7dbbc"),
  vector.path({ d: land, fill: "#d59a87", transform: { x: -2, y: 2 } }),
  vector.path({ d: land, fill: paper, stroke: teal, strokeWidth: 1.6 }),
  line("M31 207L55 186 80 183 94 154 128 145M513 275L494 280 485 308 454 315 444 334 405 350 398 370M237 280L251 272 267 269 283 273 293 271", coral, 1, 0.6),
  line("M43 126H86M43 131H101M43 137H111M43 143H104M43 149H85M43 155H73M43 161H66M43 167H64M480 326H503M469 333H503M461 340H503M441 347H503M427 354H503M421 361H503", coral, 1.5, 0.6),
  line(Array.from({ length: 70 }, (_, i) => {
    const x = 150 + (i * 73) % 345;
    const y = 117 + (i * 17) % 236;
    return `M${x} ${y}q3-3 6 0t6 0`;
  }).join(""), teal, 1, 0.34),
  line(columns.map(x => `M${x} 108V372`).join("") + rows.map(y => `M28 ${y}H521`).join(""),
    teal, 1, 0.39),
  vector.rect({ x: 28, y: 108, width: 493, height: 264, fill: "none", stroke: navy, strokeWidth: 2 }),
);

function plateY(y: number) {
  const stripes = [-15, -9, 8, 14].map(offset => `M28 ${y + offset}H521`).join("");
  return vector.group({ ...origin("blue-row") },
    rect(28, y - 20, 493, 40, sky, 0.83),
    line(stripes, teal, 1.25, 0.84),
    rect(20, y - 12, 8, 24, teal),
  );
}

function plateX(x: number) {
  const dots = Array.from({ length: 40 }, (_, i) => {
    const y = 112 + i * 6.5;
    return `M${x - 13} ${y}h2M${x + 11} ${y}h2`;
  }).join("");
  return vector.group({ ...origin("pink-column") },
    rect(x - 20, 108, 40, 264, rose, 0.76),
    line(dots, coral, 2),
    rect(x - 12, 100, 24, 8, coral),
  );
}

function overprint(x: number, y: number) {
  return vector.group({ ...origin("overprint"), transform: { x, y } },
    rect(-20, -20, 40, 40, plum),
    line("M-20 -4L-4 -20M-20 8L8 -20M-20 20L20 -20M-8 20L20 -8M4 20L20 4", "#ac78a8", 1.5),
    line("M-20 -20h9m22 0h9v9m0 22v9h-9m-22 0h-9v-9m0-22v-9", "#fff3cc", 1.5),
  );
}

function beacon(age: number) {
  const lit = age >= 0;
  const sweep = Math.min(66, age * 75);
  const phase = Math.max(0, age) * 3.3;
  return vector.group({ ...origin("harbor-beacon"), transform: { x: targetX, y: targetY } },
    lit ? vector.group({ transform: { rotate: phase * 55 } },
      line(`M12 0H${sweep + 14}M0 12V${sweep / 2 + 14}M-12 0H${-sweep - 12}M0 -12V${-sweep / 2 - 14}`, "#fff5be", 3, 0.88),
      line(`M16 4L${sweep + 16} 22M-16 -4L${-sweep - 16} -22`, teal, 1.4, 0.78),
    ) : null,
    vector.circle({ cx: 0, cy: 0, r: lit ? 25 + 2 * Math.sin(phase * 2) : 27, fill: lit ? "#fff0a3" : "none", stroke: navy, strokeWidth: 2.5 }),
    line("M-34 0h8m52 0h8M0-34v8m0 52v8", navy, 1.8),
    vector.path({ d: "M-10 13H10L5-4H8V-8L0-14 -8-8V-4H-5ZM-13 15H13V18H-13Z", fill: navy, stroke: paper, strokeWidth: 1 }),
    rect(-3, -8, 6, 4, lit ? "#fff0a3" : rose),
  );
}

function moved(track: readonly number[], index: number, previous: { from: number; at: number }, time: number) {
  const t = Math.min(1, Math.max(0, (time - previous.at) / 0.24));
  const end = track[index]!;
  return end + (track[previous.from]! - end) * (1 - t) ** 3;
}

export default {
  title: "Harbor Overprint",
  instruction: "Slide the blue rows and pink columns to put their purple overlap on the lighthouse. Then print.",
  controls: [blue, pink, print],
  demo: [
    { at: 1.5, action: blue },
    { at: 2.75, action: pink },
    { at: 4, action: pink },
    { at: 5.25, action: print },
  ],
  outcome(time, events) {
    const { row, column, misprintAt, winAt } = stateAt(time, events);
    if (winAt >= 0) return "Win · Harbor lighthouse lit";
    if (time >= deadline) return "Miss · Harbor light stayed dark";
    if (row === aim.row && column === aim.column) return "In register · Print to light the harbor";
    if (misprintAt >= 0) return "Misprint · Move the overlap onto the lighthouse";
    return "Move the overlap onto the lighthouse";
  },
  draw(time, events) {
    const { row, column, movedRow, movedColumn, misprintAt, winAt } = stateAt(time, events);
    const won = winAt >= 0;
    const registered = row === aim.row && column === aim.column;
    const expired = time >= deadline;
    const misprint = misprintAt >= 0 && !registered;
    const stamp = won ? "LIGHT ON" : expired ? "LIGHT OFF" : registered ? "IN REGISTER" : misprint ? "MISPRINT" : "UNPRINTED";
    const stampInk = won || registered ? teal : misprint || expired ? coral : navy;
    const x = won ? targetX : moved(columns, column, movedColumn, time);
    const y = won ? targetY : moved(rows, row, movedRow, time);
    const meter = won ? 170 : 170 * Math.max(0, 1 - time / deadline);

    return Frame({ id: "harbor-overprint", ...size },
      Vector({ ...size },
        rect(0, 0, size.width, size.height, paper),
        line(texture, "#8c623e", 0.75, 0.28),
        line("M20 83H748M20 391H748", navy, 2),
        line("M24 87H748M24 395H748", coral, 1, 0.62),
        harbor,
        plateY(y), plateX(x), overprint(x, y),
        beacon(won ? time - winAt : -1),
        rect(544, 108, 204, 264, "#eddebb"),
        vector.rect({ x: 544, y: 108, width: 204, height: 264, fill: "none", stroke: navy, strokeWidth: 2 }),
        rect(544, 108, 204, 30, navy),
        rect(560, 153, 30, 20, sky),
        line("M561 157H590m-29 5h29m-29 5h29", teal, 1.5),
        rect(560, 191, 30, 20, rose),
        line("M567 194v2m0 3v2m0 3v2m8-12v2m0 3v2m0 3v2m8-12v2m0 3v2m0 3v2", coral, 2),
        rect(560, 229, 30, 20, plum),
        line("M560 241l12-12m-9 20l20-20m-9 20l16-16m-5 16l5-5", "#ac78a8", 1.2),
        line("M560 263H730", navy, 1),
        vector.rect({ x: 561, y: 276, width: 168, height: 41, fill: won ? "#c5dcaf" : "none", stroke: stampInk, strokeWidth: 2 }),
        rect(560, 344, 170, 5, "#c7bda9"),
        rect(560, 344, meter, 5, stampInk),
        line("M710 44h29m-14-15v29", coral, 1.5),
        vector.circle({ cx: 725, cy: 44, r: 10, fill: "none", stroke: teal, strokeWidth: 1.4 }),
      ),
      label("title-register", 25, 19, 650, 49, "Harbor Overprint", coral, true),
      label("title", 22, 17, 650, 49, "Harbor Overprint", navy, true),
      label("target", targetX - 38, targetY + 36, 106, 11, "LIGHTHOUSE"),
      label("controls", 560, 114, 172, 13, "PRESS CONTROLS", paper),
      label("blue-control", 601, 154, 138, 14, "1  SLIDE ROW", navy),
      label("pink-control", 601, 192, 138, 14, "2  SLIDE COL", navy),
      label("print-control", 601, 230, 138, 14, "3  PRINT", navy),
      label("press-result", 573, 284, 145, 18, stamp, stampInk),
      label("press-clock", 560, 324, 170, 11, won ? "SIGNAL SENT" : "TIME TO PRINT"),
      label("rule", 23, 402, 700, 13, "OVERLAP BOTH INKS ON THE LIGHTHOUSE, THEN PRINT."),
    );
  },
} satisfies Study;
