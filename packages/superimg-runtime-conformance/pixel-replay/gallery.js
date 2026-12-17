import { Frame, RasterSurface, video } from "@foxworth/superimg";
import { createDomPlayer } from "@foxworth/superimg/player";
import { IndexedRaster } from "@foxworth/superimg/pixel";
import { studies, width, height, length, frames } from "./studies.js";

const $ = selector => document.querySelector(selector);
const player = createDomPlayer({ container: $("#screen"), audio: false });
const raster = new IndexedRaster(width, height);
const release = player.bindRaster("study", raster);
const data = new Uint8Array(length);
const seek = $("#seek");
seek.max = frames - 1;
const fps = 24;
let current, sampler, frame = 0, tone = 0, running = false, epoch, request;
function show(i) {
  frame = i;
  sampler.sampleInto(i, data);
  raster.update({ data, palette: current.palettes[tone] });
  seek.value = i;
  $("output").textContent = String(i+1).padStart(3,"0") + " / " + frames;
}
function tick(now) {
  const next = Math.max(0, Math.floor((now - epoch) * fps / 1000)) % frames;
  if (next !== frame) show(next);
  request = requestAnimationFrame(tick);
}
function play(on) {
  cancelAnimationFrame(request);
  running = on;
  $("#play").textContent = on ? "Pause" : "Play";
  epoch = performance.now() - frame * 1000 / fps;
  if (on && !document.hidden) request = requestAnimationFrame(tick);
}
function choose(study) {
  current = study;
  sampler = study.program.createSampler();
  $("#screen").ariaLabel = study.name;
  for (const b of $("nav").children) b.setAttribute("aria-pressed", String(b.textContent === study.name));
  $("#info").textContent = "320 × 180  /  " + ["Coast at dusk", "48,000 orbiting points", "46,000 grains"][studies.indexOf(study)];
  show(0);
  play(running);
}
async function start() {
  for (const study of studies) {
    const button = document.createElement("button");
    button.textContent = study.name;
    button.onclick = () => choose(study);
    $("nav").append(button);
  }
  choose(studies[0]);
  const size = {width: width * 3, height: height * 3};
  const result = await player.load(video({
    size, fps, duration: "10s",
    render: () => Frame(size, RasterSurface({ source: "study", width, height, cell: 3, entity: "study" })),
  }));
  if (result.status !== "success") throw new Error("Could not mount the study.");
  $("#play").onclick = () => play(!running);
  seek.oninput = () => { play(false); show(Number(seek.value)); };
  $("#tone").onclick = () => {
    tone = 1 - tone;
    raster.updatePalette(current.palettes[tone]);
    $("#tone").classList.toggle("cool", Boolean(tone));
    $("#tone").textContent = tone ? "Cool" : "Warm";
  };
  $("#save").onclick = () => {
    play(false);
    const a = document.createElement("a");
    a.href = raster.toDataURL();
    a.download = current.name + "-" + (frame + 1) + ".png";
    a.click();
  };
  document.addEventListener("visibilitychange", () => play(running));
  play(!matchMedia("(prefers-reduced-motion: reduce)").matches);
}
start().catch(e => { $("#info").textContent = e.message; });
window.addEventListener("pagehide", event => {
  if (event.persisted) return;
  play(false);
  release();
  player.dispose();
});
