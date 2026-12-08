import { createDomPlayer } from "@foxworth/superimg/player";
import type { InputFieldDescriptor, MediaDefinition } from "@foxworth/superimg";
import lanternFox from "../../../showcase/lantern-fox/lantern-fox.media.ts";
import packetFlow from "../../../showcase/packet-flow/packet-flow.media.ts";
import fieldNote from "../../../showcase/field-note-studio/field-note.media.ts";

interface ShowcaseEntry {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  readonly media: MediaDefinition<any, any, any>;
  readonly entityTriggers: readonly { readonly entity: string; readonly trigger: string }[];
}

const SHOWCASES: readonly ShowcaseEntry[] = [
  {
    id: "lantern-fox",
    label: "Lantern Fox",
    hint: "Click the fox to fire `poke` (Apple-spring puff) or click the lantern to fire `pulseLantern`.",
    media: lanternFox,
    entityTriggers: [
      { entity: "fox", trigger: "poke" },
      { entity: "lantern", trigger: "pulseLantern" },
    ],
  },
  {
    id: "packet-flow",
    label: "Packet Flow",
    hint: "Click `primary-db` to inject a latency spike, or click `failover-east` to recover.",
    media: packetFlow,
    entityTriggers: [
      { entity: "primary-db", trigger: "injectSpike" },
      { entity: "failover-east", trigger: "recover" },
    ],
  },
  {
    id: "field-note",
    label: "Field Note",
    hint: "Compiled from a plain `.note.json` spec with live Sigil theme switching and metric pulse.",
    media: fieldNote,
    entityTriggers: [{ entity: "note-metric-card", trigger: "pulseMetric" }],
  },
];

const ASPECTS = [
  { id: "16:9", label: "16:9", size: { width: 1280, height: 720 } },
  { id: "1:1", label: "1:1", size: { width: 1080, height: 1080 } },
  { id: "9:16", label: "9:16", size: { width: 1080, height: 1920 } },
] as const;

const tabsEl = document.querySelector<HTMLElement>("#showcase-tabs")!;
const aspectsEl = document.querySelector<HTMLElement>("#aspect-buttons")!;
const hostEl = document.querySelector<HTMLElement>("#player")!;
const hintEl = document.querySelector<HTMLElement>("#piece-hint")!;
const formEl = document.querySelector<HTMLElement>("#inputs-form")!;
const hitEl = document.querySelector<HTMLElement>("#hit-readout")!;
const logEl = document.querySelector<HTMLElement>("#event-log")!;
const btnPlay = document.querySelector<HTMLButtonElement>("#btn-play")!;
const btnRestart = document.querySelector<HTMLButtonElement>("#btn-restart")!;
const scrubber = document.querySelector<HTMLInputElement>("#scrubber")!;
const timeReadout = document.querySelector<HTMLElement>("#time-readout")!;
const reducedToggle = document.querySelector<HTMLInputElement>("#toggle-reduced-motion")!;

const player = createDomPlayer({
  container: hostEl,
  playbackMode: "loop",
  size: ASPECTS[0].size,
});

let activeShowcase: ShowcaseEntry = SHOWCASES[0]!;
let activeAspect: (typeof ASPECTS)[number] = ASPECTS[0];
let activeDisposers: Array<() => void> = [];
let scrubbing = false;

function appendLog(line: string): void {
  const item = document.createElement("li");
  item.textContent = line;
  logEl.prepend(item);
  while (logEl.children.length > 8) {
    logEl.lastElementChild?.remove();
  }
}

function renderInputControls(): void {
  formEl.innerHTML = "";
  const schema = player.getInputSchema();
  const values = player.getInputs();
  if (!schema) return;

  for (const [key, field] of Object.entries(schema) as [string, InputFieldDescriptor][]) {
    const labelText = field.label ?? key;

    if (field.kind === "trigger") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn primary";
      btn.textContent = `Trigger: ${labelText}`;
      btn.addEventListener("click", async () => {
        const count = await player.fireTrigger(key);
        appendLog(`fireTrigger("${key}") -> #${count}`);
      });
      formEl.append(btn);
      continue;
    }

    const wrap = document.createElement("div");
    wrap.className = "field";

    if (field.kind === "boolean") {
      const row = document.createElement("label");
      row.className = "field-row";
      const span = document.createElement("span");
      span.className = "field-label";
      span.textContent = labelText;
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = Boolean(values[key]);
      checkbox.addEventListener("change", () => {
        void player.setInput(key, checkbox.checked);
        appendLog(`setInput("${key}", ${checkbox.checked})`);
      });
      row.append(span, checkbox);
      wrap.append(row);
    } else if (field.kind === "number") {
      const row = document.createElement("div");
      row.className = "field-row";
      const span = document.createElement("span");
      span.className = "field-label";
      span.textContent = labelText;
      const valBadge = document.createElement("span");
      valBadge.className = "field-value mono";
      const current = Number(values[key] ?? field.default);
      valBadge.textContent = current.toFixed(2);
      row.append(span, valBadge);

      const range = document.createElement("input");
      range.type = "range";
      range.min = String(field.min ?? 0);
      range.max = String(field.max ?? 1);
      range.step = String(field.step ?? 0.05);
      range.value = String(current);
      range.addEventListener("input", () => {
        const next = Number(range.value);
        valBadge.textContent = next.toFixed(2);
        void player.setInput(key, next);
      });
      wrap.append(row, range);
    } else if (field.kind === "enum") {
      const row = document.createElement("div");
      row.className = "field-row";
      const span = document.createElement("span");
      span.className = "field-label";
      span.textContent = labelText;
      row.append(span);

      const select = document.createElement("select");
      for (const opt of field.values) {
        const o = document.createElement("option");
        o.value = opt;
        o.textContent = opt;
        o.selected = values[key] === opt;
        select.append(o);
      }
      select.addEventListener("change", () => {
        void player.setInput(key, select.value);
        appendLog(`setInput("${key}", "${select.value}")`);
      });
      wrap.append(row, select);
    } else if (field.kind === "color") {
      const row = document.createElement("div");
      row.className = "field-row";
      const span = document.createElement("span");
      span.className = "field-label";
      span.textContent = labelText;
      const picker = document.createElement("input");
      picker.type = "color";
      picker.value = String(values[key] ?? field.default);
      picker.addEventListener("input", () => {
        void player.setInput(key, picker.value);
      });
      row.append(span, picker);
      wrap.append(row);
    } else {
      const row = document.createElement("div");
      row.className = "field-row";
      const span = document.createElement("span");
      span.className = "field-label";
      span.textContent = labelText;
      row.append(span);
      const inputEl = document.createElement("input");
      inputEl.type = "text";
      inputEl.value = String(values[key] ?? "");
      inputEl.addEventListener("input", () => {
        void player.setInput(key, inputEl.value);
      });
      wrap.append(row, inputEl);
    }

    formEl.append(wrap);
  }
}

