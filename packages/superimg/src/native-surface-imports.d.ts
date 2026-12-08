/** A native surface import is prepared by the SuperImg source compiler. */
declare module "*?superimg-surface" {
  const surface: import("@foxworth/superimg").PreparedNativeSurface & import("@foxworth/superimg").PreparedNativeModuleSet;
  export default surface;
}

/** Exact UTF-8 SVG source bytes, prepared by the SuperImg source compiler. */
declare module "*?superimg-svg" {
  const source: Uint8Array;
  export default source;
}

/** A code snippet pre-tokenized by the media compiler or SuperImg's Vite plugin. */
declare module "*?superimg-code" {
  const snippet: import("./index.code.js").HighlightedCode;
  export default snippet;
}

/** A pre-tokenized TypeScript snippet with optional Twoslash annotations. */
declare module "*?twoslash" {
  const snippet: import("./index.code.js").HighlightedCode;
  export default snippet;
}

declare module "*?superimg-code&twoslash" {
  const snippet: import("./index.code.js").HighlightedCode;
  export default snippet;
}
