import { Frame, Vector, vector } from "@foxworth/superimg";
import type { GameEvent, Study } from "../game";

const take = "Take lantern";
const hang = "Hang lantern";
const deadline = 6.5;
const file = "examples/showcase/lantern-games/lineless/study.ts";

function part(entity: string) {
  return { entity, sourceRef: `${file}#${entity}`, semantic: { origin: { file, blockId: entity } } };
}

function progress(t: number, start: number, end: number) {
  return Math.max(0, Math.min(1, (t - start) / (end - start)));
}

function ease(p: number) {
  return p * p * (3 - 2 * p);
}

function run(events: readonly GameEvent[]) {
  let picked: number | undefined;
  let mounted: number | undefined;
  for (const event of events) {
    if (event.at >= deadline) break;
    if (event.action === take && picked === undefined) picked = event.at;
    if (event.action === hang && picked !== undefined && mounted === undefined) mounted = event.at;
  }
  return { picked, mounted };
}

function cut(fill: string, d: string, opacity = 1) {
  return vector.path({ fill, d, opacity });
}

function leaf(x: number, y: number, scale: number, rotate: number, fill: string) {
  return vector.group({ transform: { x, y, scale, rotate } },
    cut(fill, "M0 0Q7-17 23-12Q20-2 0 0Z"));
}

function tree(x: number, y: number, scale: number, wood: string, shade: string, canopy: string, foil: string) {
  return vector.group({ transform: { x, y, scale } },
    cut(wood, "M-19 10Q-7-32-10-76L-38-114L-36-124L-9-100L2-154L14-156L10-102L49-132L56-124L13-77Q12-29 26 6L38 10Z"),
    cut(shade, "M5 9Q-2-33 3-91L13-123L9-76Q10-25 25 6L34 10Z"),
    cut(canopy, "M-89-130Q-105-151-80-170Q-79-192-52-192Q-31-218-12-198Q17-220 44-192Q74-207 83-180Q105-167 94-149Q94-127 61-129Q44-105 15-121Q-12-104-37-124Q-67-111-89-130Z"),
    cut(foil, "M-77-171Q-57-176-53-191Q-30-211-11-197Q13-215 40-194Q20-195 5-183Q-15-185-29-170Q-53-179-77-171Z"),
    leaf(49, -155, 0.7, -17, foil),
    leaf(-62, -143, 0.9, 22, foil),
    leaf(16, -132, 0.8, -14, foil),
    cut("#bd7972", "M-54-156l4-5 4 3-2 5-5 1ZM30-163l4-4 4 2-1 5-5 1ZM63-149l4-3 3 4-3 4-4-1Z", 0.62),
  );
}

function blades(x: number, y: number, scale: number, fill: string) {
  return vector.group({ transform: { x, y, scale } },
    cut(fill, "M-17 1Q-23-11-34-20Q-20-16-9-4Q-8-19-18-34Q-6-30 0-6Q3-22 16-31Q10-20 9-5Q26-16 34-13Q24-10 17 2Z"));
}

function lantern(x: number, y: number, t: number, glow: number, tilt: number) {
  return vector.group({ ...part("lantern"), transform: { x, y, rotate: tilt } },
    vector.circle({ cx: 0, cy: 20, r: 55 + glow * 16, fill: "#f5b674", opacity: glow * 0.07 }),
    vector.circle({ cx: 0, cy: 20, r: 38 + glow * 9, fill: "#ffe1a9", opacity: glow * 0.11 }),
    vector.circle({ cx: 0, cy: 19, r: 27, fill: "#ffd88f", opacity: glow * 0.18 }),
    cut("#eba668", "M-6 2V-4Q-6-12 0-12Q6-12 6-4V2H3V-4Q3-9 0-9Q-3-9-3-4V2Z"),
    cut("#654658", "M-16 8L-8 0H8L16 8L13 34L16 39L11 43H-11L-16 39L-13 34Z"),
    cut("#ec9c53", "M-12 9H12L9 34H-9Z"),
    cut("#ffd183", "M-7 9H9L6 34H-5Z"),
    cut("#fff1b7", `M-4 29Q-7 25 ${Math.sin(t * 12) * 2} 14Q6 21 5 28Q0 34-4 29Z`, 0.72 + glow * 0.26),
    cut("#ad6d67", "M-15 6H15L16 9H-16ZM-15 36H15L16 39H-16Z"),
  );
}

