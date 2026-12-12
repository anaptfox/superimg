//! Browser capture and delivery for mounted DOM and trusted HTML.
//! Heavy vector and PDF exporters load only when requested.

export {
  captureFrame,
  captureBrowserArtifact,
  captureBrowserArtifactWithEvidence,
  captureHtmlArtifact,
  prepareBrowserVector,
  createBrowserExporter,
  SnapdomCaptureBackend,
} from "@superimg/browser-export";
export type {
  FrameCaptureSettings,
  BrowserArtifactOptions,
  BrowserCaptureEvidence,
  BrowserCaptureResult,
  BrowserImageArtifactOptions,
  BrowserVectorCapture,
  BrowserCaptureBackend,
  BrowserCaptureOptions,
  BrowserExporter,
  BrowserExporterOptions,
} from "@superimg/browser-export";
