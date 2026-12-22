import { installPack } from "./stdlib-packs.js";
import { setDirectorFactory, setMediaPack, setTrackFactory, setVideoSync, type StaticStdlib } from "./stdlib.js";
import type { StdlibCapability } from "./stdlib-capability-types.js";

/** Install one optional pack into a specific session-local stdlib instance. */
export async function applyStdlibCapability(
  target: StaticStdlib,
  capability: StdlibCapability,
): Promise<void> {
  if (capability === "math") {
    const math = await import("@superimg/stdlib/math");
    target.math = Object.fromEntries(
      Object.entries(math).filter(([key]) => key !== "lerp"),
    ) as StaticStdlib["math"];
  } else if (capability === "color") {
    const [color, interpolation] = await Promise.all([
      import("@superimg/stdlib/color"),
      import("@superimg/stdlib/interpolate"),
    ]);
    target.color = color;
    target.interpolateColor = interpolation.interpolateColor;
  } else if (capability === "date") {
    installPack(target, { ...await import("@superimg/stdlib/date"), capability });
  } else if (capability === "text") {
    target.text = await import("@superimg/stdlib/text");
  } else if (capability === "layout") {
    target.layout = await import("@superimg/stdlib/layout");
  } else if (capability === "svg") {
    Object.assign(target.svg, await import("@superimg/stdlib/svg/base"));
  } else if (capability === "viz") {
    Object.assign(target.viz, await import("@superimg/stdlib/viz"));
  } else if (capability === "subtitle") {
    target.subtitle = await import("@superimg/stdlib/subtitle");
  } else if (capability === "path") {
    const module = await import("@superimg/stdlib/path");
    target.path = Object.assign(module.path.bind(undefined), {
      parse: module.createMotionPath,
    }) as StaticStdlib["path"];
  } else if (capability === "responsive") {
    const module = await import("@superimg/stdlib/responsive");
    target.responsive = module;
    target.createResponsive = module.createResponsive;
  } else if (capability === "spring") {
    target.spring = (await import("@superimg/stdlib/spring")).spring;
  } else if (capability === "stagger") {
    target.stagger = (await import("@superimg/stdlib/stagger")).stagger;
  } else if (capability === "timing") {
    target.timing = (await import("@superimg/stdlib/timing")).timing;
  } else if (capability === "phases") {
    target.phases = (await import("@superimg/stdlib/phase-recipes")).phases;
  } else if (capability === "motion") {
    target.motion = (await import("@superimg/stdlib/motion-presets")).motion;
  } else if (capability === "safe-area") {
    const module = await import("@superimg/stdlib/safe-area");
    target.safeArea = module.getSafeArea;
    target.safeBox = module.getSafeBox;
  } else if (capability === "oscillate") {
    const module = await import("@superimg/stdlib/oscillate");
    target.oscillate = module.oscillate;
    target.loop = module.loop;
    target.pingpong = module.pingpong;
    target.wiggle = module.wiggle;
  } else if (capability === "exposure") {
    const module = await import("@superimg/stdlib/exposure");
    target.onN = module.onN;
    target.exposure = module.exposure;
  } else if (capability === "noise") {
    const module = await import("@superimg/stdlib/noise");
    target.noise = module.noise;
    target.boil = module.boil;
  } else if (capability === "ready") {
    target.ready = (await import("@superimg/stdlib/ready")).ready;
  } else if (capability === "layout-timeline") {
    target.layoutTimeline = (await import("@superimg/stdlib/layout-timeline")).layoutTimeline;
  } else if (capability === "media") {
    const module = await import("@superimg/stdlib/media");
    setMediaPack(target, { video: module.video, youtube: module.youtube });
  } else if (capability === "video") {
    const module = await import("@superimg/stdlib/video");
    setVideoSync(target, module.sync);
  } else if (capability === "director") {
    const module = await import("@superimg/stdlib/director");
    setDirectorFactory(target, module.createDirector);
    target.mergeMotion = module.mergeMotion;
  } else if (capability === "track") {
    const module = await import("@superimg/stdlib/track");
    setTrackFactory(target, module.createTrack);
  } else if (capability === "interpolate") {
    target.interpolate = (await import("@superimg/stdlib/interpolate-number")).interpolate;
  } else if (capability === "code") {
    installPack(target, { ...await import("@superimg/stdlib/code"), capability });
  } else if (capability === "rough") {
    installPack(target, { ...await import("@superimg/stdlib/svg/rough"), capability });
  } else if (capability === "three") {
    // Kept for existing programs and artifacts. New authoring uses an
    // ordinary NativeSurface module and the public viz type omits this helper.
    Object.assign(target.viz, { three: await import("@superimg/stdlib/compat/three") });
  } else if (capability === "lottie") {
    installPack(target, { ...await import("@superimg/stdlib/viz/lottie"), capability });
  } else if (capability === "mermaid") {
    installPack(target, { ...await import("@superimg/stdlib/viz/mermaid"), capability });
  } else if (capability === "katex") {
    installPack(target, { ...await import("@superimg/stdlib/viz/katex"), capability });
  } else {
    capability satisfies never;
  }
}
