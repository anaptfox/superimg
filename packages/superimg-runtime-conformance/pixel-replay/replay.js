import { Frame, RasterSurface, video } from "@foxworth/superimg";
import { createDomPlayer } from "@foxworth/superimg/player";
import { IndexedRaster } from "@foxworth/superimg/pixel";
import traces from "../src/fixtures/pixel-traces.json";

const palette = ["#102035", "#56dfbc", "#fff1bd", "#ff765b", "#5570a1"];
const copy = {
  catch: ["01 / Ygg", "Catch", "Follow the falling star and the paddle. Each recorded input advances the replay by one frame."],
  snake: ["02 / Ygg", "Snake", "Watch the snake turn, pause and restart. Scrub backward to revisit any state in the recorded session."],
  diffusion: ["03 / Simulation", "Heat diffusion", "Two heaters pulse at different times. Heat spreads to neighboring cells and fades toward the cold edges."],
};
const get = id => document.getElementById(id);
const player = createDomPlayer({ container: get("screen"), audio: false });
const size = { width: 384, height: 288 };
const raster = new IndexedRaster(24, 18);
const release = player.bindRaster("board", raster);
const buttons = document.querySelectorAll("button[data-name]");
const seek = get("seek");
let name, frames, index, timer;

function show(i) {
  index = i;
  raster.update({ data: frames[i], palette });
  seek.value = String(i);
  get("frame").textContent = String(i + 1).padStart(2, "0") + " / " + frames.length;
}
function playing(on) {
  clearInterval(timer);
  timer = on ? setInterval(() => show((index + 1) % frames.length), 1000 / 12) : undefined;
  get("play").textContent = on ? "Pause" : "Play";
}
function select(key) {
  name = key;
  frames = traces[key].map(s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0)));
  seek.max = String(frames.length - 1);
  [get("number").textContent, get("title").textContent, get("note").textContent] = copy[key];
  buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.name === key)));
  show(0);
}
async function start() {
  select("catch");
  const result = await player.load(video({
    size, fps: 12, duration: "2f",
    render: () => Frame(size, RasterSurface({
      source: "board", width: 24, height: 18, cell: 16, entity: "board",
    })),
  }));
  if (result.status !== "success") throw new Error("Unable to load the embedded replay.");
  for (const color of palette) {
    const swatch = document.createElement("i");
    swatch.style.background = color;
    swatch.title = color;
    get("palette").append(swatch);
  }
  buttons.forEach(button => button.onclick = () => select(button.dataset.name));
  get("play").onclick = () => playing(!timer);
  seek.oninput = () => { playing(false); show(Number(seek.value)); };
  get("save").onclick = () => {
    playing(false);
    const a = document.createElement("a");
    a.download = name + "-" + (index + 1) + ".png";
    a.href = raster.toDataURL();
    a.click();
  };
  playing(!matchMedia("(prefers-reduced-motion: reduce)").matches);
}
start().catch(error => { get("note").textContent = error.message; });
window.addEventListener("pagehide", event => {
  if (event.persisted) return;
  playing(false);
  release();
  player.dispose();
});
