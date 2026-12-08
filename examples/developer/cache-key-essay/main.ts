import essay from "./cache-key-live.media.js";
import { mountCacheKeyEssay } from "./mount.js";

const container = document.querySelector<HTMLElement>("#player")!;
const navigation = document.querySelector<HTMLElement>("#steps")!;
const note = document.querySelector<HTMLElement>("#note")!;

function report(error: unknown) {
  note.textContent = error instanceof Error ? error.message : "The lesson could not be displayed.";
}

function renderNote(prose: string, prompt: string) {
  note.replaceChildren();
  let offset = 0;
  for (const match of prose.matchAll(/\[([^\]]+)\]\(concept:([\w-]+)\)/g)) {
    note.append(prose.slice(offset, match.index));
    const link = document.createElement("button");
    link.type = "button";
    link.textContent = match[1]!;
    link.dataset.concept = match[2]!;
    link.addEventListener("click", () => {
      const surface = container.querySelector("iframe")?.contentDocument;
      surface?.querySelector<HTMLElement>(
        `[data-si-node="${CSS.escape(link.dataset.concept!)}"][tabindex]`,
      )?.focus();
    });
    note.append(link);
    offset = match.index + match[0].length;
  }
  note.append(prose.slice(offset), prompt ? ` ${prompt}` : "");
}

async function start() {
  const player = await mountCacheKeyEssay(container, report);
  let navigationQueue = Promise.resolve();
  const steps = essay.guide.steps.map((step) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = step.label;
    button.addEventListener("click", () => {
      navigationQueue = navigationQueue.then(async () => {
        await player.guide.goToStep(step.id);
      }).catch(report);
    });
    navigation.append(button);
    return { step, button };
  });
  const updateStep = () => {
    const shown = player.guide.currentStep;
    for (const { step, button } of steps) {
      if (step.id === shown?.stepId) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
    }
    renderNote(shown?.note ?? "", shown?.prompt ?? "");
  };
  player.on("stepchange", updateStep);
  player.on("action", ({ nodeId, trigger }) => {
    const link = note.querySelector(`[data-concept="${CSS.escape(nodeId)}"]`);
    if (trigger === "hover-enter" || trigger === "focus") link?.setAttribute("data-active", "");
    if (trigger === "hover-leave" || trigger === "blur") link?.removeAttribute("data-active");
  });
  updateStep();
  window.addEventListener("pagehide", () => player.dispose(), { once: true });
}

void start().catch(report);
