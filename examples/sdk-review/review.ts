import { createDomPlayer } from "@foxworth/superimg/player";
import { diffTrajectories, type PlannedOutput } from "@foxworth/superimg/runtime";
import { expectMedia, mountTrajectoryReview } from "@foxworth/superimg/testing";
import { covers } from "./cover.js";

const original = covers("Night train");
const input = document.querySelector<HTMLInputElement>("#headline")!;
const form = document.querySelector("form")!;
const result = document.querySelector("#result")!;
const targets = document.querySelector("main")!;
const template = document.querySelector("template")!;
const dispose: Array<() => void> = [];

async function compare(before: PlannedOutput, after: PlannedOutput) {
  const card = template.content.querySelector("article")!.cloneNode(true) as HTMLElement;
  targets.append(card);
  const report = diffTrajectories(before.media, after.media, { times: [0, 1] });
  const name = [after.editionId === "default" ? "wide" : after.editionId, after.variantId].join(" / ");
  try {
    expectMedia(report).toHavePreservedPosition("stamp").toHaveNoNewClipping().toHaveNoNewOverlaps();
    card.dataset.check = "pass";
  } catch {
    card.dataset.check = "review";
  }
  card.querySelector("h2")!.textContent = name + " · " + card.dataset.check;
  async function mount(target: PlannedOutput, index: number) {
    const stage = card.querySelectorAll<HTMLElement>(".stage")[index]!;
    stage.style.aspectRatio = target.size.width + "/" + target.size.height;
    const player = createDomPlayer({ container: stage.querySelector<HTMLElement>(".player")!, audio: false });
    dispose.push(() => player.dispose());
    const load = await player.load(target.media);
    if (load.status !== "success") throw new Error(name + " failed to load");
    return { player, overlay: stage.querySelector<HTMLElement>(".overlay")! };
  }
  const [left, right] = await Promise.all([mount(before, 0), mount(after, 1)]);
  dispose.push(mountTrajectoryReview(card.querySelector("section")!, report, {
    overlays: { before: left.overlay, after: right.overlay },
    async seek(times) {
      await Promise.all([left.player.seekLatest({ seconds: times.before }), right.player.seekLatest({ seconds: times.after })]);
    },
    openSource(change) {
      if (change.sourceRef === "#headline") { input.focus(); input.select(); }
    },
  }));
  return card.dataset.check === "pass";
}

async function rerun() {
  const controls = form.querySelectorAll("button, input");
  controls.forEach(el => el.setAttribute("disabled", ""));
  result.textContent = "Comparing covers…";
  dispose.splice(0).reverse().forEach(cleanup => cleanup());
  targets.replaceChildren();
  try {
    const draft = covers(input.value);
    let passed = 0;
    for (const after of draft) {
      const before = original.targets.find(t => t.editionId === after.editionId && t.variantId === after.variantId)!;
      if (await compare(before, after)) passed++;
    }
    result.textContent = passed + " of " + draft.targets.length + " pass at 0s and 1s · checked stamp position, clipping and overlap";
  } catch (error) {
    result.textContent = String(error);
    throw error;
  } finally {
    controls.forEach(el => el.removeAttribute("disabled"));
  }
}

form.onsubmit = event => { event.preventDefault(); void rerun(); };
document.querySelector<HTMLButtonElement>("#shorten")!.onclick = () => {
  input.value = "Night crossing";
  void rerun();
};
void rerun();