function fox(x: number, y: number, step: number) {
  const tail = Math.sin(step * 9) * 8;
  return vector.group({ ...part("orchard-keeper"), transform: { x, y } },
    vector.ellipse({ cx: 1, cy: 9, rx: 31, ry: 5, fill: "#161e37", opacity: 0.6 }),
    vector.group({ transform: { rotate: tail, originX: -13, originY: -14 } },
      cut("#b5695b", "M-9-8Q-33 6-53-5Q-70-14-69-33Q-52-25-42-26Q-20-27-9-8Z"),
      cut("#d89a78", "M-69-33Q-54-26-47-26L-48-22L-43-20L-52-17L-50-11Q-67-13-69-33Z")),
    cut("#302840", "M-11-19L-14 4Q-11 8 0 8L4 5L0 1L5-15ZM7-17L9 4Q17 9 25 7L27 3L21-1L22-18Z"),
    cut("#75495a", "M-10-43Q0-51 10-45Q22-33 23-16Q13-8-17-14Q-16-32-10-43Z"),
    cut("#965c65", "M-10-43Q-1-49 6-43Q1-27-12-18L-17-14Q-16-33-10-43Z"),
    cut("#c4745e", "M-8-47Q-19-58-13-72L-9-86Q3-81 5-68L13-69L16-84Q27-78 27-65Q28-54 41-51Q38-41 29-39Q9-33-8-47Z"),
    cut("#e6ab84", "M-1-52Q15-55 23-54Q31-49 41-51Q38-41 29-39Q9-35-1-45Z"),
    cut("#eeae89", "M-9-78Q-2-75 0-66L-9-69ZM18-78Q24-74 24-66L17-68Z"),
    cut("#302840", "M27-56Q30-59 32-55L30-53ZM37-52L42-52Q43-48 39-47Z"),
    cut("#df936e", "M-9-51Q5-46 20-44L19-37Q4-37-6-41L-25-34L-22-41L-34-40Z"),
    cut("#a76b6a", "M10-34Q21-38 26-31L39-36L44-31Q37-21 29-22Q18-22 10-34Z"));
}

function sideOfGate(x: number, direction: number, open: number) {
  return vector.group({ transform: { x, y: 192, scaleX: direction * (1 - open * 0.83) } },
    cut("#26293d", "M0 3Q18-1 45 26V99L0 94Z"),
    cut("#494454", "M0 8Q20 6 43 30L43 35Q22 15 0 13ZM0 39Q19 37 44 47V52Q18 45 0 47ZM0 72L44 77V83L0 80Z"),
    cut("#594957", "M7 11L11 11V95L7 94ZM19 15L23 17V97L19 96ZM31 23L34 25V98L31 98Z"),
    cut("#b6947d", "M38 51l5 1v6l-5-1Z"));
}

