import { studyPart } from "../study-part";
import { Vector, vector, video } from "@foxworth/superimg";
import { exposure } from "@foxworth/superimg/stdlib";

const width = 768;
const height = 432;

const ink = "#29233d";
const aubergine = "#503951";
const plum = "#71445d";
const blue = "#597e97";
const citron = "#d6cf65";
const mustard = "#a49b43";
const coral = "#ed8469";
const squash = "#e2a349";
const ivory = "#fff0b4";
const sky = "#abc8ba";

const flicker = exposure("AAAABBCCAAABBBAACCAA", { loop: true });
const paper = exposure("AAAABBBBCCCC", { loop: true });
const draw = (d: string, fill: string) => vector.path({ d, fill });
const pen = (d: string, stroke: string, strokeWidth: number) =>
  vector.path({ d, fill: "none", stroke, strokeWidth });

const poses = {
  upright: {
    head: "translate(0 0)",
    coat: "M 339 202 L 366 192 L 391 229 L 395 284 L 315 277 L 326 226 Z",
    hem: "M 315 277 L 337 227 L 337 264 L 395 278 L 395 284 Z",
    backArm: "M 332 216 L 342 230 L 327 255 L 340 272 L 325 274 L 309 257 Z",
    fingers: "M 325 271 L 339 268 L 343 274 L 336 281 L 328 279 Z",
    frontArm: "M 352 222 L 374 221 L 395 247 L 427 235 L 432 247 L 390 265 Z",
    lanternX: 435,
    lanternY: 236,
    lanternAngle: 1,
  },
  brace: {
    head: "translate(12 6) rotate(12 358 190)",
    coat: "M 348 207 L 380 201 L 390 235 L 382 286 L 310 272 L 328 236 Z",
    hem: "M 310 272 L 334 236 L 328 265 L 384 278 L 382 286 Z",
    backArm: "M 344 219 L 352 230 L 369 215 L 397 212 L 400 199 L 362 198 Z",
    fingers: "M 395 198 L 405 197 L 413 203 L 411 207 L 398 211 Z",
    frontArm: "M 359 226 L 377 220 L 397 241 L 420 229 L 426 242 L 392 258 Z",
    lanternX: 429,
    lanternY: 231,
    lanternAngle: 14,
  },
  shield: {
    head: "translate(24 14) rotate(19 358 190)",
    coat: "M 356 214 L 390 211 L 393 253 L 381 285 L 298 267 L 331 239 Z",
    hem: "M 298 267 L 334 239 L 319 263 L 384 276 L 381 285 Z",
    backArm: "M 351 223 L 368 235 L 394 217 L 413 220 L 420 207 L 394 200 Z",
    fingers: "M 414 205 L 435 206 L 444 214 L 439 219 L 431 216 L 414 220 Z",
    frontArm: "M 366 234 L 383 229 L 397 246 L 418 232 L 426 245 L 393 263 Z",
    lanternX: 430,
    lanternY: 233,
    lanternAngle: 20,
  },
  easing: {
    head: "translate(8 4) rotate(5 358 190)",
    coat: "M 342 205 L 372 196 L 391 232 L 388 284 L 313 275 L 327 229 Z",
    hem: "M 313 275 L 337 230 L 333 265 L 389 278 L 388 284 Z",
    backArm: "M 334 217 L 350 225 L 353 240 L 381 229 L 387 242 L 346 260 Z",
    fingers: "M 379 228 L 389 225 L 399 229 L 399 236 L 385 242 Z",
    frontArm: "M 355 222 L 376 221 L 395 247 L 425 235 L 431 248 L 390 264 Z",
    lanternX: 435,
    lanternY: 236,
    lanternAngle: -7,
  },
};

