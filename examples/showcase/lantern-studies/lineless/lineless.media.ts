import { Vector, vector, video } from "@foxworth/superimg";

const source = "examples/showcase/lantern-studies/lineless/lineless.media.ts";

function cut(fill: string, d: string) {
  return vector.path({ fill, d });
}

function paper(entity: string, line: number) {
  return { entity, sourceRef: `${source}:${line}`, semantic: { origin: { file: source, line } } };
}

function grass(x: number, y: number, scale: number, bend: number, tone: string) {
  return vector.group({ transform: { x, y, scale } },
    cut(tone, `M0 2Q-3-20 ${-10 - bend}-28Q-4-26 4-7Q3-26 ${4 - bend}-35Q13-26 8-8Q12-16 ${18 - bend}-19Q16-11 11 2Z`));
}

export default video({
  size: { width: 768, height: 432 },
  fps: 24,
  duration: "4s",
  poster: "2.2s",
  render(ctx) {
    const d = ctx.director({ gather: "32%", shelter: "26%", ease: "42%" });
    const lift = d.in("gather");
    const cover = d.in("shelter");
    const ease = d.in("ease");
    const wind = 0.12 + 0.88 * Math.sin((Math.PI / 2) * lift) * (1 - ease * ease * 0.91);
    const shield = Math.sin(Math.PI * cover / 2) * (1 - ease * ease * 0.65);
    const flutter = Math.sin(ctx.timeline.seconds * 13) * wind;
    const lean = wind * 7;
    const armX = 508 - 13 * shield;
    const armY = 260 + 5 * shield;

    return Vector({ width: ctx.width, height: ctx.height, viewBox: { x: 0, y: 0, width: 768, height: 432 } },
      cut("#504762", "M0 0H768V432H0Z"),
      cut("#6D536B", "M0 76C97 107 202 86 286 102C431 129 581 105 768 52V432H0Z"),
      cut("#9A687A", "M0 130C177 162 262 119 425 140C554 155 682 131 768 100V432H0Z"),
      cut("#BB8388", "M0 180C143 195 211 172 307 173C479 176 631 156 768 132V432H0Z"),
      cut("#DC9B91", "M0 223C170 211 293 217 421 193C534 172 677 189 768 163V432H0Z"),
      cut("#F1B49A", "M0 242C111 232 150 232 229 239C372 255 514 204 768 207V432H0Z"),
      vector.circle({ cx: 174, cy: 174, r: 55, fill: "#F4C09E" }),
      cut("#BB8388", "M84 144Q127 139 159 143Q129 147 90 147ZM185 148Q224 145 259 145L245 148Q215 152 185 148Z"),
      cut("#DC9B91", "M74 202Q114 195 166 199Q219 201 253 193Q230 205 191 205Q144 202 110 206Z"),
      cut("#DFA49A", "M449 161Q514 153 580 155Q550 163 514 163ZM566 88Q609 80 650 82L611 88Z"),
      cut("#AE7F8A", "M0 263L26 258L60 230L84 218L101 222L115 216L149 232L181 239L207 259L256 268L310 258L383 226L427 218L459 230L488 260L559 283L634 261L689 225L709 216L727 222L768 252V432H0Z"),
      cut("#C38F90", "M25 260L60 230L84 218L101 222L115 216L134 226L115 223L100 232L92 230L72 242Z"),
      cut("#8C6C83", "M0 264Q57 283 102 280Q146 274 178 279Q216 291 271 277Q331 256 370 264Q422 273 455 267Q500 260 551 283Q619 306 684 275Q721 261 768 265V432H0Z"),
      cut("#76647D", "M0 283Q54 302 104 304Q153 306 221 286Q255 283 291 295Q334 310 381 312Q443 319 495 306Q565 289 608 307Q675 337 768 287V432H0Z"),
      cut("#5F546E", "M0 321Q54 297 99 309Q133 321 173 321Q234 313 267 319Q322 335 374 335Q452 348 506 325Q560 306 603 323Q666 348 768 321V432H0Z"),
      cut("#45425B", "M0 363Q60 349 115 353Q177 360 221 353Q264 349 303 358Q354 362 392 348Q443 335 473 338Q515 341 547 333Q596 316 640 320Q704 331 768 294V432H0Z"),
      cut("#57506A", "M43 374Q102 358 155 369Q211 377 270 363Q232 379 188 380Q169 379 145 374Q90 368 43 374ZM593 342Q613 327 660 334Q690 334 715 330Q690 342 671 344Q629 333 593 342Z"),
      cut("#34374F", "M0 395Q34 382 82 387Q157 398 208 385Q256 371 296 380Q348 393 402 373Q461 357 505 361Q564 370 610 354Q660 343 708 344Q741 343 768 334V432H0Z"),
      cut("#2D3048", "M0 417Q54 397 104 411Q147 420 205 404Q257 390 300 403Q347 409 396 396Q434 380 474 390Q533 404 602 383Q667 364 715 370Q739 370 768 357V432H0Z"),

      // The silhouette carries the story in a full-width scene.
      vector.ellipse({ cx: 481, cy: 340, rx: 50, ry: 8, fill: "#39374E" }),
      vector.group(paper("planted-boots", 58),
        cut("#25273A", "M463 282L484 282Q483 303 472 324L474 332L461 337L451 337Q447 335 451 330L455 325Z"),
        cut("#302B40", "M477 282L498 280Q493 302 499 321L510 330Q513 335 505 336L488 335L482 327Q486 310 478 303Z"),
        cut("#514355", "M481 294L491 295L492 314L488 319Q487 306 481 294ZM489 328L504 331L505 333L491 332Z")),

      vector.group({ ...paper("traveler", 63), transform: { rotate: lean, originX: 482, originY: 292 } },
        cut("#4B3D57", `M477 218Q455 228 445 ${241 - 7 * wind}
          Q426 ${254 - 20 * wind} ${413 - 37 * wind} ${256 - 9 * flutter}
          Q${416 - 31 * wind} ${274 - 11 * wind} ${431 - 20 * wind} ${277 - 12 * flutter}
          Q436 ${287 - 10 * wind} 453 286Q466 304 490 294Q505 282 499 255Q493 229 477 218Z`),
        cut("#624D68", `M475 220Q453 ${230 - 2 * wind} 438 ${244 - 12 * wind}
          Q416 ${255 - 16 * wind} ${413 - 37 * wind} ${256 - 9 * flutter}
          Q${428 - 26 * wind} ${268 - 9 * wind} 447 ${267 - 9 * flutter}
          Q455 263 466 250Q473 237 487 230Z`),
        cut("#76617A", `M470 224Q458 237 449 ${246 - 8 * wind}
          Q426 ${255 - 15 * wind} ${416 - 35 * wind} ${256 - 9 * flutter}
          Q435 ${258 - 12 * wind} 451 ${252 - 5 * wind}Q465 244 476 231Z`),
        cut("#53435C", "M481 225Q495 229 502 253L506 284Q495 297 481 294Q477 278 473 254Q471 237 481 225Z"),
        vector.group({ ...paper("hood-profile", 76), transform: { rotate: 15 * shield - 5 * wind, originX: 485, originY: 217 } },
          cut("#412F48", "M516 210Q512 190 506 180Q496 168 481 175Q465 169 459 184Q455 189 457 201Q441 213 439 228Q450 222 462 225Q475 231 484 224Z"),
          cut("#674766", "M504 182Q489 171 479 182Q470 180 467 190Q464 204 454 211Q467 211 470 222Q478 224 488 217Q488 191 504 182Z"),
          cut("#E7AB91", "M497 185Q505 185 510 195L511 200L518 205L512 209L511 214L506 218L498 217L495 225L486 217Q490 207 487 201Q485 192 497 185Z"),
          cut("#BB7C80", "M487 198Q491 190 497 187Q490 199 498 213L506 218L498 217L493 223L486 217Q490 206 487 198Z"),
          cut("#5E4257", "M503 198Q506 196 509 199L507 201Q505 199 503 200Z"),
          cut("#A45C6C", "M505 212L512 210L511 212L507 214Z"),
        ),
        cut("#A56770", `M477 216Q488 215 499 222L497 230Q487 225 475 229
          Q456 ${235 - 5 * wind} ${436 - 20 * wind} ${232 - 10 * flutter}
          L${447 - 18 * wind} ${226 - 9 * flutter}Q459 ${224 - 4 * wind} 477 216Z`),
        cut("#D18B80", "M476 218Q485 218 498 222L496 226Q487 223 479 226Z"),
      ),

      // The far hand carries the loop while the near forearm crosses above the flame.
      cut("#65516B", `M487 ${235 + lean / 4}Q500 233 507 246Q515 247 ${armX + 25} ${armY - 14}L${armX + 27} ${armY - 5}Q514 267 ${armX} ${armY + 5}Q495 258 487 ${235 + lean / 4}Z`),
      cut("#DDA287", `M${armX + 23} ${armY - 14}L${armX + 30} ${armY - 15}Q${armX + 38} ${armY - 11} ${armX + 34} ${armY - 7}L${armX + 27} ${armY - 5}Z`),
      vector.group({ ...paper("lantern", 93), transform: { x: armX + 32, y: armY - 11, rotate: 9 * flutter * (1 - shield * 0.8) } },
        vector.circle({ cx: 0, r: 35 + 4 * shield, cy: 25, fill: "#F7AD79", opacity: 0.12 }),
        vector.circle({ cx: 0, r: 24, cy: 26, fill: "#FFC888", opacity: 0.19 }),
        cut("#71485B", "M-4 10V2Q0-5 4 2V10H2V3Q0-1-2 3V10Z"),
        cut("#4A3C52", "M-10 13L-6 9H6L10 13L8 32L12 35L9 39H-9L-12 35L-8 32Z"),
        cut("#FFC279", "M-7 15H7L5 33H-5Z"),
        cut("#EA9166", "M-7 15H-3L-2 33H-5Z"),
        cut("#FFE7AF", `M-3 30Q-5 26 ${flutter * 2} ${20 - shield * 2}Q4 26 3 30Q0 33-3 30Z`),
        cut("#AD7370", "M-9 12H9L10 15H-10ZM-9 34H9L10 36H-10Z"),
      ),
      vector.group({ ...paper("sheltering-hand", 103), transform: { x: 487 + 2 * shield, y: 239 + lean / 3 } },
        cut("#84637B", `M-8-5Q4-8 12 4Q18 ${26 - 16 * shield} ${11 + 26 * shield} ${35 - 25 * shield}
          L${5 + 30 * shield} ${41 - 24 * shield}Q0 ${37 - 13 * shield} -3 ${22 - 4 * shield}Q-7 9-8-5Z`),
        cut("#EDAE90", `M${11 + 26 * shield} ${35 - 25 * shield}Q${16 + 25 * shield} ${34 - 29 * shield} ${20 + 26 * shield} ${37 - 29 * shield}
          Q${21 + 28 * shield} ${42 - 26 * shield} ${16 + 29 * shield} ${44 - 25 * shield}Q${12 + 28 * shield} ${46 - 26 * shield} ${5 + 30 * shield} ${41 - 24 * shield}Z`),
      ),

      grass(103, 390, 1.48, wind * 16, "#39394F"),
      grass(126, 391, 0.89, wind * 18, "#35354B"),
      grass(311, 376, 0.75, wind * 16, "#5B5269"),
      grass(361, 368, 0.56, wind * 14, "#6C5B73"),
      grass(580, 356, 0.79, wind * 14, "#61566D"),
      grass(601, 354, 1.16, wind * 16, "#4D4760"),
      grass(721, 371, 1.5, wind * 15, "#3D3D54"),
      grass(738, 371, 1.9, wind * 16, "#37384F"),
      grass(76, 426, 2.7, wind * 16, "#272C41"),
      grass(689, 427, 2.2, wind * 19, "#272C41"),
      ...[0, 1, 2, 3, 4, 5].map((seed) => {
        const drift = (ctx.timeline.seconds * (0.25 + seed * 0.013) + seed * 0.153) % 1;
        return vector.group({
          transform: { x: 728 - drift * 465, y: 147 + (seed % 3) * 37 + Math.sin(drift * 8 + seed) * 8 },
          opacity: Math.sin(drift * Math.PI) * wind * 0.44,
        }, cut("#F3C0AD", seed % 2 === 0 ? "M0 2Q18-4 40 1Q21 1 0 2Z" : "M0 3Q9-1 18 0Q10 3 0 3Z"));
      }),
    );
  },
});