const landscape = vector.group({},
  cut("#231f3b", "M0 0H768V432H0Z"),
  cut("#382942", "M0 64Q121 53 260 77Q406 102 563 52Q673 20 768 31V432H0Z"),
  cut("#50374d", "M0 129Q117 100 239 116Q382 139 545 113Q690 84 768 91V432H0Z"),
  cut("#6b495a", "M0 173Q101 145 214 153Q315 176 451 152Q621 119 768 139V432H0Z"),
  vector.circle({ cx: 321, cy: 114, r: 52, fill: "#935e6b" }),
  vector.circle({ cx: 321, cy: 114, r: 43, fill: "#e3a886" }),
  cut("#c38379", "M278 113Q304 109 333 113Q320 117 279 117ZM327 134Q348 130 362 129L359 134Q345 137 312 138Z"),
  cut("#5a4055", "M0 217Q80 178 132 176Q199 174 254 187Q321 179 379 167Q443 151 515 174Q631 200 768 128V432H0Z"),
  cut("#48384f", "M0 221Q74 210 136 224Q231 240 319 205Q405 176 519 207Q624 223 768 158V432H0Z"),
  tree(335, 253, 0.43, "#42364d", "#4c3c53", "#523b51", "#674656"),
  tree(422, 242, 0.5, "#41354e", "#4a3950", "#4a394f", "#5d4257"),
  tree(710, 249, 0.62, "#3c314b", "#463950", "#49344e", "#593e56"),
  cut("#3d3a52", "M0 252Q126 227 229 254Q344 273 434 232Q534 191 616 231Q695 268 768 221V432H0Z"),
  cut("#34394f", "M0 282Q89 258 206 280Q343 298 446 256Q582 221 685 271Q742 281 768 263V432H0Z"),
  cut("#2b324a", "M0 309Q66 288 166 305Q247 327 325 296Q449 252 571 278Q663 309 768 283V432H0Z"),
  cut("#7c6467", "M153 357Q260 355 318 337Q438 297 549 277L594 276Q502 300 427 334Q355 365 298 371L181 393L91 391Z"),
  cut("#96736f", "M181 362Q253 359 320 340Q443 299 555 279L564 280Q432 310 335 347Q260 371 181 375L129 384Z"),
  cut("#665765", "M146 390Q261 373 308 366Q390 350 434 328Q372 371 295 379Q202 384 167 397Z"),
  cut("#212a41", "M0 377Q66 366 105 375Q140 377 182 404Q247 410 313 390Q398 364 445 369Q493 364 542 350Q651 322 768 344V432H0Z"),
  cut("#192238", "M0 408Q93 400 155 427Q228 439 327 405Q402 386 471 398Q528 401 562 374Q665 348 768 371V432H0Z"),
  tree(99, 343, 1.25, "#2b293f", "#3b3048", "#30283f", "#49324a"),
  tree(751, 359, 1.36, "#26253a", "#352e44", "#2b273f", "#44304a"),
);

