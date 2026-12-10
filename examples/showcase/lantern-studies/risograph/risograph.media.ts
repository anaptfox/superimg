import { studyPart } from "../study-part";
import { Vector, vector, video } from "@foxworth/superimg";
import { lerp } from "@foxworth/superimg/stdlib";

const paper = "#f4e6c8";
const navy = "#213744";
const teal = "#40827d";
const orange = "#de662f";
const overprint = "#834428";

function ink(d: string, fill: string, opacity = 1) {
  return vector.path({ d, fill, opacity });
}

function scratch(d: string, stroke: string, strokeWidth: number, opacity = 1) {
  return vector.path({ d, stroke, strokeWidth, opacity, fill: "none", strokeLinecap: "round" });
}

// A single path keeps the individual ink dots from becoming separate render nodes.
function dots(columns: number, rows: number, pitch: number, radius: number, seed: number) {
  let path = "";
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const mark = (col * 193 + row * 811 + col * row * 37 + seed * 113) % 997;
      const x = (col * pitch + (row % 2) * pitch / 2 + (mark % 7) * 0.13).toFixed(2);
      const y = (row * pitch + (mark % 11) * 0.11).toFixed(2);
      const r = (radius * (0.38 + (mark % 31) / 50)).toFixed(2);
      path += `M${x} ${y}m-${r} 0a${r} ${r} 0 1 0 ${2 * Number(r)} 0a${r} ${r} 0 1 0 -${2 * Number(r)} 0z`;
    }
  }
  return path;
}

const grain = dots(64, 36, 12.2, 1.02, 11);
const screen = dots(106, 45, 7.4, 1.96, 13);
const haloScreen = dots(26, 24, 5, 1.52, 29);
const hill = "M-12 401C103 373 194 342 292 339C414 337 523 297 622 283C687 276 744 279 780 261V445H-12Z";
const ridge = "M-12 326C64 311 111 229 170 225C209 221 238 254 266 250C305 248 360 202 388 203C442 205 482 263 528 259C583 255 630 204 672 207C716 211 750 227 780 220V433H-12Z";
const hillMask = vector.ref("hill");
const ridgeMask = vector.ref("ridge");
const haloMask = vector.ref("halo");

const landscape = vector.group({},
  vector.rect({ width: 768, height: 432, fill: paper }),
  ink(grain, navy, 0.19),
  vector.circle({ cx: 567, cy: 110, r: 49, fill: orange }),
  scratch("M461 105C520 101 565 102 630 98M515 121C566 118 621 117 662 113M543 136C566 133 594 134 627 130", paper, 3.2),
  ink("M-8 287C67 268 119 257 149 236C221 187 255 242 313 214C401 172 422 162 486 197C573 243 669 181 775 192V431H-8Z", teal, 0.22),
  ink(ridge, teal, 0.57),
  vector.group({ clip: ridgeMask },
    vector.group({ transform: "translate(0 119)" }, ink(screen, teal, 0.46)),
    scratch("M35 290Q101 255 167 239M541 274Q602 252 642 225M663 222Q700 220 743 237", paper, 2.1, 0.66),
  ),
  vector.group({ transform: "translate(-3 3)" }, ink(hill, orange, 0.88)),
  ink(hill, teal),
  vector.group({ clip: hillMask },
    ink("M-7 403C113 403 168 353 295 366C412 371 462 342 567 324C654 315 721 349 779 304V445H-7Z", navy, 0.77),
    ink("M-18 426C68 422 160 385 246 380C346 377 407 400 517 361C625 322 689 353 783 320V451H-18Z", navy),
    vector.group({ transform: "translate(0 119)" }, ink(screen, paper, 0.28)),
    ink("M466 334C558 306 604 299 681 304C624 306 593 327 540 340Q492 353 466 334Z", orange, 0.34),
    scratch("M52 396C131 378 177 369 244 364M457 350C527 329 567 324 620 317M609 321C673 319 701 313 740 309", paper, 1.7, 0.79),
  ),
);

const grassRoots = [[22, 420], [81, 403], [148, 388], [249, 367], [305, 412], [499, 391], [588, 355], [683, 362], [743, 326]] as const;

