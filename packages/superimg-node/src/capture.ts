/** Opt-in diagnostic capture for seekable HTML animations. This is not an export path. */
export interface HtmlDiagnosticPage {
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  evaluate<T>(fn: (arg: { time: number }) => T | Promise<T>, arg?: { time: number }): Promise<T>;
}

export interface HtmlDiagnosticCaptureOptions {
  page: HtmlDiagnosticPage;
  fps: number;
  duration: number;
  width: number;
  height: number;
  screenshot: (page: HtmlDiagnosticPage, frame: number, time: number) => Promise<void>;
}

export interface HtmlDiagnosticCaptureResult {
  frames: number;
  unsupportedCss: string[];
  gaps: number[];
  observations: HtmlFrameObservation[];
  ambiguousEntities: string[];
}

export interface HtmlFrameObservation {
  frame: number;
  entities: Array<{ name: string; count: number; locations: string[] }>;
  features: string[];
}

/** Seek document timelines to each requested frame and invoke the caller-owned screenshot callback. */
export async function captureSeekableHtmlDiagnostics(options: HtmlDiagnosticCaptureOptions): Promise<HtmlDiagnosticCaptureResult> {
  const { page, fps, duration, width, height } = options;
  if (![fps, duration, width, height].every(Number.isFinite) || fps <= 0 || duration <= 0 || width <= 0 || height <= 0) {
    throw new RangeError("fps, duration, width and height must be positive finite numbers");
  }
  if (![width, height, fps, Math.ceil(duration * fps)].every(Number.isSafeInteger)) throw new RangeError("Invalid integer capture dimensions or clock");
  await page.setViewportSize({ width, height });
  const metadata = await page.evaluate(() => {
    const unsupported: string[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules)) {
          if (rule.cssText.includes("@keyframes") || rule.cssText.includes("animation:")) unsupported.push(rule.cssText.slice(0, 240));
        }
      } catch { unsupported.push("unreadable stylesheet (possibly cross-origin)"); }
    }
    return { unsupported, animations: document.getAnimations().length };
  });
  const frames = Math.ceil(fps * duration);
  const gaps: number[] = [];
  const observations: HtmlFrameObservation[] = [];
  const ambiguous = new Set<string>();
  for (let frame = 0; frame < frames; frame++) {
    const time = frame / fps;
    const inspected = await page.evaluate(async ({ time: t }) => {
      await document.fonts.ready;
      let ok = Array.from(document.images).every(image => image.complete && image.naturalWidth > 0);
      for (const animation of document.getAnimations()) {
        try { animation.pause(); animation.currentTime = t * 1000; } catch { ok = false; }
      }
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const entities = new Map<string, string[]>();
      const features = new Set<string>();
      for (const el of Array.from(document.querySelectorAll("*"))) {
        const name = el.getAttribute("data-si-entity") || el.getAttribute("data-entity") || el.getAttribute("data-entity-name") || el.id;
        if (name) {
          const segments: string[] = [];
          for (let node: Element | null = el; node; node = node.parentElement) {
            const index = node.parentElement ? Array.from(node.parentElement.children).indexOf(node) + 1 : 1;
            segments.unshift(node.tagName.toLowerCase() + ":nth-child(" + index + ")");
          }
          const path = segments.join(" > ");
          entities.set(name, [...(entities.get(name) || []), path]);
        }
        const s = getComputedStyle(el);
        if (s.transform !== "none") features.add("transform");
        if (s.clipPath !== "none") features.add("clip-path");
        if (Number(s.opacity) < 1) features.add("opacity");
        if (s.maskImage !== "none") features.add("mask");
        if (s.mixBlendMode !== "normal") features.add("blend-mode");
      }
      return { ready: ok && document.readyState === "complete", entities: [...entities].map(([name, locations]) => ({ name, count: locations.length, locations })), features: [...features] };
    }, { time });
    observations.push({ frame, entities: inspected.entities, features: inspected.features });
    for (const entity of inspected.entities) if (entity.count > 1) ambiguous.add(entity.name);
    if (!inspected.ready) { gaps.push(frame); continue; }
    await options.screenshot(page, frame, time);
  }
  return { frames, unsupportedCss: metadata.unsupported, gaps, observations, ambiguousEntities: [...ambiguous].sort() };
}
