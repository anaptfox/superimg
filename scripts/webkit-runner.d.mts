// The subset of the external WebKit driver used by repository tests.
type Options = Record<string, unknown>;
interface ElementHandle<E extends Element = HTMLElement> {
  evaluate<T>(fn: (node: E) => T): Promise<Awaited<T>>;
}
interface Locator<E extends Element = HTMLElement> extends ElementHandle<E> {
  press(key: string): Promise<void>;
  isVisible(): Promise<boolean>;
  innerHTML(): Promise<string>;
  focus(): Promise<void>;
  fill(value: string): Promise<void>;
  innerText(): Promise<string>;
  inputValue(): Promise<string>;
  isEnabled(): Promise<boolean>;
  isDisabled(): Promise<boolean>;
  filter(options: { hasText: string }): Locator;
  selectOption(option: string): Promise<string[]>;
  setInputFiles(file: { name: string; mimeType: string; buffer: Buffer }): Promise<void>;
  screenshot(options?: Options): Promise<Buffer>;
  locator(selector: string): Locator;
  count(): Promise<number>;
  waitFor(options?: Options): Promise<void>;
  textContent(): Promise<string | null>;
  getAttribute(key: string): Promise<string | null>;
  click(options?: Options): Promise<void>;
  elementHandle(): Promise<ElementHandle | null>;
  evaluateAll<T>(fn: (nodes: E[]) => T): Promise<Awaited<T>>;
  boundingBox(): Promise<{x: number; y: number; width: number; height: number} | null>;
  first(): Locator;
  nth(index: number): Locator;
}
interface RequestInfo {
  url(): string;
  failure(): { errorText: string } | null;
  existingResponse(): HttpResponse | null;
}
interface HttpResponse {
  json(): Promise<any>;
  ok(): boolean;
  headers(): Record<string, string>;
  url(): string;
  status(): number;
  text(): Promise<string>;
  request(): { method(): string };
}
export interface Page {
  request: {
    get(url: string, options?: Options): Promise<HttpResponse>;
    post(url: string, options?: Options): Promise<HttpResponse>;
  };
  webmcp: {
    tools(): Promise<unknown[]>;
    callTool(name: string, input: Options): Promise<unknown>;
  };
  mouse: { move(x: number, y: number): Promise<void> };
  on(event: "requestfailed", cb: (request: RequestInfo) => void): void;
  requests(): Promise<RequestInfo[]>;
  consoleMessages(): Promise<Array<{ type(): string; text(): string }>>;
  isClosed(): boolean;
  context(): BrowserContext;
  frames(): Array<Pick<Page, "evaluate" | "url">>;
  content(): Promise<string>;
  addScriptTag(options: Options): Promise<unknown>;
  setViewportSize(size: {width: number; height: number}): Promise<void>;
  locator(selector: "iframe"): Locator<HTMLIFrameElement>;
  keyboard: { press(key: string): Promise<void> };
  on(event: "response", cb: (response: HttpResponse) => void): void;
  evaluate<T = unknown>(code: string): Promise<T>;
  reload(options?: Options): Promise<unknown>;
  waitForEvent(event: "download"): Promise<{ path(): Promise<string | null>; saveAs(path: string): Promise<void> }>;
  waitForResponse(predicate: (response: HttpResponse) => boolean): Promise<HttpResponse>;
  waitForFunction(predicate: string | (() => boolean | Promise<boolean>), arg?: null | undefined, options?: Options): Promise<unknown>;
  route(pattern: string, callback: (route: { fulfill(options: Options): Promise<void> }) => Promise<void>): Promise<void>;
  unroute(pattern: string): Promise<void>;
  on(event: "console", cb: (message: { type(): string; text(): string }) => void): void;
  on(event: "pageerror", cb: (error: Error) => void): void;
  addInitScript(fn: () => unknown): Promise<void>;
  evaluate<T>(fn: () => T): Promise<Awaited<T>>;
  evaluate<T, A>(fn: (arg: A) => T, arg: A): Promise<Awaited<T>>;
  goto(url: string, options?: Options): Promise<unknown>;
  frameLocator(selector: string): { locator(selector: string): Locator };
  locator(selector: string): Locator;
  waitForTimeout(ms: number): Promise<void>;
  screenshot(options?: Options): Promise<Buffer>;
  title(): Promise<string>;
  url(): string;
  emulateMedia(options: Options): Promise<void>;
  close(): Promise<void>;
}
export interface BrowserContext {
  browser(): Browser | null;
  newPage(): Promise<Page>;
  close(): Promise<void>;
}
export interface Browser {
  newContext(options?: Options): Promise<BrowserContext>;
  newPage(options?: Options): Promise<Page>;
  version(): string;
  close(): Promise<void>;
}
export function launchWebKit(options?: Options): Promise<Browser>;
export function webKitProvider(): Promise<import("vitest/node").BrowserProviderOption>;
