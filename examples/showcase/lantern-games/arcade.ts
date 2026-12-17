import { createDomPlayer } from "@foxworth/superimg/player";
import { catalog } from "./catalog";
import { makeGame, fps, size, type GameEvent } from "./game";

function element<T extends HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
const picker = element<HTMLSelectElement>("study");
const stage = element("stage");
const film = element<HTMLVideoElement>("film");
const mode = element<HTMLButtonElement>("mode");
const start = element<HTMLButtonElement>("start");
const pause = element<HTMLButtonElement>("pause");
const status = element("status");
const time = element("time");
const actions = element("actions");
const movies: Record<string, string> = JSON.parse(element("movies").textContent!);
const player = createDomPlayer({ container: stage, size, playbackMode: "once", audio: false });
let selected = catalog[0]!;
let events: GameEvent[] = [];
let phase: "ready" | "running" | "paused" | "finished" = "ready";
let pending = true;
let generation = 0;
let watching = false;

function refresh() {
  if (pending || watching) return;
  const state = player.getState();
  const t = state.currentFrame / fps;
  if (state.currentFrame >= state.totalFrames - 1 && phase === "running") phase = "finished";
  time.textContent = t.toFixed(1) + " / 8s";
  phaseControls();
  const message = selected.study.outcome(t, events);
  if (status.textContent !== message) status.textContent = message;
}
function phaseControls() {
  start.textContent = phase === "ready" ? "Start round" : "Restart";
  pause.hidden = phase !== "running" && phase !== "paused";
  pause.textContent = phase === "paused" ? "Resume" : "Pause";
  for (const button of actions.querySelectorAll("button")) button.disabled = pending || phase !== "running";
}
function apply(action: string) {
  if (pending || watching || phase !== "running") return;
  events = [...events, { at: player.getState().currentFrame / fps, action }];
  void player.setInputs({ events }).catch(showError);
  refresh();
}
function showError(reason: unknown) {
  status.textContent = reason instanceof Error ? reason.message : String(reason);
}
async function loadRound(play: boolean) {
  const request = ++generation;
  pending = true;
  phase = "ready";
  events = [];
  start.disabled = true;
  phaseControls();
  const result = await player.load(makeGame(selected.study).live, { preserveTime: false });
  if (request !== generation) return;
  if (result.status !== "success") { showError(result.message); return; }
  pending = false;
  start.disabled = false;
  if (play) { phase = "running"; player.play(); }
  refresh();
}
function showGame() {
  watching = false;
  film.pause();
  film.hidden = true;
  stage.hidden = false;
  element("tools").hidden = false;
  mode.textContent = "Watch short";
  refresh();
}
function choose(index: number) {
  showGame();
  selected = catalog[index]!;
  element("title").textContent = selected.study.title;
  element("instruction").textContent = selected.study.instruction;
  actions.replaceChildren();
  selected.study.controls.forEach((action, i) => {
    const b = document.createElement("button");
    b.className = "action";
    const key = document.createElement("kbd");
    key.textContent = String(i + 1);
    b.append(key, action);
    b.setAttribute("aria-label", action);
    b.addEventListener("click", () => apply(action));
    actions.append(b);
  });
  void loadRound(false).catch(showError);
}
stage.addEventListener("click", () => {
  if (selected.study.controls.length === 1) apply(selected.study.controls[0]!);
});
for (const { style } of catalog) picker.add(new Option(style, String(picker.length)));
picker.onchange = () => choose(picker.selectedIndex);
start.onclick = () => { void loadRound(true).catch(showError); };
pause.onclick = () => {
  if (pending) return;
  if (phase === "running") { phase = "paused"; player.pause(); }
  else if (phase === "paused") { phase = "running"; player.play(); }
  refresh();
};
mode.onclick = () => {
  if (watching) { showGame(); return; }
  if (phase === "running") { phase = "paused"; player.pause(); }
  watching = true;
  film.src = movies[selected.slug]!;
  stage.hidden = true;
  film.hidden = false;
  element("tools").hidden = true;
  status.textContent = "";
  mode.textContent = "Back to game";
  void film.play().catch(showError);
};
document.addEventListener("keydown", event => {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.target === picker) return;
  if (/^[1-9]$/.test(event.key)) {
    const action = selected.study.controls[Number(event.key) - 1];
    if (action) { event.preventDefault(); apply(action); }
  }
});
player.subscribe(refresh);
choose(0);