export default video({
  size: { width: 768, height: 432 },
  fps: 24,
  duration: "4s",
  render(ctx) {
    const d = ctx.director({ cues: {
      approach: [0, 1.38],
      gather: [0.67, 1.77],
      ease: [1.89, 3.58],
      liftHand: [1.39, 2.18],
      lowerHand: [2.61, 3.65],
    } });
    const travel = -14 + 14 * d.span("approach", "outCubic");
    const gust = d.span("gather", "inOutCubic") - d.span("ease", "outCubic");
    const cover = d.span("liftHand", "inOutCubic") - d.span("lowerHand", "inOutCubic");
    const flutter = Math.sin(ctx.timeline.seconds * 31) * (0.3 + gust * 0.7);
    const lean = 8 * gust + 6 * cover;
    const cape = `M386 209Q365 212 ${343 - gust * 24} ${235 - gust * 12}
      Q${330 - gust * 41} ${241 + flutter * 7} ${310 - gust * 35} ${258 - gust * 29 + flutter * 5}
      Q342 267 365 280L412 304Q419 284 411 258L412 226Z`;
    const scarf = `M402 210Q380 ${221 - gust * 4} 363 ${213 - gust * 15}
      Q${338 - gust * 17} ${201 + flutter * 6} ${327 - gust * 37} ${222 - gust * 34}
      L${340 - gust * 26} ${232 - gust * 31 + flutter * 5}
      Q367 ${224 - gust * 7} 375 229Q390 235 405 219Z`;
    const lanternX = 460 + lean * 0.45;
    const lanternY = 256 - gust * 5 - cover * 7;
    const shieldX = lerp(394, lanternX + 14, cover);
    const shieldY = lerp(282, lanternY - 24, cover);
    const elbowX = lerp(368, 429, cover);
    const elbowY = lerp(263, 219, cover);
    const flameTilt = gust * (1 - cover * 0.89) * 12 + flutter * 1.35;
    const sleeve = `M${383 + lean} 224Q${elbowX - 9} ${elbowY - 7} ${elbowX - 6} ${elbowY + 5}
      Q${elbowX - 4} ${elbowY + 13} ${shieldX - 4} ${shieldY + 6}
      L${shieldX + 2} ${shieldY - 4}Q${elbowX + 13} ${elbowY - 3} ${elbowX + 10} ${elbowY - 7}
      Q${391 + lean} 220 ${383 + lean} 224Z`;

    return Vector({ width: ctx.width, height: ctx.height, viewBox: { x: 0, y: 0, width: 768, height: 432 } },
      vector.defs(
        vector.clip({ id: hillMask }, ink(hill, paper)),
        vector.clip({ id: ridgeMask }, ink(ridge, paper)),
        vector.clip({ id: haloMask }, vector.ellipse({ cx: 0, cy: 4, rx: 64, ry: 52 })),
      ),
      landscape,
      vector.group({ opacity: 0.24 + gust * 0.54 },
        ...Array.from({ length: 8 }, (_, i) => {
          const x = 770 - ((ctx.timeline.seconds * (49 + i * 4) + i * 139) % 860);
          const y = 164 + ((i * 43) % 156);
          return scratch(`M${x} ${y}q-23 1 -${40 + gust * (22 + i)} ${10 + i % 3}`, i % 3 === 0 ? paper : teal, i % 3 === 0 ? 1.7 : 1);
        }),
      ),
      vector.group({ transform: `translate(${travel} ${travel * -0.14})` },
        vector.group({
          ...studyPart("risograph", "lantern-halo"), transform: `translate(${lanternX} ${lanternY})`,
        },
          vector.ellipse({ cx: 1, cy: 5, rx: 58 - gust * 8, ry: 42 - gust * 5, fill: orange, opacity: 0.24 }),
          vector.group({ clip: haloMask },
            vector.group({ transform: "translate(-65 -53)" }, ink(haloScreen, orange, 0.83)),
          ),
        ),
        vector.group({ ...studyPart("risograph", "traveler") },
          ink("M371 279L393 282L394 304L372 332L374 341L346 346Q339 343 348 336L356 331L370 303Z", navy),
          ink("M395 279L414 281L417 301L429 319L445 323Q450 328 442 331L417 330L399 310L385 293Z", navy),
          scratch("M408 301L422 321M374 310L361 336", paper, 1.9, 0.67),
          vector.group({ transform: "translate(-2 2)" }, ink(cape, orange, 0.86)),
          ink(cape, navy),
          ink(`M386 216Q${350 - gust * 24} ${241 - gust * 13} ${328 - gust * 28} ${251 - gust * 21}
            Q363 253 377 269L393 288Q400 261 389 240Z`, teal),
          scratch("M367 271Q387 279 400 295M400 251Q405 263 406 280", paper, 2, 0.65),
          vector.group({ transform: `translate(${lean} ${cover * 4}) rotate(${cover * 11} 401 208)` },
            ink("M386 183Q394 169 412 177Q420 181 419 195L425 203L419 206Q419 216 413 218L401 218L395 224L384 208Z", navy),
            ink("M409 188Q417 189 417 199L422 203L416 204L415 211L405 212L402 218L395 212L399 200Z", paper),
            ink("M369 189Q378 185 386 182Q386 168 393 163Q410 157 422 174L422 181L439 179L434 184Q409 190 375 194Z", navy),
            scratch("M389 180Q401 176 416 177", orange, 3.5),
            scratch("M409 197l3 -1", navy, 1.8),
          ),
          vector.group({ transform: `translate(${lean * 0.58} 0)` },
            vector.group({ transform: "translate(-2 -1)" }, ink(scarf, orange, 0.52)),
            ink(scarf, orange),
            scratch(`M400 214Q378 227 ${340 - gust * 28} ${224 - gust * 31 + flutter * 5}`, overprint, 2.8),
          ),
          scratch(`M${411 + lean} 230Q${429 + lean} 245 ${lanternX} ${lanternY - 21}`, navy, 11),
          scratch(`M${lanternX - 7} ${lanternY - 21}l10 1`, paper, 5),
        ),
        vector.group({
          ...studyPart("risograph", "lantern"), transform: `translate(${lanternX} ${lanternY})`,
        },
          scratch("M-7 -12Q-11 -25 0 -25Q11 -25 7 -12", navy, 2.8),
          vector.group({ transform: "translate(2 1.5)" }, ink("M-12 -12L12 -12L16 17H-17Z", orange)),
          ink("M-11 -11H11L14 16H-15Z", navy),
          ink("M-7 -8H7L10 12H-10Z", orange),
          ink(`M-5 10Q-7 5 ${-flameTilt} -8Q${4 - flameTilt} 1 5 6L4 10Z`, paper),
          scratch("M0 -8L0 12", overprint, 1, 0.64),
          scratch("M-12 -13H12M-17 16H16", navy, 3.2),
        ),
        vector.group({ ...studyPart("risograph", "shielding-hand") },
          ink(sleeve, teal),
          scratch(`M${elbowX + 1} ${elbowY + 1}Q${elbowX + 8} ${elbowY + 5} ${shieldX - 3} ${shieldY + 2}`, navy, 2.4),
          vector.group({ transform: `translate(${shieldX} ${shieldY}) rotate(${cover * -154})` },
            ink("M-4 -4Q0 -7 6 -6L13 -3Q17 -1 15 2L8 1L12 4Q12 7 8 7L1 5L-4 5Z", navy),
            ink("M-1 -3Q3 -6 8 -4L14 -1Q14 1 12 1L6 -1L10 3Q12 5 8 5L2 3L-2 3Z", paper),
          ),
        ),
      ),
      vector.group({},
        ...grassRoots.map(([x, y], i) => {
          const wind = gust * (13 + i % 5);
          return scratch(`M${x} ${y}q-2 -10 -${7 + wind} -${17 + i % 6}
            M${x} ${y}q-7 -9 -${17 + wind} -${13 + i % 4}
            M${x} ${y}q2 -7 ${4 - wind} -${11 + i % 5}`, i % 3 === 0 ? orange : paper, 1.6, 0.84);
        }),
      ),
    );
  },
});