function clearBindings(): void {
  for (const dispose of activeDisposers) dispose();
  activeDisposers = [];
}

async function mountShowcase(entry: ShowcaseEntry, aspect = activeAspect): Promise<void> {
  activeShowcase = entry;
  activeAspect = aspect;
  clearBindings();
  hintEl.textContent = entry.hint;
  renderButtons();

  hostEl.style.aspectRatio = `${aspect.size.width} / ${aspect.size.height}`;
  const sizedMedia = {
    ...entry.media,
    config: {
      ...(entry.media.config ?? {}),
      width: aspect.size.width,
      height: aspect.size.height,
    },
  };
  const result = await player.load(sizedMedia, {
    preserveTime: false,
  });
  if (result.status === "error") {
    hitEl.textContent = `Load error: ${result.message}`;
    return;
  }

  for (const binding of entry.entityTriggers) {
    activeDisposers.push(player.bindEntityTrigger(binding.entity, binding.trigger));
  }
  activeDisposers.push(
    player.onEntityClick("*", (match) => {
      const origin = match.sourceRef ?? match.origin?.file ?? "(inline)";
      hitEl.textContent = `Clicked entity: ${match.entity ?? "(unnamed)"}\nsource: ${origin}`;
      appendLog(`click entity="${match.entity}"`);
    }),
  );

  renderInputControls();
  player.play();
}

function renderButtons(): void {
  tabsEl.innerHTML = "";
  for (const entry of SHOWCASES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `btn${entry.id === activeShowcase.id ? " active" : ""}`;
    btn.textContent = entry.label;
    btn.addEventListener("click", () => void mountShowcase(entry));
    tabsEl.append(btn);
  }

  aspectsEl.innerHTML = "";
  for (const aspect of ASPECTS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `btn${aspect.id === activeAspect.id ? " active" : ""}`;
    btn.textContent = aspect.label;
    btn.addEventListener("click", () => void mountShowcase(activeShowcase, aspect));
    aspectsEl.append(btn);
  }
}

hostEl.addEventListener("pointermove", (ev) => {
  const rect = hostEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const nx = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
  const ny = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
  const hits = player.hitTest(nx, ny);
  if (hits.length > 0) {
    const top = hits[0]!;
    hitEl.textContent = `Hover: ${top.entity ?? "(unnamed)"}\nsource: ${top.sourceRef ?? "(inline)"}`;
  }
});

btnPlay.addEventListener("click", () => player.togglePlayPause());
btnRestart.addEventListener("click", () => void player.seekLatest({ seconds: 0 }));
scrubber.addEventListener("pointerdown", () => {
  scrubbing = true;
});
scrubber.addEventListener("pointerup", () => {
  scrubbing = false;
});
scrubber.addEventListener("input", () => {
  void player.seekLatest({ progress: Number(scrubber.value) / 1000 });
});
reducedToggle.addEventListener("change", () => {
  player.setReducedMotion(reducedToggle.checked);
  appendLog(`setReducedMotion(${reducedToggle.checked})`);
});

player.subscribe(() => {
  const s = player.getState();
  const currentSeconds = s.fps > 0 ? s.currentFrame / s.fps : 0;
  btnPlay.textContent = s.isPlaying ? "Pause" : "Play";
  timeReadout.textContent = `${currentSeconds.toFixed(2)}s / ${s.duration.toFixed(1)}s`;
  if (!scrubbing && s.duration > 0) {
    scrubber.value = String(Math.round(s.progress * 1000));
  }
});

void mountShowcase(SHOWCASES[0]!);

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    clearBindings();
    player.dispose();
  });
}
