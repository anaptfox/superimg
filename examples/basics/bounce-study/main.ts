import type { StudyData } from "@foxworth/superimg/interactive";
import { createInteractivePlayer } from "@foxworth/superimg/interactive";
import bounce from "./bounce-study.media.ts";

const start = document.querySelector<HTMLFormElement>("#start")!;
const participant = document.querySelector<HTMLInputElement>("#participant")!;
const controls = document.querySelector<HTMLElement>("#controls")!;
const status = document.querySelector<HTMLElement>("#status")!;
const player = createInteractivePlayer<StudyData<number>>({
  container: "#player",
  playbackMode: "once",
});

function reportError(error: unknown) {
  controls.replaceChildren();
  status.textContent = error instanceof Error ? error.message : String(error);
}

function button(label: string, action: () => void | Promise<void>) {
  const control = document.createElement("button");
  control.type = "button";
  control.textContent = label;
  control.onclick = () => {
    void Promise.resolve().then(action).catch(reportError);
  };
  controls.append(control);
}

start.onsubmit = (event) => {
  event.preventDefault();
  if (start.hidden || !participant.value.trim()) return;
  start.hidden = true;
  void run(participant.value.trim()).catch(reportError);
};

async function run(participantId: string) {
  const session = bounce.createSession(participantId);
  const loaded = await player.load(bounce, { data: session.data });
  if (loaded.status !== "success") throw new Error(loaded.message);

  async function present() {
    controls.replaceChildren();
    await player.setData(session.data);
    showControls();
  }

  function showControls() {
    const { view } = session.data;
    switch (view.phase) {
      case "stimulus":
        status.textContent = `Trial ${view.trialNumber} of ${view.totalTrials}`;
        button("Play bounce", async () => {
          controls.replaceChildren();
          await player.player.seek({ frame: 0 });
          player.play();
        });
        break;
      case "question":
        status.textContent = view.ask.prompt;
        for (const choice of view.ask.choices ?? []) {
          button(choice, () => {
            session.answer(choice);
            return present();
          });
        }
        session.startResponseTimer();
        break;
      case "reveal":
        status.textContent = view.message;
        button("Continue", () => {
          session.next();
          return present();
        });
        break;
      case "complete":
        status.textContent = "Study complete. Download your responses.";
        for (const format of ["json", "csv"] as const) {
          button(`Download ${format.toUpperCase()}`, () => {
            const mime = format === "json" ? "application/json" : "text/csv";
            const url = URL.createObjectURL(new Blob([session.exportResults(format)], { type: mime }));
            const link = document.createElement("a");
            link.href = url;
            link.download = `bounce-study.${format}`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          });
        }
    }
    controls.querySelector("button")?.focus();
  }

  player.player.on("ended", () => {
    if (session.data.view.phase === "stimulus") {
      session.showQuestion();
      void present().catch(reportError);
    }
  });
  showControls();
}

window.addEventListener("pagehide", () => player.dispose(), { once: true });