function thornTree(x: number, y: number, scale: number, bend: number, color: string) {
  return vector.group({ transform: `translate(${x} ${y}) scale(${scale})` },
    draw(`M -8 0 L ${-25 - bend} -109 L ${-52 - bend} -162 L ${-38 - bend} -153 L ${-14 - bend} -113 L 5 0 Z`, color),
    draw(`M ${-15 - bend} -91 L ${15 - bend} -135 L ${31 - bend} -144 L ${18 - bend} -124 L ${-10 - bend} -72 Z`, color),
    draw(`M ${-21 - bend} -104 L ${-61 - bend} -117 L ${-75 - bend} -135 L ${-66 - bend} -106 L ${-14 - bend} -92 Z`, color),
    draw(`M ${-39 - bend} -147 L ${-23 - bend} -170 L ${-22 - bend} -184 L ${-17 - bend} -163 L ${-33 - bend} -136 Z`, color),
  );
}

export default video({
  size: { width, height },
  fps: 24,
  duration: "4s",
  render(ctx) {
    const director = ctx.director({
      acts: {
        watch: [0, 0.75],
        brace: [0.75, 1.25],
        shield: [1.25, 2.75],
        recover: [2.75, 3.25],
        settle: [3.25, 4],
      },
    });
    const shielding = director.active === "shield";
    const bracing = director.active === "brace";
    const recovering = director.active === "recover";
    const pose = shielding ? poses.shield : bracing ? poses.brace : recovering ? poses.easing : poses.upright;
    const wind = shielding ? 21 : bracing ? 10 : recovering ? 5 : 0;
    const slip = { A: 0, B: 15, C: 34 }[paper.at(ctx.timeline.frame).key] ?? 0;
    const wick = { A: 0, B: -2, C: -5 }[flicker.at(ctx.timeline.frame).key] ?? 0;

    return Vector(
      { id: "hillside", width: ctx.width, height: ctx.height, viewBox: { x: 0, y: 0, width, height } },
      vector.rect({ x: 0, y: 0, width, height, fill: sky }),
      vector.ellipse({ cx: 572, cy: 105, rx: 96, ry: 79, fill: coral }),
      draw("M 0 85 L 201 70 L 273 78 L 112 93 L 0 93 Z", "#c5d4b7"),
      draw("M 484 102 L 616 89 L 768 77 L 768 93 L 662 98 L 553 112 Z", "#c5d4b7"),
      draw("M 45 157 L 141 145 L 181 149 L 106 158 Z", "#ccdcbe"),
      draw("M 0 251 L 75 237 L 140 192 L 207 203 L 267 234 L 318 231 L 392 256 L 508 247 L 600 222 L 657 209 L 768 217 L 768 335 L 0 361 Z", blue),
      draw("M 0 298 L 111 313 L 203 329 L 289 314 L 326 319 L 423 293 L 462 299 L 567 278 L 644 268 L 706 247 L 768 251 L 768 432 L 0 432 Z", citron),
      draw("M 0 349 L 139 372 L 214 354 L 272 360 L 359 329 L 438 324 L 505 296 L 609 281 L 707 259 L 680 287 L 566 306 L 518 334 L 409 346 L 367 372 L 288 386 L 228 421 L 190 432 L 0 432 Z", mustard),
      thornTree(135, 327, 0.7, wind / 2, plum),
      thornTree(686, 259, 0.87, wind / 2, "#4f5868"),
      thornTree(730, 269, 1.19, wind, aubergine),
      draw("M 0 394 L 88 380 L 174 392 L 218 413 L 290 416 L 335 432 L 0 432 Z", "#796049"),
      draw("M 768 359 L 682 372 L 619 399 L 569 406 L 536 432 L 768 432 Z", aubergine),
      draw("M 249 369 L 315 351 L 373 332 L 414 334 L 374 345 L 318 356 Z", "#62524d"),
      pen("M 98 357 l -20 -13 m 14 13 l -34 -3 M 226 371 l -19 -14 m 12 13 l -27 -3 M 498 364 l -18 -17 m 12 17 l -33 -7 M 592 330 l -9 -13 m 4 11 l -23 -4 M 664 332 l -16 -12 m 12 13 l -28 -6", aubergine, 2),
      vector.group({ transform: `translate(${-slip} 0)` },
        pen("M 563 147 Q 622 145 654 137 M 689 162 l 38 -6 M 206 219 l 48 -7", "#e8dfaa", 2),
        ...(wind > 0 ? [
          pen("M 327 158 Q 274 168 206 167 M 272 179 l -48 5 M 607 192 Q 543 198 506 197 M 552 219 l -35 7 M 742 295 l -45 9", ivory, 2.5),
          pen("M 565 195 l -15 9 19 -2 Z M 259 150 l -12 7 15 1 Z", plum, 2),
        ] : []),
        ...(shielding ? [
          pen("M 672 113 Q 586 144 509 138 M 485 193 Q 450 191 427 198 M 329 238 Q 254 253 200 245 M 207 246 l -41 0", ivory, 3),
          draw("M 344 252 L 285 266 L 325 264 Z M 643 182 L 622 193 L 652 185 Z", plum),
        ] : []),
      ),

      vector.group({ id: "traveler", ...studyPart("upa", "traveler") },
        draw("M 345 263 L 360 276 L 339 305 L 305 334 L 277 337 L 282 329 L 303 323 L 321 295 Z", aubergine),
        draw("M 357 262 L 379 271 L 383 307 L 374 329 L 396 329 L 404 336 L 367 341 L 358 333 L 363 306 L 340 281 Z", ink),
        draw(pose.coat, coral),
        draw(pose.hem, plum),
        draw(pose.frontArm, aubergine),
        vector.group({ id: "traveler-profile", ...studyPart("upa", "traveler-profile"), transform: pose.head },
          draw("M 350 179 L 370 181 L 376 193 L 389 196 L 378 201 L 377 210 L 364 214 L 354 207 L 349 215 L 338 204 Z", "#efb07b"),
          draw("M 334 182 L 337 165 L 360 153 L 377 160 L 382 178 L 396 183 L 393 187 L 330 191 L 323 185 Z", ink),
          draw("M 337 177 L 379 170 L 381 176 L 334 184 Z", blue),
          pen("M 370 192 l 5 -1", ink, 2),
        ),
        draw(`M 345 204 L 367 ${200 + wind / 3} L 374 209 L 349 219 L ${309 - wind} ${234 - wind * 1.4} L ${295 - wind} ${228 - wind * 1.65} L 327 216 Z`, citron),
        draw(`M 343 212 L 322 222 L ${295 - wind} ${228 - wind * 1.65} L ${309 - wind} ${234 - wind * 1.4} Z`, mustard),
        draw(pose.backArm, "#d26b5e"),
        draw(pose.fingers, "#efb07b"),
        vector.group({ id: "lantern", ...studyPart("upa", "lantern"), transform: `translate(${pose.lanternX} ${pose.lanternY}) rotate(${pose.lanternAngle})` },
          draw("M -23 16 L -3 10 L 23 16 L 34 34 L 16 57 L -14 51 L -29 34 Z", "#ebbb66"),
          pen("M -1 16 Q -11 4 -4 0 Q 7 -5 8 3 L 4 15", ink, 3),
          draw("M -12 15 L 8 13 L 13 38 L -12 42 Z", aubergine),
          draw("M -8 18 L 5 16 L 9 35 L -8 37 Z", squash),
          draw(`M 0 35 Q -8 33 -4 27 L ${wick} 20 L 4 29 Q 6 34 0 35 Z`, ivory),
          draw("M -13 37 L 13 35 L 15 41 L -15 44 Z", ink),
        ),
        draw(`M ${pose.lanternX - 11} ${pose.lanternY - 3} l 9 -4 8 3 -3 7 -10 4 Z`, "#efb07b"),
      ),
    );
  },
});