function draw(t: number, events: readonly GameEvent[]) {
  const { picked, mounted } = run(events);
  const carry = picked === undefined ? 0 : ease(progress(t, picked, picked + 0.85));
  const deliverStart = mounted === undefined ? 0 : Math.max(mounted, (picked ?? 0) + 0.68);
  const deliverySpeed = Math.min(1, (7.85 - deliverStart) / 1.65);
  const deliver = mounted === undefined ? 0 : ease(progress(t, deliverStart, deliverStart + 0.62 * deliverySpeed));
  const open = mounted === undefined ? 0 : ease(progress(t, deliverStart + 0.31 * deliverySpeed, deliverStart + 1.18 * deliverySpeed));
  const fade = mounted === undefined ? ease(progress(t, deadline, deadline + 0.75)) : 0;
  const arrival = ease(progress(t, 0, 0.7));
  const walkThrough = mounted === undefined ? 0 : ease(progress(t, deliverStart + 0.76 * deliverySpeed, deliverStart + 1.65 * deliverySpeed));
  const keeperX = 198 + arrival * 16 + carry * 276 + walkThrough * 78;
  const keeperY = 339 - carry * 19 - walkThrough * 39;
  const handX = keeperX + 43;
  const handY = keeperY - 31;
  const grip = picked === undefined ? 0 : ease(progress(t, picked, picked + 0.16));
  const lightX = 262 + (handX - 262) * grip;
  const lightY = 201 + (handY - 201) * grip;
  const glow = (0.82 + Math.sin(t * 4) * 0.14) * (1 - fade * 0.7);

  return Frame({ width: 768, height: 432 },
    Vector({ width: 768, height: 432, viewBox: { x: 0, y: 0, width: 768, height: 432 } },
      landscape,
      vector.group(part("orchard-gate"),
        cut("#393648", "M520 299V210Q522 150 579 145Q626 146 639 199V291L615 293V205Q608 171 580 171Q551 173 545 212V298Z"),
        cut("#25283d", "M539 297V213Q544 168 581 165Q615 169 622 207V291L611 292V213Q608 180 581 178Q555 179 551 216V296Z"),
        cut("#79656a", "M520 214Q521 157 567 147L565 155Q533 166 530 211L530 280L522 279Z"),
        cut("#5e515f", "M560 151Q583 142 598 149L595 157Q581 153 566 158ZM607 153Q624 164 628 178L620 179Q612 169 603 163ZM524 242L538 241V245L524 246ZM622 235L635 234V238L622 239ZM624 264L635 261V265L624 268Z"),
        cut("#a09180", "M575 169V182Q575 188 581 188Q586 188 586 181H583Q583 185 581 185Q578 185 578 182V168Z"),
        cut("#f2bb80", "M546 282Q547 229 552 209Q557 181 581 176Q605 181 611 212L616 286Z", open * 0.28),
        cut("#ffd484", "M551 284Q574 279 613 282Q525 332 409 346Q487 317 551 284Z", open * 0.2),
        sideOfGate(537, 1, open),
        sideOfGate(623, -1, open),
        cut("#5c555c", "M510 301Q565 290 646 291L649 297Q571 297 508 307ZM507 311Q565 297 650 299L653 304Q565 305 507 318Z")),
      vector.group(part("lantern-hook"),
        cut("#362a40", "M229 328L236 210Q237 185 260 185L270 193L268 200H262V195Q250 190 245 206L242 327Z"),
        cut("#8e6164", "M233 319L239 212Q240 196 249 192Q244 199 243 216L238 320Z"),
        cut("#574250", "M222 322L246 321L246 329L221 331Z")),
      fox(keeperX, keeperY + Math.sin(t * 28) * Math.sin(Math.PI * carry) * 2.2, t),
      lantern(lightX + (581 - lightX) * deliver, lightY + (196 - lightY) * deliver - Math.sin(deliver * Math.PI) * 35, t, glow, (Math.sin(t * 5) * 5 + 12 * Math.sin(carry * Math.PI)) * (1 - deliver)),
      blades(56, 399, 1.3, "#25283e"),
      blades(86, 373, 0.62, "#443b50"),
      blades(214, 399, 0.75, "#363146"),
      blades(355, 400, 1.35, "#242a42"),
      blades(481, 365, 0.69, "#4c4353"),
      blades(648, 352, 0.94, "#39354b"),
      blades(722, 410, 1.75, "#252841"),
      ...Array.from({ length: 13 }, (_, i) => {
        const drift = (t * 0.24 + i * 0.173) % 1;
        return vector.circle({
          cx: 97 + (i * 91 % 595) + Math.sin(t * 1.2 + i) * 13,
          cy: 202 + (i * 43 % 163) - drift * (9 + open * 30),
          r: i % 3 === 0 ? 2 : 1.15,
          fill: "#ffd391",
          opacity: Math.sin(Math.PI * drift) * (0.28 + open * 0.51),
        });
      }),
      cut("#191b32", "M0 0H768V432H0Z", (1 - arrival) * 0.25 + fade * 0.24),
    ));
}

export default {
  title: "The Paper Orchard",
  instruction: "Take the lantern from its hook, then hang it over the orchard gate.",
  controls: [take, hang],
  demo: [{ at: 1.8, action: take }, { at: 4.5, action: hang }],
  outcome(t, events) {
    const { picked, mounted } = run(events);
    if (mounted !== undefined) return "You opened the orchard gate.";
    if (t >= deadline) return "Night fell. The gate stayed shut.";
    if (picked !== undefined) return "Lantern in hand. Hang it over the gate.";
    return "The lantern is waiting on its hook.";
  },
  draw,
} satisfies Study;
