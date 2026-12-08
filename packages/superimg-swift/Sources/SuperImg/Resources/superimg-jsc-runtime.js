(function() {
	// \0rolldown/runtime.js
	var __defProp$1 = Object.defineProperty;
	var __commonJSMin$1 = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod, mod.exports), cb = null), mod.exports);
	var __exportAll$1 = (all, flags) => {
		let target = Object.setPrototypeOf({}, null);
		for (var name in all) __defProp$1(target, name, {
			get: all[name],
			enumerable: true
		});
		if (!(flags & 1)) __defProp$1(target, Symbol.toStringTag, { value: "Module" });
		return flags & 2 ? target : Object.preventExtensions(target);
	};
	// packages/superimg-types/dist/index.js
	//! Serializable JSON-shaped values for template data defaults and CLI loaders.
	//! Authoring tree — render() returns a node; the runtime lowers to HTML/SVG.
	//! Raw markup is available only through the explicit Html() node.
	/** Editing masters; source capture precision and color space remain unchanged. */
	const PRORES_MASTER_ENCODING = {
		format: "mov",
		capture: { intermediate: "png" },
		video: {
			codec: "prores",
			quality: "very-high",
			alpha: "discard"
		},
		audio: {
			codec: "aac",
			quality: "high"
		}
	};
	({ ...PRORES_MASTER_ENCODING }), { ...PRORES_MASTER_ENCODING.video };
	//! Cortex task material. Not an Ops operation and not an export bundle.
	//! Untrusted JSON becomes a bundle only through parseCortexBundle.
	const EDITORIAL_INTENTS = [
		"decision_support",
		"status",
		"explanation",
		"memory"
	];
	const EDITORIAL_AUDIENCES = [
		"owner",
		"team",
		"public"
	];
	const VISUAL_ATOM_KINDS = [
		"metric",
		"series",
		"event",
		"table",
		"entity",
		"relation",
		"text",
		"image",
		"video",
		"code",
		"geo",
		"duration",
		"status",
		"evidence"
	];
	const CORTEX_ASSET_KINDS = [
		"image",
		"video",
		"file"
	];
	new Set(EDITORIAL_INTENTS);
	new Set(EDITORIAL_AUDIENCES);
	new Set(VISUAL_ATOM_KINDS);
	new Set(CORTEX_ASSET_KINDS);
	//! SuperImg Types - Core type definitions
	//! Explicit, typed, self-documenting interfaces for templates, rendering, and playback
	/** Resolve a frame address or neighbor on the encoded frame range. */
	function frameAddress(frame, total, loop) {
		return loop ? (frame % total + total) % total : Math.max(0, Math.min(frame, total - 1));
	}
	/** Build the discrete sample clock independently of choreography time. */
	function createFrameTime(frame, fps, total, loop = false) {
		const sample = frameAddress(Math.floor(frame), total, false);
		return {
			frame: sample,
			seconds: sample / fps,
			progress: total > 1 ? sample / (total - 1) : 0,
			fps,
			total,
			loop,
			dt: 1 / fps,
			prev: frameAddress(sample - 1, total, loop),
			next: frameAddress(sample + 1, total, loop)
		};
	}
	//! Typed ViewModel `inputs` contract for SuperImg media definitions, live
	//! players (Web, Swift, Kotlin), Desktop/Float inspector UIs, and multi-language
	//! binding codegen (`ts` / `swift` / `kotlin`).
	Object.freeze({
		number(defaultValue, opts) {
			return Object.freeze({
				kind: "number",
				default: defaultValue,
				...opts ?? {}
			});
		},
		boolean(defaultValue, opts) {
			return Object.freeze({
				kind: "boolean",
				default: defaultValue,
				...opts ?? {}
			});
		},
		string(defaultValue, opts) {
			return Object.freeze({
				kind: "string",
				default: defaultValue,
				...opts ?? {}
			});
		},
		enum(values, defaultValue = values[0], opts) {
			return Object.freeze({
				kind: "enum",
				values: Object.freeze([...values]),
				default: defaultValue,
				...opts ?? {}
			});
		},
		color(defaultValue, opts) {
			return Object.freeze({
				kind: "color",
				default: defaultValue,
				...opts ?? {}
			});
		},
		trigger(opts) {
			return Object.freeze({
				kind: "trigger",
				...opts ?? {}
			});
		}
	});
	//! Canonical deterministic media definitions and authoring helpers.
	//!
	//! `video()`, `image()`, `svg()`, and `ogImage()` are the concise authoring
	//! surface. They all lower to the same `MediaDefinition` returned by `define()`.
	//! Delivery destinations and file paths are deliberately absent from this layer.
	//! Shared execution controls for bounded, cancellable render work.
	//! Result types and structured errors
	//! Discriminated unions for async operations with actionable error messages
	/**
	* Base error class for all SuperImg errors
	*/
	var SuperImgError = class extends Error {
		code;
		details;
		suggestion;
		docsUrl;
		/** Mapped source location (populated by enrichError when sourcemap available) */
		location;
		/** Vite-style code frame string (populated by enrichError when source content available) */
		codeFrame;
		constructor(message, code, details, suggestion, docsUrl, options) {
			super(message, options && "cause" in options ? { cause: options.cause } : void 0);
			this.code = code;
			this.details = details;
			this.suggestion = suggestion;
			this.docsUrl = docsUrl;
			this.name = "SuperImgError";
			const captureStackTrace = Error.captureStackTrace;
			if (captureStackTrace) captureStackTrace(this, this.constructor);
		}
		/** Convert to a plain object for logging/serialization */
		toJSON() {
			return {
				name: this.name,
				code: this.code,
				message: this.message,
				details: this.details,
				suggestion: this.suggestion,
				...this.docsUrl !== void 0 ? { docsUrl: this.docsUrl } : {},
				...this.location !== void 0 ? { location: this.location } : {},
				...this.codeFrame !== void 0 ? { codeFrame: this.codeFrame } : {}
			};
		}
	};
	/**
	* True for a SuperImgError from this module copy or a duplicated one.
	* Cross-realm copies fail `instanceof`, so name, code, suggestion, and details
	* are accepted as the same shape.
	*/
	function isSuperImgError(value, code) {
		if (typeof value !== "object" || value === null) return false;
		const candidate = value;
		const shaped = typeof candidate.name === "string" && candidate.name.length > 0 && typeof candidate.code === "string" && typeof candidate.suggestion === "string" && typeof candidate.details === "object" && candidate.details !== null;
		if (!shaped && !(value instanceof SuperImgError)) return false;
		if (code !== void 0 && candidate.code !== code) return false;
		return value instanceof SuperImgError || shaped;
	}
	/**
	* Template compilation failed
	*/
	var TemplateCompilationError = class extends SuperImgError {
		constructor(details) {
			const location = details.line ? ` at line ${details.line}` : "";
			const defaultSuggestion = `Check the template syntax${location}. Ensure the render function returns a valid media tree.`;
			super(`Template compilation failed${location}: ${details.syntaxError}`, "TEMPLATE_COMPILATION_ERROR", details, details.suggestion ?? defaultSuggestion, "https://superimg.dev/docs/templates");
			this.name = "TemplateCompilationError";
			if (details.file && details.line !== void 0) this.location = {
				file: details.file,
				line: details.line,
				...details.column !== void 0 ? { column: details.column } : {}
			};
		}
	};
	//! Player input guards shared across packages.
	//! Canonical PlayerOptions / PlayerEvents live in @superimg/player.
	//! MediaIR — experimental draft intermediate representation between authoring and render.
	//! Browser-safe contracts only (no DOM/Node types).
	"a".repeat(64);
	//! Public, value-first runtime contracts.
	//!
	//! These types deliberately contain no source paths, host identities, URLs,
	//! filesystem handles, Buffer, or Blob. Hosts may associate an authored value
	//! with their own identity before or after invoking the runtime.
	//! Deterministic collection authoring contracts.
	//!
	//! A collection runs one media definition against a complete, finite entry
	//! snapshot. Entry providers are server-only and are projected out before any
	//! browser program is bundled.
	//! SuperImg Types - Pure TypeScript type definitions
	//! Core types, interfaces, and error classes for templates, rendering, and playback
	// packages/superimg-core/src/shared/stdlib-capability-types.ts
	const STDLIB_CAPABILITIES = [
		"math",
		"color",
		"date",
		"text",
		"layout",
		"svg",
		"viz",
		"subtitle",
		"path",
		"responsive",
		"spring",
		"stagger",
		"timing",
		"phases",
		"motion",
		"safe-area",
		"oscillate",
		"exposure",
		"noise",
		"ready",
		"layout-timeline",
		"media",
		"video",
		"director",
		"track",
		"interpolate",
		"code",
		"rough",
		"katex",
		"lottie",
		"mermaid",
		"three"
	];
	new Set(STDLIB_CAPABILITIES);
	// packages/superimg-core/src/shared/stdlib-capability-detection.ts
	/**
	* Compiler/fallback-only capability discovery. Shipped stamped programs do not
	* pull these source-analysis heuristics into the common Player graph.
	*/
	const CAPABILITY_PATTERNS = [
		["math", /\bstd\.math\b/],
		["color", /\bstd\.color\b|\bstd\.interpolateColor\b/],
		["date", /\bstd\.date\b/],
		["text", /\bstd\.text\b/],
		["layout", /\bstd\.layout\b/],
		["svg", /\bstd\.svg\.(?!rough\b)/],
		["viz", /\bstd\.viz\.(?!(?:katex|equation|equationSteps|equationMatch|katexCss|lottie|mermaid|three)\b)/],
		["subtitle", /\bstd\.subtitle\b/],
		["path", /\bstd\.path\b/],
		["responsive", /\bstd\.(?:responsive|createResponsive)\b/],
		["spring", /\bstd\.spring\b/],
		["stagger", /\bstd\.stagger\b/],
		["timing", /\bstd\.timing\b/],
		["phases", /\bstd\.phases\b/],
		["motion", /\bstd\.motion\b/],
		["safe-area", /\bstd\.(?:safeArea|safeBox)\b/],
		["oscillate", /\bstd\.(?:oscillate|loop|pingpong|wiggle)\b/],
		["exposure", /\bstd\.(?:onN|exposure)\b/],
		["noise", /\bstd\.(?:noise|boil)\b/],
		["ready", /\bstd\.ready\b/],
		["layout-timeline", /\bstd\.layoutTimeline\b/],
		["media", /\bstd\.media\b/],
		["video", /\bstd\.video\b/],
		["director", /\bdirector\s*\(|\bstd\.mergeMotion\b/],
		["track", /\btrack\s*\(/],
		["interpolate", /\bstd\.interpolate\b/],
		["code", /\bstd\.code\b/],
		["rough", /\bstd\.svg\.rough\b/],
		["katex", /\bstd\.viz\.katex\b|\bstd\.viz\.(?:equation|equationSteps|equationMatch|katexCss)\b/],
		["lottie", /\bstd\.viz\.lottie\b/],
		["mermaid", /\bstd\.viz\.mermaid\b/],
		["three", /\bstd\.viz\.three\b/]
	];
	function expandStdlibNamespaceAliases(source) {
		const rootAliases = /* @__PURE__ */ new Set();
		for (const match of source.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:[A-Za-z_$][\w$]*\.)?std\b(?!\.)/g)) rootAliases.add(match[1]);
		for (const declaration of source.matchAll(/\b(?:const|let|var)\s*\{([^{}]*)\}\s*=/g)) for (const binding of declaration[1].matchAll(/(?:^|,)\s*std\s*:\s*([A-Za-z_$][\w$]*)\s*(?=,|$)/g)) rootAliases.add(binding[1]);
		let normalized = source;
		for (const alias of rootAliases) {
			const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
			normalized = normalized.replace(new RegExp(`\\b${escaped}\\.`, "g"), "std.").replace(new RegExp(`\\b${escaped}\\s*\\[`, "g"), "std[");
		}
		const aliases = /* @__PURE__ */ new Map();
		for (const match of normalized.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:[A-Za-z_$][\w$]*\.)?std\.(math|color|date|text|layout|viz|svg|subtitle|path|responsive|timing|phases|motion|media|video|code)\b/g)) aliases.set(match[1], match[2]);
		if (aliases.size === 0) return normalized;
		const expanded = [normalized];
		for (const [alias, namespace] of aliases) {
			const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
			expanded.push(normalized.replace(new RegExp(`\\b${escaped}\\.`, "g"), `std.${namespace}.`));
		}
		return expanded.join("\n");
	}
	function stampKeys(template) {
		const keys = [template];
		const render = template.render;
		if (typeof render === "function") keys.push(render);
		return keys;
	}
	const stampedCapabilities = /* @__PURE__ */ new WeakMap();
	const stampedMediaCapabilities = /* @__PURE__ */ new WeakMap();
	function readStamped(template) {
		for (const key of stampKeys(template)) {
			const capabilities = stampedCapabilities.get(key);
			if (capabilities) return capabilities;
		}
	}
	function detectStdlibCapabilitiesFromSource(source) {
		const expandedSource = expandStdlibNamespaceAliases(source);
		if (/\b(?:ctx\.)?std(?:\.[A-Za-z_$][\w$]*)*\s*\[/.test(expandedSource)) return [...STDLIB_CAPABILITIES];
		return CAPABILITY_PATTERNS.flatMap(([name, pattern]) => pattern.test(expandedSource) ? [name] : []);
	}
	function detectMediaCapabilitiesFromSource(source) {
		const names = new Set(detectStdlibCapabilitiesFromSource(source));
		if (/\bstd\.viz\.canvas\b|\b<canvas\b/i.test(source)) names.add("canvas");
		if (/\bstd\.viz\.three\b|WebGLRenderer|webgl/i.test(source)) names.add("webgl");
		if (/\bstd\.viz\.lottie\b/.test(source)) names.add("lottie");
		if (/<script\b/i.test(source) || /\bstd\.viz\.(?:canvas|three|lottie)\b/.test(source)) names.add("scripts");
		if (/\btailwind\s*:/.test(source) || /\bconfig\.tailwind\b/.test(source)) names.add("tailwind");
		if (/\bactions\s*:\s*\[/.test(source) && /data-si-actions|actions:\s*\[/.test(source)) names.add("interactive");
		if (/@keyframes\b|animation-name\s*:/i.test(source)) names.add("css-animation");
		if (/\bfonts\s*:/.test(source)) names.add("fonts");
		return {
			version: 0,
			names: [...names]
		};
	}
	function stampStdlibCapabilitiesFromSource(template, bundledSource) {
		const capabilities = detectStdlibCapabilitiesFromSource(bundledSource);
		const mediaCapabilities = detectMediaCapabilitiesFromSource(bundledSource);
		for (const key of stampKeys(template)) {
			stampedCapabilities.set(key, capabilities);
			stampedMediaCapabilities.set(key, mediaCapabilities);
		}
		Object.defineProperty(template, "mediaCapabilities", {
			value: mediaCapabilities,
			enumerable: true,
			configurable: true,
			writable: true
		});
	}
	function getStampedMediaCapabilities(template) {
		for (const key of stampKeys(template)) {
			const capabilities = stampedMediaCapabilities.get(key);
			if (capabilities) return capabilities;
		}
		const direct = template.mediaCapabilities;
		return direct?.version === 0 ? direct : void 0;
	}
	function copyStdlibCapabilityStamp(from, to) {
		const capabilities = readStamped(from);
		if (capabilities) for (const key of stampKeys(to)) stampedCapabilities.set(key, capabilities);
		const mediaCapabilities = getStampedMediaCapabilities(from);
		if (!mediaCapabilities) return;
		for (const key of stampKeys(to)) stampedMediaCapabilities.set(key, mediaCapabilities);
		Object.defineProperty(to, "mediaCapabilities", {
			value: mediaCapabilities,
			enumerable: true,
			configurable: true,
			writable: true
		});
	}
	// packages/superimg-core/src/errors/compiler-diagnostics.ts
	const clean = (value) => value.replace(/\u001b\[[0-9;]*m/g, "");
	const record = (value) => typeof value === "object" && value !== null ? value : void 0;
	const string = (value) => typeof value === "string" ? value : void 0;
	const number = (value) => typeof value === "number" && Number.isFinite(value) ? value : void 0;
	/** Rolldown aggregates and OXC records share one JSON-safe diagnostic contract. */
	function compilerDiagnostics(error, stage, file) {
		const records = [];
		const seen = /* @__PURE__ */ new Set();
		const visit = (value) => {
			const item = record(value);
			if (!item || seen.has(item)) return;
			seen.add(item);
			const retained = item.compilerDiagnostics ?? record(item.details)?.compilerDiagnostics;
			if (Array.isArray(retained) && retained.length) {
				records.push(...retained);
				return;
			}
			if (Array.isArray(item.errors) && item.errors.length) {
				item.errors.forEach(visit);
				return;
			}
			const loc = record(item.loc ?? item.location);
			const sourceFile = string(loc?.file ?? item.filename ?? item.id) ?? file;
			const line = number(loc?.line);
			const column = number(loc?.column);
			const help = string(item.helpMessage ?? item.help);
			const plugin = string(item.plugin);
			const labels = (Array.isArray(item.labels) ? item.labels : item.range ? [item.range] : []).flatMap((value) => {
				const label = record(value);
				const start = number(label?.start);
				const end = number(label?.end);
				const message = string(label?.message);
				return start !== void 0 && end !== void 0 ? [{
					start,
					end,
					...message ? { message } : {}
				}] : [];
			});
			const code = string(item.code ?? item.kind) ?? "TEMPLATE_COMPILATION_ERROR";
			records.push({
				code,
				severity: item.severity === "Warning" || item.severity === "warning" ? "warning" : "error",
				stage: /^(?:MISSING_EXPORT|UNRESOLVED_IMPORT|UNRESOLVED_ENTRY)$/.test(code) ? "resolve" : stage,
				message: clean(string(item.message) ?? String(value)),
				...sourceFile ? { file: sourceFile } : {},
				...line !== void 0 ? { line } : {},
				...column !== void 0 ? { column } : {},
				...labels.length ? { labels } : {},
				...help ? { help } : {},
				...plugin ? { plugin } : {}
			});
		};
		visit(error);
		if (!records.length) records.push({
			code: "TEMPLATE_COMPILATION_ERROR",
			severity: "error",
			stage,
			message: clean(String(error)),
			...file ? { file } : {}
		});
		return records;
	}
	/** Preserve native/source codes and every record across CLI JSON and React. */
	function normalizeCompilerError(error, stage, file) {
		const diagnostics = compilerDiagnostics(error, stage, file);
		const primary = diagnostics[0];
		const result = isSuperImgError(error) ? error : new TemplateCompilationError({
			syntaxError: primary.message,
			...primary.file ? { file: primary.file } : {},
			...primary.line !== void 0 ? { line: primary.line } : {},
			...primary.column !== void 0 ? { column: primary.column } : {},
			...primary.help ? { suggestion: primary.help } : {}
		});
		if (!isSuperImgError(error) && typeof record(error)?.code === "string") Object.assign(result, { code: record(error).code });
		if (!isSuperImgError(error) && error instanceof Error && error.stack) result.stack = error.stack;
		Object.assign(result, { compilerDiagnostics: Object.freeze(diagnostics) });
		Object.assign(result.details, { compilerDiagnostics: diagnostics });
		return result;
	}
	// packages/superimg-core/src/rendering/compiler.ts
	//! Template compilation - evaluates pre-bundled code into TemplateModule
	/**
	* Evaluates pre-bundled template code into a TemplateModule.
	* Expects IIFE-format code with __template global (output of rolldown bundling).
	*
	* Returns a CompileResult — `error` is a SuperImgError subclass (TemplateCompilationError)
	* when compilation fails. Engine layer enriches the error with sourcemap-mapped
	* location + code frame before surfacing to users.
	*/
	function compileTemplate(input) {
		const bundledCode = typeof input === "string" ? input : input.code;
		const nativeModules = Object.fromEntries((typeof input === "string" ? [] : input.nativeModuleSets ?? []).map((set) => [set.identity, set.outputs]));
		let factory;
		try {
			factory = new Function("__superimgNativeModules", bundledCode + "\nreturn __template;");
		} catch (e) {
			return { error: normalizeCompilerError(e, "evaluate") };
		}
		let exports;
		try {
			exports = factory(nativeModules);
		} catch (e) {
			return { error: normalizeCompilerError(e, "evaluate") };
		}
		const def = exports?.default;
		if (!def || def.kind !== "media" && def.kind !== "interactive" || typeof def.render !== "function") return { error: new TemplateCompilationError({
			syntaxError: "Media source must export a deterministic media or interactive definition",
			suggestion: "Export `video(...)`, `image(...)`, `svg(...)`, `ogImage(...)`, `define(...)`, or `defineInteractive(...)` as the default value."
		}) };
		if (def.kind === "interactive") return { interactive: def };
		const config = def.config;
		const hasResolve = typeof def.resolve === "function";
		const animated = typeof def.animated === "boolean" ? def.animated : !!config && typeof config.fps === "number" && (config.duration != null || hasResolve);
		const media = {
			kind: "media",
			media: def.media,
			fallbackFormat: def.fallbackFormat,
			medium: def.medium ?? "html",
			animated: typeof def.animated === "boolean" ? def.animated : animated,
			render: def.render,
			...def.facts !== void 0 ? { facts: def.facts } : {},
			...def.config !== void 0 ? { config: def.config } : {},
			...def.sample !== void 0 ? { sample: def.sample } : {},
			...def.inputs !== void 0 ? { inputs: def.inputs } : {},
			...def.stateMachine !== void 0 ? { stateMachine: def.stateMachine } : {},
			...def.editions !== void 0 ? { editions: def.editions } : {},
			...def.variants !== void 0 ? { variants: def.variants } : {},
			...def.poster !== void 0 ? { poster: def.poster } : {},
			...def.composition !== void 0 ? { composition: def.composition } : {},
			...hasResolve ? { resolve: def.resolve } : {}
		};
		if (getStampedMediaCapabilities(def)) copyStdlibCapabilityStamp(def, media);
		else stampStdlibCapabilitiesFromSource(media, bundledCode);
		return { media };
	}
	// packages/superimg-stdlib/dist/rolldown-runtime.js
	var __defProp = Object.defineProperty;
	var __commonJSMin = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod, mod.exports), cb = null), mod.exports);
	var __exportAll = (all, flags) => {
		let target = Object.setPrototypeOf({}, null);
		for (var name in all) __defProp(target, name, {
			get: all[name],
			enumerable: true
		});
		if (!(flags & 1)) __defProp(target, Symbol.toStringTag, { value: "Module" });
		return flags & 2 ? target : Object.preventExtensions(target);
	};
	// packages/superimg-stdlib/dist/easing2.js
	var easing_exports$1 = /* @__PURE__ */ __exportAll({
		EASING_NAMES: () => EASING_NAMES,
		clamp01: () => clamp01$1,
		cubicBezier: () => cubicBezier,
		easeDrawer: () => easeDrawer,
		easeInBack: () => easeInBack,
		easeInBounce: () => easeInBounce,
		easeInCirc: () => easeInCirc,
		easeInCubic: () => easeInCubic,
		easeInElastic: () => easeInElastic,
		easeInExpo: () => easeInExpo,
		easeInOutBack: () => easeInOutBack,
		easeInOutBounce: () => easeInOutBounce,
		easeInOutCirc: () => easeInOutCirc,
		easeInOutCubic: () => easeInOutCubic,
		easeInOutElastic: () => easeInOutElastic,
		easeInOutExpo: () => easeInOutExpo,
		easeInOutQuad: () => easeInOutQuad,
		easeInOutQuart: () => easeInOutQuart,
		easeInOutQuint: () => easeInOutQuint,
		easeInOutSine: () => easeInOutSine,
		easeInOutUi: () => easeInOutUi,
		easeInQuad: () => easeInQuad,
		easeInQuart: () => easeInQuart,
		easeInQuint: () => easeInQuint,
		easeInSine: () => easeInSine,
		easeMaterial: () => easeMaterial,
		easeOutBack: () => easeOutBack,
		easeOutBounce: () => easeOutBounce,
		easeOutCirc: () => easeOutCirc,
		easeOutCubic: () => easeOutCubic,
		easeOutElastic: () => easeOutElastic,
		easeOutExpo: () => easeOutExpo,
		easeOutQuad: () => easeOutQuad,
		easeOutQuart: () => easeOutQuart,
		easeOutQuint: () => easeOutQuint,
		easeOutSine: () => easeOutSine,
		easeOutUi: () => easeOutUi,
		linear: () => linear$1
	});
	/**
	* Easing functions for SuperImg animations
	*
	* All functions take a normalized time value `t` in the range [0, 1]
	* and return an eased value, typically also in [0, 1].
	*
	* @example
	* ```ts
	* import { easeOutCubic } from '@foxworth/superimg/stdlib';
	*
	* const progress = easeOutCubic(0.5); // 0.875
	* ```
	*/
	/**
	* Clamp a value to the range [0, 1]
	*/
	function clamp01$1(t) {
		return Math.max(0, Math.min(1, t));
	}
	/** Named easing keys supported by public animation helpers */
	const EASING_NAMES = [
		"linear",
		"easeInQuad",
		"easeOutQuad",
		"easeInOutQuad",
		"easeInSine",
		"easeOutSine",
		"easeInOutSine",
		"easeInCubic",
		"easeOutCubic",
		"easeInOutCubic",
		"easeInQuart",
		"easeOutQuart",
		"easeInOutQuart",
		"easeInQuint",
		"easeOutQuint",
		"easeInOutQuint",
		"easeInExpo",
		"easeOutExpo",
		"easeInOutExpo",
		"easeInCirc",
		"easeOutCirc",
		"easeInOutCirc",
		"easeInBack",
		"easeOutBack",
		"easeInOutBack",
		"easeInElastic",
		"easeOutElastic",
		"easeInOutElastic",
		"easeInBounce",
		"easeOutBounce",
		"easeInOutBounce",
		"easeOutUi",
		"easeInOutUi",
		"easeDrawer",
		"easeMaterial"
	];
	/**
	* Linear easing (no easing, identity function).
	* @ai-hint Use for constant-speed movement or when easing is applied elsewhere.
	* @param t - Normalized time in [0, 1] (clamped internally)
	* @returns The clamped input value
	*/
	function linear$1(t) {
		return clamp01$1(t);
	}
	function easeInQuad(t) {
		const x = clamp01$1(t);
		return x * x;
	}
	function easeOutQuad(t) {
		const x = 1 - clamp01$1(t);
		return 1 - x * x;
	}
	function easeInOutQuad(t) {
		const x = clamp01$1(t);
		return x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
	}
	function easeInSine(t) {
		const x = clamp01$1(t);
		return 1 - Math.cos(x * Math.PI / 2);
	}
	function easeOutSine(t) {
		const x = clamp01$1(t);
		return Math.sin(x * Math.PI / 2);
	}
	function easeInOutSine(t) {
		const x = clamp01$1(t);
		return -(Math.cos(Math.PI * x) - 1) / 2;
	}
	/**
	* Cubic ease-in: slow start, accelerating toward the end.
	* @ai-hint Most common "speed up" curve. Output grows as t³.
	* @param t - Normalized time in [0, 1] (clamped internally)
	* @returns Eased value in [0, 1]
	*/
	function easeInCubic(t) {
		const x = clamp01$1(t);
		return x * x * x;
	}
	/**
	* Cubic ease-out: fast start, decelerating toward the end.
	* @ai-hint Best default for entrance animations (fade-in, slide-in).
	* @param t - Normalized time in [0, 1] (clamped internally)
	* @returns Eased value in [0, 1]
	*/
	function easeOutCubic(t) {
		const x = 1 - clamp01$1(t);
		return 1 - x * x * x;
	}
	/**
	* Cubic ease-in-out: slow start and end, fast in the middle.
	* @ai-hint Good for looping animations or elements that enter and exit.
	* @param t - Normalized time in [0, 1] (clamped internally)
	* @returns Eased value in [0, 1]
	*/
	function easeInOutCubic(t) {
		const x = clamp01$1(t);
		return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
	}
	function easeInQuart(t) {
		const x = clamp01$1(t);
		return x * x * x * x;
	}
	function easeOutQuart(t) {
		const x = 1 - clamp01$1(t);
		return 1 - x * x * x * x;
	}
	function easeInOutQuart(t) {
		const x = clamp01$1(t);
		return x < .5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) / 2;
	}
	function easeInQuint(t) {
		const x = clamp01$1(t);
		return x * x * x * x * x;
	}
	function easeOutQuint(t) {
		const x = 1 - clamp01$1(t);
		return 1 - x * x * x * x * x;
	}
	function easeInOutQuint(t) {
		const x = clamp01$1(t);
		return x < .5 ? 16 * x * x * x * x * x : 1 - Math.pow(-2 * x + 2, 5) / 2;
	}
	function easeInExpo(t) {
		const x = clamp01$1(t);
		return x === 0 ? 0 : Math.pow(2, 10 * (x - 1));
	}
	function easeOutExpo(t) {
		const x = clamp01$1(t);
		return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
	}
	function easeInOutExpo(t) {
		const x = clamp01$1(t);
		if (x === 0) return 0;
		if (x === 1) return 1;
		return x < .5 ? Math.pow(2, 20 * x - 10) / 2 : (2 - Math.pow(2, -20 * x + 10)) / 2;
	}
	function easeInCirc(t) {
		const x = clamp01$1(t);
		return 1 - Math.sqrt(1 - x * x);
	}
	function easeOutCirc(t) {
		const x = clamp01$1(t) - 1;
		return Math.sqrt(1 - x * x);
	}
	function easeInOutCirc(t) {
		const x = clamp01$1(t);
		return x < .5 ? (1 - Math.sqrt(1 - Math.pow(2 * x, 2))) / 2 : (Math.sqrt(1 - Math.pow(-2 * x + 2, 2)) + 1) / 2;
	}
	const BACK_C1 = 1.70158;
	const BACK_C3 = 2.70158;
	function easeInBack(t) {
		const x = clamp01$1(t);
		return BACK_C3 * x * x * x - BACK_C1 * x * x;
	}
	function easeOutBack(t) {
		const x = clamp01$1(t);
		return 1 + BACK_C3 * Math.pow(x - 1, 3) + BACK_C1 * Math.pow(x - 1, 2);
	}
	function easeInOutBack(t) {
		const x = clamp01$1(t);
		const c2 = BACK_C1 * 1.525;
		return x < .5 ? Math.pow(2 * x, 2) * (7.189819 * x - c2) / 2 : (Math.pow(2 * x - 2, 2) * (3.5949095 * (x * 2 - 2) + c2) + 2) / 2;
	}
	const ELASTIC_C4 = 2 * Math.PI / 3;
	function easeInElastic(t) {
		const x = clamp01$1(t);
		if (x === 0) return 0;
		if (x === 1) return 1;
		return -Math.pow(2, 10 * x - 10) * Math.sin((x * 10 - 10.75) * ELASTIC_C4);
	}
	function easeOutElastic(t) {
		const x = clamp01$1(t);
		if (x === 0) return 0;
		if (x === 1) return 1;
		return Math.pow(2, -10 * x) * Math.sin((x * 10 - .75) * ELASTIC_C4) + 1;
	}
	function easeInOutElastic(t) {
		const x = clamp01$1(t);
		if (x === 0) return 0;
		if (x === 1) return 1;
		return x < .5 ? -(Math.pow(2, 20 * x - 10) * Math.sin((20 * x - 11.125) * (2 * Math.PI) / 4.5)) / 2 : Math.pow(2, -20 * x + 10) * Math.sin((20 * x - 11.125) * (2 * Math.PI) / 4.5) / 2 + 1;
	}
	function bounceOut(t) {
		const n1 = 7.5625;
		const d1 = 2.75;
		if (t < 1 / d1) return n1 * t * t;
		else if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + .75;
		else if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + .9375;
		else return n1 * (t -= 2.625 / d1) * t + .984375;
	}
	function easeInBounce(t) {
		return 1 - bounceOut(1 - clamp01$1(t));
	}
	function easeOutBounce(t) {
		return bounceOut(clamp01$1(t));
	}
	function easeInOutBounce(t) {
		const x = clamp01$1(t);
		return x < .5 ? (1 - bounceOut(1 - 2 * x)) / 2 : (1 + bounceOut(2 * x - 1)) / 2;
	}
	/**
	* Create a cubic-bezier easing function from CSS-style control points `(x1, y1, x2, y2)`.
	* Uses safeguarded Newton-Raphson root-finding with bisection fallback.
	* Input `t` is clamped to [0, 1] and exact at 0 and 1; `y1`/`y2` may exceed [0, 1] for overshoot.
	*/
	function cubicBezier(x1, y1, x2, y2) {
		const cx1 = clamp01$1(Number.isFinite(x1) ? x1 : 0);
		const cy1 = Number.isFinite(y1) ? y1 : 0;
		const cx2 = clamp01$1(Number.isFinite(x2) ? x2 : 1);
		const cy2 = Number.isFinite(y2) ? y2 : 1;
		const ax = 1 - 3 * cx2 + 3 * cx1;
		const bx = 3 * cx2 - 6 * cx1;
		const cx = 3 * cx1;
		const ay = 1 - 3 * cy2 + 3 * cy1;
		const by = 3 * cy2 - 6 * cy1;
		const cy = 3 * cy1;
		const sampleX = (u) => ((ax * u + bx) * u + cx) * u;
		const sampleY = (u) => ((ay * u + by) * u + cy) * u;
		const sampleDx = (u) => (3 * ax * u + 2 * bx) * u + cx;
		const isLinear = cx1 === cy1 && cx2 === cy2;
		return (t) => {
			const x = clamp01$1(t);
			if (!(x > 0)) return 0;
			if (x >= 1) return 1;
			if (isLinear) return x;
			let lo = 0;
			let hi = 1;
			let u = x;
			for (let i = 0; i < 24; i++) {
				const err = sampleX(u) - x;
				if (Math.abs(err) < 1e-7) break;
				if (err < 0) lo = u;
				else hi = u;
				const dx = sampleDx(u);
				const next = Math.abs(dx) >= 1e-6 ? u - err / dx : NaN;
				if (next > lo && next < hi) u = next;
				else u = .5 * (lo + hi);
				if (hi - lo < 1e-7) break;
			}
			return sampleY(u);
		};
	}
	/** Emil Kowalski UI ease-out: crisp immediate response with a long, refined settle. */
	const easeOutUi = cubicBezier(.23, 1, .32, 1);
	/** Emil Kowalski UI ease-in-out: confident asymmetric state transition. */
	const easeInOutUi = cubicBezier(.77, 0, .175, 1);
	/** Apple Vaul/sheet drawer curve: rapid initial lift, cushioned deceleration. */
	const easeDrawer = cubicBezier(.32, .72, 0, 1);
	/** Material emphasized decelerate curve: fast entry, smooth long tail. */
	const easeMaterial = cubicBezier(.2, 0, 0, 1);
	// packages/superimg-stdlib/dist/easing.js
	var easing_exports = /* @__PURE__ */ __exportAll$1({
		EASING_NAMES: () => EASING_NAMES,
		clamp01: () => clamp01$1,
		cubicBezier: () => cubicBezier,
		easeDrawer: () => easeDrawer,
		easeInBack: () => easeInBack,
		easeInBounce: () => easeInBounce,
		easeInCirc: () => easeInCirc,
		easeInCubic: () => easeInCubic,
		easeInElastic: () => easeInElastic,
		easeInExpo: () => easeInExpo,
		easeInOutBack: () => easeInOutBack,
		easeInOutBounce: () => easeInOutBounce,
		easeInOutCirc: () => easeInOutCirc,
		easeInOutCubic: () => easeInOutCubic,
		easeInOutElastic: () => easeInOutElastic,
		easeInOutExpo: () => easeInOutExpo,
		easeInOutQuad: () => easeInOutQuad,
		easeInOutQuart: () => easeInOutQuart,
		easeInOutQuint: () => easeInOutQuint,
		easeInOutSine: () => easeInOutSine,
		easeInOutUi: () => easeInOutUi,
		easeInQuad: () => easeInQuad,
		easeInQuart: () => easeInQuart,
		easeInQuint: () => easeInQuint,
		easeInSine: () => easeInSine,
		easeMaterial: () => easeMaterial,
		easeOutBack: () => easeOutBack,
		easeOutBounce: () => easeOutBounce,
		easeOutCirc: () => easeOutCirc,
		easeOutCubic: () => easeOutCubic,
		easeOutElastic: () => easeOutElastic,
		easeOutExpo: () => easeOutExpo,
		easeOutQuad: () => easeOutQuad,
		easeOutQuart: () => easeOutQuart,
		easeOutQuint: () => easeOutQuint,
		easeOutSine: () => easeOutSine,
		easeOutUi: () => easeOutUi,
		linear: () => linear$1
	});
	// packages/superimg-core/src/shared/stdlib.ts
	//! Shared stdlib construction - used by create-render-context and other runtime code
	const MEDIA_PACK_SYMBOL = Symbol.for("superimg.stdlib.mediaPack");
	const VIDEO_SYNC_SYMBOL = Symbol.for("superimg.stdlib.videoSync");
	const DIRECTOR_FACTORY_SYMBOL = Symbol.for("superimg.stdlib.directorFactory");
	const TRACK_FACTORY_SYMBOL = Symbol.for("superimg.stdlib.trackFactory");
	function defineSlot(target, key, value) {
		Object.defineProperty(target, key, {
			value,
			enumerable: false,
			configurable: true,
			writable: true
		});
	}
	function getMediaPack(target) {
		return target[MEDIA_PACK_SYMBOL];
	}
	function getVideoSync(target) {
		return target[VIDEO_SYNC_SYMBOL];
	}
	function setDirectorFactory(target, factory) {
		defineSlot(target, DIRECTOR_FACTORY_SYMBOL, factory);
	}
	function getDirectorFactory(target) {
		return target[DIRECTOR_FACTORY_SYMBOL];
	}
	function setTrackFactory(target, factory) {
		defineSlot(target, TRACK_FACTORY_SYMBOL, factory);
	}
	function getTrackFactory(target) {
		return target[TRACK_FACTORY_SYMBOL];
	}
	function missingCapability(name) {
		throw new Error(`SuperImg stdlib capability "${name}" was not prepared. Load templates through Player/createRenderPlan before rendering.`);
	}
	function missingNamespace(name) {
		const callable = () => missingCapability(name);
		return new Proxy(callable, {
			get: () => missingNamespace(name),
			apply: () => missingCapability(name)
		});
	}
	const baseInterpolate = (progress, inputRange, outputRange, easing) => {
		if (inputRange.length < 2) throw new Error("interpolate: inputRange must have at least 2 values");
		if (inputRange.length !== outputRange.length) throw new Error("interpolate: inputRange and outputRange must have the same length");
		const last = inputRange.length - 1;
		if (progress <= inputRange[0]) return outputRange[0];
		if (progress >= inputRange[last]) return outputRange[last];
		let index = 1;
		while (index < last && progress > inputRange[index]) index += 1;
		const start = inputRange[index - 1];
		const span = inputRange[index] - start;
		const segment = clamp01$1(span === 0 ? 0 : (progress - start) / span);
		const easingFn = typeof easing === "function" ? easing : easing === void 0 ? void 0 : easing_exports[easing];
		if (easing !== void 0 && !easingFn) throw new Error(`Unknown easing "${easing}". Valid names: ${EASING_NAMES.join(", ")}`);
		const amount = easingFn ? easingFn(segment) : segment;
		const from = outputRange[index - 1];
		return from + (outputRange[index] - from) * amount;
	};
	const missingCode = {
		highlight: () => missingCapability("code"),
		getThemes: () => [],
		getLangs: () => []
	};
	const missing = (name) => missingNamespace(name);
	/**
	* Produce a pristine stdlib for one authority boundary. Optional capability
	* loaders mutate only the returned object; sessions never share capability packs.
	*/
	function createStaticStdlib() {
		const lazyViz = {
			coords: missing("viz"),
			plot: missing("viz"),
			tracker: missing("viz"),
			canvas: missing("viz"),
			reveal: missing("viz"),
			camera: missing("viz"),
			indicate: missing("viz"),
			scale: missing("viz"),
			charts: missing("viz"),
			project3d: missing("viz"),
			three: missing("three"),
			lottie: missing("lottie"),
			lottieApi: missing("lottie"),
			lottieDurationFrames: missing("lottie"),
			lottieDurationSeconds: missing("lottie"),
			LOTTIE_VERSION: "",
			LOTTIE_MODULE_LIGHT: "",
			LOTTIE_MODULE_FULL: "",
			mermaid: missing("mermaid"),
			equation: missing("katex"),
			equationSteps: missing("katex"),
			equationMatch: missing("katex"),
			parseEquationSteps: missing("katex"),
			katexCss: "",
			katex: missing("katex")
		};
		const lazySvg = {
			draw: missing("svg"),
			drawMany: missing("svg"),
			filter: missing("svg"),
			morph: missing("svg"),
			arcPoint: missing("svg"),
			shape: missing("svg"),
			textPath: missing("svg"),
			bezier: missing("svg"),
			gradient: missing("svg"),
			measureText: missing("svg"),
			wrapText: missing("svg"),
			fitText: missing("svg"),
			rough: missing("rough")
		};
		return {
			math: missing("math"),
			color: missing("color"),
			text: missing("text"),
			date: missing("date"),
			responsive: missing("responsive"),
			subtitle: missing("subtitle"),
			code: missingCode,
			layoutTimeline: missing("layout-timeline"),
			createResponsive: missing("responsive"),
			spring: missing("spring"),
			onN: missing("exposure"),
			exposure: missing("exposure"),
			noise: missing("noise"),
			boil: missing("noise"),
			clamp01: clamp01$1,
			stagger: missing("stagger"),
			timing: missing("timing"),
			phases: missing("phases"),
			motion: missing("motion"),
			safeArea: missing("safe-area"),
			safeBox: missing("safe-area"),
			interpolate: baseInterpolate,
			interpolateColor: missing("color"),
			path: missing("path"),
			svg: lazySvg,
			layout: missing("layout"),
			mergeMotion: missing("director"),
			oscillate: missing("oscillate"),
			loop: missing("oscillate"),
			pingpong: missing("oscillate"),
			wiggle: missing("oscillate"),
			viz: lazyViz,
			ready: missing("ready")
		};
	}
	// node_modules/.pnpm/@emotion+unitless@0.10.0/node_modules/@emotion/unitless/dist/emotion-unitless.cjs.js
	var require_emotion_unitless_cjs = /* @__PURE__ */ __commonJSMin$1(((exports) => {
		Object.defineProperty(exports, "__esModule", { value: true });
		exports["default"] = {
			animationIterationCount: 1,
			aspectRatio: 1,
			borderImageOutset: 1,
			borderImageSlice: 1,
			borderImageWidth: 1,
			boxFlex: 1,
			boxFlexGroup: 1,
			boxOrdinalGroup: 1,
			columnCount: 1,
			columns: 1,
			flex: 1,
			flexGrow: 1,
			flexPositive: 1,
			flexShrink: 1,
			flexNegative: 1,
			flexOrder: 1,
			gridRow: 1,
			gridRowEnd: 1,
			gridRowSpan: 1,
			gridRowStart: 1,
			gridColumn: 1,
			gridColumnEnd: 1,
			gridColumnSpan: 1,
			gridColumnStart: 1,
			msGridRow: 1,
			msGridRowSpan: 1,
			msGridColumn: 1,
			msGridColumnSpan: 1,
			fontWeight: 1,
			lineHeight: 1,
			opacity: 1,
			order: 1,
			orphans: 1,
			scale: 1,
			tabSize: 1,
			widows: 1,
			zIndex: 1,
			zoom: 1,
			WebkitLineClamp: 1,
			fillOpacity: 1,
			floodOpacity: 1,
			stopOpacity: 1,
			strokeDasharray: 1,
			strokeDashoffset: 1,
			strokeMiterlimit: 1,
			strokeOpacity: 1,
			strokeWidth: 1
		};
	}));
	// node_modules/.pnpm/@emotion+unitless@0.10.0/node_modules/@emotion/unitless/dist/emotion-unitless.cjs.default.js
	var require_emotion_unitless_cjs_default = /* @__PURE__ */ __commonJSMin$1(((exports) => {
		exports._default = require_emotion_unitless_cjs().default;
	}));
	require_emotion_unitless_cjs();
	var import_emotion_unitless_cjs_default = require_emotion_unitless_cjs_default();
	// packages/superimg-stdlib/dist/style-serialize.js
	//! Minimal internal CSS style-object serializer for tree lowering and media placeholders.
	const UNITLESS_KEYS = new Set(Object.keys(import_emotion_unitless_cjs_default._default));
	function camelToKebab(str) {
		const kebab = str.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
		if (/^(webkit|moz|ms|o)-/.test(kebab)) return `-${kebab}`;
		return kebab;
	}
	function kebabToCamel(str) {
		return str.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
	}
	function isUnitlessProperty(key) {
		if (key.startsWith("--")) return true;
		const camel = key.includes("-") ? kebabToCamel(key) : key;
		if (UNITLESS_KEYS.has(camel)) return true;
		const unprefixed = camel.replace(/^(Webkit|Moz|ms|O)/, "");
		const normalized = unprefixed ? unprefixed.charAt(0).toLowerCase() + unprefixed.slice(1) : "";
		return normalized ? UNITLESS_KEYS.has(normalized) : false;
	}
	const properties = /* @__PURE__ */ new Map();
	function property(key) {
		const cached = properties.get(key);
		if (cached) return cached;
		const result = {
			name: camelToKebab(key),
			unitless: isUnitlessProperty(key)
		};
		if (key.length <= 64 && !key.startsWith("--")) {
			if (properties.size >= 256) properties.delete(properties.keys().next().value);
			properties.set(key, result);
		}
		return result;
	}
	function css(...args) {
		let out = "";
		for (let i = 0; i < args.length; i++) {
			const arg = args[i];
			if (typeof arg === "string") {
				if (arg) out = out ? `${out};${arg}` : arg;
			} else for (const key in arg) {
				if (!Object.prototype.hasOwnProperty.call(arg, key)) continue;
				const value = arg[key];
				if (value === null || value === void 0) continue;
				const metadata = property(key);
				const serialized = typeof value === "number" ? metadata.unitless ? `${value}` : `${value}px` : String(value);
				out = out ? `${out};${metadata.name}:${serialized}` : `${metadata.name}:${serialized}`;
			}
		}
		return out;
	}
	// packages/superimg-stdlib/dist/video.js
	/**
	* Frame-accurate embedded video for headless render.
	* Emits marked <img> placeholders; Playwright injects ffmpeg-extracted frames.
	*/
	const CLIP_SYNC_ATTR = "data-superimg-clip";
	function quantizeVideoTime(time, fps) {
		if (fps <= 0) return time;
		const step = 1 / fps;
		return Math.round(time / step) * step;
	}
	function sync(options, fps) {
		const { src, at = 0, start = 0, playbackRate = 1, width = "100%", height = "100%", objectFit = "cover" } = options;
		const time = quantizeVideoTime(start + at * playbackRate, fps);
		const frameIndex = Math.round(time * fps);
		const style = css({
			width,
			height,
			objectFit,
			display: "block"
		});
		return {
			time,
			frameIndex,
			html: `<img ${CLIP_SYNC_ATTR} data-src="${escapeAttr(src)}" data-t="${time}" data-frame="${frameIndex}" style="${style}" alt="">`,
			style
		};
	}
	function escapeAttr(value) {
		return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
	}
	// packages/superimg-core/src/shared/bind-std-timing.ts
	//! Per-frame stdlib binding — video sync and scale helpers (+ optional IR sink).
	function bindStdTiming(base, window, scale = 1, instrument) {
		const sceneId = instrument?.sceneId ?? "default";
		const sceneStartFrame = instrument?.sceneStartFrame ?? 0;
		const totalFrames = instrument?.totalFrames ?? window.totalFrames;
		const frame = instrument?.frame ?? window.frame;
		const strict = instrument?.strictIds === true;
		/** Only require ids when the matching IR hook is active (strict compile attaches all hooks). */
		const requireId = (api, id, hookActive) => {
			if (id) return id;
			if (strict && instrument && hookActive) throw new Error(`${api}: missing required id (Media IR). Pass id: "my.${api.split(".").pop()}"`);
			if (instrument && hookActive) instrument.onIssue?.({
				code: "anonymous_id",
				message: `${api} has no stable id; temporal semantics are sampled`,
				sceneId,
				frame
			});
			return "";
		};
		return {
			...base,
			px: (value) => `${value * scale}px`,
			scale,
			video: { sync: (opts) => {
				const videoSyncFn = getVideoSync(base) ?? sync;
				const hook = !!instrument?.onVideoSync;
				const id = requireId("std.video.sync", opts.id, hook);
				const result = videoSyncFn(opts, window.fps);
				if (id && instrument?.onVideoSync) instrument.onVideoSync({
					localId: id,
					sceneId,
					src: opts.src,
					mediaTime: result.time,
					frame,
					sceneStartFrame,
					totalFrames
				});
				return result;
			} },
			media: {
				video: (opts) => {
					const pack = getMediaPack(base);
					if (!pack) throw new Error("SuperImg stdlib capability \"media\" was not prepared. Load templates through Player/createRenderPlan before rendering.");
					return pack.video(opts, window.fps);
				},
				youtube: (opts) => {
					const pack = getMediaPack(base);
					if (!pack) throw new Error("SuperImg stdlib capability \"media\" was not prepared. Load templates through Player/createRenderPlan before rendering.");
					return pack.youtube(opts, window.fps);
				}
			}
		};
	}
	// packages/superimg-core/src/shared/create-timeline.ts
	//! Build unified Timeline snapshot from frame parameters.
	function createTimeline(frame, fps, totalFrames) {
		const progress = totalFrames > 1 ? Math.min(frame / (totalFrames - 1), 1) : totalFrames === 1 ? 1 : 0;
		const durationSeconds = totalFrames / fps;
		return {
			frame,
			fps,
			progress,
			seconds: progress * durationSeconds,
			durationSeconds,
			totalFrames
		};
	}
	// packages/superimg-core/src/rendering/create-render-context.ts
	//! Pure TypeScript implementations (no WASM)
	/**
	* Compute orientation flags from dimensions
	*/
	function computeOrientationFlags(width, height) {
		const aspectRatio = width / height;
		return {
			aspectRatio,
			isPortrait: aspectRatio < 1,
			isLandscape: aspectRatio > 1,
			isSquare: aspectRatio > .9 && aspectRatio < 1.1
		};
	}
	function createImageStdlib(baseStdlib, scale) {
		const { oscillate: _oscillate, loop: _loop, pingpong: _pingpong, wiggle: _wiggle, mergeMotion: _mergeMotion, ...still } = baseStdlib;
		return {
			...still,
			px: (value) => `${value * scale}px`,
			scale
		};
	}
	/**
	* Create a RenderContext from parameters
	*/
	function createRenderContext(frame, fps, totalFrames, width, height, data = {}, assets = {}, assetResolver, designWidth, instrument, sceneMeta, baseStdlib = createStaticStdlib(), measureText, timelineOverride, loop = false, report = ignoreFact, reducedMotion) {
		const timeline = timelineOverride ?? createTimeline(frame, fps, totalFrames);
		const resolvedFrame = timeline.frame;
		const timeSeconds = timeline.seconds;
		const { aspectRatio, isPortrait, isLandscape, isSquare } = computeOrientationFlags(width, height);
		const scale = designWidth ? width / designWidth : 1;
		const sceneId = sceneMeta?.sceneId ?? instrument?.sceneId ?? "default";
		const sceneStartFrame = sceneMeta?.sceneStartFrame ?? instrument?.sceneStartFrame ?? 0;
		const directorInstrument = instrument ? {
			strictIds: instrument.strictIds === true,
			sceneId,
			frame: resolvedFrame,
			sceneStartFrame,
			totalFrames,
			...instrument.onDirector ? { onDirector: instrument.onDirector } : {},
			...instrument.onMotion ? { onMotion: instrument.onMotion } : {},
			...instrument.onIssue ? { onIssue: instrument.onIssue } : {}
		} : void 0;
		const trackInstrument = instrument ? {
			strictIds: instrument.strictIds === true,
			sceneId,
			frame: resolvedFrame,
			sceneStartFrame,
			totalFrames,
			...instrument.onTrack ? { onTrack: instrument.onTrack } : {},
			...instrument.onIssue ? { onIssue: instrument.onIssue } : {}
		} : void 0;
		const directorCtx = {
			timeline,
			fps,
			...directorInstrument ? { instrument: directorInstrument } : {},
			...reducedMotion !== void 0 ? { reducedMotion } : {}
		};
		return {
			std: bindStdTiming(baseStdlib, {
				fps,
				frame: resolvedFrame,
				totalFrames,
				progress: timeline.progress,
				timeSeconds: timeline.seconds,
				durationSeconds: timeline.durationSeconds
			}, scale, instrument),
			...measureText !== void 0 ? { measureText } : {},
			time: createFrameTime(loop && timelineOverride && timeline.seconds === timeline.durationSeconds ? 0 : frame, fps, totalFrames, loop),
			timeline,
			state: void 0,
			history: noState,
			report,
			director: (phases, opts) => {
				const createDirectorFn = getDirectorFactory(baseStdlib);
				if (!createDirectorFn) throw new Error("SuperImg stdlib capability \"director\" was not prepared. Load templates through Player/createRenderPlan before rendering.");
				return createDirectorFn(directorCtx, phases, opts);
			},
			track: (source) => {
				const createTrackFn = getTrackFactory(baseStdlib);
				if (!createTrackFn) throw new Error("SuperImg stdlib capability \"track\" was not prepared. Load templates through Player/createRenderPlan before rendering.");
				return createTrackFn(timeline, source, trackInstrument);
			},
			globalFrame: resolvedFrame,
			globalTimeSeconds: timeSeconds,
			totalFrames,
			totalDurationSeconds: timeline.durationSeconds,
			sceneIndex: sceneMeta?.sceneIndex ?? 0,
			sceneId,
			fps,
			isFinite: true,
			width,
			height,
			aspectRatio,
			isPortrait,
			isLandscape,
			isSquare,
			data,
			assets,
			asset: assetResolver ?? ((filename) => filename),
			cssViewport: {
				width,
				height,
				devicePixelRatio: 1
			},
			...reducedMotion !== void 0 ? { reducedMotion } : {}
		};
	}
	const ignoreFact = () => {};
	const noState = () => void 0;
	function createImageRenderContext(width, height, options = {}) {
		const { aspectRatio, isPortrait, isLandscape, isSquare } = computeOrientationFlags(width, height);
		const scale = options.designWidth ? width / options.designWidth : 1;
		return {
			report: options.report ?? ignoreFact,
			std: createImageStdlib(options.preparedStdlib ?? createStaticStdlib(), scale),
			...options.measureText !== void 0 ? { measureText: options.measureText } : {},
			width,
			height,
			aspectRatio,
			isPortrait,
			isLandscape,
			isSquare,
			data: options.data ?? {},
			assets: options.assets ?? {},
			asset: options.assetResolver ?? ((filename) => filename),
			...options.reducedMotion !== void 0 ? { reducedMotion: options.reducedMotion } : {}
		};
	}
	function createSvgRenderContext(width, height, options = {}) {
		const base = createImageRenderContext(width, height, options);
		return {
			...base,
			std: base.std,
			...options.duration !== void 0 ? { duration: options.duration } : {}
		};
	}
	// packages/superimg-stdlib/dist/math-basic.js
	/** Small deterministic math core used by the browser clock/director graph. */
	const lerp$1 = (a, b, t) => a + (b - a) * t;
	const clamp$1 = (value, min, max) => Math.min(Math.max(value, min), max);
	const repeat$2 = (value, length) => clamp$1(value - Math.floor(value / length) * length, 0, length);
	const pingPong$1 = (value, length) => {
		const repeated = repeat$2(value, length * 2);
		return length - Math.abs(repeated - length);
	};
	// packages/superimg-stdlib/dist/motion-presets.js
	const MOTION_TONES = {
		premium: {
			enterEasing: "easeOutUi",
			exitEasing: "easeInCubic",
			enter: {
				y: 16,
				fromOpacity: 0
			},
			exitSpeed: 1.25,
			stagger: {
				eachMs: 50,
				capMs: 400
			},
			overshoot: false
		},
		playful: {
			enterEasing: "playful",
			exitEasing: "easeInCubic",
			enter: {
				y: 28,
				scale: .92,
				fromOpacity: 0
			},
			exitSpeed: 1.3,
			stagger: {
				eachMs: 60,
				capMs: 500
			},
			overshoot: true
		},
		broadcast: {
			enterEasing: "easeOutCubic",
			exitEasing: "easeInCubic",
			enter: {
				y: 12,
				fromOpacity: 0
			},
			exitSpeed: 1.2,
			stagger: {
				eachMs: 40,
				capMs: 350
			},
			overshoot: false
		},
		social: {
			enterEasing: "easeOutExpo",
			exitEasing: "easeInQuart",
			enter: {
				y: 32,
				scale: .94,
				fromOpacity: 0
			},
			exitSpeed: 1.35,
			stagger: {
				eachMs: 45,
				capMs: 450
			},
			overshoot: false
		},
		editorial: {
			enterEasing: "easeDrawer",
			exitEasing: "easeInCubic",
			enter: {
				y: 18,
				fromOpacity: 0
			},
			exitSpeed: 1.25,
			stagger: {
				eachMs: 55,
				capMs: 420
			},
			overshoot: false
		},
		apple: {
			enterEasing: "fluid",
			exitEasing: "easeInCubic",
			enter: {
				y: 14,
				scale: .96,
				fromOpacity: 0
			},
			exitSpeed: 1.25,
			stagger: {
				eachMs: 45,
				capMs: 360
			},
			overshoot: false
		}
	};
	function getMotionTone(tone) {
		const t = MOTION_TONES[tone];
		if (!t) throw new Error(`Unknown motion tone "${tone}". Known: ${Object.keys(MOTION_TONES).join(", ")}`);
		return t;
	}
	function motionStyle(tone, overrides) {
		const t = getMotionTone(tone);
		return {
			...t.enter.y !== void 0 ? { y: t.enter.y } : {},
			...t.enter.scale !== void 0 ? { scale: t.enter.scale } : {},
			...t.enter.blur !== void 0 ? { blur: t.enter.blur } : {},
			fromOpacity: t.enter.fromOpacity ?? 0,
			easing: t.enterEasing,
			exitEasing: t.exitEasing,
			...overrides
		};
	}
	/** Namespace for `std.motion`. */
	const motion = {
		style: motionStyle,
		tones: MOTION_TONES,
		getTone: getMotionTone
	};
	// packages/superimg-stdlib/dist/spring-curve.js
	/** Critically damped / near-critical named springs (ζ ≈ 1 unless noted). */
	const SPRINGS = {
		/** Default: premium settle, no visible bounce (ζ ≈ 1). */
		gentle: {
			stiffness: 170,
			damping: 26,
			mass: 1
		},
		/** Snappy UI settle, critically damped. */
		snappy: {
			stiffness: 380,
			damping: 39,
			mass: 1
		},
		/** Balanced fluid settle — between gentle and snappy. */
		fluid: {
			stiffness: 210,
			damping: 29,
			mass: 1
		},
		/** Soft overshoot — entrances only. */
		playful: {
			stiffness: 170,
			damping: 12,
			mass: 1
		},
		/** Expressive wobble — rare. */
		wobbly: {
			stiffness: 180,
			damping: 8,
			mass: 1
		}
	};
	const SPRING_NAMES = new Set(Object.keys(SPRINGS));
	function isSpringName(value) {
		return SPRING_NAMES.has(value);
	}
	/**
	* Resolve a spring name or partial config to a full config.
	* Omitted config → `gentle` (critically damped).
	*/
	function resolveSpring(spec, fallback = "gentle") {
		if (spec == null) return { ...SPRINGS[fallback] };
		if (typeof spec === "string") {
			if (!isSpringName(spec)) throw new Error(`Unknown spring "${spec}". Known: ${Object.keys(SPRINGS).join(", ")}`);
			return { ...SPRINGS[spec] };
		}
		if ("duration" in spec && typeof spec.duration === "number") return springFromDurationBounce(spec);
		const physics = spec;
		const base = SPRINGS[fallback];
		return {
			stiffness: physics.stiffness ?? base.stiffness,
			damping: physics.damping ?? base.damping,
			mass: physics.mass ?? base.mass
		};
	}
	/**
	* Convert Apple/Motion perceptual `(duration, bounce)` params into physical `{ stiffness, damping, mass }`.
	*
	* - `bounce` in `[-1, 1]` (default `0`):
	*   - `0` → critically damped (`ζ = 1`)
	*   - `> 0` → `ζ = 1 - min(0.99, bounce)` (underdamped / bouncy)
	*   - `< 0` → `ζ = 1 / max(0.01, 1 + bounce)` (overdamped)
	* - `ω = 2π / max(0.05, duration)`
	*/
	function springFromDurationBounce(opts) {
		const mass = opts.mass ?? 1;
		const rawBounce = opts.bounce ?? 0;
		const bounce = Math.max(-1, Math.min(1, Number.isFinite(rawBounce) ? rawBounce : 0));
		const zeta = bounce > 0 ? 1 - Math.min(.99, bounce) : bounce < 0 ? 1 / Math.max(.01, 1 + bounce) : 1;
		const omega = 2 * Math.PI / Math.max(.05, opts.duration);
		const stiffness = mass * omega * omega;
		return {
			stiffness,
			damping: 2 * zeta * Math.sqrt(stiffness * mass),
			mass
		};
	}
	/** Map 0..1 progress to a spring-driven 0..1 curve (may overshoot if underdamped). */
	function springCurve(progress, config) {
		if (progress <= 0) return 0;
		if (progress >= 1) return 1;
		const { stiffness, damping, mass } = resolveSpring(config);
		const omega = Math.sqrt(stiffness / mass);
		const zeta = damping / (2 * Math.sqrt(stiffness * mass));
		const epsilon = .001;
		const decay = Math.max(1e-6, zeta * omega);
		const t = progress * (-Math.log(epsilon) / decay);
		if (zeta < 1) {
			const omegaD = omega * Math.sqrt(1 - zeta * zeta);
			return 1 - Math.exp(-zeta * omega * t) * Math.cos(omegaD * t);
		}
		if (zeta === 1) return 1 - (1 + omega * t) * Math.exp(-omega * t);
		const s1 = -omega * (zeta + Math.sqrt(zeta * zeta - 1));
		const s2 = -omega * (zeta - Math.sqrt(zeta * zeta - 1));
		const c2 = s1 / (s1 - s2);
		return 1 - (1 - c2) * Math.exp(s1 * t) - c2 * Math.exp(s2 * t);
	}
	// packages/superimg-stdlib/dist/director2.js
	//! Phase layout normalize + motion time parsing for director().
	function parsePhaseDuration(value, totalSeconds) {
		const s = value.trim();
		if (s.endsWith("%")) {
			const pct = parseFloat(s);
			if (!Number.isFinite(pct) || pct <= 0) throw new Error(`director(): invalid phase "%": "${value}"`);
			return pct / 100;
		}
		if (s.endsWith("ms")) {
			const ms = parseFloat(s);
			if (!Number.isFinite(ms) || ms <= 0) throw new Error(`director(): invalid phase duration: "${value}"`);
			return ms / 1e3 / totalSeconds;
		}
		if (s.endsWith("s")) {
			const sec = parseFloat(s);
			if (!Number.isFinite(sec) || sec <= 0) throw new Error(`director(): invalid phase duration: "${value}"`);
			return sec / totalSeconds;
		}
		throw new Error(`director(): phase "${value}" must end with "s", "ms", or "%" (e.g. "0.6s", "15%")`);
	}
	function isWindow(value) {
		return Array.isArray(value) && value.length === 2 && typeof value[0] === "number" && typeof value[1] === "number" && Number.isFinite(value[0]) && Number.isFinite(value[1]);
	}
	function isPhaseValue(value) {
		return typeof value === "string" || typeof value === "number" || isWindow(value);
	}
	function isPhaseMap(value) {
		if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
		return Object.values(value).every(isPhaseValue);
	}
	/** True when the layout is `{ acts, cues }` rather than a flat phase map. */
	function isStructuredPhaseConfig(cfg) {
		if (cfg === null || typeof cfg !== "object" || Array.isArray(cfg)) return false;
		const keys = Object.keys(cfg);
		if (keys.length === 0 || keys.some((key) => key !== "acts" && key !== "cues")) return false;
		const structured = cfg;
		if (structured.acts === void 0 && structured.cues === void 0) return false;
		if (structured.acts !== void 0 && !isPhaseMap(structured.acts)) return false;
		if (structured.cues !== void 0 && !isPhaseMap(structured.cues)) return false;
		return true;
	}
	function materialized(name, start, end, totalSeconds, kind) {
		const fraction = Math.max(0, end - start);
		return {
			name,
			start,
			end,
			fraction,
			duration: fraction,
			startSec: start * totalSeconds,
			endSec: end * totalSeconds,
			...kind !== void 0 ? { kind } : {}
		};
	}
	function normalizeFlat(map, totalSeconds, kind) {
		const entries = Object.entries(map);
		if (entries.length === 0) throw new Error("director(): phase layout must have at least one phase");
		const safeSeconds = totalSeconds > 0 ? totalSeconds : 1;
		const sequential = [];
		const order = [];
		for (const [name, value] of entries) {
			if (isWindow(value)) {
				if (value[0] < 0 || !(value[1] > value[0])) throw new Error(`director(): phase "${name}" window [${value[0]}, ${value[1]}] must be start < end and start ≥ 0`);
				if (value[0] >= safeSeconds) throw new Error(`director(): phase "${name}" starts at ${value[0]}s, past the ${safeSeconds}s scene`);
				const start = value[0] / safeSeconds;
				const end = Math.min(1, value[1] / safeSeconds);
				order.push({
					kind: "win",
					phase: materialized(name, start, end, safeSeconds, kind)
				});
				continue;
			}
			const fraction = typeof value === "number" ? (() => {
				if (!Number.isFinite(value) || value <= 0) throw new Error(`director(): invalid phase duration: "${value}"`);
				return value / safeSeconds;
			})() : parsePhaseDuration(value, safeSeconds);
			sequential.push({
				name,
				fraction
			});
			order.push({
				kind: "seq",
				name
			});
		}
		const total = sequential.reduce((sum, entry) => sum + entry.fraction, 0);
		if (total > 1 + Number.EPSILON * Math.max(1, sequential.length) * 4) throw new Error(`director(): phases sum to ${(total * 100).toFixed(1)}% which exceeds 100%`);
		const placed = /* @__PURE__ */ new Map();
		let acc = 0;
		for (const entry of sequential) {
			const start = acc;
			const end = Math.min(1, acc + entry.fraction);
			acc = end;
			placed.set(entry.name, materialized(entry.name, start, end, safeSeconds, kind));
		}
		return order.map((item) => item.kind === "win" ? item.phase : placed.get(item.name));
	}
	function normalizePhases(cfg, totalSeconds) {
		if (isStructuredPhaseConfig(cfg)) {
			const acts = cfg.acts ? normalizeFlat(cfg.acts, totalSeconds, "act") : [];
			const cues = cfg.cues ? normalizeFlat(cfg.cues, totalSeconds, "cue") : [];
			if (acts.length + cues.length === 0) throw new Error("director(): phase layout must have at least one phase");
			const names = /* @__PURE__ */ new Set();
			for (const phase of [...acts, ...cues]) {
				if (names.has(phase.name)) throw new Error(`director(): duplicate phase "${phase.name}"`);
				names.add(phase.name);
			}
			return [...acts, ...cues];
		}
		return normalizeFlat(cfg, totalSeconds);
	}
	/** Convert an at/for value to a scene-fraction offset within the phase. */
	function parseMotionTime(value, phaseSpan, totalSeconds) {
		if (typeof value !== "string") throw new Error(`director(): time values must be strings with units ("0.5s", "500ms", or "25%") — got ${typeof value}`);
		const s = value.trim();
		if (s.endsWith("%")) return parseFloat(s) / 100 * phaseSpan;
		if (s.endsWith("ms")) return parseFloat(s) / 1e3 / totalSeconds;
		if (s.endsWith("s")) return parseFloat(s) / totalSeconds;
		throw new Error(`director(): time "${value}" must end with "s", "ms", or "%"`);
	}
	//! Motion result CSS assembly + mergeMotion.
	function approxZero(v) {
		return Math.abs(v) < 1e-4;
	}
	const DEFAULT_TIMING = {
		enterStart: 0,
		enterEnd: 0,
		enterStartSeconds: 0,
		enterEndSeconds: 0
	};
	function buildTransform(x, y, scale, rotate, extra) {
		const parts = [];
		if (extra?.perspective !== void 0 && extra.perspective > 0) parts.push(`perspective(${extra.perspective}px)`);
		if (!approxZero(x)) parts.push(`translateX(${x}px)`);
		if (!approxZero(y)) parts.push(`translateY(${y}px)`);
		if (!approxZero(scale - 1)) parts.push(`scale(${scale})`);
		if (extra?.scaleX !== void 0 && !approxZero(extra.scaleX - 1)) parts.push(`scaleX(${extra.scaleX})`);
		if (extra?.scaleY !== void 0 && !approxZero(extra.scaleY - 1)) parts.push(`scaleY(${extra.scaleY})`);
		if (!approxZero(rotate)) parts.push(`rotate(${rotate}deg)`);
		if (extra?.rotateX !== void 0 && !approxZero(extra.rotateX)) parts.push(`rotateX(${extra.rotateX}deg)`);
		if (extra?.rotateY !== void 0 && !approxZero(extra.rotateY)) parts.push(`rotateY(${extra.rotateY}deg)`);
		if (extra?.skewX !== void 0 && !approxZero(extra.skewX)) parts.push(`skewX(${extra.skewX}deg)`);
		if (extra?.skewY !== void 0 && !approxZero(extra.skewY)) parts.push(`skewY(${extra.skewY}deg)`);
		return parts.join(" ");
	}
	function buildFilter(blur) {
		return !approxZero(blur) ? `blur(${blur}px)` : "";
	}
	function buildStyle(opacity, transform, filter, extra) {
		const parts = [`opacity:${opacity}`];
		if (transform) parts.push(`transform:${transform}`);
		if (filter) parts.push(`filter:${filter}`);
		if (extra?.origin) parts.push(`transform-origin:${extra.origin}`);
		if (extra?.clipPath) parts.push(`clip-path:${extra.clipPath}`);
		return parts.join(";");
	}
	function makeResult(x, y, scale, rotate, blur, opacity, enter, exitEased, extra) {
		let phase;
		if (enter <= 0) phase = "before";
		else if (exitEased >= 1) phase = "after";
		else if (exitEased > 0) phase = "exiting";
		else if (enter < 1) phase = "entering";
		else phase = "steady";
		const transform = buildTransform(x, y, scale, rotate, extra);
		const filter = buildFilter(blur);
		return {
			x,
			y,
			scale,
			...extra?.scaleX !== void 0 ? { scaleX: extra.scaleX } : {},
			...extra?.scaleY !== void 0 ? { scaleY: extra.scaleY } : {},
			rotate,
			...extra?.rotateX !== void 0 ? { rotateX: extra.rotateX } : {},
			...extra?.rotateY !== void 0 ? { rotateY: extra.rotateY } : {},
			...extra?.skewX !== void 0 ? { skewX: extra.skewX } : {},
			...extra?.skewY !== void 0 ? { skewY: extra.skewY } : {},
			...extra?.perspective !== void 0 ? { perspective: extra.perspective } : {},
			blur,
			opacity,
			...extra?.origin !== void 0 ? { origin: extra.origin } : {},
			...extra?.clipPath !== void 0 ? { clipPath: extra.clipPath } : {},
			enter,
			exit: exitEased,
			visible: enter > 0 && exitEased < 1,
			phase,
			timing: extra?.timing ?? DEFAULT_TIMING,
			transform,
			filter,
			style: buildStyle(opacity, transform, filter, extra)
		};
	}
	/**
	* Merge multiple motion values into a single MotionResult.
	* Last-wins per property; transforms combine into one CSS string.
	*
	* @example
	* const card = t.motion({ y: 20 });
	* const idle = { scale: std.oscillate(time, { period: "1s", from: 0.98, to: 1.02 }) };
	* return `<div style="${std.css(std.mergeMotion(card, idle))}">`;
	*/
	function mergeMotion(...motions) {
		let x = 0, y = 0, scale = 1, rotate = 0, blur = 0, opacity = 1;
		let scaleX;
		let scaleY;
		let rotateX;
		let rotateY;
		let skewX;
		let skewY;
		let perspective;
		let origin;
		let clipPath;
		let enter = 1, exitVal = 0;
		let visible = true;
		let phase = "steady";
		let timing = DEFAULT_TIMING;
		for (const m of motions) {
			if (m.x !== void 0) x = m.x;
			if (m.y !== void 0) y = m.y;
			if (m.scale !== void 0) scale = m.scale;
			if (m.scaleX !== void 0) scaleX = m.scaleX;
			if (m.scaleY !== void 0) scaleY = m.scaleY;
			if (m.rotate !== void 0) rotate = m.rotate;
			if (m.rotateX !== void 0) rotateX = m.rotateX;
			if (m.rotateY !== void 0) rotateY = m.rotateY;
			if (m.skewX !== void 0) skewX = m.skewX;
			if (m.skewY !== void 0) skewY = m.skewY;
			if (m.perspective !== void 0) perspective = m.perspective;
			if (m.blur !== void 0) blur = m.blur;
			if (m.opacity !== void 0) opacity = m.opacity;
			if (m.origin !== void 0) origin = m.origin;
			if (m.clipPath !== void 0) clipPath = m.clipPath;
			const r = m;
			if (r.enter !== void 0) enter = r.enter;
			if (r.exit !== void 0) exitVal = r.exit;
			if (r.visible !== void 0) visible = r.visible;
			if (r.phase !== void 0) phase = r.phase;
			if (r.timing !== void 0) timing = r.timing;
		}
		const extra = {
			scaleX,
			scaleY,
			rotateX,
			rotateY,
			skewX,
			skewY,
			perspective,
			origin,
			clipPath,
			timing
		};
		const transform = buildTransform(x, y, scale, rotate, extra);
		const filter = buildFilter(blur);
		return {
			x,
			y,
			scale,
			...scaleX !== void 0 ? { scaleX } : {},
			...scaleY !== void 0 ? { scaleY } : {},
			rotate,
			...rotateX !== void 0 ? { rotateX } : {},
			...rotateY !== void 0 ? { rotateY } : {},
			...skewX !== void 0 ? { skewX } : {},
			...skewY !== void 0 ? { skewY } : {},
			...perspective !== void 0 ? { perspective } : {},
			blur,
			opacity,
			...origin !== void 0 ? { origin } : {},
			...clipPath !== void 0 ? { clipPath } : {},
			enter,
			exit: exitVal,
			visible,
			phase,
			timing,
			transform,
			filter,
			style: buildStyle(opacity, transform, filter, extra)
		};
	}
	//! Director easing resolve + exit-mirror descriptors for Media IR.
	const DEFAULT_ENTER_EASING = easeOutCubic;
	const DEFAULT_EXIT_EASING = easeInCubic;
	const SHORTHAND_TO_CANONICAL = {
		inQuad: "easeInQuad",
		outQuad: "easeOutQuad",
		inOutQuad: "easeInOutQuad",
		inSine: "easeInSine",
		outSine: "easeOutSine",
		inOutSine: "easeInOutSine",
		inCubic: "easeInCubic",
		outCubic: "easeOutCubic",
		inOutCubic: "easeInOutCubic",
		inQuart: "easeInQuart",
		outQuart: "easeOutQuart",
		inOutQuart: "easeInOutQuart",
		inQuint: "easeInQuint",
		outQuint: "easeOutQuint",
		inOutQuint: "easeInOutQuint",
		inExpo: "easeInExpo",
		outExpo: "easeOutExpo",
		inOutExpo: "easeInOutExpo",
		inCirc: "easeInCirc",
		outCirc: "easeOutCirc",
		inOutCirc: "easeInOutCirc",
		inBack: "easeInBack",
		outBack: "easeOutBack",
		inOutBack: "easeInOutBack",
		inElastic: "easeInElastic",
		outElastic: "easeOutElastic",
		inOutElastic: "easeInOutElastic",
		inBounce: "easeInBounce",
		outBounce: "easeOutBounce",
		inOutBounce: "easeInOutBounce"
	};
	const NAMED_EASINGS = {
		linear: linear$1,
		easeInQuad,
		easeOutQuad,
		easeInOutQuad,
		easeInSine,
		easeOutSine,
		easeInOutSine,
		easeInCubic,
		easeOutCubic,
		easeInOutCubic,
		easeInQuart,
		easeOutQuart,
		easeInOutQuart,
		easeInQuint,
		easeOutQuint,
		easeInOutQuint,
		easeInExpo,
		easeOutExpo,
		easeInOutExpo,
		easeInCirc,
		easeOutCirc,
		easeInOutCirc,
		easeInBack,
		easeOutBack,
		easeInOutBack,
		easeInElastic,
		easeOutElastic,
		easeInOutElastic,
		easeInBounce,
		easeOutBounce,
		easeInOutBounce,
		easeOutUi,
		easeInOutUi,
		easeDrawer,
		easeMaterial,
		inQuad: easeInQuad,
		outQuad: easeOutQuad,
		inOutQuad: easeInOutQuad,
		inSine: easeInSine,
		outSine: easeOutSine,
		inOutSine: easeInOutSine,
		inCubic: easeInCubic,
		outCubic: easeOutCubic,
		inOutCubic: easeInOutCubic,
		inQuart: easeInQuart,
		outQuart: easeOutQuart,
		inOutQuart: easeInOutQuart,
		inQuint: easeInQuint,
		outQuint: easeOutQuint,
		inOutQuint: easeInOutQuint,
		inExpo: easeInExpo,
		outExpo: easeOutExpo,
		inOutExpo: easeInOutExpo,
		inCirc: easeInCirc,
		outCirc: easeOutCirc,
		inOutCirc: easeInOutCirc,
		inBack: easeInBack,
		outBack: easeOutBack,
		inOutBack: easeInOutBack,
		inElastic: easeInElastic,
		outElastic: easeOutElastic,
		inOutElastic: easeInOutElastic,
		inBounce: easeInBounce,
		outBounce: easeOutBounce,
		inOutBounce: easeInOutBounce,
		enter: easeOutCubic,
		exit: easeInCubic,
		move: easeInOutCubic,
		loop: linear$1
	};
	const EXIT_MIRROR = {
		easeOutQuad: easeInQuad,
		easeOutCubic: easeInCubic,
		easeOutQuart: easeInQuart,
		easeOutQuint: easeInQuint,
		easeOutSine: easeInSine,
		easeOutExpo: easeInExpo,
		easeOutCirc: easeInCirc,
		easeOutBack: easeInQuad,
		easeOutElastic: easeInQuad,
		easeOutBounce: easeInQuad,
		easeOutUi: easeInCubic,
		easeInOutUi,
		easeDrawer: easeInCubic,
		easeMaterial: easeInCubic,
		easeInOutQuad,
		easeInOutCubic,
		easeInOutQuart,
		easeInOutSine,
		easeInOutExpo,
		outQuad: easeInQuad,
		outCubic: easeInCubic,
		outQuart: easeInQuart,
		outQuint: easeInQuint,
		outSine: easeInSine,
		outExpo: easeInExpo,
		outCirc: easeInCirc,
		outBack: easeInQuad,
		outElastic: easeInQuad,
		outBounce: easeInQuad,
		inOutQuad: easeInOutQuad,
		inOutCubic: easeInOutCubic,
		inOutQuart: easeInOutQuart,
		inOutSine: easeInOutSine,
		inOutExpo: easeInOutExpo,
		enter: easeInCubic,
		exit: easeInCubic,
		move: easeInOutCubic,
		loop: linear$1
	};
	function isCubicBezierTuple(spec) {
		return Array.isArray(spec) && spec.length === 4 && typeof spec[0] === "number" && typeof spec[1] === "number" && typeof spec[2] === "number" && typeof spec[3] === "number";
	}
	function isAppleSpringConfig(spec) {
		return typeof spec === "object" && spec !== null && !Array.isArray(spec) && "duration" in spec && typeof spec.duration === "number";
	}
	function isSpringConfigObject(spec) {
		return typeof spec === "object" && spec !== null && !Array.isArray(spec) && ("stiffness" in spec || "damping" in spec);
	}
	function resolveEasing$2(spec, fallback) {
		if (spec === void 0) return fallback;
		if (typeof spec === "function") return spec;
		if (isCubicBezierTuple(spec)) return cubicBezier(spec[0], spec[1], spec[2], spec[3]);
		if (isAppleSpringConfig(spec)) {
			const cfg = springFromDurationBounce(spec);
			return (t) => springCurve(t, cfg);
		}
		if (typeof spec === "object") return (t) => springCurve(t, resolveSpring(spec));
		if (typeof spec === "string" && isSpringName(spec)) {
			const cfg = resolveSpring(spec);
			return (t) => springCurve(t, cfg);
		}
		const fn = NAMED_EASINGS[spec];
		if (!fn) throw new Error(`Unknown easing: "${spec}". Use a named curve, spring name (${Object.keys({
			gentle: 1,
			snappy: 1,
			fluid: 1,
			playful: 1,
			wobbly: 1
		}).join(", ")}), or semantic enter|exit|move|loop`);
		return fn;
	}
	function easingDescriptor(spec) {
		if (spec === void 0) return void 0;
		if (typeof spec === "function") return {
			kind: "named",
			name: "custom-function"
		};
		if (isCubicBezierTuple(spec)) return {
			kind: "named",
			name: `cubic-bezier(${spec.join(",")})`
		};
		if (isAppleSpringConfig(spec)) {
			const s = springFromDurationBounce(spec);
			return {
				kind: "spring",
				stiffness: s.stiffness,
				damping: s.damping,
				mass: s.mass
			};
		}
		if (typeof spec === "object") {
			const s = resolveSpring(spec);
			return {
				kind: "spring",
				stiffness: s.stiffness,
				damping: s.damping,
				mass: s.mass
			};
		}
		if (typeof spec === "string" && isSpringName(spec)) {
			const s = resolveSpring(spec);
			return {
				kind: "spring",
				stiffness: s.stiffness,
				damping: s.damping,
				mass: s.mass
			};
		}
		const rawName = String(spec);
		return {
			kind: "named",
			name: SHORTHAND_TO_CANONICAL[rawName] ?? rawName
		};
	}
	/** Descriptor of the *effective* exit easing after mirrorExitEasing rules. */
	function mirroredExitEasingDescriptor(spec) {
		if (spec === void 0) return {
			kind: "named",
			name: "easeInCubic"
		};
		if (typeof spec === "function") return {
			kind: "named",
			name: "custom-function"
		};
		if (isCubicBezierTuple(spec)) {
			const [x1, y1, x2, y2] = spec;
			if (y1 < 0 || y1 > 1 || y2 < 0 || y2 > 1) return {
				kind: "named",
				name: "easeInCubic"
			};
			return {
				kind: "named",
				name: `cubic-bezier(${[
					1 - x2,
					1 - y2,
					1 - x1,
					1 - y1
				].join(",")})`
			};
		}
		if (typeof spec === "object") return {
			kind: "named",
			name: "easeInCubic"
		};
		if (typeof spec === "string" && isSpringName(spec)) return {
			kind: "named",
			name: "easeInCubic"
		};
		const mirroredNames = {
			easeOutQuad: "easeInQuad",
			easeOutCubic: "easeInCubic",
			easeOutQuart: "easeInQuart",
			easeOutQuint: "easeInQuint",
			easeOutSine: "easeInSine",
			easeOutExpo: "easeInExpo",
			easeOutCirc: "easeInCirc",
			easeOutBack: "easeInQuad",
			easeOutElastic: "easeInQuad",
			easeOutBounce: "easeInQuad",
			easeInOutQuad: "easeInOutQuad",
			easeInOutCubic: "easeInOutCubic",
			easeInOutQuart: "easeInOutQuart",
			easeInOutSine: "easeInOutSine",
			easeInOutExpo: "easeInOutExpo",
			enter: "easeInCubic",
			exit: "easeInCubic",
			move: "easeInOutCubic",
			loop: "linear"
		};
		const rawName = String(spec);
		const name = SHORTHAND_TO_CANONICAL[rawName] ?? rawName;
		return {
			kind: "named",
			name: mirroredNames[name] ?? name
		};
	}
	function mirrorExitEasing(spec, fallback) {
		if (spec === void 0) return fallback;
		if (isCubicBezierTuple(spec)) {
			const [x1, y1, x2, y2] = spec;
			if (y1 < 0 || y1 > 1 || y2 < 0 || y2 > 1) return DEFAULT_EXIT_EASING;
			return cubicBezier(1 - x2, 1 - y2, 1 - x1, 1 - y1);
		}
		if (typeof spec === "object") return DEFAULT_EXIT_EASING;
		if (typeof spec === "string") {
			if (isSpringName(spec)) return DEFAULT_EXIT_EASING;
			const mirrored = EXIT_MIRROR[spec];
			if (mirrored) return mirrored;
		}
		return resolveEasing$2(spec, fallback);
	}
	//! Nested director clips (Remotion-style sequence windows).
	function resolveClipWindow(opts, parentWindow, parentDurationSeconds, phaseMap) {
		if (opts.during) {
			if (Array.isArray(opts.during)) {
				const [startSec, endSec] = opts.during;
				if (typeof startSec !== "number" || typeof endSec !== "number" || !(endSec > startSec)) throw new Error("director.clip({ during }) window must be [startSec, endSec]");
				return {
					start: startSec / parentDurationSeconds,
					end: endSec / parentDurationSeconds
				};
			}
			if (!phaseMap) throw new Error("director.clip({ during }) requires a director with named phases");
			if (typeof opts.during !== "string") throw new Error("director.clip({ during }) must be a phase name or [startSec, endSec]");
			const p = phaseMap.get(opts.during);
			if (!p) throw new Error(`director.clip: unknown phase "${opts.during}". Known: ${[...phaseMap.keys()].join(", ")}`);
			return {
				start: p.start,
				end: p.end
			};
		}
		if (opts.duration === void 0) throw new Error("director.clip() requires `duration` or `during`");
		const parentSpan = parentWindow.end - parentWindow.start;
		const fromOffset = opts.from === void 0 ? 0 : parseMotionTime(opts.from, parentSpan, parentDurationSeconds);
		const durationSpan = parseMotionTime(opts.duration, parentSpan, parentDurationSeconds);
		const start = parentWindow.start + fromOffset;
		return {
			start,
			end: start + durationSpan
		};
	}
	function createDirectorClip(sceneCtx, window, phaseMap, makeDirector) {
		const { timeline } = sceneCtx;
		const fps = sceneCtx.fps ?? 30;
		const clipFn = (opts) => {
			return createDirectorClip(sceneCtx, resolveClipWindow(opts, window, timeline.durationSeconds, phaseMap), phaseMap, makeDirector);
		};
		const clipProgress = () => {
			const s = window.end - window.start;
			return s <= 0 ? 0 : clamp01$1((timeline.progress - window.start) / s);
		};
		return {
			get active() {
				return timeline.progress >= window.start && timeline.progress < window.end;
			},
			get progress() {
				return clipProgress();
			},
			get frame() {
				const p = clipProgress();
				const s = window.end - window.start;
				const sec = p * s * timeline.durationSeconds;
				const tf = Math.max(1, Math.ceil(Math.round(s * timeline.durationSeconds * fps * 1e6) / 1e6));
				return Math.min(tf - 1, Math.floor(sec * fps));
			},
			get seconds() {
				return clipProgress() * (window.end - window.start) * timeline.durationSeconds;
			},
			get durationSeconds() {
				return (window.end - window.start) * timeline.durationSeconds;
			},
			get totalFrames() {
				return Math.max(1, Math.ceil(Math.round((window.end - window.start) * timeline.durationSeconds * fps * 1e6) / 1e6));
			},
			director(phases, opts) {
				const p = clipProgress();
				const s = window.end - window.start;
				return makeDirector({
					timeline: {
						frame: timeline.frame,
						fps,
						progress: p,
						seconds: p * s * timeline.durationSeconds,
						durationSeconds: s * timeline.durationSeconds,
						totalFrames: Math.max(1, Math.ceil(Math.round(s * timeline.durationSeconds * fps * 1e6) / 1e6))
					},
					fps,
					...sceneCtx.reducedMotion !== void 0 ? { reducedMotion: sceneCtx.reducedMotion } : {},
					...sceneCtx.instrument ? { instrument: sceneCtx.instrument } : {}
				}, phases, opts);
			},
			clip: clipFn
		};
	}
	//! createDirector factory — phases, motion, tween, value, clip.
	/** Inline sub-linear travel duration so director doesn't pull full `timing.ts` into core Player. */
	function durationForDistance$1(baseMs, distancePx, refPx = 100) {
		return baseMs * Math.pow(Math.max(.25, distancePx / Math.max(1, refPx)), .4);
	}
	/** Default max enter duration when `for` is omitted (standard element enter). */
	const DEFAULT_ENTER_CAP_SECONDS = .375;
	/** Auto exit window as fraction of exit phase (exits ~25% faster). */
	const DEFAULT_EXIT_PHASE_SCALE = .75;
	const DEFAULT_PHASES = {
		enter: "15%",
		hold: "70%",
		exit: "15%"
	};
	function createDirector(ctx, phases, opts) {
		const cfg = resolvePhaseConfig(phases, opts);
		const totalSeconds = ctx.timeline.durationSeconds > 0 ? ctx.timeline.durationSeconds : 1;
		const ordered = normalizePhases(cfg, totalSeconds);
		const phaseMap = new Map(ordered.map((p) => [p.name, p]));
		const sp = ctx.timeline.progress;
		const secs = ctx.timeline.seconds;
		const tonePreset = opts?.tone ? getMotionTone(opts.tone) : null;
		const reducedMotion = opts?.reducedMotion ?? ctx.reducedMotion ?? false;
		const instrument = ctx.instrument;
		const sceneId = instrument?.sceneId ?? "default";
		const frame = instrument?.frame ?? ctx.timeline.frame;
		const sceneStartFrame = instrument?.sceneStartFrame ?? 0;
		const totalFrames = instrument?.totalFrames ?? ctx.timeline.totalFrames;
		if (instrument?.onDirector) instrument.onDirector({
			sceneId,
			phases: ordered.map((p) => ({
				name: p.name,
				start: p.start,
				end: p.end
			})),
			frame,
			sceneStartFrame,
			totalFrames
		});
		const firstPhase = ordered[0];
		const lastPhase = ordered[ordered.length - 1];
		const activeName = (() => {
			if (sp >= 1) {
				let best = ordered[0];
				for (const phase of ordered) if (phase.end >= best.end) best = phase;
				return best.name;
			}
			for (const p of ordered) if (sp >= p.start && sp < p.end) return p.name;
			return "idle";
		})();
		const phasesView = ordered.slice();
		for (const phase of ordered) phasesView[phase.name] = phase;
		function phaseOf(name) {
			const p = phaseMap.get(name);
			if (!p) throw new Error(`director: unknown phase "${name}". Known: ${ordered.map((o) => o.name).join(", ")}`);
			return p;
		}
		function isNumericWindow(value) {
			return Array.isArray(value) && value.length === 2 && typeof value[0] === "number" && typeof value[1] === "number";
		}
		function looksLikeTime(value) {
			return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:ms|s|%)$/.test(value.trim());
		}
		function windowOf(target) {
			if (typeof target === "string") {
				const phase = phaseOf(target);
				return {
					start: phase.start,
					end: phase.end
				};
			}
			if (isNumericWindow(target)) {
				const start = target[0] / totalSeconds;
				const end = target[1] / totalSeconds;
				if (!(end > start)) throw new Error(`director(): window [${target[0]}, ${target[1]}] must have start < end`);
				return {
					start,
					end
				};
			}
			const from = phaseOf(String(target[0]));
			const to = phaseOf(String(target[1]));
			return {
				start: Math.min(from.start, to.start),
				end: Math.max(from.end, to.end)
			};
		}
		function progressOf(target, clamp = true) {
			const window = windowOf(target);
			if (window.end === window.start) return sp >= window.start ? 1 : 0;
			const raw = (sp - window.start) / (window.end - window.start);
			return clamp ? clamp01$1(raw) : raw;
		}
		function isMotionEasingValue(value) {
			return typeof value === "string" || typeof value === "function" || isCubicBezierTuple(value) || isAppleSpringConfig(value) || isSpringConfigObject(value);
		}
		function easeProgress(raw, ease) {
			if (ease === void 0) return raw;
			if (isMotionEasingValue(ease)) return resolveEasing$2(ease, linear$1)(raw);
			const spec = ease.ease ?? ease.easing;
			return spec === void 0 ? raw : resolveEasing$2(spec, linear$1)(raw);
		}
		function phaseLocal(target) {
			return progressOf(target);
		}
		function phaseIn(target, inOpts) {
			const opts = inOpts === void 0 ? void 0 : isMotionEasingValue(inOpts) ? { ease: inOpts } : inOpts;
			const clamp = opts?.clamp !== false;
			let local = progressOf(target, clamp);
			if (opts?.at !== void 0 || opts?.duration !== void 0) {
				const window = windowOf(target);
				const span = window.end - window.start;
				const atLocal = opts.at !== void 0 ? parseMotionTime(opts.at, span, totalSeconds) / span : 0;
				const durLocal = opts.duration !== void 0 ? parseMotionTime(opts.duration, span, totalSeconds) / span : 1 - atLocal;
				if (local <= atLocal) local = 0;
				else if (local >= atLocal + durLocal) local = 1;
				else local = durLocal <= 0 ? 1 : (local - atLocal) / durLocal;
				if (clamp) local = clamp01$1(local);
			}
			return easeProgress(local, opts);
		}
		function phaseAt(target, dataSeconds) {
			return phaseLocal(target) * dataSeconds;
		}
		function legacySpan(from, to) {
			const start = parseMotionTime(from, 1, totalSeconds);
			const end = parseMotionTime(to, 1, totalSeconds);
			if (sp <= start) return 0;
			if (sp >= end) return 1;
			return clamp01$1((sp - start) / (end - start));
		}
		function span(target, easeOrTo, maybeEase) {
			if (typeof target === "string" && typeof easeOrTo === "string") {
				if (phaseMap.has(target) && phaseMap.has(easeOrTo)) return easeProgress(progressOf([target, easeOrTo]), maybeEase);
				if (phaseMap.has(target)) return easeProgress(progressOf(target), easeOrTo);
				if (looksLikeTime(target) || looksLikeTime(easeOrTo)) return easeProgress(legacySpan(target, easeOrTo), maybeEase);
				return easeProgress(legacySpan(target, easeOrTo), maybeEase);
			}
			return easeProgress(progressOf(target), easeOrTo);
		}
		function transition(from, to, ease) {
			const raw = span(from, to);
			if (!ease) return raw;
			return resolveEasing$2(ease, linear$1)(raw);
		}
		function inSpan(from, to) {
			const raw = to === void 0 ? progressOf(from) : span(from, to);
			return raw > 0 && raw < 1;
		}
		function targetsOf(value) {
			if (Array.isArray(value)) {
				if (isNumericWindow(value)) return [value];
				return value;
			}
			return [value];
		}
		function buildClipPath(clip, reveal) {
			const r = clamp01$1(reveal);
			if (r >= .9999) return void 0;
			const maxInset = clip.inset ?? 100;
			const pct = Number(((1 - r) * maxInset).toFixed(3));
			switch (clip.from) {
				case "top": return `inset(0% 0% ${pct}% 0%)`;
				case "bottom": return `inset(${pct}% 0% 0% 0%)`;
				case "left": return `inset(0% ${pct}% 0% 0%)`;
				case "right": return `inset(0% 0% 0% ${pct}%)`;
				case "center": {
					const half = Number((pct * .5).toFixed(3));
					return `inset(${half}% ${half}% ${half}% ${half}%)`;
				}
				case "circle": return `circle(${Number((r * 100).toFixed(3))}% at 50% 50%)`;
			}
		}
		function motion(motionOpts = {}) {
			const toneEnter = tonePreset?.enter;
			const startX = reducedMotion ? 0 : motionOpts.x ?? 0;
			const startY = reducedMotion ? 0 : motionOpts.y ?? toneEnter?.y ?? 24;
			const startScale = reducedMotion ? 1 : motionOpts.scale ?? toneEnter?.scale ?? 1;
			const startScaleX = reducedMotion ? void 0 : motionOpts.scaleX;
			const startScaleY = reducedMotion ? void 0 : motionOpts.scaleY;
			const startRotate = reducedMotion ? 0 : motionOpts.rotate ?? 0;
			const startRotateX = reducedMotion ? void 0 : motionOpts.rotateX;
			const startRotateY = reducedMotion ? void 0 : motionOpts.rotateY;
			const startSkewX = reducedMotion ? void 0 : motionOpts.skewX;
			const startSkewY = reducedMotion ? void 0 : motionOpts.skewY;
			const perspectiveVal = reducedMotion ? void 0 : motionOpts.perspective;
			const clipSpec = reducedMotion ? void 0 : motionOpts.clip;
			const startBlur = motionOpts.blur ?? toneEnter?.blur ?? 0;
			const fromOpacity = motionOpts.fromOpacity ?? toneEnter?.fromOpacity ?? 0;
			const during = motionOpts.during;
			const at = reducedMotion ? "0s" : motionOpts.at ?? "0s";
			const window = motionOpts.window;
			const easingSpec = motionOpts.easing ?? motionOpts.ease ?? tonePreset?.enterEasing;
			const exit = motionOpts.exit;
			const exitOpts = typeof exit === "object" && exit !== null ? exit : {};
			const exitEasingSpec = motionOpts.exitEasing ?? motionOpts.exitEase ?? exitOpts.exitEasing ?? exitOpts.exitEase ?? exitOpts.easing ?? exitOpts.ease ?? tonePreset?.exitEasing;
			const duringPhase = during !== void 0 ? windowOf(during) : void 0;
			const hasLaterPhase = duringPhase ? ordered.some((p) => p.start >= duringPhase.end - 1e-12) : false;
			const exitOff = exit === false || exit === void 0 && !hasLaterPhase;
			const effectiveExitPath = exitOpts.exitPath ?? motionOpts.exitPath ?? (typeof exit === "string" ? exit : void 0) ?? "continue";
			let enterStart, enterEnd;
			if (window) [enterStart, enterEnd] = window;
			else {
				const phase = duringPhase ?? firstPhase;
				const phaseSpan = phase.end - phase.start;
				const atFrac = parseMotionTime(at, phaseSpan, totalSeconds);
				let forFrac;
				if (motionOpts.for !== void 0) forFrac = parseMotionTime(motionOpts.for, phaseSpan, totalSeconds);
				else {
					const hasExplicitDistance = !reducedMotion && (motionOpts.x !== void 0 || motionOpts.y !== void 0);
					const distancePx = Math.hypot(startX, startY);
					const capFrac = (hasExplicitDistance && distancePx > 0 ? Math.max(.16, Math.min(.5, durationForDistance$1(280, distancePx, 100) / 1e3)) : DEFAULT_ENTER_CAP_SECONDS) / totalSeconds;
					forFrac = Math.min(phaseSpan - atFrac, capFrac, phaseSpan);
					if (forFrac <= 0) forFrac = Math.max(0, phaseSpan - atFrac);
				}
				enterStart = phase.start + atFrac;
				enterEnd = enterStart + forFrac;
			}
			const enterSpan = enterEnd - enterStart;
			const enterRaw = enterSpan <= 0 ? sp >= enterStart ? 1 : 0 : clamp01$1((sp - enterStart) / enterSpan);
			const enter = resolveEasing$2(easingSpec, tonePreset ? resolveEasing$2(tonePreset.enterEasing, DEFAULT_ENTER_EASING) : DEFAULT_ENTER_EASING)(enterRaw);
			let exitStart, exitEnd, exitActive;
			if (exitOff) {
				exitActive = false;
				exitStart = 0;
				exitEnd = 0;
			} else if (exitOpts.window) {
				[exitStart, exitEnd] = exitOpts.window;
				exitActive = true;
			} else if (exitOpts.for !== void 0 || exitOpts.at !== void 0) {
				const phase = lastPhase;
				const phaseSpan = phase.end - phase.start;
				const atFrac = exitOpts.at !== void 0 ? parseMotionTime(exitOpts.at, phaseSpan, totalSeconds) : 0;
				const forFrac = exitOpts.for !== void 0 ? parseMotionTime(exitOpts.for, phaseSpan, totalSeconds) : phaseSpan * DEFAULT_EXIT_PHASE_SCALE;
				exitStart = phase.start + atFrac;
				exitEnd = exitStart + forFrac;
				exitActive = ordered.length >= 2 && lastPhase.name !== firstPhase.name;
			} else if (ordered.length >= 2 && lastPhase.name !== firstPhase.name) {
				const phaseSpan = lastPhase.end - lastPhase.start;
				const exitScale = tonePreset ? Math.min(1, 1 / tonePreset.exitSpeed) : DEFAULT_EXIT_PHASE_SCALE;
				exitStart = lastPhase.start;
				exitEnd = lastPhase.start + phaseSpan * exitScale;
				exitActive = true;
			} else {
				exitActive = false;
				exitStart = 0;
				exitEnd = 0;
			}
			const exitSpan = exitEnd - exitStart;
			const exitRaw = !exitActive || exitSpan <= 0 ? 0 : clamp01$1((sp - exitStart) / exitSpan);
			const exitDefault = tonePreset ? resolveEasing$2(tonePreset.exitEasing, DEFAULT_EXIT_EASING) : DEFAULT_EXIT_EASING;
			const exitEased = mirrorExitEasing(exitEasingSpec ?? easingSpec, exitDefault)(exitRaw);
			const resolveExitScalar = (explicit, startVal, restVal, invert) => {
				if (reducedMotion) return restVal;
				if (explicit !== void 0) return explicit;
				if (effectiveExitPath === "fade") return restVal;
				if (effectiveExitPath === "return") return startVal;
				return invert ? -startVal : startVal;
			};
			const exitToX = resolveExitScalar(exitOpts.x, startX, 0, true);
			const exitToY = resolveExitScalar(exitOpts.y, startY, 0, true);
			const exitToScale = resolveExitScalar(exitOpts.scale, startScale, 1, false);
			const exitToRotate = resolveExitScalar(exitOpts.rotate, startRotate, 0, true);
			const exitToBlur = exitOpts.blur !== void 0 ? exitOpts.blur : effectiveExitPath === "fade" ? 0 : startBlur;
			const ax = lerp$1(lerp$1(startX, 0, enter), exitToX, exitEased);
			const ay = lerp$1(lerp$1(startY, 0, enter), exitToY, exitEased);
			const aScale = lerp$1(lerp$1(startScale, 1, enter), exitToScale, exitEased);
			const aRotate = lerp$1(lerp$1(startRotate, 0, enter), exitToRotate, exitEased);
			const aBlur = lerp$1(lerp$1(startBlur, 0, enter), exitToBlur, exitEased);
			const opacity = lerp$1(fromOpacity, 1, enter) * (1 - exitEased);
			const aScaleX = startScaleX !== void 0 || !reducedMotion && exitOpts.scaleX !== void 0 ? lerp$1(lerp$1(startScaleX ?? 1, 1, enter), resolveExitScalar(exitOpts.scaleX, startScaleX ?? 1, 1, false), exitEased) : void 0;
			const aScaleY = startScaleY !== void 0 || !reducedMotion && exitOpts.scaleY !== void 0 ? lerp$1(lerp$1(startScaleY ?? 1, 1, enter), resolveExitScalar(exitOpts.scaleY, startScaleY ?? 1, 1, false), exitEased) : void 0;
			const aRotateX = startRotateX !== void 0 || !reducedMotion && exitOpts.rotateX !== void 0 ? lerp$1(lerp$1(startRotateX ?? 0, 0, enter), resolveExitScalar(exitOpts.rotateX, startRotateX ?? 0, 0, true), exitEased) : void 0;
			const aRotateY = startRotateY !== void 0 || !reducedMotion && exitOpts.rotateY !== void 0 ? lerp$1(lerp$1(startRotateY ?? 0, 0, enter), resolveExitScalar(exitOpts.rotateY, startRotateY ?? 0, 0, true), exitEased) : void 0;
			const aSkewX = startSkewX !== void 0 || !reducedMotion && exitOpts.skewX !== void 0 ? lerp$1(lerp$1(startSkewX ?? 0, 0, enter), resolveExitScalar(exitOpts.skewX, startSkewX ?? 0, 0, true), exitEased) : void 0;
			const aSkewY = startSkewY !== void 0 || !reducedMotion && exitOpts.skewY !== void 0 ? lerp$1(lerp$1(startSkewY ?? 0, 0, enter), resolveExitScalar(exitOpts.skewY, startSkewY ?? 0, 0, true), exitEased) : void 0;
			const clipReveal = effectiveExitPath === "fade" ? clamp01$1(enter) : clamp01$1(enter) * (1 - clamp01$1(exitEased));
			const clipPath = clipSpec ? buildClipPath(clipSpec, clipReveal) : void 0;
			const timing = {
				enterStart,
				enterEnd,
				...exitActive ? {
					exitStart,
					exitEnd
				} : {},
				enterStartSeconds: enterStart * totalSeconds,
				enterEndSeconds: enterEnd * totalSeconds
			};
			const describedEnter = easingDescriptor(easingSpec);
			const describedExit = exitActive ? mirroredExitEasingDescriptor(exitEasingSpec ?? easingSpec) : void 0;
			if (instrument?.onMotion) {
				const localId = motionOpts.id;
				if (!localId) {
					if (instrument.strictIds) throw new Error(`director.motion: missing required id (Media IR). Pass id: "my.motion"`);
					instrument.onIssue?.({
						code: "anonymous_id",
						message: "director.motion has no stable id; motion semantics are sampled",
						sceneId,
						frame
					});
				} else instrument.onMotion({
					localId,
					sceneId,
					kind: "motion",
					...motionOpts.target !== void 0 ? { target: motionOpts.target } : {},
					enterStart,
					enterEnd,
					...exitActive ? {
						exitStart,
						exitEnd
					} : {},
					from: {
						x: startX,
						y: startY,
						scale: startScale,
						rotate: startRotate,
						blur: startBlur,
						opacity: fromOpacity
					},
					to: {
						x: 0,
						y: 0,
						scale: 1,
						rotate: 0,
						blur: 0,
						opacity: 1
					},
					...exitActive ? { exitTo: {
						x: exitToX,
						y: exitToY,
						scale: exitToScale,
						rotate: exitToRotate,
						blur: exitToBlur,
						opacity: 0
					} } : {},
					...describedEnter !== void 0 ? { easing: describedEnter } : {},
					...describedExit !== void 0 ? { exitEasing: describedExit } : {},
					frame,
					sceneStartFrame,
					totalFrames
				});
			}
			return makeResult(ax, ay, aScale, aRotate, aBlur, opacity, enter, exitEased, {
				scaleX: aScaleX,
				scaleY: aScaleY,
				rotateX: aRotateX,
				rotateY: aRotateY,
				skewX: aSkewX,
				skewY: aSkewY,
				perspective: perspectiveVal,
				origin: motionOpts.origin,
				clipPath,
				timing
			});
		}
		function resolveEnterVerbOpts(verb, enterOpts = {}) {
			const { from, distance, ...rest } = enterOpts;
			switch (verb) {
				case "fade": return {
					x: 0,
					y: 0,
					fromOpacity: 0,
					...rest
				};
				case "rise": return {
					x: 0,
					y: distance ?? 20,
					fromOpacity: 0,
					...rest
				};
				case "slide": {
					const dist = distance ?? 40;
					const dir = from ?? "left";
					return {
						...dir === "left" ? {
							x: -dist,
							y: 0
						} : dir === "right" ? {
							x: dist,
							y: 0
						} : dir === "top" ? {
							x: 0,
							y: -dist
						} : {
							x: 0,
							y: dist
						},
						fromOpacity: 0,
						...rest
					};
				}
				case "scale": return {
					x: 0,
					y: 0,
					scale: .94,
					fromOpacity: 0,
					...rest
				};
				case "pop": return {
					x: 0,
					y: 0,
					scale: .94,
					fromOpacity: 0,
					easing: "playful",
					...rest
				};
				case "materialize": return {
					x: 0,
					y: 0,
					blur: 6,
					scale: .96,
					fromOpacity: 0,
					...rest
				};
				case "reveal": return {
					x: 0,
					y: 0,
					fromOpacity: 0,
					clip: { from: from ?? "bottom" },
					...rest
				};
			}
		}
		function enterVerbMotion(verb, enterOpts) {
			return motion(resolveEnterVerbOpts(verb, enterOpts));
		}
		function resolveAfterWindow(handle, afterOpts) {
			const handleSpan = Math.max(0, handle.timing.enterEnd - handle.timing.enterStart);
			const phase = afterOpts.during !== void 0 ? windowOf(afterOpts.during) : firstPhase;
			const phaseSpan = phase.end - phase.start;
			let startFrac = handle.timing.enterEnd;
			if (afterOpts.overlap !== void 0) startFrac -= parseMotionTime(afterOpts.overlap, handleSpan, totalSeconds);
			if (afterOpts.gap !== void 0) startFrac += parseMotionTime(afterOpts.gap, handleSpan, totalSeconds);
			if (!reducedMotion && afterOpts.at !== void 0) startFrac += parseMotionTime(afterOpts.at, handleSpan, totalSeconds);
			startFrac = clamp01$1(startFrac);
			let forFrac;
			if (afterOpts.for !== void 0) forFrac = parseMotionTime(afterOpts.for, phaseSpan, totalSeconds);
			else {
				const sx = reducedMotion ? 0 : afterOpts.x ?? 0;
				const sy = reducedMotion ? 0 : afterOpts.y ?? tonePreset?.enter?.y ?? 24;
				const hasExplicitDistance = !reducedMotion && (afterOpts.x !== void 0 || afterOpts.y !== void 0);
				const dist = Math.hypot(sx, sy);
				const capSec = hasExplicitDistance && dist > 0 ? Math.max(.16, Math.min(.5, durationForDistance$1(280, dist, 100) / 1e3)) : DEFAULT_ENTER_CAP_SECONDS;
				forFrac = Math.min(capSec / totalSeconds, Math.max(0, 1 - startFrac));
			}
			const endFrac = clamp01$1(startFrac + Math.max(0, forFrac));
			return [startFrac, endFrac];
		}
		function after(handle, afterOpts = {}) {
			const { overlap: _o, gap: _g, ...rest } = afterOpts;
			const win = afterOpts.window ?? resolveAfterWindow(handle, afterOpts);
			return motion({
				...rest,
				window: win
			});
		}
		function withHandle(handle, withOpts = {}) {
			if (withOpts.window) return motion(withOpts);
			const baseStart = handle.timing.enterStart;
			const handleSpan = Math.max(0, handle.timing.enterEnd - baseStart);
			const startFrac = clamp01$1(baseStart + (!reducedMotion && withOpts.at !== void 0 ? parseMotionTime(withOpts.at, handleSpan, totalSeconds) : 0));
			const endFrac = withOpts.for !== void 0 ? clamp01$1(startFrac + parseMotionTime(withOpts.for, handleSpan, totalSeconds)) : Math.max(startFrac, handle.timing.enterEnd);
			return motion({
				...withOpts,
				window: [startFrac, endFrac]
			});
		}
		function landWith(handle, landOpts = {}) {
			const [w0, w1] = landOpts.window ?? [.7, .95];
			const enterStart = handle.timing.enterStart;
			const enterSpan = Math.max(0, handle.timing.enterEnd - enterStart);
			const subStart = clamp01$1(enterStart + w0 * enterSpan);
			const subEnd = clamp01$1(enterStart + Math.max(w0, w1) * enterSpan);
			const { window: _w, ...rest } = landOpts;
			return motion({
				...rest,
				window: [subStart, subEnd]
			});
		}
		function cast(role, castOpts = {}) {
			if (role === "static") return makeResult(0, 0, 1, 0, 0, 1, 1, 0, { timing: {
				enterStart: 0,
				enterEnd: 0,
				enterStartSeconds: 0,
				enterEndSeconds: 0
			} });
			const { enter: enterVerb, follow, with: withTarget, overlap, ...rest } = castOpts;
			let roleOpts;
			if (role === "lead") {
				const base = {
					y: 20,
					fromOpacity: 0
				};
				roleOpts = enterVerb ? {
					...base,
					...resolveEnterVerbOpts(enterVerb, rest)
				} : {
					...base,
					...rest
				};
			} else if (role === "support") {
				const base = {
					y: 10,
					fromOpacity: 0,
					...follow || withTarget ? {} : { at: "80ms" }
				};
				if (enterVerb) {
					const verbOpts = resolveEnterVerbOpts(enterVerb, {
						...enterVerb === "rise" && rest.y === void 0 ? { distance: 10 } : {},
						...rest
					});
					roleOpts = {
						...base,
						...verbOpts
					};
				} else roleOpts = {
					...base,
					...rest
				};
			} else {
				roleOpts = {
					...rest,
					x: 0,
					y: 0,
					scale: 1,
					rotate: 0,
					fromOpacity: rest.fromOpacity ?? 0
				};
				delete roleOpts.scaleX;
				delete roleOpts.scaleY;
				delete roleOpts.rotateX;
				delete roleOpts.rotateY;
				delete roleOpts.skewX;
				delete roleOpts.skewY;
				delete roleOpts.perspective;
				delete roleOpts.clip;
			}
			if (withTarget) return withHandle(withTarget, roleOpts);
			if (follow) {
				if (reducedMotion) return withHandle(follow, roleOpts);
				return after(follow, {
					...roleOpts,
					overlap: overlap ?? "50%"
				});
			}
			return motion(roleOpts);
		}
		function tween(fromOrOpts, to, tweenOpts = {}) {
			if (typeof fromOrOpts === "object") return tween(fromOrOpts.from ?? 0, fromOrOpts.to ?? 1, fromOrOpts);
			const from = fromOrOpts;
			const end = to ?? 1;
			const { during, at = "0s", for: forOpt = "100%", pattern } = tweenOpts;
			const easingSpec = tweenOpts.easing ?? tweenOpts.ease;
			const phase = during !== void 0 ? windowOf(during) : firstPhase;
			const spanLen = phase.end - phase.start;
			const atFrac = parseMotionTime(at, spanLen, totalSeconds);
			const forFrac = parseMotionTime(forOpt, spanLen, totalSeconds);
			const localStart = phase.start + atFrac;
			const localEnd = localStart + forFrac;
			const localSpan = localEnd - localStart;
			const raw = localSpan <= 0 ? sp >= localStart ? 1 : 0 : clamp01$1((sp - localStart) / localSpan);
			let eased;
			if (pattern === "sine") eased = Math.sin(raw * Math.PI);
			else if (pattern === "pulse") eased = .5 + .5 * Math.sin(raw * Math.PI * 6 - Math.PI / 2);
			else if (pattern === "bounce") eased = easeOutBounce(raw);
			else if (pattern === "linear") eased = raw;
			else eased = resolveEasing$2(easingSpec, DEFAULT_ENTER_EASING)(raw);
			if (instrument?.onMotion) {
				const localId = tweenOpts.id;
				if (!localId) {
					if (instrument.strictIds) throw new Error(`director.tween: missing required id (Media IR). Pass id: "my.tween"`);
					instrument.onIssue?.({
						code: "anonymous_id",
						message: "director.tween has no stable id; motion semantics are sampled",
						sceneId,
						frame
					});
				} else {
					const tweenEaseDesc = easingDescriptor(easingSpec);
					instrument.onMotion({
						localId,
						sceneId,
						kind: "tween",
						...tweenOpts.target !== void 0 ? { target: tweenOpts.target } : {},
						...tweenOpts.property !== void 0 ? { property: tweenOpts.property } : {},
						enterStart: localStart,
						enterEnd: localEnd,
						from: { value: from },
						to: { value: end },
						...pattern && pattern !== "linear" ? { easing: {
							kind: "named",
							name: `pattern:${pattern}`
						} } : tweenEaseDesc !== void 0 ? { easing: tweenEaseDesc } : {},
						...pattern !== void 0 ? { pattern } : {},
						frame,
						sceneStartFrame,
						totalFrames
					});
				}
			}
			return lerp$1(from, end, eased);
		}
		function beats(opts) {
			const names = opts.of;
			if (names.length === 0) throw new Error("director.beats: `of` must list at least one beat");
			const window = opts.during !== void 0 ? windowOf(opts.during) : {
				start: 0,
				end: 1
			};
			const span = window.end - window.start;
			const local = span <= 0 ? 1 : clamp01$1((sp - window.start) / span);
			const n = names.length;
			const beatSpan = 1 / n;
			const rawIndex = Math.min(n - 1, Math.floor(local / beatSpan + 1e-9));
			const inBeat = beatSpan <= 0 ? 1 : clamp01$1((local - rawIndex * beatSpan) / beatSpan);
			const beatSceneSpan = span / n;
			const crossScene = opts.cross !== void 0 ? parseMotionTime(opts.cross, beatSceneSpan, totalSeconds) : .08 * beatSceneSpan;
			const crossOfBeat = beatSceneSpan > 0 ? Math.max(0, Math.min(.5, crossScene / beatSceneSpan)) : 0;
			if (rawIndex < n - 1 && crossOfBeat > 0 && inBeat >= 1 - crossOfBeat) {
				const mix = clamp01$1((inBeat - (1 - crossOfBeat)) / crossOfBeat);
				return {
					crossing: true,
					from: names[rawIndex],
					to: names[rawIndex + 1],
					mix,
					index: rawIndex
				};
			}
			return {
				crossing: false,
				name: names[rawIndex],
				local: inBeat,
				index: rawIndex
			};
		}
		function value(vOrOpts, valueOpts = {}) {
			if (vOrOpts !== null && typeof vOrOpts === "object" && ("from" in vOrOpts || "to" in vOrOpts)) return tween(vOrOpts);
			const v = vOrOpts;
			let opacity = 1;
			if (valueOpts.during) {
				if (!targetsOf(valueOpts.during).map(windowOf).some((window) => sp >= window.start && sp < window.end)) opacity = 0;
			}
			if (valueOpts.fadeOn) {
				for (const window of targetsOf(valueOpts.fadeOn).map(windowOf)) if (sp >= window.start) {
					const spanLen = window.end - window.start;
					opacity *= 1 - (spanLen <= 0 ? 1 : clamp01$1((sp - window.start) / spanLen));
				}
			}
			return {
				current: v,
				opacity
			};
		}
		const parentWindow = {
			start: 0,
			end: 1
		};
		return {
			progress: sp,
			seconds: secs,
			active: activeName,
			phases: phasesView,
			in: phaseIn,
			phaseIn,
			phaseLocal,
			at: phaseAt,
			beats,
			span,
			transition,
			inSpan,
			motion,
			cast,
			enter: enterVerbMotion,
			after,
			with: withHandle,
			landWith,
			tween,
			value,
			clip: (clipOpts) => createDirectorClip(reducedMotion && ctx.reducedMotion === void 0 ? {
				...ctx,
				reducedMotion: true
			} : ctx, resolveClipWindow(clipOpts, parentWindow, totalSeconds, phaseMap), phaseMap, createDirector)
		};
	}
	function resolvePhaseConfig(phases, opts) {
		const fromOpts = opts?.acts || opts?.cues ? {
			...opts.acts ? { acts: opts.acts } : {},
			...opts.cues ? { cues: opts.cues } : {}
		} : void 0;
		if (phases === void 0) return fromOpts ?? DEFAULT_PHASES;
		if (!fromOpts) return phases;
		if (isStructuredPhaseConfig(phases)) return {
			...phases.acts || opts?.acts ? { acts: {
				...phases.acts,
				...opts?.acts
			} } : {},
			...phases.cues || opts?.cues ? { cues: {
				...phases.cues,
				...opts?.cues
			} } : {}
		};
		return {
			acts: {
				...phases,
				...opts?.acts
			},
			...opts?.cues ? { cues: opts.cues } : {}
		};
	}
	// packages/superimg-stdlib/dist/transcript.js
	/**
	* Create a marker sync for querying progress between named timestamps.
	*
	* @param def - Record of marker names to timestamps (in seconds)
	* @param time - Current time in seconds
	* @returns A MarkerSync instance for querying progress between markers
	*
	* @example
	* ```ts
	* const m = markers({
	*   intro: 0,
	*   main: 2.5,
	*   outro: 8,
	* }, time);
	*
	* // Progress between markers
	* const fadeIn = m.progress("intro", "main");  // 0-1
	*
	* // Get segment as CueEvent
	* const introToMain = m.segment("intro", "main");
	* const opacity = std.interpolate(introToMain.progress, [0, 1], [0, 1], "easeOutCubic");
	*
	* // What's active now?
	* const curr = m.current();  // { marker: "main", progress: 0.3 }
	* ```
	*/
	function markers(def, time) {
		const sorted = Object.entries(def).sort(([, a], [, b]) => a - b);
		return {
			progress(from, to) {
				const fromTime = def[from];
				const toTime = def[to];
				if (fromTime === void 0) throw new Error(`Marker "${from}" not found`);
				if (toTime === void 0) throw new Error(`Marker "${to}" not found`);
				const duration = toTime - fromTime;
				if (duration === 0) return time >= fromTime ? 1 : 0;
				return Math.max(0, Math.min(1, (time - fromTime) / duration));
			},
			segment(from, to) {
				const fromTime = def[from];
				const toTime = def[to];
				if (fromTime === void 0) throw new Error(`Marker "${from}" not found`);
				if (toTime === void 0) throw new Error(`Marker "${to}" not found`);
				const duration = toTime - fromTime;
				const progress = this.progress(from, to);
				return {
					id: `${from}->${to}`,
					progress,
					active: progress > 0 && progress < 1,
					start: fromTime,
					end: toTime,
					duration
				};
			},
			current() {
				for (let i = 0; i < sorted.length - 1; i++) {
					const current = sorted[i];
					const next = sorted[i + 1];
					if (!current || !next) continue;
					const [name, markerTime] = current;
					const [nextName, nextTime] = next;
					if (time >= markerTime && time < nextTime) return this.segment(name, nextName);
				}
				const lastEntry = sorted[sorted.length - 1];
				if (sorted.length > 1 && lastEntry && time >= lastEntry[1]) {
					const prevEntry = sorted[sorted.length - 2];
					if (!prevEntry) return null;
					const [prevName] = prevEntry;
					const [lastName] = lastEntry;
					return this.segment(prevName, lastName);
				}
				return null;
			},
			at(marker) {
				const t = def[marker];
				if (t === void 0) throw new Error(`Marker "${marker}" not found`);
				return t;
			}
		};
	}
	/**
	* Create a transcript sync for word-level timing.
	*
	* @param words - Array of words with timing
	* @param time - Current time in seconds
	* @returns A TranscriptSync instance for querying word progress
	*
	* @example
	* ```ts
	* const t = transcript(words, time);
	*
	* // Get current word
	* const word = t.current();
	* if (word) {
	*   const highlight = std.interpolate(word.progress, [0, 1], [0, 1], "easeOutCubic");
	* }
	*
	* // Render with highlighting
	* const caption = t.map((w, i) => {
	*   const isCurrent = t.current()?.id === w.id;
	*   return `<span class="${isCurrent ? 'active' : ''}">${w.text}</span>`;
	* }).join(' ');
	* ```
	*/
	function transcript(words, time) {
		const sorted = [...words].sort((a, b) => a.start - b.start);
		function buildEvent(word, index) {
			const { text, start, end } = word;
			const duration = end - start;
			let progress;
			if (duration === 0) progress = time >= start ? 1 : 0;
			else if (time <= start) progress = 0;
			else if (time >= end) progress = 1;
			else progress = (time - start) / duration;
			return {
				id: `word-${index}`,
				text,
				progress,
				active: progress > 0 && progress < 1,
				start,
				end,
				duration
			};
		}
		return {
			at(index) {
				if (index < 0 || index >= sorted.length) throw new Error(`Word index ${index} out of bounds (0-${sorted.length - 1})`);
				return buildEvent(sorted[index], index);
			},
			current() {
				for (let i = 0; i < sorted.length; i++) {
					const event = buildEvent(sorted[i], i);
					if (event.active) return event;
				}
				return null;
			},
			all() {
				return sorted.map((w, i) => buildEvent(w, i));
			},
			range(start, end) {
				return sorted.map((w, i) => buildEvent(w, i)).filter((e) => e.end > start && e.start < end);
			},
			find(text) {
				const lower = text.toLowerCase();
				const index = sorted.findIndex((w) => w.text.toLowerCase() === lower);
				return index >= 0 ? buildEvent(sorted[index], index) : null;
			},
			map(fn) {
				return sorted.map((w, i) => fn(buildEvent(w, i), i));
			},
			count() {
				return sorted.length;
			},
			duration() {
				if (sorted.length === 0) return 0;
				return sorted[sorted.length - 1].end - sorted[0].start;
			},
			charProgress() {
				const word = this.current();
				if (!word) return 0;
				return word.progress * word.text.length;
			},
			between(fromIndex, toIndex) {
				if (fromIndex < 0 || fromIndex >= sorted.length) throw new Error(`fromIndex ${fromIndex} out of bounds (0-${sorted.length - 1})`);
				if (toIndex < 0 || toIndex >= sorted.length) throw new Error(`toIndex ${toIndex} out of bounds (0-${sorted.length - 1})`);
				const fromWord = sorted[fromIndex];
				const toWord = sorted[toIndex];
				const start = fromWord.start;
				const end = toWord.end;
				const duration = end - start;
				let progress;
				if (duration === 0) progress = time >= start ? 1 : 0;
				else if (time <= start) progress = 0;
				else if (time >= end) progress = 1;
				else progress = (time - start) / duration;
				const text = sorted.slice(fromIndex, toIndex + 1).map((w) => w.text).join(" ");
				return {
					id: `words-${fromIndex}-${toIndex}`,
					text,
					progress,
					active: progress > 0 && progress < 1,
					start,
					end,
					duration
				};
			}
		};
	}
	// packages/superimg-stdlib/dist/track.js
	function createTrack(timeline, source, instrument) {
		const words = source.words ?? [];
		const markerBook = source.markers ?? {};
		if (instrument?.onTrack) {
			if (!source.id) {
				if (instrument.strictIds) throw new Error(`ctx.track: missing required id (Media IR). Pass id: "voiceover"`);
				instrument.onIssue?.({
					code: "anonymous_id",
					message: "ctx.track has no stable id; track semantics are sampled",
					sceneId: instrument.sceneId ?? "default",
					frame: instrument.frame ?? timeline.frame
				});
			} else instrument.onTrack({
				localId: source.id,
				sceneId: instrument.sceneId ?? "default",
				kind: words.length > 0 && Object.keys(markerBook).length === 0 ? "transcript" : words.length === 0 && Object.keys(markerBook).length > 0 ? "markers" : "author-track",
				wordCount: words.length,
				markerCount: Object.keys(markerBook).length,
				frame: instrument.frame ?? timeline.frame,
				sceneStartFrame: instrument.sceneStartFrame ?? 0,
				totalFrames: instrument.totalFrames ?? timeline.totalFrames
			});
		}
		return {
			get seconds() {
				return timeline.seconds;
			},
			id: source.id,
			transcript() {
				return transcript(words, timeline.seconds);
			},
			markers() {
				return markers(markerBook, timeline.seconds);
			}
		};
	}
	// packages/superimg-stdlib/dist/h.js
	//! Local copy of the authoring-tree shape. Keep in sync with
	//! `@superimg/types` `media-node.ts`. Types stays a leaf package.
	//! Hyperscript constructor for the authoring tree.
	function isMediaElement(value) {
		return typeof value === "object" && value !== null && value.$$typeof === "@foxworth/superimg/element" && typeof value.type === "string";
	}
	// packages/superimg-stdlib/dist/tree/resolve-scene-tree.js
	//! Lightweight scene-tree traversal that delegates `Scene` nodes to their
	//! attached `sceneResolver` without eagerly pulling the full spatial scene engine.
	function assertId(id) {
		if (typeof id !== "string" || !id || id.trim() !== id) throw new TypeError("Scene identities must be nonempty trimmed strings");
	}
	const qualify = (scope, id) => `${scope}/${encodeURIComponent(id)}`;
	function semanticNode(id, semantic = {}, parentId = null) {
		const actions = [...new Set(semantic.actions ?? [])];
		for (const a of actions) if (!/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(a)) throw new TypeError(`Invalid scene action ${a}`);
		return {
			id,
			kind: semantic.kind ?? "instance",
			role: semantic.role ?? null,
			label: semantic.label ?? null,
			state: semantic.state ?? null,
			space: semantic.space ?? "world",
			parentId,
			childIds: [],
			tags: [...semantic.tags ?? []],
			actions,
			...semantic.hit ? { hit: { ...semantic.hit } } : {},
			...semantic.origin ? { origin: { ...semantic.origin } } : {},
			visible: true,
			opacity: 1,
			transform: {},
			animation: null,
			properties: {},
			metadata: { ...semantic.metadata ?? {} }
		};
	}
	function semanticAttrs(node) {
		return {
			"data-si-node": node.id,
			...node.actions.length ? { "data-si-actions": node.actions.join(" ") } : {}
		};
	}
	function mapChild(c, fn) {
		return Array.isArray(c) ? mapChildren(c, fn) : isMediaElement(c) ? fn(c) : c;
	}
	function mapChildren(children, fn) {
		let changed;
		for (let index = 0; index < children.length; index++) {
			const child = children[index], next = mapChild(child, fn);
			if (!changed && next !== child) {
				changed = [];
				for (let before = 0; before < index; before++) changed.push(children[before]);
			}
			if (changed) changed.push(next);
		}
		return changed ?? children;
	}
	/** Resolve once into an ordinary tree and a packet describing that exact tree. */
	function resolveSceneTree(tree, options = {}) {
		if (tree.type === "Instance" || tree.type === "AnchorLink") throw new TypeError(`${tree.type} must be placed inside Scene`);
		if (tree.type === "Scene") {
			if (!tree.sceneResolver) throw new TypeError("Use Scene() to create an authored spatial scene");
			return tree.sceneResolver(options);
		}
		const children = mapChildren(tree.children, (n) => resolveSceneTree(n, options));
		const sem = tree.props.semantic;
		const semanticId = sem ? sem.id ?? tree.props.id ?? tree.props.entity : void 0;
		const originOnly = sem !== void 0 && semanticId === void 0 && sem.origin !== void 0 && !sem.actions?.length && sem.hit === void 0;
		if (sem && !originOnly) assertId(semanticId ?? "");
		const props = sem && !originOnly && typeof tree.props["data-si-node"] !== "string" ? {
			...tree.props,
			...semanticAttrs(semanticNode(qualify(options.prefix ?? "media", semanticId ?? ""), sem))
		} : tree.props;
		return props === tree.props && children === tree.children ? tree : {
			...tree,
			props,
			children
		};
	}
	// packages/superimg-stdlib/dist/measure.js
	/** Approximate metrics (~0.55em avg glyph width). Works browser-free in resvg. */
	function heuristicWidth(text, fontSize, letterSpacing = 0) {
		return text.length * fontSize * .55 + Math.max(0, text.length - 1) * letterSpacing;
	}
	function heuristicMeasurement(text, fontSize, letterSpacing = 0) {
		const chars = Array.from(text);
		return {
			width: chars.length * fontSize * .55 + Math.max(0, chars.length - 1) * letterSpacing,
			ascent: fontSize * .8,
			descent: fontSize * .2,
			exact: false
		};
	}
	function createTextMeasurer(faces) {
		const indexed = faces.map((face) => ({
			...face,
			familyKey: face.family.trim().toLowerCase(),
			style: face.style === "italic" ? "italic" : "normal"
		}));
		return { measure(text, request) {
			const face = matchFace(indexed, request.fontFamily, request.fontWeight ?? 400, request.fontStyle);
			if (!face) return heuristicMeasurement(text, request.fontSize, request.letterSpacing ?? 0);
			return measureWithFace(text, face.metrics, request.fontSize, request.letterSpacing ?? 0);
		} };
	}
	function measureWithFace(text, metrics, fontSize, letterSpacing) {
		const chars = Array.from(text);
		let units = 0;
		let previous;
		for (const char of chars) {
			const codePoint = char.codePointAt(0);
			if (previous !== void 0) units += metrics.kerning(previous, codePoint);
			units += metrics.advance(codePoint);
			previous = codePoint;
		}
		const scale = fontSize / metrics.unitsPerEm;
		return {
			width: units * scale + Math.max(0, chars.length - 1) * letterSpacing,
			ascent: metrics.ascent * scale,
			descent: metrics.descent * scale,
			exact: true
		};
	}
	function matchFace(faces, fontFamily, weight, fontStyle) {
		const style = fontStyle === "italic" || fontStyle === "oblique" ? "italic" : "normal";
		for (const family of fontFamilyList(fontFamily)) {
			const familyFaces = faces.filter((face) => face.familyKey === family);
			if (familyFaces.length === 0) continue;
			const styled = familyFaces.filter((face) => face.style === style);
			const pool = styled.length > 0 ? styled : familyFaces.filter((face) => face.style === "normal");
			const chosen = nearestWeight(pool.length > 0 ? pool : familyFaces, weight);
			if (chosen) return chosen;
		}
	}
	/** CSS font-family list: commas split families, quotes are not part of the name. */
	function fontFamilyList(value) {
		const families = [];
		let current = "";
		let quote;
		for (const char of value) {
			if (quote) {
				if (char === quote) quote = void 0;
				else current += char;
				continue;
			}
			if (char === "\"" || char === "'") {
				quote = char;
				continue;
			}
			if (char === ",") {
				const name = current.trim().toLowerCase();
				if (name) families.push(name);
				current = "";
				continue;
			}
			current += char;
		}
		const name = current.trim().toLowerCase();
		if (name) families.push(name);
		return families;
	}
	function nearestWeight(faces, weight) {
		const exact = faces.find((face) => face.weight === weight);
		if (exact) return exact;
		const heavier = faces.filter((face) => face.weight > weight).sort((a, b) => a.weight - b.weight);
		const lighter = faces.filter((face) => face.weight < weight).sort((a, b) => b.weight - a.weight);
		if (weight >= 500) return heavier[0] ?? lighter[0];
		return lighter[0] ?? heavier[0];
	}
	function widthOf(text, opts) {
		const key = `${opts.fontFamily ?? ""}\0${opts.fontSize}\0${opts.fontWeight ?? ""}\0${opts.fontStyle ?? ""}\0${opts.letterSpacing ?? 0}\0${text}`;
		const cached = opts.wordWidths?.get(key);
		if (cached !== void 0) return cached;
		const width = opts.measurer ? opts.measurer.measure(text, {
			fontFamily: opts.fontFamily ?? "",
			fontSize: opts.fontSize,
			...opts.fontWeight !== void 0 ? { fontWeight: opts.fontWeight } : {},
			...opts.fontStyle !== void 0 ? { fontStyle: opts.fontStyle } : {},
			...opts.letterSpacing !== void 0 ? { letterSpacing: opts.letterSpacing } : {}
		}).width : heuristicWidth(text, opts.fontSize, opts.letterSpacing ?? 0);
		opts.wordWidths?.set(key, width);
		return width;
	}
	function measureText(text, opts) {
		const { fontSize, letterSpacing = 0, lineHeight = 1.2 } = opts;
		const measured = opts.measurer ? opts.measurer.measure(text, {
			fontFamily: opts.fontFamily ?? "",
			fontSize,
			...opts.fontWeight !== void 0 ? { fontWeight: opts.fontWeight } : {},
			...opts.fontStyle !== void 0 ? { fontStyle: opts.fontStyle } : {},
			letterSpacing
		}) : void 0;
		const width = measured?.width ?? heuristicWidth(text, fontSize, letterSpacing);
		const ascender = measured?.ascent ?? fontSize * .8;
		const descender = measured?.descent ?? fontSize * .2;
		return {
			width,
			height: fontSize * lineHeight,
			ascender,
			descender,
			lines: [{
				text,
				width,
				height: fontSize * lineHeight
			}]
		};
	}
	function wrapText(text, maxWidth, opts) {
		const words = text.split(/[^\S\u00a0\u202f]+/u).filter((word) => word.length > 0);
		const lineHeight = (opts.lineHeight ?? 1.2) * opts.fontSize;
		const lines = [];
		const gap = widthOf(" ", opts) + (opts.letterSpacing ?? 0) * 2;
		let current = [];
		let currentWidth = 0;
		const push = () => {
			if (current.length === 0) return;
			lines.push({
				text: current.join(" "),
				width: currentWidth,
				height: lineHeight
			});
			current = [];
			currentWidth = 0;
		};
		for (const word of words) {
			const wordWidth = widthOf(word, opts);
			if (current.length === 0) {
				current.push(word);
				currentWidth = wordWidth;
				continue;
			}
			const next = currentWidth + gap + wordWidth;
			if (next > maxWidth) {
				push();
				current.push(word);
				currentWidth = wordWidth;
			} else {
				current.push(word);
				currentWidth = next;
			}
		}
		push();
		if (lines.length === 0) lines.push({
			text: "",
			width: 0,
			height: lineHeight
		});
		return {
			lines,
			totalHeight: lines.length * lineHeight
		};
	}
	function fitText(text, box, opts) {
		const maxSize = opts.maxSize ?? 120;
		const minSize = opts.minSize ?? 8;
		let lo = minSize;
		let hi = maxSize;
		let best = {
			fontSize: minSize,
			lines: []
		};
		while (lo <= hi) {
			const mid = Math.floor((lo + hi) / 2);
			const { lines, totalHeight } = wrapText(text, box.width, {
				...opts,
				fontSize: mid
			});
			if (Math.max(...lines.map((l) => l.width), 0) <= box.width && totalHeight <= box.height) {
				best = {
					fontSize: mid,
					lines
				};
				lo = mid + 1;
			} else hi = mid - 1;
		}
		return best;
	}
	// packages/superimg-stdlib/dist/safe-area.js
	const PRESET_TABLE = {
		broadcast: {
			landscape: {
				top: .1,
				right: .05,
				bottom: .1,
				left: .05
			},
			portrait: {
				top: .12,
				right: .06,
				bottom: .14,
				left: .06
			},
			square: {
				top: .1,
				right: .08,
				bottom: .1,
				left: .08
			}
		},
		title: {
			landscape: {
				top: .1,
				right: .1,
				bottom: .1,
				left: .1
			},
			portrait: {
				top: .1,
				right: .1,
				bottom: .1,
				left: .1
			},
			square: {
				top: .1,
				right: .1,
				bottom: .1,
				left: .1
			}
		},
		action: {
			landscape: {
				top: .05,
				right: .05,
				bottom: .05,
				left: .05
			},
			portrait: {
				top: .05,
				right: .05,
				bottom: .05,
				left: .05
			},
			square: {
				top: .05,
				right: .05,
				bottom: .05,
				left: .05
			}
		},
		social: {
			landscape: {
				top: .08,
				right: .08,
				bottom: .12,
				left: .05
			},
			portrait: {
				top: .12,
				right: .14,
				bottom: .18,
				left: .06
			},
			square: {
				top: .1,
				right: .1,
				bottom: .14,
				left: .08
			}
		},
		"social-center": {
			landscape: {
				top: .1,
				right: .15,
				bottom: .12,
				left: .15
			},
			portrait: {
				top: .14,
				right: .16,
				bottom: .2,
				left: .16
			},
			square: {
				top: .12,
				right: .14,
				bottom: .14,
				left: .14
			}
		}
	};
	function getAspectKind(width, height) {
		const ratio = width / height;
		if (ratio < .9) return "portrait";
		if (ratio > 1.1) return "landscape";
		return "square";
	}
	function getSafeArea(width, height, preset = "broadcast") {
		if (preset === "none") return {
			top: 0,
			right: 0,
			bottom: 0,
			left: 0
		};
		const kind = getAspectKind(width, height);
		const table = PRESET_TABLE[preset];
		if (!table) throw new Error(`Unknown safe-area preset "${preset}". Known: none, ${Object.keys(PRESET_TABLE).join(", ")}`);
		const f = table[kind];
		return {
			top: Math.round(height * f.top),
			right: Math.round(width * f.right),
			bottom: Math.round(height * f.bottom),
			left: Math.round(width * f.left)
		};
	}
	/** Safe content box as { x, y, width, height }. */
	function getSafeBox(width, height, preset = "broadcast") {
		const i = getSafeArea(width, height, preset);
		return {
			x: i.left,
			y: i.top,
			width: Math.max(0, width - i.left - i.right),
			height: Math.max(0, height - i.top - i.bottom)
		};
	}
	// packages/superimg-stdlib/dist/vector-ref.js
	const prefix = "si-vref-";
	const referenceProps = /* @__PURE__ */ new Set([
		"id",
		"clip",
		"clip-path",
		"mask",
		"filter",
		"fill",
		"stroke",
		"href",
		"xlink:href"
	]);
	const localUrl = /url\(\s*(['"]?)#(si-vref-[\w.-]+)\1\s*\)/g;
	function isVectorRef(value) {
		return value.startsWith(prefix);
	}
	function scopeVectorRefs(root, occurrence) {
		function visit(node, path, inheritedScope) {
			const scope = node.type === "Vector" ? path : inheritedScope;
			let props = node.props;
			if (scope !== void 0) {
				const qualify = (id) => `si-v-${scope.length}-${scope}-${id.slice(8)}`;
				const urls = (value) => value.replace(localUrl, (_, quote, id) => `url(${quote}#${qualify(id)}${quote})`);
				for (const [key, value] of Object.entries(node.props)) {
					let next = value;
					if (typeof value === "string" && referenceProps.has(key)) {
						const hash = value.startsWith("#") ? "#" : "";
						const id = value.slice(hash.length);
						if (isVectorRef(id)) {
							const qualified = qualify(id);
							next = key === "fill" || key === "stroke" ? `url(#${qualified})` : hash + qualified;
						} else next = urls(value);
					} else if (key === "style") {
						if (typeof value === "string") next = urls(value);
						else if (value && typeof value === "object" && !Array.isArray(value)) {
							const entries = Object.entries(value);
							const updated = entries.map(([property, entry]) => [property, typeof entry === "string" ? urls(entry) : entry]);
							if (updated.some(([, entry], i) => entry !== entries[i]?.[1])) next = Object.fromEntries(updated);
						}
					}
					if (next !== value) props = {
						...props,
						[key]: next
					};
				}
			}
			function childAt(child, childPath) {
				if (isMediaElement(child)) return visit(child, childPath, scope);
				if (!Array.isArray(child)) return child;
				return visitChildren(child, childPath);
			}
			function visitChildren(source, parentPath) {
				const children = [];
				let changed = false;
				for (let index = 0; index < source.length; index++) {
					const child = childAt(source[index], `${parentPath}-${index}`);
					if (child !== source[index]) changed = true;
					children.push(child);
				}
				return changed ? children : source;
			}
			const children = visitChildren(node.children, path);
			return props === node.props && children === node.children ? node : {
				...node,
				props,
				children
			};
		}
		return visit(root, occurrence ?? "0", occurrence);
	}
	// packages/superimg-stdlib/dist/vector.js
	//! Semantic SVG authoring nodes. `Vector` bridges layout into an SVG namespace;
	//! the namespaced factories retain native SVG concepts without widening the
	//! top-level primitive catalog.
	function formatVectorPoints(points) {
		if (typeof points === "string") return points;
		return points.map((point) => Array.isArray(point) ? `${point[0]},${point[1]}` : `${point.x},${point.y}`).join(" ");
	}
	const VECTOR_NODE_TYPES = /* @__PURE__ */ new Set([
		"VectorCircle",
		"VectorRect",
		"VectorLine",
		"VectorEllipse",
		"VectorPolyline",
		"VectorPolygon",
		"VectorViewport",
		"VectorImage",
		"VectorLinearGradient",
		"VectorRadialGradient",
		"VectorStop",
		"VectorPattern",
		"VectorFilter",
		"VectorGaussianBlur",
		"VectorMerge",
		"VectorMergeNode",
		"VectorTurbulence",
		"VectorDisplacementMap",
		"VectorColorMatrix",
		"Vector",
		"VectorGroup",
		"VectorPath",
		"VectorDefs",
		"VectorMask",
		"VectorClip",
		"VectorText",
		"VectorRun"
	]);
	// packages/superimg-stdlib/dist/layout2.js
	/** SVG numbers allow exponents and a leading sign without a preceding separator. */
	const SVG_NUMBER = "[+-]?(?:\\d*\\.\\d+|\\d+\\.?\\d*)(?:[eE][+-]?\\d+)?";
	//! One resolved text style shared by approximate geometry and HTML paint.
	const laidOutTypography = /* @__PURE__ */ new WeakMap();
	function finite$2(value) {
		return typeof value === "number" && Number.isFinite(value) ? value : void 0;
	}
	function resolveTypography(el, canvasWidth) {
		const explicit = finite$2(el.props.size);
		const scale = canvasWidth / 1920;
		const variant = el.props.variant;
		const sizes = variant === "display" ? [28, 96] : variant === "title" ? [20, 40] : variant === "caption" ? [11, 14] : variant === "label" ? [10, 12] : [14, 18];
		return {
			fontSize: explicit !== void 0 && explicit > 0 ? explicit : Math.max(sizes[0], Math.round(sizes[1] * scale)),
			fontWeight: finite$2(el.props.weight) ?? (variant === "display" || variant === "title" ? 700 : 500),
			fontFamily: typeof el.props.fontFamily === "string" ? el.props.fontFamily : "Inter, system-ui, sans-serif",
			lineHeight: finite$2(el.props.lineHeight) ?? 1.2,
			letterSpacing: finite$2(el.props.letterSpacing),
			textAlign: typeof el.props.align === "string" ? el.props.align : "left",
			whiteSpace: finite$2(el.props.maxWidth) !== void 0 ? "pre-wrap" : "nowrap"
		};
	}
	function rememberTypography(el, style) {
		laidOutTypography.set(el, style);
		return el;
	}
	function typographyForPaint(el, canvasWidth) {
		return laidOutTypography.get(el) ?? resolveTypography(el, canvasWidth);
	}
	//! Pure type contract for structured `MediaElement<"Code">` lowering.
	//!
	//! Zero runtime code: imported by `layout.ts`, `lower.ts`, `lower-svg.ts`, and
	//! `display-list.ts` without pulling any tokenizer or code engine into Player.
	function isStructuredCodeProps(props) {
		return typeof props.fontFamily === "string" && typeof props.fontSize === "number" && typeof props.lineHeight === "number" && typeof props.cellWidth === "number" && typeof props.background === "string" && typeof props.foreground === "string";
	}
	//! Resolve primitive geometry onto `node.layout` before lowering.
	[...VECTOR_NODE_TYPES];
	const layoutMetadata = /* @__PURE__ */ new WeakMap();
	function rememberLayout(node, parentContent, content) {
		layoutMetadata.set(node, {
			parentContent: { ...parentContent },
			content: { ...content }
		});
		return node;
	}
	function num$2(value) {
		return typeof value === "number" && Number.isFinite(value) ? value : void 0;
	}
	function resolvePad$1(pad) {
		if (typeof pad === "number" && Number.isFinite(pad)) return {
			top: pad,
			right: pad,
			bottom: pad,
			left: pad
		};
		if (pad && typeof pad === "object") {
			const p = pad;
			const x = num$2(p.x) ?? 0;
			const y = num$2(p.y) ?? 0;
			return {
				top: num$2(p.top) ?? y,
				right: num$2(p.right) ?? x,
				bottom: num$2(p.bottom) ?? y,
				left: num$2(p.left) ?? x
			};
		}
		return {
			top: 0,
			right: 0,
			bottom: 0,
			left: 0
		};
	}
	function inset$1(box, pad) {
		return {
			x: box.x + pad.left,
			y: box.y + pad.top,
			width: Math.max(0, box.width - pad.left - pad.right),
			height: Math.max(0, box.height - pad.top - pad.bottom)
		};
	}
	function withLayout(el, layout, children) {
		return {
			...el,
			layout,
			children: children ?? el.children
		};
	}
	function childText$1(el) {
		const parts = [];
		if (el.type === "Text" && Array.isArray(el.props.runs)) {
			for (const run of el.props.runs) if (typeof run === "string") parts.push(run);
			else if (run && typeof run === "object" && typeof run.text === "string") parts.push(run.text);
			if (parts.length > 0) return parts.join("");
		}
		const walk = (c) => {
			if (typeof c === "string" || typeof c === "number") parts.push(String(c));
			else if (Array.isArray(c)) c.forEach(walk);
			else if (isMediaElement(c)) c.children.forEach(walk);
		};
		el.children.forEach(walk);
		return parts.join("");
	}
	/** Each evaluation owns its measurement memo; authored nodes may be reused safely. */
	function createLayoutPass(canvasWidth, measurer) {
		const wordWidths = /* @__PURE__ */ new Map();
		const intrinsicMemo = /* @__PURE__ */ new WeakMap();
		function measureTextNode(el, parent) {
			const { fontSize: size, fontFamily, fontWeight, letterSpacing, lineHeight } = resolveTypography(el, canvasWidth);
			const fontStyle = fontStyleOf(el);
			const maxWidth = num$2(el.props.maxWidth) ?? parent.width;
			const text = childText$1(el) || " ";
			const measureOpts = {
				fontSize: size,
				fontFamily,
				fontWeight,
				fontStyle,
				...letterSpacing !== void 0 ? { letterSpacing } : {},
				lineHeight,
				...measurer !== void 0 ? { measurer } : {},
				wordWidths
			};
			const wrapped = wrapText(text, maxWidth, measureOpts);
			const measured = measureText(text, measureOpts);
			const rawW = Math.max(measured.width, ...wrapped.lines.map((line) => line.width));
			const lines = wrapped.lines.map((line) => line.text);
			const whiteSpace = lines.length > 1 ? "pre" : "nowrap";
			const metricsExact = measurer?.measure(text, {
				fontFamily,
				fontSize: size,
				fontWeight,
				fontStyle,
				...letterSpacing !== void 0 ? { letterSpacing } : {}
			}).exact ?? false;
			return {
				x: parent.x,
				y: parent.y,
				width: Math.min(maxWidth, rawW),
				height: wrapped.totalHeight || measured.height,
				whiteSpace,
				lines,
				lineWidths: wrapped.lines.map((line) => line.width),
				metricsExact
			};
		}
		function resolvedBox(el, parent) {
			const intrinsic = intrinsicSize(el, parent);
			const hasExplicitW = el.props.width === "fill" || num$2(el.props.width) !== void 0;
			const hasExplicitH = el.props.height === "fill" || num$2(el.props.height) !== void 0;
			let width = el.props.width === "fill" ? parent.width : num$2(el.props.width) ?? Math.max(0, intrinsic.width);
			let height = el.props.height === "fill" ? parent.height : num$2(el.props.height) ?? Math.max(0, intrinsic.height);
			const aspect = num$2(el.props.aspectRatio);
			if (aspect !== void 0 && aspect > 0) {
				if (hasExplicitW && !hasExplicitH) height = width / aspect;
				else if (hasExplicitH && !hasExplicitW) width = height * aspect;
			}
			return {
				x: parent.x + (num$2(el.props.x) ?? 0),
				y: parent.y + (num$2(el.props.y) ?? 0),
				width,
				height
			};
		}
		function isFillWidth(el) {
			if (el.type === "Spacer") return el.props.width === "fill" || el.props.width === void 0 && el.props.height === void 0;
			if (el.type === "Text") return false;
			return el.props.width === "fill";
		}
		function isFillHeight(el) {
			if (el.type === "Spacer") return el.props.height === "fill" || el.props.width === void 0 && el.props.height === void 0;
			if (el.type === "Text") return false;
			return el.props.height === "fill";
		}
		function contentSize(el, parent) {
			const pad = resolvePad$1(el.props.pad);
			const kids = el.children.filter(isMediaElement);
			const inner = {
				x: parent.x + pad.left,
				y: parent.y + pad.top,
				width: Math.max(0, (num$2(el.props.width) ?? parent.width) - pad.left - pad.right),
				height: Math.max(0, (num$2(el.props.height) ?? parent.height) - pad.top - pad.bottom)
			};
			const sizes = kids.map((k) => intrinsicSize(k, inner));
			const gap = num$2(el.props.gap) ?? 0;
			const cols = el.type === "Stack" ? num$2(el.props.columns) : void 0;
			if (cols !== void 0 && cols >= 2 && kids.length > 0) {
				const colCount = Math.floor(cols);
				const colWidth = Math.max(0, (inner.width - gap * (colCount - 1)) / colCount);
				const cellParent = {
					x: inner.x,
					y: inner.y,
					width: colWidth,
					height: inner.height
				};
				const cellSizes = kids.map((k) => intrinsicSize(k, cellParent));
				const rows = Math.ceil(kids.length / colCount);
				let totalH = 0;
				for (let r = 0; r < rows; r++) {
					let rowH = 0;
					for (let c = 0; c < colCount; c++) {
						const idx = r * colCount + c;
						if (idx < cellSizes.length) rowH = Math.max(rowH, cellSizes[idx].height);
					}
					totalH += rowH + (r > 0 ? gap : 0);
				}
				return {
					width: inner.width + pad.left + pad.right,
					height: totalH + pad.top + pad.bottom
				};
			}
			const gapTotal = gap * Math.max(0, kids.length - 1);
			if (el.type === "Stack" && el.props.direction === "row") return {
				width: sizes.reduce((sum, s) => sum + s.width, 0) + gapTotal + pad.left + pad.right,
				height: Math.max(0, ...sizes.map((s) => s.height)) + pad.top + pad.bottom
			};
			if (el.type === "Stack") return {
				width: Math.max(0, ...sizes.map((s) => s.width)) + pad.left + pad.right,
				height: sizes.reduce((sum, s) => sum + s.height, 0) + gapTotal + pad.top + pad.bottom
			};
			return {
				width: Math.max(0, ...sizes.map((s) => s.width)) + pad.left + pad.right,
				height: Math.max(0, ...sizes.map((s) => s.height)) + pad.top + pad.bottom
			};
		}
		function intrinsicSize(el, parent) {
			let entries = intrinsicMemo.get(el);
			if (!entries) intrinsicMemo.set(el, entries = /* @__PURE__ */ new Map());
			const key = el.type === "Text" ? String(num$2(el.props.maxWidth) ?? parent.width) : `${parent.width}:${parent.height}`;
			const cached = entries.get(key);
			if (cached) return cached;
			const size = measureIntrinsicSize(el, parent);
			entries.set(key, size);
			return size;
		}
		function measureStructuredCodeSize(props) {
			const pad = resolvePad$1(props.pad);
			const fs = num$2(props.fontSize) ?? 14;
			const lb = fs * (num$2(props.lineHeight) ?? 1.45);
			const cw = num$2(props.cellWidth) ?? fs * .6;
			const gw = num$2(props.gutter?.width) ?? 0;
			const contentWidth = num$2(props.contentWidth) ?? (props.lines?.length ? gw + Math.max(0, ...props.lines.map((l) => l.runs.reduce((s, r) => s + r.text.length, 0))) * cw : props.tokens?.length ? Math.max(gw, ...props.tokens.map((t) => (num$2(t.x) ?? 0) + t.text.length * cw)) : gw + (typeof props.code === "string" ? Math.max(0, ...props.code.split("\n").map((l) => l.length)) * cw : 0));
			const contentHeight = num$2(props.contentHeight) ?? (props.lines?.length ? Math.max(props.lines.length * lb, ...props.lines.map((l) => (num$2(l.y) ?? 0) + lb)) : props.tokens?.length ? Math.max(lb, ...props.tokens.map((t) => (num$2(t.y) ?? 0) + lb)) : Math.max(1, typeof props.code === "string" ? props.code.split("\n").length : 1) * lb);
			return {
				width: num$2(props.width) ?? (props.width === "fill" ? 0 : contentWidth + pad.left + pad.right),
				height: num$2(props.height) ?? (props.height === "fill" ? 0 : contentHeight + pad.top + pad.bottom)
			};
		}
		function measureIntrinsicSize(el, parent) {
			if (el.type === "Text") {
				const m = measureTextNode(el, parent);
				return {
					width: m.width,
					height: m.height,
					whiteSpace: m.whiteSpace,
					lines: m.lines,
					lineWidths: m.lineWidths,
					metricsExact: m.metricsExact
				};
			}
			if (el.type === "Spacer") return {
				width: num$2(el.props.width) ?? 0,
				height: num$2(el.props.height) ?? 0
			};
			if (el.type === "Code") {
				if (isStructuredCodeProps(el.props)) return measureStructuredCodeSize(el.props);
				const code = typeof el.props.code === "string" ? el.props.code : childText$1(el);
				const lines = Math.max(1, code.split("\n").length);
				const fontSize = num$2(el.props.fontSize) ?? 14;
				const lineHeight = num$2(el.props.lineHeight) ?? 1.45;
				const pad = resolvePad$1(el.props.pad);
				const vPad = pad.top + pad.bottom > 0 ? pad.top + pad.bottom : 24;
				return {
					width: num$2(el.props.width) ?? (isFillWidth(el) ? 0 : parent.width),
					height: num$2(el.props.height) ?? (isFillHeight(el) ? 0 : lines * fontSize * lineHeight + vPad)
				};
			}
			const w = num$2(el.props.width);
			const h = num$2(el.props.height);
			const aspect = num$2(el.props.aspectRatio);
			if (w !== void 0 && h !== void 0) return {
				width: w,
				height: h
			};
			if (aspect !== void 0 && aspect > 0) {
				if (w !== void 0) return {
					width: w,
					height: w / aspect
				};
				if (h !== void 0) return {
					width: h * aspect,
					height: h
				};
			}
			const content = contentSize(el, parent);
			return {
				width: w ?? (isFillWidth(el) ? 0 : content.width),
				height: h ?? (isFillHeight(el) ? 0 : content.height)
			};
		}
		function layoutChildren(children, parent) {
			return children.map((child) => {
				if (!isMediaElement(child)) return child;
				return layoutElement(child, parent);
			});
		}
		function layoutFrame(el, parent) {
			const outer = resolvedBox(el, parent);
			const inner = inset$1(outer, resolvePad$1(el.props.pad));
			return rememberLayout(withLayout(el, outer, layoutChildren(el.children, inner)), parent, inner);
		}
		function layoutStack(el, parent) {
			if (el.props.x !== void 0 || el.props.y !== void 0) throw new Error("Stack cannot take x/y — wrap in a Frame to position or slide");
			const pad = resolvePad$1(el.props.pad);
			const frame = resolvedBox(el, parent);
			const inner = inset$1(frame, pad);
			const direction = el.props.direction === "row" ? "row" : "column";
			const gap = num$2(el.props.gap) ?? 0;
			const nodes = el.children.filter(isMediaElement);
			const others = el.children.filter((c) => !isMediaElement(c));
			if (nodes.length === 0) return rememberLayout(withLayout(el, frame, others), parent, inner);
			const cols = num$2(el.props.columns);
			if (cols !== void 0 && cols >= 2) {
				const colCount = Math.floor(cols);
				const colWidth = Math.max(0, (inner.width - gap * (colCount - 1)) / colCount);
				const rows = Math.ceil(nodes.length / colCount);
				const cellParent = {
					x: inner.x,
					y: inner.y,
					width: colWidth,
					height: inner.height
				};
				const cellSizes = nodes.map((n) => intrinsicSize(n, cellParent));
				const rowHeights = [];
				for (let r = 0; r < rows; r++) {
					let rowH = 0;
					for (let c = 0; c < colCount; c++) {
						const idx = r * colCount + c;
						if (idx < cellSizes.length) rowH = Math.max(rowH, cellSizes[idx].height);
					}
					rowHeights.push(rowH);
				}
				const laid = [];
				let yCursor = inner.y;
				for (let r = 0; r < rows; r++) {
					const rowH = rowHeights[r];
					for (let c = 0; c < colCount; c++) {
						const idx = r * colCount + c;
						if (idx >= nodes.length) break;
						const cellNode = nodes[idx];
						const placed = cellNode.props.width === void 0 && cellNode.type !== "Text" ? {
							...cellNode,
							props: {
								...cellNode.props,
								width: "fill"
							}
						} : cellNode;
						const cellBox = {
							x: inner.x + c * (colWidth + gap),
							y: yCursor,
							width: colWidth,
							height: rowH
						};
						laid.push(layoutElement(placed, cellBox));
					}
					yCursor += rowH + gap;
				}
				return rememberLayout(withLayout(el, frame, [...laid, ...others]), parent, inner);
			}
			const mainMax = direction === "row" ? inner.width : inner.height;
			const crossMax = direction === "row" ? inner.height : inner.width;
			const sizes = nodes.map((n) => intrinsicSize(n, inner));
			const fillFlags = nodes.map((n) => direction === "row" ? isFillWidth(n) : isFillHeight(n));
			const fixed = sizes.reduce((sum, s, i) => sum + (fillFlags[i] ? 0 : direction === "row" ? s.width : s.height), 0);
			const fillCount = fillFlags.filter(Boolean).length;
			const gapTotal = gap * Math.max(0, nodes.length - 1);
			const leftover = Math.max(0, mainMax - fixed - gapTotal);
			const fillShare = fillCount > 0 ? leftover / fillCount : 0;
			const mains = nodes.map((n, i) => {
				if (fillFlags[i]) return fillShare;
				return direction === "row" ? sizes[i].width : sizes[i].height;
			});
			const used = mains.reduce((a, b) => a + b, 0) + gapTotal;
			const justify = typeof el.props.justify === "string" ? el.props.justify : "start";
			let cursor = 0;
			if (justify === "center") cursor = (mainMax - used) / 2;
			else if (justify === "end") cursor = mainMax - used;
			const align = typeof el.props.align === "string" ? el.props.align : "stretch";
			const laid = [];
			for (let i = 0; i < nodes.length; i++) {
				const main = mains[i];
				const node = nodes[i];
				const stretchText = direction === "column" && align === "center" && node.type === "Text";
				const fillCross = direction === "row" ? isFillHeight(node) : isFillWidth(node);
				const crossIntrinsic = direction === "row" ? sizes[i].height : sizes[i].width;
				const cross = align === "stretch" || fillCross || stretchText ? crossMax : crossIntrinsic;
				let crossOff = 0;
				if (!fillCross && !stretchText && align === "center") crossOff = (crossMax - cross) / 2;
				else if (!fillCross && !stretchText && align === "end") crossOff = crossMax - cross;
				const childBox = direction === "row" ? {
					x: inner.x + cursor,
					y: inner.y + crossOff,
					width: main,
					height: cross
				} : {
					x: inner.x + crossOff,
					y: inner.y + cursor,
					width: cross,
					height: main
				};
				const placed = stretchText && node.props.align === void 0 ? {
					...node,
					props: {
						...node.props,
						align: "center"
					}
				} : node;
				if (placed !== node) {
					const measurements = intrinsicMemo.get(node);
					if (measurements) intrinsicMemo.set(placed, measurements);
				}
				laid.push(layoutElement(placed, childBox));
				cursor += main + gap;
				if (justify === "space-between" && fillCount === 0 && nodes.length > 1 && i < nodes.length - 1) cursor += leftover / (nodes.length - 1);
			}
			return rememberLayout(withLayout(el, frame, [...laid, ...others]), parent, inner);
		}
		function layoutText(el, parent) {
			const measured = intrinsicSize(el, parent);
			const typography = resolveTypography(el, canvasWidth);
			if (measured.whiteSpace) typography.whiteSpace = measured.whiteSpace;
			if (measured.lines) typography.lines = measured.lines;
			if (measured.lineWidths) typography.lineWidths = measured.lineWidths;
			typography.metricsExact = measured.metricsExact === true;
			const align = typeof el.props.align === "string" ? el.props.align : "left";
			const box = {
				width: measured.width,
				height: measured.height
			};
			if (align === "center") return rememberTypography(rememberLayout(withLayout(el, {
				x: parent.x,
				y: parent.y,
				width: parent.width,
				height: measured.height
			}), parent, parent), typography);
			let x = parent.x;
			if (align === "right") x = parent.x + parent.width - box.width;
			return rememberTypography(rememberLayout(withLayout(el, {
				x,
				y: parent.y,
				...box
			}), parent, parent), typography);
		}
		function layoutSafe(el, parent) {
			const preset = typeof el.props.preset === "string" ? el.props.preset : "broadcast";
			const box = getSafeBox(parent.width, parent.height, preset);
			const inner = {
				x: parent.x + box.x,
				y: parent.y + box.y,
				width: box.width,
				height: box.height
			};
			return withLayout(el, inner, layoutChildren(el.children, inner));
		}
		function layoutVectorDescendant(el, parent) {
			if (el.type === "Vector") return layoutVector(el, parent);
			const children = el.children.map((child) => isMediaElement(child) ? layoutVectorDescendant(child, parent) : child);
			return {
				...el,
				children
			};
		}
		function layoutVector(el, parent) {
			const outer = resolvedBox(el, parent);
			return withLayout(el, outer, el.children.map((child) => isMediaElement(child) ? layoutVectorDescendant(child, outer) : child));
		}
		function layoutGeneric(el, parent) {
			const box = {
				x: parent.x + (num$2(el.props.x) ?? 0),
				y: parent.y + (num$2(el.props.y) ?? 0),
				width: num$2(el.props.width) ?? parent.width,
				height: num$2(el.props.height) ?? parent.height
			};
			return withLayout(el, box, layoutChildren(el.children, box));
		}
		function layoutElement(el, parent) {
			switch (el.type) {
				case "Frame":
				case "Fill":
				case "Image":
				case "Video":
				case "Plate":
				case "Html": return layoutFrame(el, parent);
				case "Stack": return layoutStack(el, parent);
				case "Text": return layoutText(el, parent);
				case "Safe": return layoutSafe(el, parent);
				case "Code": return layoutFrame(el, parent);
				case "Vector": return layoutVector(el, parent);
				case "Spacer": return withLayout(el, {
					x: parent.x,
					y: parent.y,
					width: num$2(el.props.width) ?? parent.width,
					height: num$2(el.props.height) ?? parent.height
				});
				default: return layoutGeneric(el, parent);
			}
		}
		return layoutElement;
	}
	function fontStyleOf(el) {
		const value = el.props.fontStyle;
		return value === "italic" || value === "oblique" ? "italic" : "normal";
	}
	function layoutTree(root, canvas) {
		root = scopeVectorRefs(resolveSceneTree(root));
		const width = num$2(root.props.width) ?? canvas?.width ?? root.layout?.width ?? 1920;
		const height = num$2(root.props.height) ?? canvas?.height ?? root.layout?.height ?? 1080;
		return createLayoutPass(width, canvas?.measurer)(root, {
			x: 0,
			y: 0,
			width,
			height
		});
	}
	// packages/superimg-stdlib/dist/escape-html.js
	const HTML_ESCAPE_TEST = /[&<>"']/;
	const HTML_ESCAPE_RE = /[&<>"']/g;
	const HTML_ENTITIES = {
		"&": "&amp;",
		"<": "&lt;",
		">": "&gt;",
		"\"": "&quot;",
		"'": "&#039;"
	};
	const replaceEntity = (character) => HTML_ENTITIES[character] ?? character;
	/** Escape text inserted by layout-tree primitives. */
	function escapeHtml(value) {
		if (typeof value === "string" && !HTML_ESCAPE_TEST.test(value)) return value;
		return value.replace(HTML_ESCAPE_RE, replaceEntity);
	}
	// packages/superimg-stdlib/dist/lower.js
	//! Lower a media tree to an HTML or SVG markup string.
	function clampReveal(value) {
		if (typeof value !== "number" || !Number.isFinite(value)) return void 0;
		return Math.max(0, Math.min(1, value));
	}
	function sliceStringLinesByReveal(lines, reveal) {
		const total = lines.reduce((sum, line) => sum + Array.from(String(line)).length, 0);
		let remaining = Math.round(reveal * total);
		if (remaining <= 0) return [];
		if (remaining >= total) return [...lines];
		const out = [];
		for (const line of lines) {
			if (remaining <= 0) break;
			const chars = Array.from(String(line));
			const slice = chars.slice(0, remaining).join("");
			remaining -= Math.min(remaining, chars.length);
			out.push(slice);
		}
		return out;
	}
	const CODE_SERIALIZER_SYM = Symbol.for("@foxworth/superimg/structured-code-serializer");
	function registerStructuredCodeSerializer(fn) {
		globalThis[CODE_SERIALIZER_SYM] = fn;
	}
	// packages/superimg-stdlib/dist/colord.js
	for (var r$1 = {
		grad: .9,
		turn: 360,
		rad: 360 / (2 * Math.PI)
	}, t$1 = function(r) {
		return "string" == typeof r ? r.length > 0 : "number" == typeof r;
	}, n$1 = function(r, t, n) {
		return void 0 === t && (t = 0), void 0 === n && (n = Math.pow(10, t)), Math.round(n * r) / n + 0;
	}, e$1 = function(r) {
		var t = Math.round(100 * r) / 100;
		return Math.round(255 * t) === 255 * r ? t : Math.round(1e3 * r) / 1e3;
	}, u$1 = function(r, t, n) {
		return void 0 === t && (t = 0), void 0 === n && (n = 1), r > n ? n : r > t ? r : t;
	}, o$1 = function(r) {
		return (r = isFinite(r) ? r % 360 : 0) < 0 ? r + 360 : r;
	}, a$1 = function(r, t) {
		return void 0 === t && (t = 0), n$1(t ? r : r + 1e-9, t) % 360;
	}, i$1 = function(r) {
		return {
			r: u$1(r.r, 0, 255),
			g: u$1(r.g, 0, 255),
			b: u$1(r.b, 0, 255),
			a: u$1(r.a)
		};
	}, d = function(r) {
		return {
			r: n$1(r.r),
			g: n$1(r.g),
			b: n$1(r.b),
			a: e$1(r.a)
		};
	}, s = /^#([0-9a-f]{3,8})$/i, h$1 = function(r, t) {
		var n = r.charCodeAt(t);
		return (15 & n) + 9 * (n >> 6);
	}, f$1 = function(r, t) {
		return h$1(r, t) << 4 | h$1(r, t + 1);
	}, b$1 = [], l = 0; l < 256; l++) b$1.push((l < 16 ? "0" : "") + l.toString(16));
	var v = function(r) {
		return b$1[u$1(r, 0, 255)];
	};
	var c$1 = function(r) {
		var t = r.r, n = r.g, e = r.b, u = r.a, o = Math.max(t, n, e), a = o - Math.min(t, n, e), i = a ? o === t ? (n - e) / a : o === n ? 2 + (e - t) / a : 4 + (t - n) / a : 0;
		return {
			h: 60 * (i < 0 ? i + 6 : i),
			s: o ? a / o * 100 : 0,
			v: o / 255 * 100,
			a: u
		};
	};
	var g = function(r) {
		var t = r.h, n = r.s, e = r.v, u = r.a;
		t = t / 360 * 6, n /= 100, e /= 100;
		var o = Math.floor(t), a = e * (1 - n), i = e * (1 - (t - o) * n), d = e * (1 - (1 - t + o) * n), s = o % 6, h = function(r) {
			return Math.round(255e9 * r) / 1e9 + 0;
		};
		return {
			r: h([
				e,
				i,
				a,
				a,
				d,
				e
			][s]),
			g: h([
				d,
				e,
				e,
				i,
				a,
				a
			][s]),
			b: h([
				a,
				a,
				d,
				e,
				e,
				i
			][s]),
			a: u
		};
	};
	var p$1 = function(r) {
		return {
			h: o$1(r.h),
			s: u$1(r.s, 0, 100),
			l: u$1(r.l, 0, 100),
			a: u$1(r.a)
		};
	};
	var m = function(r) {
		return {
			h: a$1(r.h),
			s: n$1(r.s + 1e-9),
			l: n$1(r.l),
			a: e$1(r.a)
		};
	};
	var y = function(r) {
		return g((n = (t = r).s, {
			h: t.h,
			s: (n *= ((e = t.l) < 50 ? e : 100 - e) / 100) > 0 ? 2 * n / (e + n) * 100 : 0,
			v: e + n,
			a: t.a
		}));
		var t, n, e;
	};
	var N = function(r) {
		return {
			h: (t = c$1(r)).h,
			s: (u = (200 - (n = t.s)) * (e = t.v) / 100) > 0 && u < 200 ? n * e / 100 / (u <= 100 ? u : 200 - u) * 100 : 0,
			l: u / 2,
			a: t.a
		};
		var t, n, e, u;
	};
	var M = /^hsla?\(\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(deg|rad|grad|turn)?\s*,\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)%\s*,\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)%\s*(?:,\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(%)?\s*)?\)$/i;
	var x = /^hsla?\(\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(deg|rad|grad|turn)?\s+([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)%?\s+([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)%?\s*(?:\/\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(%)?\s*)?\)$/i;
	var H = /^rgba?\(\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(%)?\s*,\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(%)?\s*,\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(%)?\s*(?:,\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(%)?\s*)?\)$/i;
	var $ = /^rgba?\(\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(%)?\s+([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(%)?\s+([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(%)?\s*(?:\/\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(%)?\s*)?\)$/i;
	var w = {
		string: [
			[function(r) {
				if (!s.test(r)) return null;
				var t = r.length;
				return t <= 5 ? {
					r: 17 * h$1(r, 1),
					g: 17 * h$1(r, 2),
					b: 17 * h$1(r, 3),
					a: 5 === t ? 17 * h$1(r, 4) / 255 : 1
				} : 7 === t || 9 === t ? {
					r: f$1(r, 1),
					g: f$1(r, 3),
					b: f$1(r, 5),
					a: 9 === t ? f$1(r, 7) / 255 : 1
				} : null;
			}, "hex"],
			[function(r) {
				var t = H.exec(r);
				if (t && (t[2] !== t[4] || t[4] !== t[6])) return null;
				var n = t || $.exec(r);
				return n ? i$1({
					r: Number(n[1]) / (n[2] ? 100 / 255 : 1),
					g: Number(n[3]) / (n[4] ? 100 / 255 : 1),
					b: Number(n[5]) / (n[6] ? 100 / 255 : 1),
					a: void 0 === n[7] ? 1 : Number(n[7]) / (n[8] ? 100 : 1)
				}) : null;
			}, "rgb"],
			[function(t) {
				var n = M.exec(t) || x.exec(t);
				if (!n) return null;
				var e, u;
				return y(p$1({
					h: (e = n[1], u = n[2], void 0 === u && (u = "deg"), Number(e) * (r$1[u.toLowerCase()] || 1)),
					s: Number(n[3]),
					l: Number(n[4]),
					a: void 0 === n[5] ? 1 : Number(n[5]) / (n[6] ? 100 : 1)
				}));
			}, "hsl"]
		],
		object: [
			[function(r) {
				var n = r.r, e = r.g, u = r.b, o = r.a, a = void 0 === o ? 1 : o;
				return t$1(n) && t$1(e) && t$1(u) ? i$1({
					r: Number(n),
					g: Number(e),
					b: Number(u),
					a: Number(a)
				}) : null;
			}, "rgb"],
			[function(r) {
				var n = r.h, e = r.s, u = r.l, o = r.a, a = void 0 === o ? 1 : o;
				if (!t$1(n) || !t$1(e) || !t$1(u)) return null;
				return y(p$1({
					h: Number(n),
					s: Number(e),
					l: Number(u),
					a: Number(a)
				}));
			}, "hsl"],
			[function(r) {
				var n = r.h, e = r.s, a = r.v, i = r.a, d = void 0 === i ? 1 : i;
				if (!t$1(n) || !t$1(e) || !t$1(a)) return null;
				return g(function(r) {
					return {
						h: o$1(r.h),
						s: u$1(r.s, 0, 100),
						v: u$1(r.v, 0, 100),
						a: u$1(r.a)
					};
				}({
					h: Number(n),
					s: Number(e),
					v: Number(a),
					a: Number(d)
				}));
			}, "hsv"]
		]
	};
	var j = function(r, t) {
		for (var n = 0; n < t.length; n++) {
			var e = t[n][0](r);
			if (e) return [e, t[n][1]];
		}
		return [null, void 0];
	};
	var S = function(r) {
		return "string" == typeof r ? j(r.trim(), w.string) : "object" == typeof r && null !== r ? j(r, w.object) : [null, void 0];
	};
	var C = function(r, t, n) {
		var e = N(r);
		return {
			h: e.h,
			s: u$1(e.s + t * (n ? e.s : 100), 0, 100),
			l: e.l,
			a: e.a
		};
	};
	var E = function(r) {
		return (299 * r.r + 587 * r.g + 114 * r.b) / 1e3 / 255;
	};
	var L = function(r, t, n) {
		var e = N(r);
		return {
			h: e.h,
			s: e.s,
			l: u$1(e.l + t * (n ? e.l : 100), 0, 100),
			a: e.a
		};
	};
	var R = function() {
		function r(r) {
			this.parsed = S(r)[0], this.rgba = this.parsed || {
				r: 0,
				g: 0,
				b: 0,
				a: 1
			};
		}
		return r.prototype.isValid = function() {
			return null !== this.parsed;
		}, r.prototype.brightness = function() {
			return n$1(E(this.rgba) + 1e-9, 2);
		}, r.prototype.isDark = function() {
			return E(this.rgba) < .5;
		}, r.prototype.isLight = function() {
			return E(this.rgba) >= .5;
		}, r.prototype.toHex = function() {
			return r = d(this.rgba), t = r.r, e = r.g, u = r.b, a = (o = r.a) < 1 ? v(n$1(255 * o)) : "", "#" + v(t) + v(e) + v(u) + a;
			var r, t, e, u, o, a;
		}, r.prototype.toRgb = function() {
			return d(this.rgba);
		}, r.prototype.toRgbString = function() {
			return r = d(this.rgba), t = r.r, n = r.g, e = r.b, (u = r.a) < 1 ? "rgba(" + t + ", " + n + ", " + e + ", " + u + ")" : "rgb(" + t + ", " + n + ", " + e + ")";
			var r, t, n, e, u;
		}, r.prototype.toHsl = function() {
			return m(N(this.rgba));
		}, r.prototype.toHslString = function() {
			return r = m(N(this.rgba)), t = r.h, n = r.s, e = r.l, (u = r.a) < 1 ? "hsla(" + t + ", " + n + "%, " + e + "%, " + u + ")" : "hsl(" + t + ", " + n + "%, " + e + "%)";
			var r, t, n, e, u;
		}, r.prototype.toHsv = function() {
			return r = c$1(this.rgba), {
				h: a$1(r.h),
				s: n$1(r.s + 1e-9),
				v: n$1(r.v),
				a: e$1(r.a)
			};
			var r;
		}, r.prototype.invert = function() {
			return q({
				r: 255 - (r = this.rgba).r,
				g: 255 - r.g,
				b: 255 - r.b,
				a: r.a
			});
			var r;
		}, r.prototype.saturate = function(r, t) {
			return void 0 === r && (r = .1), q(C(this.rgba, r, null == t ? void 0 : t.relative));
		}, r.prototype.desaturate = function(r, t) {
			return void 0 === r && (r = .1), q(C(this.rgba, -r, null == t ? void 0 : t.relative));
		}, r.prototype.grayscale = function() {
			return q(C(this.rgba, -1));
		}, r.prototype.lighten = function(r, t) {
			return void 0 === r && (r = .1), q(L(this.rgba, r, null == t ? void 0 : t.relative));
		}, r.prototype.darken = function(r, t) {
			return void 0 === r && (r = .1), q(L(this.rgba, -r, null == t ? void 0 : t.relative));
		}, r.prototype.rotate = function(r) {
			return void 0 === r && (r = 15), this.hue(N(this.rgba).h + r);
		}, r.prototype.alpha = function(r) {
			return "number" == typeof r ? q({
				r: (t = this.rgba).r,
				g: t.g,
				b: t.b,
				a: r
			}) : e$1(this.rgba.a);
			var t;
		}, r.prototype.hue = function(r) {
			var t = N(this.rgba);
			return "number" == typeof r ? q({
				h: r,
				s: t.s,
				l: t.l,
				a: t.a
			}) : a$1(t.h);
		}, r.prototype.isEqual = function(r) {
			return this.toHex() === q(r).toHex();
		}, r;
	}();
	var q = function(r) {
		return r instanceof R ? r : new R(r);
	};
	var A = [];
	var D = function(r) {
		r.forEach(function(r) {
			var t = "function" == typeof r ? r : r.default;
			A.indexOf(t) < 0 && (t(R, w), A.push(t));
		});
	};
	// packages/superimg-stdlib/dist/svg-paint.js
	//! Structured `MediaElement<"Code">` HTML serializer (DOMPurify-free fast path).
	//!
	//! Kept outside `lower.ts` so templates that do not use `Code` or `Terminal`
	//! pay zero bytes in the Player first-play bundle. Auto-registered whenever
	//! `Code`, `Terminal`, or `@foxworth/superimg/code` is imported.
	function num(v) {
		return typeof v === "number" && Number.isFinite(v) ? v : void 0;
	}
	function codePad(pad) {
		if (typeof pad === "number" && Number.isFinite(pad)) return [pad, pad];
		if (pad && typeof pad === "object") {
			const p = pad;
			return [num(p.left) ?? num(p.x) ?? 0, num(p.top) ?? num(p.y) ?? 0];
		}
		return [0, 0];
	}
	function codeIdSeg(v) {
		return v.replace(/[^a-zA-Z0-9_:.-]/g, "_") || "0";
	}
	function codeTextStyle(item) {
		let s = "";
		if (item.color) s += `color:${item.color};`;
		if (item.background) s += `background:${item.background};`;
		if (item.bold) s += "font-weight:700;";
		if (item.italic) s += "font-style:italic;";
		if (item.underline || item.strikethrough) s += `text-decoration:${item.underline && item.strikethrough ? "underline line-through" : item.underline ? "underline" : "line-through"};`;
		if (item.opacity !== void 0) s += `opacity:${item.opacity};`;
		return s;
	}
	function serializeStructuredCode(el, attrs, box, helpers) {
		const { escapeAttr, escapeHtml, escapedId, req } = helpers;
		const p = el.props;
		const [bx, by] = codePad(p.pad);
		const lh = p.fontSize * p.lineHeight;
		const gw = num(p.gutter?.width) ?? 0;
		const scope = codeIdSeg(typeof p.codeScope === "string" && p.codeScope ? p.codeScope : typeof p.id === "string" && p.id ? p.id : "0");
		const svgW = Math.max(1, p.contentWidth ?? box?.width ?? 1);
		const svgH = Math.max(1, p.contentHeight ?? box?.height ?? 1);
		const safeId = (kind, key) => {
			const id = escapeAttr(`si-code-${scope}-${kind}-${codeIdSeg(key)}`, req);
			if (req && !escapedId(id)) req();
			return ` id="${id}"`;
		};
		const semanticAttrs = (nodeId, actions) => {
			let out = "";
			if (nodeId) out += ` data-si-node="${escapeAttr(nodeId, req)}"`;
			if (actions?.length) out += ` data-si-actions="${escapeAttr(actions.join(" "), req)}"`;
			return out;
		};
		const emitRects = (over) => (p.rects ?? []).filter((r) => r.layer === "over" === over).map((r) => {
			let s = `position:absolute;left:${bx + r.x}px;top:${by + r.y}px;width:${Math.max(0, r.width)}px;height:${Math.max(0, r.height)}px;box-sizing:border-box`;
			if (r.fill) s += `;background:${r.fill}`;
			if (r.stroke) s += `;border:${r.strokeWidth ?? 1}px solid ${r.stroke}`;
			if (r.radius && r.radius > 0) s += `;border-radius:${r.radius}px`;
			if (r.borderLeft) s += `;border-left:${r.borderLeft.width}px solid ${r.borderLeft.color}`;
			if (r.opacity !== void 0) s += `;opacity:${r.opacity}`;
			return `<div${r.id ? safeId("rect", r.id) : ""} style="${escapeAttr(s, req)}"></div>`;
		}).join("");
		const emitPaths = (over) => {
			const list = (p.paths ?? []).filter((x) => x.layer === "over" === over);
			if (!list.length) return "";
			req?.();
			const body = list.map((x) => `<path d="${escapeAttr(x.d, req)}" fill="${escapeAttr(x.fill ?? "none", req)}"${x.stroke ? ` stroke="${escapeAttr(x.stroke, req)}"` : ""}${x.strokeWidth !== void 0 ? ` stroke-width="${x.strokeWidth}"` : ""}${x.opacity !== void 0 ? ` opacity="${x.opacity}"` : ""}/>`).join("");
			return `<svg style="${escapeAttr(`position:absolute;left:${bx}px;top:${by}px;overflow:visible;pointer-events:none`, req)}" width="${svgW}" height="${svgH}">${body}</svg>`;
		};
		let inner = emitRects(false) + emitPaths(false);
		if (p.gutter) for (const c of p.gutter.cells) {
			const op = c.opacity ?? p.gutter.opacity;
			inner += `<span style="${escapeAttr(`position:absolute;left:${bx}px;top:${by + c.y}px;width:${gw}px;height:${lh}px;color:${c.color ?? p.gutter.color};user-select:none;pointer-events:none${op !== void 0 ? `;opacity:${op}` : ""}`, req)}">${escapeHtml(c.text)}</span>`;
		}
		if (p.tokens?.length) for (const t of p.tokens) {
			let s = `position:absolute;left:${bx + t.x}px;top:${by + t.y}px;height:${lh}px;${codeTextStyle(t)}`;
			const tx = t.tx ?? 0;
			const ty = t.ty ?? 0;
			const sc = t.scale ?? 1;
			if (tx || ty || sc !== 1) s += `transform:translate3d(${tx}px,${ty}px,0)${sc !== 1 ? ` scale(${sc})` : ""};transform-origin:0 0`;
			inner += `<span${safeId("tok", t.id)} style="${escapeAttr(s, req)}"${semanticAttrs(t.semanticId, t.actions)}>${escapeHtml(t.text)}</span>`;
		}
		else if (p.lines?.length) for (let i = 0; i < p.lines.length; i++) {
			const l = p.lines[i];
			const runs = l.runs.map((r) => {
				const rs = codeTextStyle(r);
				const sa = semanticAttrs(r.semanticId, r.actions);
				return rs || sa ? `<span${rs ? ` style="${escapeAttr(rs, req)}"` : ""}${sa}>${escapeHtml(r.text)}</span>` : escapeHtml(r.text);
			}).join("");
			inner += `<div${safeId("line", l.id ?? String(l.lineNumber ?? i + 1))} style="${escapeAttr(`position:absolute;left:${bx + gw}px;top:${by + l.y}px;height:${lh}px${l.opacity !== void 0 ? `;opacity:${l.opacity}` : ""}`, req)}">${runs}</div>`;
		}
		inner += emitRects(true) + emitPaths(true);
		for (const r of p.hitRegions ?? []) {
			const focusable = r.actions.some((action) => action === "hover" || action === "focus" || action === "scrub");
			const touch = r.actions.includes("scrub") ? ";touch-action:none" : "";
			inner += `<div${semanticAttrs(r.nodeId, r.actions)}${focusable ? " tabindex=\"0\"" : ""} style="${escapeAttr(`position:absolute;left:${bx + r.x}px;top:${by + r.y}px;width:${Math.max(0, r.width)}px;height:${Math.max(0, r.height)}px;background:transparent${touch}`, req)}"></div>`;
		}
		const cam = p.camera;
		const cx = cam && Number.isFinite(cam.x) ? cam.x : 0;
		const cy = cam && Number.isFinite(cam.y) ? cam.y : 0;
		const cz = cam && Number.isFinite(cam.zoom) ? cam.zoom : 1;
		return `<div${attrs}><div style="${escapeAttr(`position:absolute;left:0;top:0;transform-origin:0 0${cam && (cx || cy || cz !== 1) ? `;transform:translate(${cx}px,${cy}px) scale(${cz})` : ""}`, req)}">${inner}</div></div>`;
	}
	function ensureStructuredCodeLowerer() {
		registerStructuredCodeSerializer(serializeStructuredCode);
	}
	ensureStructuredCodeLowerer();
	//! Shared paint decisions for SVG lowering and the browser classifier.
	/** CSS/SVG blend modes natively supported by resvg (excludes `plus-lighter`). */
	const RESVG_BLEND_MODES = /* @__PURE__ */ new Set([
		"normal",
		"multiply",
		"screen",
		"overlay",
		"darken",
		"lighten",
		"color-dodge",
		"color-burn",
		"hard-light",
		"soft-light",
		"difference",
		"exclusion",
		"hue",
		"saturation",
		"color",
		"luminosity"
	]);
	const MOTION_KEYS = /* @__PURE__ */ new Set([
		"x",
		"y",
		"scale",
		"rotate",
		"blur",
		"opacity",
		"phase",
		"style",
		"transform",
		"filter",
		"enter",
		"exit",
		"visible"
	]);
	const DIRECTION_DEG = {
		"to top": 0,
		"to right": 90,
		"to bottom": 180,
		"to left": 270,
		"to top right": 45,
		"to right top": 45,
		"to bottom right": 135,
		"to right bottom": 135,
		"to bottom left": 225,
		"to left bottom": 225,
		"to top left": 315,
		"to left top": 315
	};
	function isPlainColor(value) {
		const color = value.trim();
		if (!color || /gradient\s*\(|url\s*\(/i.test(color)) return false;
		return q(color).isValid();
	}
	function finite$1(value) {
		return typeof value === "number" && Number.isFinite(value) ? value : void 0;
	}
	function parseBorder(value) {
		const match = value.trim().match(/^(\d+(?:\.\d+)?)px\s+solid\s+(\S(?:.*\S)?)$/i);
		if (!match) return void 0;
		const width = Number(match[1]);
		const color = match[2];
		if (!Number.isFinite(width) || width < 0 || !isPlainColor(color)) return void 0;
		return {
			width,
			color
		};
	}
	function parseStop(stop) {
		const match = stop.trim().match(/^(.*\S)\s+(-?\d+(?:\.\d+)?)%$/);
		if (!match) return void 0;
		const color = match[1].trim();
		if (!isPlainColor(color)) return void 0;
		return {
			color,
			offset: `${match[2]}%`
		};
	}
	function parseStops(stops) {
		if (!Array.isArray(stops) || stops.length === 0) return void 0;
		const parsed = [];
		for (const stop of stops) {
			if (typeof stop !== "string") return void 0;
			const next = parseStop(stop);
			if (!next) return void 0;
			parsed.push(next);
		}
		return parsed;
	}
	function parseDegrees(value) {
		const match = value.trim().toLowerCase().match(/^(-?\d+(?:\.\d+)?)deg$/);
		if (!match) return void 0;
		return Number(match[1]);
	}
	function parseLinearAngle(at, angle) {
		if (typeof at === "string" && at.trim()) {
			const key = at.trim().toLowerCase().replace(/\s+/g, " ");
			if (key in DIRECTION_DEG) return DIRECTION_DEG[key];
			return parseDegrees(key);
		}
		if (typeof angle === "number" && Number.isFinite(angle)) return angle;
		if (typeof angle === "string") return parseDegrees(angle);
		return 180;
	}
	/** CSS linear-gradient angle → objectBoundingBox line. 0deg points up. */
	function linearEndpoints(deg) {
		const rad = deg * Math.PI / 180;
		const dx = Math.sin(rad);
		const dy = -Math.cos(rad);
		const length = Math.abs(dx) + Math.abs(dy);
		const hx = dx * length / 2;
		const hy = dy * length / 2;
		return {
			x1: .5 - hx,
			y1: .5 - hy,
			x2: .5 + hx,
			y2: .5 + hy
		};
	}
	function parseRadialCenter(at) {
		if (at === void 0 || at === "") return {
			cx: .5,
			cy: .5
		};
		if (typeof at !== "string") return void 0;
		const key = at.trim().toLowerCase();
		if (key === "" || key === "center") return {
			cx: .5,
			cy: .5
		};
		const match = key.match(/^(-?\d+(?:\.\d+)?)%\s+(-?\d+(?:\.\d+)?)%$/);
		if (!match) return void 0;
		return {
			cx: Number(match[1]) / 100,
			cy: Number(match[2]) / 100
		};
	}
	function farthestCorner(cx, cy) {
		let radius = 0;
		for (const [x, y] of [
			[0, 0],
			[1, 0],
			[0, 1],
			[1, 1]
		]) radius = Math.max(radius, Math.hypot(cx - x, cy - y));
		return radius;
	}
	function parseGradient(gradient) {
		if (!gradient || typeof gradient !== "object" || Array.isArray(gradient)) return void 0;
		const g = gradient;
		const stops = parseStops(g.stops);
		if (!stops) return void 0;
		if (g.kind === "linear") {
			const deg = parseLinearAngle(g.at, g.angle);
			if (deg === void 0) return void 0;
			return {
				kind: "linear",
				...linearEndpoints(deg),
				stops
			};
		}
		if (g.kind === "radial") {
			if (g.size !== void 0) return void 0;
			const center = parseRadialCenter(g.at);
			if (!center) return void 0;
			return {
				kind: "radial",
				...center,
				r: farthestCorner(center.cx, center.cy),
				stops
			};
		}
	}
	function readFilter(value) {
		return typeof value === "string" ? value.trim() : "";
	}
	function readMotion(value) {
		if (!value || typeof value !== "object" || Array.isArray(value)) return void 0;
		const m = value;
		if (!isMotionLike(m)) return void 0;
		return {
			x: finite$1(m.x) ?? 0,
			y: finite$1(m.y) ?? 0,
			scale: finite$1(m.scale) ?? 1,
			rotate: finite$1(m.rotate) ?? 0,
			opacity: finite$1(m.opacity) ?? 1,
			blur: finite$1(m.blur) ?? 0,
			filter: readFilter(m.filter)
		};
	}
	function isMotionLike(m) {
		if (typeof m.phase === "string" && typeof m.opacity === "number") return true;
		if (typeof m.transform === "string" && typeof m.opacity === "number") return true;
		if (typeof m.style === "string" && typeof m.opacity === "number" && (typeof m.x === "number" || typeof m.y === "number" || typeof m.scale === "number" || typeof m.rotate === "number")) return true;
		const keys = Object.keys(m).filter((key) => m[key] !== void 0);
		return keys.length > 0 && keys.every((key) => MOTION_KEYS.has(key)) && keys.some((key) => (key === "x" || key === "y" || key === "scale" || key === "rotate" || key === "blur") && typeof m[key] === "number");
	}
	function parseOpacity(value) {
		if (typeof value === "number" && Number.isFinite(value)) return value;
		if (typeof value !== "string") return void 0;
		const trimmed = value.trim();
		const percent = trimmed.match(/^(-?\d+(?:\.\d+)?)%$/);
		if (percent) return Number(percent[1]) / 100;
		if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(trimmed)) return void 0;
		const n = Number(trimmed);
		return Number.isFinite(n) ? n : void 0;
	}
	function emptyScan() {
		return {
			opacityInvalid: false,
			blendModeInvalid: false,
			borderInvalid: false,
			borderRadiusInvalid: false,
			unsupportedStyle: [],
			rawStyle: false
		};
	}
	function parseBlendMode(value) {
		if (typeof value !== "string") return void 0;
		const normalized = value.trim().toLowerCase();
		return RESVG_BLEND_MODES.has(normalized) ? normalized : void 0;
	}
	function absorbStyleDeclaration(scan, key, value) {
		if (key === "opacity") {
			const opacity = parseOpacity(value);
			if (opacity === void 0) scan.opacityInvalid = true;
			else scan.opacity = opacity;
			return true;
		}
		if (key === "mixBlendMode" || key === "mix-blend-mode") {
			const blendMode = parseBlendMode(value);
			if (blendMode === void 0) scan.unsupportedStyle.push(key);
			else scan.blendMode = blendMode;
			return true;
		}
		if (key === "border") {
			if (typeof value !== "string") scan.borderInvalid = true;
			else {
				const border = parseBorder(value);
				if (!border) scan.borderInvalid = true;
				else scan.border = border;
			}
			return true;
		}
		if (key === "borderRadius" || key === "border-radius") {
			if (typeof value === "number" && Number.isFinite(value) && value >= 0) scan.borderRadius = value;
			else scan.borderRadiusInvalid = true;
			return true;
		}
		return false;
	}
	function absorbStyleString(scan, raw) {
		const trimmed = raw.trim();
		if (!trimmed) return;
		const parts = trimmed.split(";").map((part) => part.trim()).filter(Boolean);
		if (parts.length === 0) return;
		const parsed = [];
		for (const part of parts) {
			const colon = part.indexOf(":");
			if (colon <= 0) {
				scan.rawStyle = true;
				return;
			}
			const prop = part.slice(0, colon).trim().toLowerCase();
			const val = part.slice(colon + 1).trim();
			if (!val || prop !== "mix-blend-mode" && prop !== "opacity") {
				scan.rawStyle = true;
				return;
			}
			parsed.push([prop, val]);
		}
		for (const [prop, val] of parsed) absorbStyleDeclaration(scan, prop, val);
	}
	function absorbStyle(scan, style) {
		if (style == null || style === false || style === true) return;
		if (Array.isArray(style)) {
			for (const part of style) absorbStyle(scan, part);
			return;
		}
		const motion = readMotion(style);
		if (motion) {
			scan.motion = motion;
			return;
		}
		if (typeof style === "string") {
			absorbStyleString(scan, style);
			return;
		}
		if (typeof style !== "object") return;
		for (const [key, value] of Object.entries(style)) {
			if (value == null || value === false) continue;
			if (absorbStyleDeclaration(scan, key, value)) continue;
			scan.unsupportedStyle.push(key);
		}
	}
	function resolvePaint(el) {
		const scan = emptyScan();
		if (el.props.opacity !== void 0) {
			const opacity = parseOpacity(el.props.opacity);
			if (opacity === void 0) scan.opacityInvalid = true;
			else scan.opacity = opacity;
		}
		if (el.props.blendMode !== void 0) {
			const mode = parseBlendMode(el.props.blendMode);
			if (mode !== void 0) scan.blendMode = mode;
			else scan.blendModeInvalid = true;
		}
		absorbStyle(scan, el.props.style);
		if (scan.motion && scan.opacity !== void 0) {
			scan.motion.opacity *= scan.opacity;
			scan.opacity = void 0;
		}
		const propMotion = readMotion(el.props.motion);
		const motion = propMotion ?? scan.motion;
		if (propMotion && scan.motion) motion.opacity = propMotion.opacity * scan.motion.opacity;
		else if (propMotion && scan.opacity !== void 0) {
			motion.opacity = propMotion.opacity * scan.opacity;
			scan.opacity = void 0;
		}
		let gradient;
		let gradientInvalid = false;
		const gradientProp = el.props.gradient;
		if (gradientProp !== void 0) {
			gradient = parseGradient(gradientProp);
			gradientInvalid = gradient === void 0;
		}
		let fill;
		const fillProp = typeof el.props.fill === "string" ? el.props.fill : typeof el.props.color === "string" && el.type === "Fill" ? el.props.color : void 0;
		if (!gradient && typeof fillProp === "string") {
			const trimmed = fillProp.trim();
			if (el.type.startsWith("Vector") && trimmed.toLowerCase() === "none") {} else if (isPlainColor(fillProp)) fill = fillProp;
			else if (trimmed) gradientInvalid = true;
		}
		let radius = scan.borderRadius;
		let radiusInvalid = scan.borderRadiusInvalid;
		if (radius === void 0 && !radiusInvalid) {
			if (typeof el.props.radius === "number" && Number.isFinite(el.props.radius)) radius = el.props.radius;
			else if (typeof el.props.radius === "string" && el.props.radius.trim()) radiusInvalid = true;
		}
		let border = scan.border;
		let borderInvalid = scan.borderInvalid;
		if (!border && !borderInvalid && typeof el.props.border === "string") {
			const parsed = parseBorder(el.props.border);
			if (parsed) border = parsed;
			else if (el.props.border.trim()) borderInvalid = true;
		}
		let opacity = scan.opacity;
		if (motion && scan.opacity !== void 0 && motion === propMotion) opacity = void 0;
		return {
			...fill !== void 0 ? { fill } : {},
			...gradient !== void 0 ? { gradient } : {},
			gradientInvalid,
			...radius !== void 0 ? { radius } : {},
			radiusInvalid,
			...border !== void 0 ? { border } : {},
			borderInvalid,
			...opacity !== void 0 ? { opacity } : {},
			opacityInvalid: scan.opacityInvalid,
			...scan.blendMode !== void 0 ? { blendMode: scan.blendMode } : {},
			blendModeInvalid: scan.blendModeInvalid,
			...motion !== void 0 ? { motion } : {},
			clip: el.props.overflow === "hidden",
			unsupportedStyle: scan.unsupportedStyle,
			rawStyle: scan.rawStyle
		};
	}
	function hasPresentFilter(filter) {
		return filter.length > 0 && filter.toLowerCase() !== "none";
	}
	function motionHasBlur(motion) {
		return motion !== void 0 && Math.abs(motion.blur) > 1e-4;
	}
	// packages/superimg-stdlib/dist/scene.js
	//! Bind persistent subjects to immutable design data. No clock, storage or approval policy.
	//! Pure authored scene resolution. No clock, DOM, host commands, or mutable rig instances.
	const IDENTITY_MATRIX = Object.freeze({
		a: 1,
		b: 0,
		c: 0,
		d: 1,
		e: 0,
		f: 0
	});
	function multiplySceneMatrices(l, r) {
		return {
			a: l.a * r.a + l.c * r.b,
			b: l.b * r.a + l.d * r.b,
			c: l.a * r.c + l.c * r.d,
			d: l.b * r.c + l.d * r.d,
			e: l.a * r.e + l.c * r.f + l.e,
			f: l.b * r.e + l.d * r.f + l.f
		};
	}
	// packages/superimg-stdlib/dist/tokenize.js
	//! Theme registry for `@foxworth/superimg/code`.
	//!
	//! Every built-in theme fills every `CodeTheme` slot (including the optional
	//! token slots) and a 16-color ANSI palette. All colors are opaque `#rrggbb`, so
	//! DOM, SVG rasterizers, and native DisplayList players read them identically.
	const DEFAULT_THEME = "tokyo-night";
	function define(theme) {
		return Object.freeze({
			...theme,
			tokens: Object.freeze({ ...theme.tokens }),
			ansi: Object.freeze([...theme.ansi])
		});
	}
	/** Split a space-separated list of 16 colors: black..white, then bright black..bright white. */
	function ansi(colors) {
		return colors.split(" ");
	}
	const THEMES = Object.freeze({
		"tokyo-night": define({
			name: "tokyo-night",
			appearance: "dark",
			background: "#1a1b26",
			foreground: "#c0caf5",
			surface: "#16161e",
			border: "#292e42",
			gutter: "#3b4261",
			gutterActive: "#737aa2",
			selection: "#283457",
			lineHighlight: "#292e42",
			cursor: "#c0caf5",
			accent: "#7aa2f7",
			diffAddBg: "#20303b",
			diffAddBorder: "#449dab",
			diffDelBg: "#37222c",
			diffDelBorder: "#914c54",
			error: "#f7768e",
			warning: "#e0af68",
			info: "#0db9d7",
			tokens: {
				keyword: "#9d7cd8",
				control: "#bb9af7",
				type: "#2ac3de",
				function: "#7aa2f7",
				property: "#73daca",
				variable: "#c0caf5",
				string: "#9ece6a",
				template: "#9ece6a",
				number: "#ff9e64",
				boolean: "#ff9e64",
				comment: "#565f89",
				operator: "#89ddff",
				punctuation: "#a9b1d6",
				tag: "#f7768e",
				attr: "#bb9af7",
				decorator: "#e0af68",
				regex: "#b4f9f8",
				diffAdd: "#9ece6a",
				diffDel: "#f7768e",
				diffHunk: "#7dcfff"
			},
			ansi: ansi("#15161e #f7768e #9ece6a #e0af68 #7aa2f7 #bb9af7 #7dcfff #a9b1d6 #414868 #ff899d #9fe044 #faba4a #8db0ff #c7a9ff #a4daff #c0caf5")
		}),
		"catppuccin-mocha": define({
			name: "catppuccin-mocha",
			appearance: "dark",
			background: "#1e1e2e",
			foreground: "#cdd6f4",
			surface: "#181825",
			border: "#313244",
			gutter: "#6c7086",
			gutterActive: "#b4befe",
			selection: "#45475a",
			lineHighlight: "#2a2b3c",
			cursor: "#f5e0dc",
			accent: "#cba6f7",
			diffAddBg: "#364143",
			diffAddBorder: "#a6e3a1",
			diffDelBg: "#443244",
			diffDelBorder: "#f38ba8",
			error: "#f38ba8",
			warning: "#f9e2af",
			info: "#89dceb",
			tokens: {
				keyword: "#cba6f7",
				control: "#cba6f7",
				type: "#f9e2af",
				function: "#89b4fa",
				property: "#b4befe",
				variable: "#cdd6f4",
				string: "#a6e3a1",
				template: "#a6e3a1",
				number: "#fab387",
				boolean: "#fab387",
				comment: "#9399b2",
				operator: "#89dceb",
				punctuation: "#9399b2",
				tag: "#89b4fa",
				attr: "#f9e2af",
				decorator: "#fab387",
				regex: "#f5c2e7",
				diffAdd: "#a6e3a1",
				diffDel: "#f38ba8",
				diffHunk: "#89dceb"
			},
			ansi: ansi("#45475a #f38ba8 #a6e3a1 #f9e2af #89b4fa #f5c2e7 #94e2d5 #bac2de #585b70 #f38ba8 #a6e3a1 #f9e2af #89b4fa #f5c2e7 #94e2d5 #a6adc8")
		}),
		"catppuccin-latte": define({
			name: "catppuccin-latte",
			appearance: "light",
			background: "#eff1f5",
			foreground: "#4c4f69",
			surface: "#e6e9ef",
			border: "#ccd0da",
			gutter: "#8c8fa1",
			gutterActive: "#7287fd",
			selection: "#bcc0cc",
			lineHighlight: "#e4e6ec",
			cursor: "#dc8a78",
			accent: "#8839ef",
			diffAddBg: "#d4e6d5",
			diffAddBorder: "#40a02b",
			diffDelBg: "#eacfd8",
			diffDelBorder: "#d20f39",
			error: "#d20f39",
			warning: "#df8e1d",
			info: "#04a5e5",
			tokens: {
				keyword: "#8839ef",
				control: "#8839ef",
				type: "#df8e1d",
				function: "#1e66f5",
				property: "#7287fd",
				variable: "#4c4f69",
				string: "#40a02b",
				template: "#40a02b",
				number: "#fe640b",
				boolean: "#fe640b",
				comment: "#7c7f93",
				operator: "#04a5e5",
				punctuation: "#7c7f93",
				tag: "#1e66f5",
				attr: "#df8e1d",
				decorator: "#fe640b",
				regex: "#ea76cb",
				diffAdd: "#40a02b",
				diffDel: "#d20f39",
				diffHunk: "#04a5e5"
			},
			ansi: ansi("#5c5f77 #d20f39 #40a02b #df8e1d #1e66f5 #ea76cb #179299 #acb0be #6c6f85 #d20f39 #40a02b #df8e1d #1e66f5 #ea76cb #179299 #bcc0cc")
		}),
		"rose-pine": define({
			name: "rose-pine",
			appearance: "dark",
			background: "#191724",
			foreground: "#e0def4",
			surface: "#1f1d2e",
			border: "#26233a",
			gutter: "#524f67",
			gutterActive: "#908caa",
			selection: "#403d52",
			lineHighlight: "#21202e",
			cursor: "#e0def4",
			accent: "#c4a7e7",
			diffAddBg: "#252d38",
			diffAddBorder: "#9ccfd8",
			diffDelBg: "#37202f",
			diffDelBorder: "#eb6f92",
			error: "#eb6f92",
			warning: "#f6c177",
			info: "#9ccfd8",
			tokens: {
				keyword: "#31748f",
				control: "#31748f",
				type: "#9ccfd8",
				function: "#ebbcba",
				property: "#9ccfd8",
				variable: "#e0def4",
				string: "#f6c177",
				template: "#f6c177",
				number: "#f6c177",
				boolean: "#ebbcba",
				comment: "#6e6a86",
				operator: "#908caa",
				punctuation: "#908caa",
				tag: "#9ccfd8",
				attr: "#c4a7e7",
				decorator: "#c4a7e7",
				regex: "#ebbcba",
				diffAdd: "#9ccfd8",
				diffDel: "#eb6f92",
				diffHunk: "#c4a7e7"
			},
			ansi: ansi("#26233a #eb6f92 #31748f #f6c177 #9ccfd8 #c4a7e7 #ebbcba #e0def4 #6e6a86 #eb6f92 #31748f #f6c177 #9ccfd8 #c4a7e7 #ebbcba #e0def4")
		}),
		"gruvbox-dark": define({
			name: "gruvbox-dark",
			appearance: "dark",
			background: "#282828",
			foreground: "#ebdbb2",
			surface: "#1d2021",
			border: "#3c3836",
			gutter: "#7c6f64",
			gutterActive: "#fabd2f",
			selection: "#504945",
			lineHighlight: "#3c3836",
			cursor: "#ebdbb2",
			accent: "#fe8019",
			diffAddBg: "#32361a",
			diffAddBorder: "#98971a",
			diffDelBg: "#3c1f1e",
			diffDelBorder: "#cc241d",
			error: "#fb4934",
			warning: "#fabd2f",
			info: "#83a598",
			tokens: {
				keyword: "#fb4934",
				control: "#fb4934",
				type: "#fabd2f",
				function: "#b8bb26",
				property: "#83a598",
				variable: "#ebdbb2",
				string: "#b8bb26",
				template: "#b8bb26",
				number: "#d3869b",
				boolean: "#d3869b",
				comment: "#928374",
				operator: "#fe8019",
				punctuation: "#a89984",
				tag: "#8ec07c",
				attr: "#fabd2f",
				decorator: "#8ec07c",
				regex: "#fe8019",
				diffAdd: "#b8bb26",
				diffDel: "#fb4934",
				diffHunk: "#8ec07c"
			},
			ansi: ansi("#282828 #cc241d #98971a #d79921 #458588 #b16286 #689d6a #a89984 #928374 #fb4934 #b8bb26 #fabd2f #83a598 #d3869b #8ec07c #ebdbb2")
		}),
		"vitesse-dark": define({
			name: "vitesse-dark",
			appearance: "dark",
			background: "#121212",
			foreground: "#dbd7ca",
			surface: "#181818",
			border: "#252525",
			gutter: "#4b4b49",
			gutterActive: "#bfbaaa",
			selection: "#2c2c2a",
			lineHighlight: "#181818",
			cursor: "#dbd7ca",
			accent: "#4d9375",
			diffAddBg: "#182420",
			diffAddBorder: "#4d9375",
			diffDelBg: "#2a1a1a",
			diffDelBorder: "#cb7676",
			error: "#cb7676",
			warning: "#d4976c",
			info: "#6394bf",
			tokens: {
				keyword: "#4d9375",
				control: "#4d9375",
				type: "#5da994",
				function: "#80a665",
				property: "#b8a965",
				variable: "#bd976a",
				string: "#c98a7d",
				template: "#c98a7d",
				number: "#4c9a91",
				boolean: "#4d9375",
				comment: "#758575",
				operator: "#cb7676",
				punctuation: "#666666",
				tag: "#4d9375",
				attr: "#bd976a",
				decorator: "#d4976c",
				regex: "#c4704f",
				diffAdd: "#80a665",
				diffDel: "#cb7676",
				diffHunk: "#6394bf"
			},
			ansi: ansi("#393a34 #cb7676 #4d9375 #e6cc77 #6394bf #d9739f #5eaab5 #dbd7ca #777777 #cb7676 #4d9375 #e6cc77 #6394bf #d9739f #5eaab5 #ffffff")
		}),
		"vitesse-light": define({
			name: "vitesse-light",
			appearance: "light",
			background: "#ffffff",
			foreground: "#393a34",
			surface: "#f7f7f7",
			border: "#f0f0f0",
			gutter: "#b0b1ab",
			gutterActive: "#4e4f47",
			selection: "#e8e8e3",
			lineHighlight: "#f7f7f7",
			cursor: "#393a34",
			accent: "#1c6b48",
			diffAddBg: "#e3f1e9",
			diffAddBorder: "#1e754f",
			diffDelBg: "#f6e3e3",
			diffDelBorder: "#ab5959",
			error: "#ab5959",
			warning: "#a65e2b",
			info: "#296aa3",
			tokens: {
				keyword: "#1e754f",
				control: "#1e754f",
				type: "#2e8f82",
				function: "#59873a",
				property: "#998418",
				variable: "#b07d48",
				string: "#b56959",
				template: "#b56959",
				number: "#2f798a",
				boolean: "#1e754f",
				comment: "#a0ada0",
				operator: "#ab5959",
				punctuation: "#999999",
				tag: "#1e754f",
				attr: "#b07d48",
				decorator: "#a65e2b",
				regex: "#ab5e3f",
				diffAdd: "#59873a",
				diffDel: "#ab5959",
				diffHunk: "#296aa3"
			},
			ansi: ansi("#121212 #ab5959 #1e754f #bda437 #296aa3 #a13865 #2993a3 #dbd7ca #aaaaaa #ab5959 #1e754f #bda437 #296aa3 #a13865 #2993a3 #dddddd")
		}),
		"one-dark-pro": define({
			name: "one-dark-pro",
			appearance: "dark",
			background: "#282c34",
			foreground: "#abb2bf",
			surface: "#21252b",
			border: "#3e4452",
			gutter: "#495162",
			gutterActive: "#abb2bf",
			selection: "#3e4451",
			lineHighlight: "#2c313c",
			cursor: "#528bff",
			accent: "#61afef",
			diffAddBg: "#2f3d34",
			diffAddBorder: "#98c379",
			diffDelBg: "#42323a",
			diffDelBorder: "#e06c75",
			error: "#e06c75",
			warning: "#e5c07b",
			info: "#61afef",
			tokens: {
				keyword: "#c678dd",
				control: "#c678dd",
				type: "#e5c07b",
				function: "#61afef",
				property: "#e06c75",
				variable: "#abb2bf",
				string: "#98c379",
				template: "#98c379",
				number: "#d19a66",
				boolean: "#d19a66",
				comment: "#7f848e",
				operator: "#56b6c2",
				punctuation: "#abb2bf",
				tag: "#e06c75",
				attr: "#d19a66",
				decorator: "#61afef",
				regex: "#56b6c2",
				diffAdd: "#98c379",
				diffDel: "#e06c75",
				diffHunk: "#56b6c2"
			},
			ansi: ansi("#3f4451 #e05561 #8cc265 #d18f52 #4aa5f0 #c162de #42b3c2 #d7dae0 #4f5666 #ff616e #a5e075 #f0a45d #4dc4ff #de73ff #4cd1e0 #e6e6e6")
		}),
		"night-owl": define({
			name: "night-owl",
			appearance: "dark",
			background: "#011627",
			foreground: "#d6deeb",
			surface: "#01111d",
			border: "#122d42",
			gutter: "#4b6479",
			gutterActive: "#c5e4fd",
			selection: "#1d3b53",
			lineHighlight: "#0e293f",
			cursor: "#80a4c2",
			accent: "#82aaff",
			diffAddBg: "#0f3030",
			diffAddBorder: "#addb67",
			diffDelBg: "#2d1b2a",
			diffDelBorder: "#ef5350",
			error: "#ef5350",
			warning: "#ecc48d",
			info: "#82aaff",
			tokens: {
				keyword: "#c792ea",
				control: "#c792ea",
				type: "#ffcb8b",
				function: "#82aaff",
				property: "#80cbc4",
				variable: "#d6deeb",
				string: "#ecc48d",
				template: "#ecc48d",
				number: "#f78c6c",
				boolean: "#ff5874",
				comment: "#637777",
				operator: "#7fdbca",
				punctuation: "#d6deeb",
				tag: "#7fdbca",
				attr: "#addb67",
				decorator: "#82aaff",
				regex: "#5ca7e4",
				diffAdd: "#addb67",
				diffDel: "#ef5350",
				diffHunk: "#7fdbca"
			},
			ansi: ansi("#011627 #ef5350 #22da6e #addb67 #82aaff #c792ea #21c7a8 #ffffff #575656 #ef5350 #22da6e #ffeb95 #82aaff #c792ea #7fdbca #ffffff")
		}),
		kanagawa: define({
			name: "kanagawa",
			appearance: "dark",
			background: "#1f1f28",
			foreground: "#dcd7ba",
			surface: "#16161d",
			border: "#363646",
			gutter: "#54546d",
			gutterActive: "#ff9e3b",
			selection: "#2d4f67",
			lineHighlight: "#2a2a37",
			cursor: "#c8c093",
			accent: "#7e9cd8",
			diffAddBg: "#2b3328",
			diffAddBorder: "#76946a",
			diffDelBg: "#43242b",
			diffDelBorder: "#c34043",
			error: "#e82424",
			warning: "#ff9e3b",
			info: "#658594",
			tokens: {
				keyword: "#957fb8",
				control: "#957fb8",
				type: "#7aa89f",
				function: "#7e9cd8",
				property: "#e6c384",
				variable: "#dcd7ba",
				string: "#98bb6c",
				template: "#98bb6c",
				number: "#d27e99",
				boolean: "#ffa066",
				comment: "#727169",
				operator: "#c0a36e",
				punctuation: "#9cabca",
				tag: "#e6c384",
				attr: "#7fb4ca",
				decorator: "#ffa066",
				regex: "#c0a36e",
				diffAdd: "#98bb6c",
				diffDel: "#e46876",
				diffHunk: "#7fb4ca"
			},
			ansi: ansi("#090618 #c34043 #76946a #c0a36e #7e9cd8 #957fb8 #6a9589 #c8c093 #727169 #e82424 #98bb6c #e6c384 #7fb4ca #938aa9 #7aa89f #dcd7ba")
		}),
		"midnight": define({
			name: "midnight",
			appearance: "dark",
			background: "#0b0f19",
			foreground: "#ece6e2",
			surface: "#121826",
			border: "#222b3d",
			gutter: "#444c5e",
			gutterActive: "#9cdceb",
			selection: "#1f3a55",
			lineHighlight: "#151d2e",
			cursor: "#ffff00",
			accent: "#58c4dd",
			diffAddBg: "#16291f",
			diffAddBorder: "#83c167",
			diffDelBg: "#2e181c",
			diffDelBorder: "#fc6255",
			error: "#fc6255",
			warning: "#f7d96f",
			info: "#58c4dd",
			tokens: {
				keyword: "#58c4dd",
				control: "#9a72ac",
				type: "#5cd0b3",
				function: "#f7d96f",
				property: "#9cdceb",
				variable: "#ece6e2",
				string: "#83c167",
				template: "#a6cf8c",
				number: "#f0ac5f",
				boolean: "#d147bd",
				comment: "#6b7589",
				operator: "#ff8c82",
				punctuation: "#a3adbf",
				tag: "#58c4dd",
				attr: "#f7d96f",
				decorator: "#d147bd",
				regex: "#5cd0b3",
				diffAdd: "#83c167",
				diffDel: "#fc6255",
				diffHunk: "#9a72ac"
			},
			ansi: ansi("#222b3d #fc6255 #83c167 #f7d96f #58c4dd #9a72ac #5cd0b3 #bbbbbb #6b7589 #ff8080 #a6cf8c #ffff00 #9cdceb #b189c6 #acead7 #ffffff")
		}),
		"dark-plus": define({
			name: "dark-plus",
			appearance: "dark",
			background: "#1e1e1e",
			foreground: "#d4d4d4",
			surface: "#252526",
			border: "#3c3c3c",
			gutter: "#858585",
			gutterActive: "#c6c6c6",
			selection: "#264f78",
			lineHighlight: "#2a2d2e",
			cursor: "#aeafad",
			accent: "#007acc",
			diffAddBg: "#2a3a24",
			diffAddBorder: "#587c0c",
			diffDelBg: "#44201f",
			diffDelBorder: "#94151b",
			error: "#f14c4c",
			warning: "#cca700",
			info: "#3794ff",
			tokens: {
				keyword: "#569cd6",
				control: "#c586c0",
				type: "#4ec9b0",
				function: "#dcdcaa",
				property: "#9cdcfe",
				variable: "#9cdcfe",
				string: "#ce9178",
				template: "#ce9178",
				number: "#b5cea8",
				boolean: "#569cd6",
				comment: "#6a9955",
				operator: "#d4d4d4",
				punctuation: "#d4d4d4",
				tag: "#569cd6",
				attr: "#9cdcfe",
				decorator: "#dcdcaa",
				regex: "#d16969",
				diffAdd: "#b5cea8",
				diffDel: "#ce9178",
				diffHunk: "#569cd6"
			},
			ansi: ansi("#000000 #cd3131 #0dbc79 #e5e510 #2472c8 #bc3fbc #11a8cd #e5e5e5 #666666 #f14c4c #23d18b #f5f543 #3b8eea #d670d6 #29b8db #e5e5e5")
		}),
		"github-dark": define({
			name: "github-dark",
			appearance: "dark",
			background: "#0d1117",
			foreground: "#c9d1d9",
			surface: "#161b22",
			border: "#30363d",
			gutter: "#6e7681",
			gutterActive: "#c9d1d9",
			selection: "#1f3b5c",
			lineHighlight: "#161b22",
			cursor: "#58a6ff",
			accent: "#58a6ff",
			diffAddBg: "#12261e",
			diffAddBorder: "#3fb950",
			diffDelBg: "#2d1517",
			diffDelBorder: "#f85149",
			error: "#f85149",
			warning: "#d29922",
			info: "#58a6ff",
			tokens: {
				keyword: "#ff7b72",
				control: "#ff7b72",
				type: "#ffa657",
				function: "#d2a8ff",
				property: "#79c0ff",
				variable: "#c9d1d9",
				string: "#a5d6ff",
				template: "#a5d6ff",
				number: "#79c0ff",
				boolean: "#79c0ff",
				comment: "#8b949e",
				operator: "#ff7b72",
				punctuation: "#c9d1d9",
				tag: "#7ee787",
				attr: "#79c0ff",
				decorator: "#d2a8ff",
				regex: "#7ee787",
				diffAdd: "#aff5b4",
				diffDel: "#ffdcd7",
				diffHunk: "#d2a8ff"
			},
			ansi: ansi("#484f58 #ff7b72 #3fb950 #d29922 #58a6ff #bc8cff #39c5cf #b1bac4 #6e7681 #ffa198 #56d364 #e3b341 #79c0ff #d2a8ff #56d4dd #ffffff")
		}),
		"github-light": define({
			name: "github-light",
			appearance: "light",
			background: "#ffffff",
			foreground: "#24292f",
			surface: "#f6f8fa",
			border: "#d0d7de",
			gutter: "#8c959f",
			gutterActive: "#24292f",
			selection: "#b6d7ff",
			lineHighlight: "#f6f8fa",
			cursor: "#0969da",
			accent: "#0969da",
			diffAddBg: "#dafbe1",
			diffAddBorder: "#1a7f37",
			diffDelBg: "#ffebe9",
			diffDelBorder: "#cf222e",
			error: "#cf222e",
			warning: "#9a6700",
			info: "#0969da",
			tokens: {
				keyword: "#cf222e",
				control: "#cf222e",
				type: "#953800",
				function: "#8250df",
				property: "#0550ae",
				variable: "#24292f",
				string: "#0a3069",
				template: "#0a3069",
				number: "#0550ae",
				boolean: "#0550ae",
				comment: "#6e7781",
				operator: "#cf222e",
				punctuation: "#24292f",
				tag: "#116329",
				attr: "#0550ae",
				decorator: "#8250df",
				regex: "#116329",
				diffAdd: "#116329",
				diffDel: "#82071e",
				diffHunk: "#8250df"
			},
			ansi: ansi("#24292f #cf222e #116329 #4d2d00 #0969da #8250df #1b7c83 #6e7781 #57606a #a40e26 #1a7f37 #633c01 #218bff #a475f9 #3192aa #8c959f")
		}),
		dracula: define({
			name: "dracula",
			appearance: "dark",
			background: "#282a36",
			foreground: "#f8f8f2",
			surface: "#21222c",
			border: "#44475a",
			gutter: "#6272a4",
			gutterActive: "#f8f8f2",
			selection: "#44475a",
			lineHighlight: "#343746",
			cursor: "#f8f8f2",
			accent: "#bd93f9",
			diffAddBg: "#2a4238",
			diffAddBorder: "#50fa7b",
			diffDelBg: "#45293a",
			diffDelBorder: "#ff5555",
			error: "#ff5555",
			warning: "#ffb86c",
			info: "#8be9fd",
			tokens: {
				keyword: "#ff79c6",
				control: "#ff79c6",
				type: "#8be9fd",
				function: "#50fa7b",
				property: "#66d9ef",
				variable: "#f8f8f2",
				string: "#f1fa8c",
				template: "#f1fa8c",
				number: "#bd93f9",
				boolean: "#bd93f9",
				comment: "#6272a4",
				operator: "#ff79c6",
				punctuation: "#f8f8f2",
				tag: "#ff79c6",
				attr: "#50fa7b",
				decorator: "#50fa7b",
				regex: "#ffb86c",
				diffAdd: "#50fa7b",
				diffDel: "#ff5555",
				diffHunk: "#8be9fd"
			},
			ansi: ansi("#21222c #ff5555 #50fa7b #f1fa8c #bd93f9 #ff79c6 #8be9fd #f8f8f2 #6272a4 #ff6e6e #69ff94 #ffffa5 #d6acff #ff92df #a4ffff #ffffff")
		}),
		nord: define({
			name: "nord",
			appearance: "dark",
			background: "#2e3440",
			foreground: "#d8dee9",
			surface: "#3b4252",
			border: "#434c5e",
			gutter: "#4c566a",
			gutterActive: "#d8dee9",
			selection: "#434c5e",
			lineHighlight: "#3b4252",
			cursor: "#d8dee9",
			accent: "#88c0d0",
			diffAddBg: "#3b4a47",
			diffAddBorder: "#a3be8c",
			diffDelBg: "#47383f",
			diffDelBorder: "#bf616a",
			error: "#bf616a",
			warning: "#ebcb8b",
			info: "#81a1c1",
			tokens: {
				keyword: "#81a1c1",
				control: "#81a1c1",
				type: "#8fbcbb",
				function: "#88c0d0",
				property: "#8fbcbb",
				variable: "#d8dee9",
				string: "#a3be8c",
				template: "#a3be8c",
				number: "#b48ead",
				boolean: "#81a1c1",
				comment: "#616e88",
				operator: "#81a1c1",
				punctuation: "#eceff4",
				tag: "#81a1c1",
				attr: "#8fbcbb",
				decorator: "#d08770",
				regex: "#ebcb8b",
				diffAdd: "#a3be8c",
				diffDel: "#bf616a",
				diffHunk: "#88c0d0"
			},
			ansi: ansi("#3b4252 #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #88c0d0 #e5e9f0 #4c566a #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #8fbcbb #eceff4")
		})
	});
	function getThemes() {
		return Object.keys(THEMES);
	}
	/** Resolve a theme name or custom theme object. Omitted input selects `tokyo-night`. */
	function resolveTheme(input) {
		if (input === void 0) return THEMES[DEFAULT_THEME];
		if (typeof input !== "string") return input;
		if (!Object.hasOwn(THEMES, input)) throw new Error(`Unknown code theme "${input}". Use one of: ${getThemes().join(", ")}, or pass a CodeTheme object.`);
		return THEMES[input];
	}
	/** Color for a token kind. Optional theme slots fall back to the closest required slot. */
	function tokenColor(theme, kind) {
		const tokens = theme.tokens;
		switch (kind) {
			case "plain": return theme.foreground;
			case "control": return tokens.control ?? tokens.keyword;
			case "variable": return tokens.variable ?? theme.foreground;
			case "template": return tokens.template ?? tokens.string;
			case "boolean": return tokens.boolean ?? tokens.number;
			case "regex": return tokens.regex ?? tokens.string;
			case "diff-add": return tokens.diffAdd ?? theme.diffAddBorder;
			case "diff-del": return tokens.diffDel ?? theme.diffDelBorder;
			case "diff-hunk": return tokens.diffHunk ?? theme.info;
			default: return tokens[kind] ?? theme.foreground;
		}
	}
	//! Synchronous, dependency-free, language-aware lexers.
	//!
	//! Each lexer is a small state machine that walks the whole source, so block
	//! comments, multi-line strings, and nested interpolation keep their state
	//! across lines. Output is split into lines only after lexing. For every
	//! language the token texts of a line concatenate back to that source line.
	//! These lexers color code for display; they do not validate it, and they stay
	//! usable on partial input (typing animations).
	const LANGS = [
		"typescript",
		"ts",
		"tsx",
		"javascript",
		"js",
		"jsx",
		"python",
		"py",
		"rust",
		"rs",
		"go",
		"swift",
		"json",
		"html",
		"css",
		"bash",
		"sh",
		"shell",
		"zsh",
		"sql",
		"diff",
		"markdown",
		"md",
		"yaml",
		"yml",
		"text",
		"plain"
	];
	const LANG_ALIASES = {
		typescript: "typescript",
		ts: "typescript",
		mts: "typescript",
		cts: "typescript",
		tsx: "tsx",
		javascript: "javascript",
		js: "javascript",
		mjs: "javascript",
		cjs: "javascript",
		jsx: "jsx",
		python: "python",
		py: "python",
		python3: "python",
		rust: "rust",
		rs: "rust",
		go: "go",
		golang: "go",
		swift: "swift",
		json: "json",
		jsonc: "json",
		json5: "json",
		html: "html",
		htm: "html",
		xml: "html",
		css: "css",
		bash: "bash",
		sh: "bash",
		shell: "bash",
		zsh: "bash",
		shellscript: "bash",
		sql: "sql",
		diff: "diff",
		patch: "diff",
		markdown: "markdown",
		md: "markdown",
		yaml: "yaml",
		yml: "yaml",
		text: "text",
		plain: "text",
		plaintext: "text",
		txt: "text"
	};
	function getLangs() {
		return [...LANGS];
	}
	/** Canonical language for a name or alias (case-insensitive). Unknown or omitted names are `"text"`. */
	function normalizeLang(lang) {
		const key = lang?.trim().toLowerCase() ?? "";
		return Object.hasOwn(LANG_ALIASES, key) ? LANG_ALIASES[key] : "text";
	}
	var Scanner = class {
		src;
		out;
		pos = 0;
		constructor(src, out = []) {
			this.src = src;
			this.out = out;
		}
		get done() {
			return this.pos >= this.src.length;
		}
		peek(offset = 0) {
			return this.src.charAt(this.pos + offset);
		}
		at(text) {
			return this.src.startsWith(text, this.pos);
		}
		/** Match a sticky regex at `index` without consuming. */
		match(pattern, index = this.pos) {
			pattern.lastIndex = index;
			return pattern.exec(this.src)?.[0];
		}
		emit(text, kind, style) {
			if (text === "") return;
			const last = this.out[this.out.length - 1];
			if (kind === "plain" && !style && last && last.kind === "plain" && !last.style) last.text += text;
			else this.out.push({
				text,
				kind,
				style
			});
		}
		/** Consume `length` characters as one token. */
		take(length, kind, style) {
			const text = this.src.slice(this.pos, this.pos + length);
			this.pos += text.length;
			this.emit(text, kind, style);
			return text;
		}
		/** Consume through `end` (exclusive source index). */
		takeTo(end, kind, style) {
			return this.take(end - this.pos, kind, style);
		}
		eat(pattern, kind, style) {
			const found = this.match(pattern);
			if (!found) return void 0;
			return this.take(found.length, kind, style);
		}
		/** Consume one code point. */
		one(kind = "plain") {
			return this.take(this.src.codePointAt(this.pos) > 65535 ? 2 : 1, kind);
		}
		/** Index of the first non-whitespace character at or after `index`. */
		skipSpace(index) {
			SPACE.lastIndex = index;
			SPACE.exec(this.src);
			return SPACE.lastIndex || index;
		}
	};
	const SPACE = /\s*/y;
	const WHITESPACE = /\s+/y;
	const LINE_REST = /[^\n]*/y;
	const IDENT = /[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*/uy;
	const PLAIN_IDENT = /[\p{ID_Start}_][\p{ID_Continue}]*/uy;
	const DOUBLE_QUOTED = /"(?:\\[\s\S]|[^"\\\n])*"?/y;
	const SINGLE_QUOTED = /'(?:\\[\s\S]|[^'\\\n])*'?/y;
	const NUMBER$1 = /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.(?![.\p{ID_Start}_])[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?)n?/uy;
	function words(list) {
		return new Set(list.split(" "));
	}
	/** Consume a block comment, optionally nested (Rust, Swift). Unterminated comments run to the end. */
	function blockComment(s, nested = false) {
		let index = s.pos + 2;
		let depth = 1;
		while (index < s.src.length && depth > 0) if (s.src.startsWith("*/", index)) {
			depth--;
			index += 2;
		} else if (nested && s.src.startsWith("/*", index)) {
			depth++;
			index += 2;
		} else index++;
		s.takeTo(index, "comment");
	}
	function cStyleComment(s, nested = false) {
		if (s.at("//")) {
			s.eat(LINE_REST, "comment");
			return true;
		}
		if (s.at("/*")) {
			blockComment(s, nested);
			return true;
		}
		return false;
	}
	function delimited(s, open, close, kind) {
		const found = s.src.indexOf(close, s.pos + open.length);
		s.takeTo(found === -1 ? s.src.length : found + close.length, kind);
	}
	const JS_CONTROL = words("if else for while do switch case default break continue return throw try catch finally yield await");
	const JS_KEYWORDS = words("const let var function class extends implements interface enum export import new delete typeof instanceof in this super with debugger void static public private protected");
	/** Words that are keywords only in certain positions and ordinary names elsewhere. */
	const JS_CONTEXTUAL = words("abstract accessor as asserts async declare from get infer is keyof module namespace of out override readonly satisfies set type unique using");
	const JS_BINARY_CONTEXTUAL = words("as satisfies is keyof");
	const JS_PRIMITIVES = words("string number boolean any unknown never object symbol bigint void");
	const JS_TYPE_LEADERS = words(": | & < as extends => is keyof = , satisfies readonly ?");
	/** Leaders that also precede ordinary values, where a following "=" means assignment. */
	const JS_AMBIGUOUS_LEADERS = words(", = ? => <");
	const JS_DECLARATORS = words("const let var function");
	const JS_TYPE_DECLARATORS = words("class interface type enum extends implements new");
	const JS_CONSTANTS = words("true false null undefined");
	const JS_PRIVATE = /#[\p{ID_Start}$_][\p{ID_Continue}$]*/uy;
	const JS_DECORATOR = /@[\p{ID_Start}$_][\p{ID_Continue}$.]*/uy;
	const JS_REGEX = /\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y;
	const JS_OPERATOR = />>>=|===|!==|>>>|<<=|>>=|\*\*=|&&=|\|\|=|\?\?=|=>|==|!=|<=|>=|&&|\|\||\?\?|\+\+|--|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|<<|>>|\*\*|[+\-*/%=<>!&|^~?]/y;
	const JS_PUNCTUATION = /\?\.(?!\d)|[{}()[\];,.:]/y;
	const JS_CONTEXTUAL_NEXT = /[\p{ID_Start}$_"'{*[#]/uy;
	const JS_GENERIC_CALL = /<(?:(?!&&|\|\|)(?:[^<>()\n;]|<[^<>()\n;]*>))*>\s*\(/y;
	const JS_ARROW_ASSIGNMENT = /=(?![=>])\s*(?:async\s+)?(?:function\b|(?:<[^<>\n]*>\s*)?\([^()\n]*\)\s*(?::[^=\n;]+)?=>|[A-Za-z_$][\w$]*\s*=>)/y;
	const JSX_OPEN = /<(?:>|[A-Za-z_$][\w$.:-]*(?=[\s/>{]|$))/y;
	const JSX_LOOKS_GENERIC = /<(?:[A-Z]\d?\s*(?:,|>\s*\()|[A-Za-z_$][\w$]*\s*(?:,|\sextends\s|=\s*[A-Za-z{[]))/y;
	const JSX_NAME = /[A-Za-z_$][\w$.:-]*/y;
	const JSX_TEXT = /[^<{&]+/y;
	const ENTITY = /&(?:#\d+|#[xX][\da-fA-F]+|[A-Za-z]\w*);/y;
	function lexJs(s, jsx, stopAtBrace = false) {
		let previous;
		let newline = false;
		const brackets = [];
		const significant = (text, value) => {
			previous = {
				text,
				value
			};
			newline = false;
		};
		while (!s.done) {
			const space = s.eat(WHITESPACE, "plain");
			if (space !== void 0) {
				if (space.includes("\n")) newline = true;
				continue;
			}
			if (s.pos === 0 && s.at("#!")) {
				s.eat(LINE_REST, "comment");
				continue;
			}
			if (cStyleComment(s)) continue;
			const ch = s.peek();
			if (ch === "\"" || ch === "'") {
				s.eat(ch === "\"" ? DOUBLE_QUOTED : SINGLE_QUOTED, "string");
				significant(ch, true);
				continue;
			}
			if (ch === "`") {
				jsTemplate(s, jsx);
				significant(ch, true);
				continue;
			}
			if (jsx && ch === "<" && !previous?.value && s.match(JSX_OPEN) && !s.match(JSX_LOOKS_GENERIC)) {
				jsxElement(s);
				significant(">", true);
				continue;
			}
			if (ch === "/" && !previous?.value && !(previous?.text === "}" && !newline) && s.eat(JS_REGEX, "regex")) {
				significant("/", true);
				continue;
			}
			if (s.eat(NUMBER$1, "number")) {
				significant("0", true);
				continue;
			}
			if (ch === "@" && s.eat(JS_DECORATOR, "decorator")) {
				significant("@", false);
				continue;
			}
			if (ch === "#") {
				const name = s.match(JS_PRIVATE);
				if (name) {
					const calls = s.src.charAt(s.skipSpace(s.pos + name.length)) === "(";
					s.take(name.length, calls ? "function" : "property");
					significant(name, true);
					continue;
				}
			}
			const word = s.match(IDENT);
			if (word) {
				const [kind, value] = classifyJsWord(s, word, previous, newline, brackets);
				s.take(word.length, kind);
				significant(word, value);
				continue;
			}
			if (s.at("...")) {
				s.take(3, "operator");
				significant("...", false);
				continue;
			}
			const punctuation = s.match(JS_PUNCTUATION);
			if (punctuation) {
				if (punctuation === "}" && stopAtBrace && brackets.length === 0) return;
				if (punctuation === "{" || punctuation === "(" || punctuation === "[") brackets.push(punctuation);
				else if (punctuation === "}" || punctuation === ")" || punctuation === "]") brackets.pop();
				s.take(punctuation.length, "punctuation");
				significant(punctuation, punctuation === ")" || punctuation === "]");
				continue;
			}
			const operator = s.eat(JS_OPERATOR, "operator");
			if (operator) {
				significant(operator, (operator === "!" || operator === "++" || operator === "--") && previous?.value === true);
				continue;
			}
			s.one();
		}
	}
	function classifyJsWord(s, word, previous, newline, brackets) {
		const end = s.pos + word.length;
		const nextIndex = s.skipSpace(end);
		const next = s.src.charAt(nextIndex);
		const before = previous?.text ?? "";
		const calls = next === "(" || s.src.startsWith("?.(", nextIndex) || s.src.charAt(end) === "<" && s.match(JS_GENERIC_CALL, end) !== void 0;
		if (before === "." || before === "?.") return [calls ? "function" : "property", true];
		const isKey = next === ":" || next === "?" && s.src.charAt(nextIndex + 1) === ":";
		if (isKey && brackets[brackets.length - 1] === "{") {
			if ((before === "{" || before === "," || before === ";" || before === "}" || before === "readonly" || newline && previous?.value === true) && (word !== "default" || before === ",")) return ["property", true];
		}
		if (JS_CONSTANTS.has(word)) return ["boolean", true];
		if (word === "NaN" || word === "Infinity") return ["number", true];
		if (JS_PRIMITIVES.has(word)) {
			const assigned = JS_AMBIGUOUS_LEADERS.has(before) && next === "=" && s.src.charAt(nextIndex + 1) !== ">";
			if (JS_TYPE_LEADERS.has(before) && !assigned && next !== "(" && next !== "." && !isKey) return ["type", true];
			if (word !== "void") return [calls ? "function" : "variable", true];
		}
		if (JS_CONTROL.has(word)) return ["control", false];
		if (JS_KEYWORDS.has(word)) return ["keyword", word === "this" || word === "super"];
		if (JS_CONTEXTUAL.has(word) && !JS_DECLARATORS.has(before)) {
			const followedByWord = s.match(JS_CONTEXTUAL_NEXT, nextIndex) !== void 0;
			const infix = followedByWord && /^(?:in|of|instanceof)\b/.test(s.src.slice(nextIndex, nextIndex + 11));
			const parenthesized = next === "(" && (word === "async" || JS_BINARY_CONTEXTUAL.has(word) && previous?.value === true);
			if (followedByWord && !infix || parenthesized) return ["keyword", false];
		}
		const pascal = /^_*\p{Lu}/u.test(word) && !/^[\p{Lu}\d]*_[\p{Lu}\d_]*$/u.test(word);
		if (JS_TYPE_DECLARATORS.has(before) && !(before === "type" && !pascal)) return ["type", true];
		if (before === "function" || calls) return ["function", true];
		if (next === "=" && s.match(JS_ARROW_ASSIGNMENT, nextIndex)) return ["function", true];
		return [pascal ? "type" : "variable", true];
	}
	/** Consume `{ ... }` as embedded JavaScript. */
	function jsBlock(s, jsx, open = "{") {
		s.take(open.length, "punctuation");
		lexJs(s, jsx, true);
		if (s.peek() === "}") s.take(1, "punctuation");
	}
	function jsTemplate(s, jsx) {
		let index = s.pos + 1;
		while (index < s.src.length) {
			const ch = s.src.charAt(index);
			if (ch === "\\") index += 2;
			else if (ch === "`") {
				s.takeTo(index + 1, "template");
				return;
			} else if (ch === "$" && s.src.charAt(index + 1) === "{") {
				s.takeTo(index, "template");
				jsBlock(s, jsx, "${");
				index = s.pos;
			} else index++;
		}
		s.takeTo(s.src.length, "template");
	}
	function jsxElement(s) {
		s.take(1, "punctuation");
		s.eat(JSX_NAME, "tag");
		for (;;) {
			if (s.done) return;
			if (s.eat(WHITESPACE, "plain") !== void 0 || cStyleComment(s)) continue;
			if (s.at("/>")) {
				s.take(2, "punctuation");
				return;
			}
			if (s.peek() === ">") {
				s.take(1, "punctuation");
				break;
			}
			if (s.peek() === "{") jsBlock(s, true);
			else if (s.peek() === "=") s.take(1, "operator");
			else if (s.peek() === "\"" || s.peek() === "'") delimited(s, s.peek(), s.peek(), "string");
			else if (!s.eat(JSX_NAME, "attr")) return;
		}
		while (!s.done) {
			if (s.at("</")) {
				s.take(2, "punctuation");
				s.eat(WHITESPACE, "plain");
				s.eat(JSX_NAME, "tag");
				s.eat(WHITESPACE, "plain");
				if (s.peek() === ">") s.take(1, "punctuation");
				return;
			}
			if (s.peek() === "{") jsBlock(s, true);
			else if (s.peek() === "<" && s.match(/<[A-Za-z>]/y)) jsxElement(s);
			else if (!s.eat(JSX_TEXT, "plain") && !s.eat(ENTITY, "number")) s.one();
		}
	}
	const RUST_CONTROL = words("if else match loop while for break continue return await yield");
	const RUST_KEYWORDS = words("as async const crate dyn enum extern fn impl in let mod move mut pub ref self Self static struct super trait type unsafe use where");
	const RUST_PRIMITIVES = words("i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str");
	const RUST_RAW_STRING = /[bc]?r(#*)"/y;
	const RUST_STRING = /[bc]?"(?:\\[\s\S]|[^"\\])*"?/y;
	const RUST_CHAR = /b?'(?:\\(?:u\{[\da-fA-F_]+\}|x[\da-fA-F]{2}|.)|[^'\\\n])'/uy;
	const RUST_LIFETIME = /'[\p{ID_Start}_][\p{ID_Continue}]*/uy;
	const RUST_NUMBER = /(?:0x[\da-fA-F_]+|0b[01_]+|0o[0-7_]+|\d[\d_]*(?:\.(?![.\p{ID_Start}_])[\d_]*)?(?:[eE][+-]?\d+)?)(?:[iuf](?:8|16|32|64|128|size))?/uy;
	const RUST_MACRO = /[\p{ID_Start}_][\p{ID_Continue}]*!(?!=)/uy;
	const RUST_OPERATOR = /::|->|=>|\.\.=|\.\.\.|\.\.|==|!=|<=|>=|&&|\|\||<<=|>>=|\+=|-=|\*=|\/=|%=|\^=|&=|\|=|[+\-*/%=<>!&|^~?@$]/y;
	const RUST_PUNCTUATION = /[{}()[\];,.:#]/y;
	function pascalOrVariable(word) {
		if (/^[\p{Lu}\d]*_[\p{Lu}\d_]*$/u.test(word)) return "variable";
		return /^_*\p{Lu}/u.test(word) ? "type" : "variable";
	}
	function lexRust(s) {
		let previous = "";
		/** Bracket depth of each open `#[...]` attribute, so its closing "]" matches. */
		const attributes = [];
		let depth = 0;
		while (!s.done) {
			if (s.eat(WHITESPACE, "plain") !== void 0 || cStyleComment(s, true)) continue;
			if (s.at("#[") || s.at("#![")) {
				s.take(s.at("#![") ? 3 : 2, "decorator");
				s.eat(/\s*/y, "plain");
				s.eat(/[\p{ID_Start}_][\p{ID_Continue}]*(?:::[\p{ID_Start}_][\p{ID_Continue}]*)*/uy, "decorator");
				attributes.push(++depth);
				previous = "[";
				continue;
			}
			const raw = s.match(RUST_RAW_STRING);
			if (raw) {
				delimited(s, raw, "\"" + raw.slice(raw.indexOf("r") + 1, -1), "string");
				previous = "\"";
				continue;
			}
			if (s.eat(RUST_STRING, "string") || s.eat(RUST_CHAR, "string")) {
				previous = "\"";
				continue;
			}
			if (s.eat(RUST_LIFETIME, "type")) {
				previous = "'";
				continue;
			}
			if (s.eat(RUST_NUMBER, "number")) {
				previous = "0";
				continue;
			}
			if (s.eat(/r#[\p{ID_Start}_][\p{ID_Continue}]*/uy, "variable")) {
				previous = "r#";
				continue;
			}
			const macro = s.eat(RUST_MACRO, "function");
			if (macro) {
				previous = macro;
				continue;
			}
			const word = s.match(PLAIN_IDENT);
			if (word) {
				const nextIndex = s.skipSpace(s.pos + word.length);
				const calls = s.src.charAt(nextIndex) === "(" || s.src.startsWith("::<", s.pos + word.length);
				let kind;
				if (word === "true" || word === "false") kind = "boolean";
				else if (RUST_CONTROL.has(word)) kind = "control";
				else if (RUST_KEYWORDS.has(word) || word === "union" && s.match(/union\s+[A-Za-z_]/y)) kind = "keyword";
				else if (RUST_PRIMITIVES.has(word)) kind = "type";
				else if (previous === "fn") kind = "function";
				else if (previous === ".") kind = calls ? "function" : "property";
				else if (previous === "struct" || previous === "enum" || previous === "trait" || previous === "type") kind = "type";
				else if (/^\p{Lu}/u.test(word)) kind = pascalOrVariable(word);
				else if (calls) kind = "function";
				else if (s.src.charAt(nextIndex) === ":" && s.src.charAt(nextIndex + 1) !== ":" && (previous === "{" || previous === "," || previous === "pub")) kind = "property";
				else kind = "variable";
				s.take(word.length, kind);
				previous = word;
				continue;
			}
			const operator = s.eat(RUST_OPERATOR, "operator");
			if (operator) {
				previous = operator;
				continue;
			}
			const punctuation = s.match(RUST_PUNCTUATION);
			if (punctuation) {
				let kind = "punctuation";
				if (punctuation === "[") depth++;
				else if (punctuation === "]") {
					if (attributes[attributes.length - 1] === depth) {
						attributes.pop();
						kind = "decorator";
					}
					depth--;
				}
				s.take(1, kind);
				previous = punctuation;
				continue;
			}
			s.one();
		}
	}
	const PY_CONTROL = words("if elif else for while break continue return try except finally raise yield await pass with");
	const PY_KEYWORDS = words("and as assert async class def del from global import in is lambda nonlocal not or");
	const PY_BUILTIN_TYPES = words("int str float bool bytes bytearray list dict set frozenset tuple object complex");
	const PY_STRING_START = /(?:[rR][bBfF]?|[bB][rR]?|[fF][rR]?|[uU])?(?:"""|'''|"|')/y;
	const PY_NUMBER = /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?)[jJ]?/y;
	const PY_DECORATOR = /@[\p{ID_Start}_][\p{ID_Continue}.]*/uy;
	const PY_SOFT_KEYWORD = /(?:match|case)[ \t]+(?![=.,)\]:])[^\n]*:[ \t]*(?:#[^\n]*)?(?=\n|$)/y;
	const PY_OPERATOR = /\*\*=|\/\/=|>>=|<<=|->|:=|\*\*|\/\/|==|!=|<=|>=|<<|>>|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|@=|[+\-*/%=<>&|^~@!]/y;
	const PY_PUNCTUATION = /[{}()[\];,.:]/y;
	function atLineStart(src, index) {
		let cursor = index - 1;
		while (cursor >= 0 && (src[cursor] === " " || src[cursor] === "	")) cursor--;
		return cursor < 0 || src[cursor] === "\n";
	}
	/** `interpolation` is set inside an f-string `{...}`; lexing stops before its closing "}", ":" or "!". */
	function lexPython(s, interpolation) {
		let previous = "";
		let depth = 0;
		while (!s.done) {
			if (interpolation) {
				const ch = s.peek();
				if (depth === 0 && (ch === "}" || ch === ":" || ch === "!" && s.peek(1) !== "=")) return;
				if (ch === "\n" && !interpolation.multiline) return;
			}
			if (s.eat(interpolation && !interpolation.multiline ? /[^\S\n]+/y : WHITESPACE, "plain") !== void 0) continue;
			if (s.peek() === "#") {
				s.eat(LINE_REST, "comment");
				continue;
			}
			const start = s.match(PY_STRING_START);
			if (start) {
				pythonString(s, start);
				previous = "\"";
				continue;
			}
			if (s.eat(PY_NUMBER, "number")) {
				previous = "0";
				continue;
			}
			if (s.peek() === "@" && atLineStart(s.src, s.pos) && s.eat(PY_DECORATOR, "decorator")) {
				previous = "@";
				continue;
			}
			const word = s.match(PLAIN_IDENT);
			if (word) {
				const calls = s.src.charAt(s.skipSpace(s.pos + word.length)) === "(";
				let kind;
				if (previous === ".") kind = calls ? "function" : "property";
				else if (word === "True" || word === "False" || word === "None") kind = "boolean";
				else if (PY_CONTROL.has(word)) kind = "control";
				else if ((word === "match" || word === "case") && atLineStart(s.src, s.pos) && s.match(PY_SOFT_KEYWORD)) kind = "control";
				else if (PY_KEYWORDS.has(word)) kind = "keyword";
				else if (previous === "def") kind = "function";
				else if (previous === "class") kind = "type";
				else if (PY_BUILTIN_TYPES.has(word)) kind = calls ? "function" : "type";
				else if (/^\p{Lu}/u.test(word)) kind = pascalOrVariable(word);
				else kind = calls ? "function" : "variable";
				s.take(word.length, kind);
				previous = word;
				continue;
			}
			const punctuation = s.peek() === ":" && s.peek(1) === "=" ? void 0 : s.match(PY_PUNCTUATION);
			if (punctuation) {
				if ("([{".includes(punctuation)) depth++;
				else if (")]}".includes(punctuation)) depth--;
				s.take(1, "punctuation");
				previous = punctuation;
				continue;
			}
			const operator = s.eat(PY_OPERATOR, "operator");
			if (operator) {
				previous = operator;
				continue;
			}
			s.one();
		}
	}
	function pythonString(s, start) {
		const quote = start.endsWith("\"\"\"") ? "\"\"\"" : start.endsWith("'''") ? "'''" : start.slice(-1);
		const multiline = quote.length === 3;
		const formatted = /f/i.test(start);
		const kind = formatted ? "template" : "string";
		let index = s.pos + start.length;
		while (index < s.src.length) {
			const ch = s.src.charAt(index);
			if (ch === "\\") index += 2;
			else if (s.src.startsWith(quote, index)) {
				s.takeTo(index + quote.length, kind);
				return;
			} else if (ch === "\n" && !multiline) break;
			else if (formatted && (s.src.startsWith("{{", index) || s.src.startsWith("}}", index))) index += 2;
			else if (formatted && ch === "{") {
				s.takeTo(index, kind);
				pythonInterpolation(s, multiline);
				index = s.pos;
			} else index++;
		}
		s.takeTo(Math.min(index, s.src.length), kind);
	}
	function pythonInterpolation(s, multiline) {
		s.take(1, "punctuation");
		lexPython(s, { multiline });
		s.eat(/![rsa]/y, "operator");
		if (s.peek() === ":") {
			s.take(1, "punctuation");
			while (!s.done && s.peek() !== "}") if (s.peek() === "{") pythonInterpolation(s, multiline);
			else if (!s.eat(/[^{}\n"']+/y, "template")) break;
		}
		if (s.peek() === "}") s.take(1, "punctuation");
	}
	const GO_CONTROL = words("if else for switch case default break continue return goto fallthrough select defer go");
	const GO_KEYWORDS = words("chan const func import interface map package range struct type var");
	const GO_TYPES = words("any bool byte comparable complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr");
	const GO_OPERATOR = /<<=|>>=|&\^=|:=|\.\.\.|<-|&\^|==|!=|<=|>=|&&|\|\||\+\+|--|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|<<|>>|[+\-*/%=<>!&|^~]/y;
	const GO_PUNCTUATION = /[{}()[\];,.:]/y;
	function lexGo(s) {
		let previous = "";
		let newline = false;
		const braces = [];
		while (!s.done) {
			const space = s.eat(WHITESPACE, "plain");
			if (space !== void 0) {
				if (space.includes("\n")) newline = true;
				continue;
			}
			if (cStyleComment(s)) continue;
			let consumed;
			if (s.peek() === "`") {
				delimited(s, "`", "`", "string");
				consumed = "`";
			} else consumed = s.eat(DOUBLE_QUOTED, "string") ?? s.eat(SINGLE_QUOTED, "string") ?? s.eat(NUMBER$1, "number");
			if (consumed === void 0) {
				const word = s.match(PLAIN_IDENT);
				if (word) {
					const end = s.pos + word.length;
					const nextIndex = s.skipSpace(end);
					const next = s.src.charAt(nextIndex);
					const inStruct = braces[braces.length - 1] === true;
					const startsLine = newline || previous === "{" || previous === ";";
					let kind;
					if (word === "true" || word === "false" || word === "nil") kind = "boolean";
					else if (GO_CONTROL.has(word)) kind = "control";
					else if (GO_KEYWORDS.has(word)) kind = "keyword";
					else if (previous === "func") kind = "function";
					else if (previous === "type") kind = "type";
					else if (previous === ".") kind = next === "(" ? "function" : "property";
					else if (previous === "package") kind = "variable";
					else if (inStruct && startsLine && s.match(/(?:[ \t]+[\p{L}_*[]|,)/uy, end)) kind = "property";
					else if (next === ":" && s.src.charAt(nextIndex + 1) !== "=" && braces.length > 0 && (startsLine || previous === ",")) kind = "property";
					else if (GO_TYPES.has(word)) kind = next === "(" ? "function" : "type";
					else if (next === "(") kind = "function";
					else kind = pascalOrVariable(word);
					s.take(word.length, kind);
					consumed = word;
				} else {
					consumed = s.eat(GO_OPERATOR, "operator");
					if (consumed === void 0) {
						consumed = s.eat(GO_PUNCTUATION, "punctuation");
						if (consumed === "{") braces.push(previous === "struct");
						else if (consumed === "}") braces.pop();
					}
				}
			}
			if (consumed === void 0) {
				s.one();
				continue;
			}
			previous = consumed;
			newline = false;
		}
	}
	const SWIFT_CONTROL = words("if else guard switch case default for while repeat break continue return throw try catch do defer fallthrough await");
	const SWIFT_KEYWORDS = words("actor as associatedtype async class convenience deinit enum extension fileprivate final func import in indirect init inout internal is let macro mutating nonmutating operator override precedencegroup private protocol public required rethrows self Self static struct subscript super throws typealias var where");
	const SWIFT_CONTEXTUAL = words("any borrowing consuming didSet get isolated lazy nonisolated open set some unowned weak willSet");
	const SWIFT_STRING_START = /(#*)("""|")/y;
	const SWIFT_DIRECTIVE = /#(?:available|unavailable|if|elseif|else|endif|selector|keyPath|colorLiteral|imageLiteral|fileLiteral|sourceLocation|warning|error|file|fileID|filePath|line|column|function)\b/y;
	const SWIFT_OPERATOR = /===|!==|\.\.\.|\.\.<|->|==|!=|<=|>=|&&|\|\||\?\?|\+=|-=|\*=|\/=|%=|<<|>>|[+\-*/%=<>!&|^~?]/y;
	const SWIFT_PUNCTUATION = /[{}()[\];,.:\\]/y;
	/** `interpolation` is set inside `\(...)`; lexing stops before its closing ")". */
	function lexSwift(s, interpolation = false) {
		let previous = "";
		let depth = 0;
		while (!s.done) {
			if (interpolation && depth === 0 && s.peek() === ")") return;
			if (s.eat(WHITESPACE, "plain") !== void 0 || cStyleComment(s, true)) continue;
			const start = s.match(SWIFT_STRING_START);
			if (start) {
				swiftString(s, start);
				previous = "\"";
				continue;
			}
			let consumed = s.eat(NUMBER$1, "number") ?? s.eat(/@[\p{ID_Start}_][\p{ID_Continue}]*/uy, "decorator") ?? s.eat(SWIFT_DIRECTIVE, "keyword") ?? s.eat(/#[\p{ID_Start}_][\p{ID_Continue}]*/uy, "function") ?? s.eat(/\$(?:\d+|[\p{ID_Start}_][\p{ID_Continue}]*)/uy, "variable") ?? s.eat(/`[^`\n]+`/y, "variable");
			if (consumed === void 0) {
				const word = s.match(PLAIN_IDENT);
				if (word) {
					const nextIndex = s.skipSpace(s.pos + word.length);
					const next = s.src.charAt(nextIndex);
					let kind;
					if (previous === ".") kind = next === "(" ? "function" : "property";
					else if (word === "true" || word === "false" || word === "nil") kind = "boolean";
					else if (next === ":" && (previous === "(" || previous === ",")) kind = "variable";
					else if (SWIFT_CONTROL.has(word)) kind = "control";
					else if (SWIFT_KEYWORDS.has(word)) kind = "keyword";
					else if (SWIFT_CONTEXTUAL.has(word) && /[\p{L}_{]/u.test(next)) kind = "keyword";
					else if (previous === "func") kind = "function";
					else if (/^\p{Lu}/u.test(word)) kind = pascalOrVariable(word);
					else kind = next === "(" ? "function" : "variable";
					s.take(word.length, kind);
					consumed = word;
				}
			}
			consumed ??= s.eat(SWIFT_OPERATOR, "operator");
			if (consumed === void 0) {
				consumed = s.eat(SWIFT_PUNCTUATION, "punctuation");
				if (consumed === "(") depth++;
				else if (consumed === ")") depth--;
			}
			if (consumed === void 0) s.one();
			else previous = consumed;
		}
	}
	function swiftString(s, start) {
		const hashes = start.slice(0, start.indexOf("\""));
		const quote = start.slice(hashes.length);
		const close = quote + hashes;
		const escape = "\\" + hashes;
		let index = s.pos + start.length;
		while (index < s.src.length) {
			if (s.src.startsWith(close, index)) {
				s.takeTo(index + close.length, "string");
				return;
			}
			if (s.src.startsWith(escape + "(", index)) {
				s.takeTo(index, "string");
				s.take(escape.length + 1, "punctuation");
				lexSwift(s, true);
				if (s.peek() === ")") s.take(1, "punctuation");
				index = s.pos;
			} else if (s.src.startsWith(escape, index)) index += escape.length + 1;
			else if (s.src.charAt(index) === "\n" && quote.length === 1) break;
			else index++;
		}
		s.takeTo(Math.min(index, s.src.length), "string");
	}
	const CSS_IDENT = /-{0,2}(?:[A-Za-z_\u0080-\uffff]|\\.)(?:[\w\u0080-\uffff-]|\\.)*|--[\w-]+/y;
	const CSS_HEX = /#[\da-fA-F]{3,8}(?![\w-])/y;
	const CSS_NUMBER = /[+-]?(?:\d*\.)?\d+(?:[eE][+-]?\d+)?(?:%|[A-Za-z]+)?/y;
	/** A statement is a selector when "{" arrives before ";" or "}". */
	function cssStartsRule(src, from, depth) {
		let parens = 0;
		for (let index = from; index < src.length; index++) {
			const ch = src[index];
			if (ch === "\"" || ch === "'") {
				for (index++; index < src.length && src[index] !== ch && src[index] !== "\n"; index++) if (src[index] === "\\") index++;
			} else if (ch === "/" && src[index + 1] === "*") {
				const end = src.indexOf("*/", index + 2);
				index = end === -1 ? src.length : end + 1;
			} else if (ch === "(") parens++;
			else if (ch === ")") parens--;
			else if (parens <= 0) {
				if (ch === "{") return true;
				if (ch === ";" || ch === "}") return false;
			}
		}
		return depth === 0;
	}
	function lexCss(s) {
		let mode;
		let depth = 0;
		let attributeSelector = false;
		while (!s.done) {
			if (s.eat(WHITESPACE, "plain") !== void 0) continue;
			if (s.at("/*")) {
				blockComment(s);
				continue;
			}
			const ch = s.peek();
			if (ch === "{" || ch === "}" || ch === ";") {
				if (ch === "{") depth++;
				else if (ch === "}") depth = Math.max(0, depth - 1);
				s.take(1, "punctuation");
				mode = void 0;
				attributeSelector = false;
				continue;
			}
			if (mode === void 0) {
				if (ch === "@" && s.eat(/@-?[A-Za-z][\w-]*/y, "keyword")) {
					mode = "prelude";
					continue;
				}
				mode = cssStartsRule(s.src, s.pos, depth) ? "selector" : "property";
			}
			if (s.eat(DOUBLE_QUOTED, "string") || s.eat(SINGLE_QUOTED, "string")) continue;
			if (mode === "selector") {
				if (attributeSelector) {
					if (ch === "]") {
						attributeSelector = false;
						s.take(1, "punctuation");
					} else if (!s.eat(/[~|^$*]?=/y, "operator")) {
						const afterOperator = s.out[s.out.length - 1]?.kind === "operator";
						if (!s.eat(CSS_IDENT, afterOperator ? "string" : "attr")) s.one();
					}
					continue;
				}
				if (ch === "[") {
					attributeSelector = true;
					s.take(1, "punctuation");
				} else if (!(s.eat(/[.#](?:[\w\u0080-\uffff-]|\\.)+/y, "attr") || s.eat(/::?-?[A-Za-z][\w-]*/y, "decorator") || s.eat(CSS_NUMBER, "number") || s.eat(CSS_IDENT, "tag") || s.eat(/[&*>+~|]/y, "operator") || s.eat(/[(),:%]/y, "punctuation"))) s.one();
				continue;
			}
			if (mode === "property") {
				const name = s.match(CSS_IDENT);
				if (name) s.take(name.length, name.startsWith("--") ? "variable" : "property");
				else if (ch === ":") {
					s.take(1, "punctuation");
					mode = "value";
				} else if (!s.eat(/[*$]/y, "operator")) s.one();
				continue;
			}
			if (s.eat(CSS_HEX, "number") || s.eat(CSS_NUMBER, "number") || s.eat(/!\s*[A-Za-z]+/y, "keyword")) continue;
			const name = s.match(CSS_IDENT);
			if (name) {
				const next = s.src.charAt(s.pos + name.length);
				if (next === "(") {
					s.take(name.length, "function");
					if (name.toLowerCase() === "url") {
						s.take(1, "punctuation");
						s.eat(/[^"')\s]+/y, "string");
					}
				} else if (name.startsWith("--")) s.take(name.length, "variable");
				else if (mode === "prelude" && /^(?:and|or|not|only)$/.test(name)) s.take(name.length, "keyword");
				else if (mode === "prelude" && next === ":") s.take(name.length, "property");
				else s.take(name.length, "variable");
				continue;
			}
			if (!(s.eat(/\$[\w-]+/y, "variable") || s.eat(/[(),:[\]]/y, "punctuation") || s.eat(/[+\-*/<>=&]/y, "operator"))) s.one();
		}
	}
	const HTML_TAG_OPEN = /<\/?[A-Za-z][\w:.-]*/y;
	/** Attributes up to and including ">". Returns true when the tag stays open (not "/>"). */
	function htmlAttributes(s) {
		let expectValue = false;
		while (!s.done) {
			if (s.eat(WHITESPACE, "plain") !== void 0) continue;
			if (s.at("/>") || s.at("?>")) {
				s.take(2, "punctuation");
				return false;
			}
			const ch = s.peek();
			if (ch === ">") {
				s.take(1, "punctuation");
				return true;
			}
			if (ch === "<") return false;
			if (ch === "=") {
				s.take(1, "operator");
				expectValue = true;
				continue;
			}
			if (ch === "\"" || ch === "'") delimited(s, ch, ch, "string");
			else if (expectValue) {
				if (!s.eat(/[^\s"'=<>`]+/y, "string")) s.one();
			} else if (!s.eat(/[^\s"'<>/=]+/y, "attr")) s.one();
			expectValue = false;
		}
		return false;
	}
	function lexHtml(s) {
		while (!s.done) {
			if (s.at("<!--")) {
				delimited(s, "<!--", "-->", "comment");
				continue;
			}
			if (s.at("<!") || s.at("<?")) {
				s.take(2, "punctuation");
				s.eat(/[A-Za-z][\w-]*/y, "keyword");
				htmlAttributes(s);
				continue;
			}
			const open = s.match(HTML_TAG_OPEN);
			if (open) {
				const closing = open.startsWith("</");
				s.take(closing ? 2 : 1, "punctuation");
				const name = s.take(open.length - (closing ? 2 : 1), "tag").toLowerCase();
				if (htmlAttributes(s) && !closing && (name === "script" || name === "style")) {
					const end = new RegExp(`</${name}`, "ig");
					end.lastIndex = s.pos;
					const stop = end.exec(s.src)?.index ?? s.src.length;
					const embedded = new Scanner(s.src.slice(s.pos, stop), s.out);
					if (name === "script") lexJs(embedded, false);
					else lexCss(embedded);
					s.pos = stop;
				}
				continue;
			}
			if (!s.eat(ENTITY, "number") && !s.eat(/[^<&]+/y, "plain")) s.one();
		}
	}
	const JSON_TRIVIA = /(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y;
	function lexJson(s) {
		const isKey = (end) => {
			const trivia = s.match(JSON_TRIVIA, end) ?? "";
			return s.src.charAt(end + trivia.length) === ":";
		};
		while (!s.done) {
			if (s.eat(WHITESPACE, "plain") !== void 0 || cStyleComment(s)) continue;
			const quoted = s.match(DOUBLE_QUOTED) ?? s.match(SINGLE_QUOTED);
			if (quoted) {
				s.take(quoted.length, isKey(s.pos + quoted.length) ? "property" : "string");
				continue;
			}
			if (s.eat(/[+-]?(?:0[xX][\da-fA-F]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/y, "number")) continue;
			const word = s.match(IDENT);
			if (word) {
				if (isKey(s.pos + word.length)) s.take(word.length, "property");
				else if (word === "true" || word === "false" || word === "null") s.take(word.length, "boolean");
				else if (word === "NaN" || word === "Infinity") s.take(word.length, "number");
				else s.take(word.length, "plain");
				continue;
			}
			if (!s.eat(/[{}[\],:]/y, "punctuation")) s.one();
		}
	}
	/** Control words, mapped to whether a command name follows. */
	const SHELL_CONTROL = /* @__PURE__ */ new Map([
		["if", true],
		["then", true],
		["else", true],
		["elif", true],
		["while", true],
		["until", true],
		["do", true],
		["fi", false],
		["done", false],
		["esac", false],
		["for", false],
		["case", false],
		["select", false],
		["return", false],
		["exit", false],
		["break", false],
		["continue", false]
	]);
	const SHELL_DECLARATIONS = words("export local readonly declare typeset unset alias");
	const SHELL_VARIABLE = /\$(?:\{[^}\n]*\}?|[A-Za-z_]\w*|[\d@#?$!*-])/y;
	const SHELL_HEREDOC = /<<(?!<)(-?)([ \t]*)(?:'([^'\n]+)'|"([^"\n]+)"|\\?([A-Za-z_]\w*))/y;
	const SHELL_REDIRECT = /\d*(?:<<<|>>|>&\d*-?|<&\d*-?|>\||<>|>|<)|&>>?/y;
	const SHELL_CONTROL_OPERATOR = /\|\||&&|;;&|;;|;&|\|&|[|&;]/y;
	const SHELL_ASSIGNMENT = /[A-Za-z_]\w*(?:\[[^\]\n]*\])?\+?=/y;
	const SHELL_FLAG = /--?[A-Za-z\d?][\w-]*|--(?=\s|$)/y;
	const SHELL_WORD = /(?:\\[^\n]|[^\s'"`$|&;<>()\\])+/y;
	function shellHeredocBody(s, heredoc) {
		while (!s.done) {
			const line = s.match(LINE_REST) ?? "";
			const candidate = heredoc.stripTabs ? line.replace(/^\t+/, "") : line;
			if (candidate === heredoc.delimiter) {
				s.take(line.length - candidate.length, "plain");
				s.take(candidate.length, "punctuation");
			} else s.take(line.length, "string");
			if (s.peek() === "\n") s.take(1, "plain");
			if (candidate === heredoc.delimiter) return;
		}
	}
	function shellDoubleQuoted(s) {
		let index = s.pos + 1;
		while (index < s.src.length) {
			const ch = s.src.charAt(index);
			if (ch === "\\") index += 2;
			else if (ch === "\"") {
				s.takeTo(index + 1, "string");
				return;
			} else if (ch === "$" && s.src.charAt(index + 1) === "(") {
				s.takeTo(index, "string");
				s.take(2, "punctuation");
				lexShell(s, ")");
				if (s.peek() === ")") s.take(1, "punctuation");
				index = s.pos;
			} else if (ch === "$" && s.match(SHELL_VARIABLE, index)) {
				s.takeTo(index, "string");
				s.eat(SHELL_VARIABLE, "variable");
				index = s.pos;
			} else index++;
		}
		s.takeTo(s.src.length, "string");
	}
	/** `closer` is set inside `$(...)` or backticks; lexing stops before it. */
	function lexShell(s, closer) {
		let command = true;
		let declaring = false;
		let assigning = false;
		let loopHeader = false;
		let parens = 0;
		const heredocs = [];
		while (!s.done) {
			if (closer !== void 0 && s.peek() === closer && parens === 0) return;
			if (s.at("\\\n")) {
				s.take(1, "punctuation");
				s.take(1, "plain");
				continue;
			}
			if (s.peek() === "\n") {
				s.take(1, "plain");
				for (const heredoc of heredocs.splice(0)) shellHeredocBody(s, heredoc);
				command = true;
				declaring = assigning = loopHeader = false;
				continue;
			}
			if (s.eat(/[^\S\n]+/y, "plain") !== void 0) {
				if (assigning && !declaring) command = true;
				assigning = false;
				continue;
			}
			const before = s.pos === 0 ? "" : s.src.charAt(s.pos - 1);
			const boundary = before === "" || /[\s;|&()`]/.test(before);
			const ch = s.peek();
			if (ch === "#" && boundary) {
				s.eat(LINE_REST, "comment");
				continue;
			}
			if (command && ch === "$" && atLineStart(s.src, s.pos) && /\s/.test(s.peek(1))) {
				s.take(1, "punctuation");
				continue;
			}
			if (ch === "'" || s.at("$'")) {
				s.eat(ch === "'" ? /'[^']*'?/y : /\$'(?:\\[\s\S]|[^'\\])*'?/y, "string");
				command = false;
				continue;
			}
			if (ch === "\"") {
				shellDoubleQuoted(s);
				command = false;
				continue;
			}
			if (ch === "`" || s.at("$(")) {
				const end = ch === "`" ? "`" : ")";
				s.take(ch === "`" ? 1 : 2, "punctuation");
				lexShell(s, end);
				if (s.peek() === end) s.take(1, "punctuation");
				command = false;
				continue;
			}
			if (s.eat(SHELL_VARIABLE, "variable")) {
				command = false;
				continue;
			}
			SHELL_HEREDOC.lastIndex = s.pos;
			const heredoc = SHELL_HEREDOC.exec(s.src);
			if (heredoc) {
				const [whole, dash = "", gap = ""] = heredoc;
				s.take(2 + dash.length, "operator");
				s.take(gap.length, "plain");
				s.take(whole.length - 2 - dash.length - gap.length, "punctuation");
				heredocs.push({
					delimiter: heredoc[3] ?? heredoc[4] ?? heredoc[5],
					stripTabs: dash === "-"
				});
				continue;
			}
			if (s.eat(SHELL_REDIRECT, "operator")) {
				s.eat(/[^\S\n]+/y, "plain");
				s.eat(SHELL_WORD, "plain");
				continue;
			}
			if (s.eat(SHELL_CONTROL_OPERATOR, "operator")) {
				command = true;
				declaring = assigning = false;
				continue;
			}
			if (ch === "(" || ch === ")") {
				parens += ch === "(" ? 1 : -1;
				s.take(1, "punctuation");
				command = true;
				continue;
			}
			if ((command || declaring) && boundary) {
				const assignment = s.match(SHELL_ASSIGNMENT);
				if (assignment) {
					const operator = assignment.endsWith("+=") ? 2 : 1;
					s.take(assignment.length - operator, "variable");
					s.take(operator, "operator");
					assigning = true;
					command = false;
					continue;
				}
			}
			if (ch === "-" && boundary && s.eat(SHELL_FLAG, "attr")) {
				if (s.peek() === "=") s.take(1, "operator");
				command = false;
				continue;
			}
			const word = s.match(SHELL_WORD);
			if (!word) {
				s.one();
				continue;
			}
			if (word === "{" || word === "}" || word === "[" || word === "]" || word === "[[" || word === "]]" || word === "!") {
				s.take(word.length, "punctuation");
				command = word === "{" || word === "}" || word === "!";
			} else if (loopHeader && word === "in") {
				s.take(word.length, "control");
				loopHeader = false;
			} else if (command && boundary && !assigning) {
				const followsCommand = SHELL_CONTROL.get(word);
				if (followsCommand !== void 0) {
					s.take(word.length, "control");
					command = followsCommand;
					if (word === "for" || word === "case" || word === "select") loopHeader = true;
				} else if (word === "function") {
					s.take(word.length, "keyword");
					command = true;
				} else if (SHELL_DECLARATIONS.has(word)) {
					s.take(word.length, "keyword");
					declaring = true;
					command = false;
				} else {
					s.take(word.length, "function");
					command = false;
				}
			} else s.take(word.length, /^\d+(?:\.\d+)?$/.test(word) ? "number" : "plain");
		}
	}
	const SQL_CONTROL = words("case when then else end if elsif loop while return begin");
	const SQL_KEYWORDS = words("add all alter analyze and any as asc auto_increment between by cascade check column commit conflict constraint create cross current_date current_time current_timestamp database declare default delete desc distinct do drop except exists explain filter following foreign from full function grant group having ilike in index inner insert intersect into is join key language lateral left like limit materialized natural not nothing offset on or order outer over partition preceding primary procedure recursive references replace restrict returning returns revoke right rollback row rows schema select set table temp temporary to transaction trigger truncate union unique update using values view where window with");
	const SQL_TYPES = words("bigint bigserial binary bit blob bool boolean bytea char character clob date datetime decimal double enum float int integer interval json jsonb money numeric nvarchar precision real serial smallint text time timestamp timestamptz tinyint uuid varbinary varchar");
	const SQL_OPERATOR = /::|<>|!=|<=|>=|\|\||->>|->|:=|[+\-*/%=<>!&|^~]/y;
	function lexSql(s) {
		let previous = "";
		while (!s.done) {
			if (s.eat(WHITESPACE, "plain") !== void 0) continue;
			if (s.at("--")) {
				s.eat(LINE_REST, "comment");
				continue;
			}
			if (s.at("/*")) {
				blockComment(s);
				continue;
			}
			let consumed = s.eat(/'(?:''|\\[\s\S]|[^'\\])*'?/y, "string") ?? s.eat(/"(?:""|[^"\n])*"?|`[^`\n]*`?/y, "variable") ?? s.eat(/\$([A-Za-z_]\w*)?\$[\s\S]*?(?:\$\1\$|$)/y, "string") ?? s.eat(/\$\d+|(?<!:):[A-Za-z_]\w*|@@?[A-Za-z_]\w*|\?/y, "variable") ?? s.eat(/(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y, "number");
			if (consumed === void 0) {
				const word = s.match(PLAIN_IDENT);
				if (word) {
					const lower = word.toLowerCase();
					const calls = s.src.charAt(s.skipSpace(s.pos + word.length)) === "(";
					let kind;
					if (previous === ".") kind = "property";
					else if (lower === "true" || lower === "false" || lower === "null") kind = "boolean";
					else if (SQL_CONTROL.has(lower)) kind = "control";
					else if (SQL_KEYWORDS.has(lower)) kind = "keyword";
					else if (SQL_TYPES.has(lower)) kind = "type";
					else kind = calls && !/^(?:into|table|references)$/.test(previous) ? "function" : "variable";
					s.take(word.length, kind);
					consumed = lower;
				}
			}
			consumed ??= s.eat(SQL_OPERATOR, "operator") ?? s.eat(/[()[\]{},;.:]/y, "punctuation");
			if (consumed === void 0) s.one();
			else previous = consumed;
		}
	}
	const DIFF_HUNK = /^@@+ -\d+(?:,(\d+))? (?:-\d+(?:,\d+)? )?\+\d+(?:,(\d+))? @@/;
	const DIFF_META = /^(?:diff |index |new file |deleted file |old mode |new mode |similarity |dissimilarity |rename |copy |Binary files |\\ )/;
	function lexDiff(s) {
		const lines = s.src.split("\n");
		let oldRemaining = 0;
		let newRemaining = 0;
		lines.forEach((line, index) => {
			let kind = "plain";
			const hunk = DIFF_HUNK.exec(line);
			const inHunk = oldRemaining > 0 || newRemaining > 0;
			const isFileHeader = !inHunk && (line.startsWith("--- ") && lines[index + 1]?.startsWith("+++ ") === true || line.startsWith("+++ ") && lines[index - 1]?.startsWith("--- ") === true);
			if (line.startsWith("@@")) {
				kind = "diff-hunk";
				oldRemaining = hunk ? Number(hunk[1] ?? 1) : 0;
				newRemaining = hunk ? Number(hunk[2] ?? 1) : 0;
			} else if (isFileHeader || DIFF_META.test(line)) kind = "comment";
			else if (line.startsWith("+")) {
				kind = "diff-add";
				newRemaining--;
			} else if (line.startsWith("-")) {
				kind = "diff-del";
				oldRemaining--;
			} else if (inHunk) {
				oldRemaining--;
				newRemaining--;
			}
			if (index > 0) s.emit("\n", "plain");
			s.emit(line, kind);
		});
		s.pos = s.src.length;
	}
	const MD_FENCE = /^([ \t]*)(`{3,}|~{3,})[ \t]*([^\s`]*)([^\n]*)$/;
	function markdownInline(s, end, base, style) {
		while (s.pos < end) {
			if (s.at("<!--")) {
				delimited(s, "<!--", "-->", "comment");
				continue;
			}
			if (s.peek() === "\\" && s.pos + 1 < end) {
				s.take(2, base, style);
				continue;
			}
			const code = s.match(/(`+)(?:(?!\1)[^\n])+\1/y);
			if (code) {
				s.take(code.length, "string");
				continue;
			}
			const wordBefore = /[\p{L}\p{N}]/u.test(s.src.charAt(s.pos - 1));
			const strong = s.match(/\*\*(?=\S)[^\n]*?\S\*\*/y) ?? (wordBefore ? void 0 : s.match(/__(?=\S)[^\n]*?\S__(?![\p{L}\p{N}])/uy));
			if (strong) {
				s.take(strong.length, "type", {
					...style,
					bold: true
				});
				continue;
			}
			const emphasis = s.match(/\*(?=[^\s*])(?:[^*\n]*[^\s*])?\*/y) ?? (wordBefore ? void 0 : s.match(/_(?=[^\s_])(?:[^_\n]*[^\s_])?_(?![\p{L}\p{N}])/uy));
			if (emphasis) {
				s.take(emphasis.length, "variable", {
					...style,
					italic: true
				});
				continue;
			}
			const link = /(!?\[)((?:(?!\]\()[^\n])*)(\]\()([^)\n]*)(\))/y;
			link.lastIndex = s.pos;
			const found = link.exec(s.src);
			if (found) {
				s.take(found[1].length, "punctuation");
				s.take(found[2].length, "function");
				s.take(found[3].length, "punctuation");
				s.take(found[4].length, "string", { underline: true });
				s.take(found[5].length, "punctuation");
				continue;
			}
			if (s.eat(/<(?:https?:\/\/|mailto:)[^>\s]*>/y, "string", { underline: true })) continue;
			const run = s.match(/(?:[\p{L}\p{N}]+|[^\p{L}\p{N}\n`*_!<[\\]+)/uy);
			if (run) s.take(Math.min(run.length, end - s.pos), base, style);
			else s.take(s.src.codePointAt(s.pos) > 65535 ? 2 : 1, base, style);
		}
	}
	function lexMarkdown(s) {
		const lineEnd = () => {
			const found = s.src.indexOf("\n", s.pos);
			return found === -1 ? s.src.length : found;
		};
		while (!s.done) {
			if (s.peek() === "\n") {
				s.take(1, "plain");
				continue;
			}
			const lineStart = s.pos === 0 || s.src.charAt(s.pos - 1) === "\n";
			let end = lineEnd();
			if (lineStart) {
				const line = s.src.slice(s.pos, end);
				const fence = MD_FENCE.exec(line);
				if (fence) {
					const [, indent = "", marker = "", info = "", rest = ""] = fence;
					s.take(indent.length, "plain");
					s.take(marker.length, "punctuation");
					s.takeTo(end - info.length - rest.length, "plain");
					s.take(info.length, "attr");
					s.takeTo(end, "plain");
					markdownFenceBody(s, marker, normalizeLang(info));
					continue;
				}
				const heading = s.match(/ {0,3}#{1,6}(?=\s|$)/y);
				if (heading) {
					s.take(heading.length, "punctuation");
					markdownInline(s, end, "keyword", { bold: true });
					continue;
				}
				if (/^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|=+[ \t]*)$/.test(line)) {
					s.takeTo(end, "punctuation");
					continue;
				}
				s.eat(/[ \t]+/y, "plain");
				while (s.eat(/>/y, "punctuation")) s.eat(/[ \t]+/y, "plain");
				if (s.eat(/(?:[-*+]|\d+[.)])(?=[ \t])/y, "operator")) {
					s.eat(/[ \t]+/y, "plain");
					s.eat(/\[[ xX]\](?=[ \t])/y, "punctuation");
				}
				end = lineEnd();
			}
			markdownInline(s, end, "plain");
		}
	}
	function markdownFenceBody(s, marker, lang) {
		if (s.peek() !== "\n") return;
		s.take(1, "plain");
		const closing = new RegExp(`^[ \\t]*${marker[0]}{${marker.length},}[ \\t]*$`, "gm");
		closing.lastIndex = s.pos;
		const found = closing.exec(s.src);
		const stop = found?.index ?? s.src.length;
		const body = s.src.slice(s.pos, stop);
		if (lang === "text") s.takeTo(stop, "string");
		else {
			LEXERS[lang](new Scanner(body, s.out));
			s.pos = stop;
		}
		if (found) {
			s.eat(/[ \t]+/y, "plain");
			s.eat(/[`~]+/y, "punctuation");
			s.eat(/[ \t]+/y, "plain");
		}
	}
	const YAML_BLOCK_KEY = /(?:"(?:\\.|[^"\\\n])*"|'(?:''|[^'\n])*'|(?![\s#"'{}[\]&*!|>%@`])(?:(?![ \t]#)[^\n])*?)(?=[ \t]*:(?:[ \t]|\n|$))/y;
	const YAML_FLOW_KEY = /(?:"(?:\\.|[^"\\\n])*"|'(?:''|[^'\n])*'|[^\s#"'{}[\],&*!|>][^\n{}[\],:]*?)(?=[ \t]*:)/y;
	const YAML_BLOCK_SCALAR = /[|>][+-]?\d*[+-]?(?=[ \t]*(?:#[^\n]*)?(?:\n|$))/y;
	const YAML_PLAIN_BLOCK = /[^\n]+?(?=[ \t]+#|[ \t]*(?:\n|$))/y;
	const YAML_PLAIN_FLOW = /[^,[\]{}\n]+?(?=[ \t]*(?:[,[\]{}\n]|$)|[ \t]+#)/y;
	const YAML_BOOLEAN = /^(?:true|false|yes|no|on|off|null|~)$/i;
	const YAML_NUMBER = /^(?:[+-]?(?:\d[\d_]*(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|0x[\da-fA-F]+|0o[0-7]+|[+-]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;
	function lexYaml(s) {
		let flow = 0;
		let keyAllowed = true;
		let lineStart = 0;
		let lineIndent = 0;
		let keyColumn;
		/** Set while inside a `|` or `>` block scalar: lines indented past this column are its text. */
		let blockParent;
		let blockPending;
		const startLine = () => {
			lineStart = s.pos;
			lineIndent = (s.match(/[ \t]*/y) ?? "").length;
			keyColumn = void 0;
			if (flow === 0) keyAllowed = true;
			if (blockParent === void 0) return;
			if (s.match(/[ \t]*(?=\n|$)/y) !== void 0 || lineIndent > blockParent) {
				s.eat(/[ \t]+/y, "plain");
				s.eat(LINE_REST, "string");
			} else blockParent = void 0;
		};
		startLine();
		while (!s.done) {
			if (s.peek() === "\n") {
				s.take(1, "plain");
				if (blockPending !== void 0) {
					blockParent = blockPending;
					blockPending = void 0;
				}
				startLine();
				continue;
			}
			if (s.eat(/[ \t]+/y, "plain") !== void 0) continue;
			const ch = s.peek();
			const before = s.pos === lineStart ? "" : s.src.charAt(s.pos - 1);
			if (ch === "#" && (before === "" || /\s/.test(before))) {
				s.eat(LINE_REST, "comment");
				continue;
			}
			if (s.pos === lineStart && (s.eat(/(?:---|\.\.\.)(?=\s|$)/y, "punctuation") || s.eat(/%[^\n]*/y, "keyword"))) continue;
			if (flow === 0 && keyAllowed && s.eat(/[-?](?=\s|$)/y, "punctuation")) continue;
			if (keyAllowed) {
				const key = s.match(flow > 0 ? YAML_FLOW_KEY : YAML_BLOCK_KEY);
				if (key) {
					keyColumn = s.pos - lineStart;
					s.take(key.length, "property");
					s.eat(/[ \t]+/y, "plain");
					if (s.peek() === ":") s.take(1, "punctuation");
					keyAllowed = false;
					continue;
				}
			}
			if (ch === "{" || ch === "[") {
				flow++;
				keyAllowed = ch === "{";
				s.take(1, "punctuation");
				continue;
			}
			if (flow > 0 && (ch === "}" || ch === "]" || ch === ",")) {
				if (ch !== ",") flow--;
				keyAllowed = ch === ",";
				s.take(1, "punctuation");
				continue;
			}
			if (s.eat(/[&*][^\s,[\]{}]+/y, "variable") || s.eat(/![^\s,[\]{}]*/y, "type")) continue;
			if (s.eat(YAML_BLOCK_SCALAR, "operator")) {
				blockPending = keyColumn ?? lineIndent;
				continue;
			}
			keyAllowed = false;
			if (s.eat(/"(?:\\[\s\S]|[^"\\])*"?/y, "string") || s.eat(/'(?:''|[^'])*'?/y, "string")) continue;
			if (ch === ":" && s.eat(/:/y, "punctuation")) continue;
			const scalar = s.match(flow > 0 ? YAML_PLAIN_FLOW : YAML_PLAIN_BLOCK);
			if (!scalar) s.one();
			else s.take(scalar.length, YAML_BOOLEAN.test(scalar) ? "boolean" : YAML_NUMBER.test(scalar) ? "number" : "string");
		}
	}
	function lexText(s) {
		s.takeTo(s.src.length, "plain");
	}
	const typescript = (s) => lexJs(s, false);
	const javascript = (s) => lexJs(s, true);
	const shell = (s) => lexShell(s);
	const LEXERS = {
		typescript,
		ts: typescript,
		tsx: javascript,
		javascript,
		js: javascript,
		jsx: javascript,
		python: (s) => lexPython(s),
		py: (s) => lexPython(s),
		rust: lexRust,
		rs: lexRust,
		go: lexGo,
		swift: (s) => lexSwift(s),
		json: lexJson,
		html: lexHtml,
		css: lexCss,
		bash: shell,
		sh: shell,
		shell,
		zsh: shell,
		sql: lexSql,
		diff: lexDiff,
		markdown: lexMarkdown,
		md: lexMarkdown,
		yaml: lexYaml,
		yml: lexYaml,
		text: lexText,
		plain: lexText
	};
	function lexToken(text, kind, color, style) {
		return {
			text,
			kind,
			...color === void 0 ? {} : { color },
			...style
		};
	}
	/**
	* Tokenize source into lines. CRLF and CR become LF.
	*
	* Tokens carry `color` only when `theme` is given. Without one, color each
	* token at paint time with `token.color ?? tokenColor(theme, token.kind)`, so a
	* later theme choice still applies.
	*/
	function tokenizeCode(code, lang, theme) {
		const scanner = new Scanner(code.replace(/\r\n?/g, "\n"));
		LEXERS[normalizeLang(lang)](scanner);
		const palette = theme === void 0 ? void 0 : resolveTheme(theme);
		let tokens = [];
		const lines = [{ tokens }];
		for (const raw of scanner.out) {
			const color = palette && tokenColor(palette, raw.kind);
			raw.text.split("\n").forEach((text, index) => {
				if (index > 0) {
					tokens = [];
					lines.push({ tokens });
				}
				if (text !== "") tokens.push(lexToken(text, raw.kind, color, raw.style));
			});
		}
		return lines;
	}
	// packages/superimg-stdlib/dist/code.js
	var code_exports = /* @__PURE__ */ __exportAll$1({
		getLangs: () => getLangs,
		getThemes: () => getThemes,
		highlight: () => highlight,
		tokenize: () => tokenize$1
	});
	//! Deterministic, synchronous syntax highlighting backed by the multi-language
	//! lexer and 16-theme registry in `./code/`.
	/** Language-aware synchronous tokenization as flat tokens (with `\n` separators). */
	function tokenize$1(code, theme = "dark-plus", lang = "ts") {
		const palette = resolveTheme(theme);
		const lines = tokenizeCode(code, lang);
		const tokens = [];
		for (let i = 0; i < lines.length; i++) {
			if (i > 0) tokens.push({
				text: "\n",
				color: null
			});
			for (const tok of lines[i].tokens) {
				const color = tok.color ?? (tok.kind === "plain" ? null : tokenColor(palette, tok.kind));
				tokens.push({
					text: tok.text,
					color: color === palette.foreground ? null : color
				});
			}
		}
		return {
			background: palette.background,
			foreground: palette.foreground,
			tokens
		};
	}
	function span$1(color, value) {
		return `<span style="color:${color}">${escapeHtml(value)}</span>`;
	}
	function highlight(code, options) {
		const theme = resolveTheme(options.theme ?? "dark-plus");
		const { tokens } = tokenize$1(code, theme, options.lang);
		const content = tokens.map((token) => token.color ? span$1(token.color, token.text) : escapeHtml(token.text)).join("");
		const html = `<pre class="shiki ${theme.name}" style="background-color:${theme.background};color:${theme.foreground}" tabindex="0"><code>${content}</code></pre>`;
		return options.lineNumbers ? addLineNumbers(html) : html;
	}
	function addLineNumbers(html) {
		return html.replace(/(<code[^>]*>)([\s\S]*?)(<\/code>)/, (_, open, content, close) => {
			const lines = content.split("\n");
			const padding = String(lines.length).length;
			return `${open}${lines.map((line, index) => {
				return `<span class="line"><span class="line-number" style="user-select:none;opacity:0.5;margin-right:1em;">${String(index + 1).padStart(padding, " ")}</span>${line}</span>`;
			}).join("\n")}${close}`;
		});
	}
	// packages/superimg-stdlib/dist/segments.js
	const COMMAND = 0;
	const NUMBER = 1;
	const EOD = 2;
	const PARAMS = {
		A: 7,
		a: 7,
		C: 6,
		c: 6,
		H: 1,
		h: 1,
		L: 2,
		l: 2,
		M: 2,
		m: 2,
		Q: 4,
		q: 4,
		S: 4,
		s: 4,
		T: 2,
		t: 2,
		V: 1,
		v: 1,
		Z: 0,
		z: 0
	};
	function tokenize(d) {
		const tokens = new Array();
		while (d !== "") if (d.match(/^([ \t\r\n,]+)/)) d = d.substr(RegExp.$1.length);
		else if (d.match(/^([aAcChHlLmMqQsStTvVzZ])/)) {
			tokens[tokens.length] = {
				type: COMMAND,
				text: RegExp.$1
			};
			d = d.substr(RegExp.$1.length);
		} else if (d.match(/^(([-+]?[0-9]+(\.[0-9]*)?|[-+]?\.[0-9]+)([eE][-+]?[0-9]+)?)/)) {
			tokens[tokens.length] = {
				type: NUMBER,
				text: `${parseFloat(RegExp.$1)}`
			};
			d = d.substr(RegExp.$1.length);
		} else return [];
		tokens[tokens.length] = {
			type: EOD,
			text: ""
		};
		return tokens;
	}
	function isType(token, type) {
		return token.type === type;
	}
	function parsePath(d) {
		const segments = [];
		const tokens = tokenize(d);
		let mode = "BOD";
		let index = 0;
		let token = tokens[index];
		while (!isType(token, EOD)) {
			let paramsCount = 0;
			const params = [];
			if (mode === "BOD") {
				if (token.text === "M" || token.text === "m") {
					index++;
					paramsCount = PARAMS[token.text];
					mode = token.text;
				} else return parsePath("M0,0" + d);
			} else if (isType(token, NUMBER)) paramsCount = PARAMS[mode];
			else {
				index++;
				paramsCount = PARAMS[token.text];
				mode = token.text;
			}
			if (index + paramsCount < tokens.length) {
				for (let i = index; i < index + paramsCount; i++) {
					const numbeToken = tokens[i];
					if (isType(numbeToken, NUMBER)) params[params.length] = +numbeToken.text;
					else throw new Error("Param not a number: " + mode + "," + numbeToken.text);
				}
				if (typeof PARAMS[mode] === "number") {
					const segment = {
						key: mode,
						data: params
					};
					segments.push(segment);
					index += paramsCount;
					token = tokens[index];
					if (mode === "M") mode = "L";
					if (mode === "m") mode = "l";
				} else throw new Error("Bad segment: " + mode);
			} else throw new Error("Path data ended short");
		}
		return segments;
	}
	function absolutize(segments) {
		let cx = 0, cy = 0;
		let subx = 0, suby = 0;
		const out = [];
		for (const { key, data } of segments) switch (key) {
			case "M":
				out.push({
					key: "M",
					data: [...data]
				});
				[cx, cy] = data;
				[subx, suby] = data;
				break;
			case "m":
				cx += data[0];
				cy += data[1];
				out.push({
					key: "M",
					data: [cx, cy]
				});
				subx = cx;
				suby = cy;
				break;
			case "L":
				out.push({
					key: "L",
					data: [...data]
				});
				[cx, cy] = data;
				break;
			case "l":
				cx += data[0];
				cy += data[1];
				out.push({
					key: "L",
					data: [cx, cy]
				});
				break;
			case "C":
				out.push({
					key: "C",
					data: [...data]
				});
				cx = data[4];
				cy = data[5];
				break;
			case "c": {
				const newdata = data.map((d, i) => i % 2 ? d + cy : d + cx);
				out.push({
					key: "C",
					data: newdata
				});
				cx = newdata[4];
				cy = newdata[5];
				break;
			}
			case "Q":
				out.push({
					key: "Q",
					data: [...data]
				});
				cx = data[2];
				cy = data[3];
				break;
			case "q": {
				const newdata = data.map((d, i) => i % 2 ? d + cy : d + cx);
				out.push({
					key: "Q",
					data: newdata
				});
				cx = newdata[2];
				cy = newdata[3];
				break;
			}
			case "A":
				out.push({
					key: "A",
					data: [...data]
				});
				cx = data[5];
				cy = data[6];
				break;
			case "a":
				cx += data[5];
				cy += data[6];
				out.push({
					key: "A",
					data: [
						data[0],
						data[1],
						data[2],
						data[3],
						data[4],
						cx,
						cy
					]
				});
				break;
			case "H":
				out.push({
					key: "H",
					data: [...data]
				});
				cx = data[0];
				break;
			case "h":
				cx += data[0];
				out.push({
					key: "H",
					data: [cx]
				});
				break;
			case "V":
				out.push({
					key: "V",
					data: [...data]
				});
				cy = data[0];
				break;
			case "v":
				cy += data[0];
				out.push({
					key: "V",
					data: [cy]
				});
				break;
			case "S":
				out.push({
					key: "S",
					data: [...data]
				});
				cx = data[2];
				cy = data[3];
				break;
			case "s": {
				const newdata = data.map((d, i) => i % 2 ? d + cy : d + cx);
				out.push({
					key: "S",
					data: newdata
				});
				cx = newdata[2];
				cy = newdata[3];
				break;
			}
			case "T":
				out.push({
					key: "T",
					data: [...data]
				});
				cx = data[0];
				cy = data[1];
				break;
			case "t":
				cx += data[0];
				cy += data[1];
				out.push({
					key: "T",
					data: [cx, cy]
				});
				break;
			case "Z":
			case "z":
				out.push({
					key: "Z",
					data: []
				});
				cx = subx;
				cy = suby;
		}
		return out;
	}
	function normalize(segments) {
		const out = [];
		let lastType = "";
		let cx = 0, cy = 0;
		let subx = 0, suby = 0;
		let lcx = 0, lcy = 0;
		for (const { key, data } of segments) {
			switch (key) {
				case "M":
					out.push({
						key: "M",
						data: [...data]
					});
					[cx, cy] = data;
					[subx, suby] = data;
					break;
				case "C":
					out.push({
						key: "C",
						data: [...data]
					});
					cx = data[4];
					cy = data[5];
					lcx = data[2];
					lcy = data[3];
					break;
				case "L":
					out.push({
						key: "L",
						data: [...data]
					});
					[cx, cy] = data;
					break;
				case "H":
					cx = data[0];
					out.push({
						key: "L",
						data: [cx, cy]
					});
					break;
				case "V":
					cy = data[0];
					out.push({
						key: "L",
						data: [cx, cy]
					});
					break;
				case "S": {
					let cx1 = 0, cy1 = 0;
					if (lastType === "C" || lastType === "S") {
						cx1 = cx + (cx - lcx);
						cy1 = cy + (cy - lcy);
					} else {
						cx1 = cx;
						cy1 = cy;
					}
					out.push({
						key: "C",
						data: [
							cx1,
							cy1,
							...data
						]
					});
					lcx = data[0];
					lcy = data[1];
					cx = data[2];
					cy = data[3];
					break;
				}
				case "T": {
					const [x, y] = data;
					let x1 = 0, y1 = 0;
					if (lastType === "Q" || lastType === "T") {
						x1 = cx + (cx - lcx);
						y1 = cy + (cy - lcy);
					} else {
						x1 = cx;
						y1 = cy;
					}
					const cx1 = cx + 2 * (x1 - cx) / 3;
					const cy1 = cy + 2 * (y1 - cy) / 3;
					const cx2 = x + 2 * (x1 - x) / 3;
					const cy2 = y + 2 * (y1 - y) / 3;
					out.push({
						key: "C",
						data: [
							cx1,
							cy1,
							cx2,
							cy2,
							x,
							y
						]
					});
					lcx = x1;
					lcy = y1;
					cx = x;
					cy = y;
					break;
				}
				case "Q": {
					const [x1, y1, x, y] = data;
					const cx1 = cx + 2 * (x1 - cx) / 3;
					const cy1 = cy + 2 * (y1 - cy) / 3;
					const cx2 = x + 2 * (x1 - x) / 3;
					const cy2 = y + 2 * (y1 - y) / 3;
					out.push({
						key: "C",
						data: [
							cx1,
							cy1,
							cx2,
							cy2,
							x,
							y
						]
					});
					lcx = x1;
					lcy = y1;
					cx = x;
					cy = y;
					break;
				}
				case "A": {
					const r1 = Math.abs(data[0]);
					const r2 = Math.abs(data[1]);
					const angle = data[2];
					const largeArcFlag = data[3];
					const sweepFlag = data[4];
					const x = data[5];
					const y = data[6];
					if (r1 === 0 || r2 === 0) {
						out.push({
							key: "C",
							data: [
								cx,
								cy,
								x,
								y,
								x,
								y
							]
						});
						cx = x;
						cy = y;
					} else if (cx !== x || cy !== y) {
						arcToCubicCurves(cx, cy, x, y, r1, r2, angle, largeArcFlag, sweepFlag).forEach(function(curve) {
							out.push({
								key: "C",
								data: curve
							});
						});
						cx = x;
						cy = y;
					}
					break;
				}
				case "Z":
					out.push({
						key: "Z",
						data: []
					});
					cx = subx;
					cy = suby;
			}
			lastType = key;
		}
		return out;
	}
	function degToRad$1(degrees) {
		return Math.PI * degrees / 180;
	}
	function rotate(x, y, angleRad) {
		return [x * Math.cos(angleRad) - y * Math.sin(angleRad), x * Math.sin(angleRad) + y * Math.cos(angleRad)];
	}
	function arcToCubicCurves(x1, y1, x2, y2, r1, r2, angle, largeArcFlag, sweepFlag, recursive) {
		const angleRad = degToRad$1(angle);
		let params = [];
		let f1 = 0, f2 = 0, cx = 0, cy = 0;
		if (recursive) [f1, f2, cx, cy] = recursive;
		else {
			[x1, y1] = rotate(x1, y1, -angleRad);
			[x2, y2] = rotate(x2, y2, -angleRad);
			const x = (x1 - x2) / 2;
			const y = (y1 - y2) / 2;
			let h = x * x / (r1 * r1) + y * y / (r2 * r2);
			if (h > 1) {
				h = Math.sqrt(h);
				r1 = h * r1;
				r2 = h * r2;
			}
			const sign = largeArcFlag === sweepFlag ? -1 : 1;
			const r1Pow = r1 * r1;
			const r2Pow = r2 * r2;
			const left = r1Pow * r2Pow - r1Pow * y * y - r2Pow * x * x;
			const right = r1Pow * y * y + r2Pow * x * x;
			const k = sign * Math.sqrt(Math.abs(left / right));
			cx = k * r1 * y / r2 + (x1 + x2) / 2;
			cy = k * -r2 * x / r1 + (y1 + y2) / 2;
			f1 = Math.asin(parseFloat(((y1 - cy) / r2).toFixed(9)));
			f2 = Math.asin(parseFloat(((y2 - cy) / r2).toFixed(9)));
			if (x1 < cx) f1 = Math.PI - f1;
			if (x2 < cx) f2 = Math.PI - f2;
			if (f1 < 0) f1 = Math.PI * 2 + f1;
			if (f2 < 0) f2 = Math.PI * 2 + f2;
			if (sweepFlag && f1 > f2) f1 = f1 - Math.PI * 2;
			if (!sweepFlag && f2 > f1) f2 = f2 - Math.PI * 2;
		}
		let df = f2 - f1;
		if (Math.abs(df) > Math.PI * 120 / 180) {
			const f2old = f2;
			const x2old = x2;
			const y2old = y2;
			if (sweepFlag && f2 > f1) f2 = f1 + Math.PI * 120 / 180 * 1;
			else f2 = f1 + Math.PI * 120 / 180 * -1;
			x2 = cx + r1 * Math.cos(f2);
			y2 = cy + r2 * Math.sin(f2);
			params = arcToCubicCurves(x2, y2, x2old, y2old, r1, r2, angle, 0, sweepFlag, [
				f2,
				f2old,
				cx,
				cy
			]);
		}
		df = f2 - f1;
		const c1 = Math.cos(f1);
		const s1 = Math.sin(f1);
		const c2 = Math.cos(f2);
		const s2 = Math.sin(f2);
		const t = Math.tan(df / 4);
		const hx = 4 / 3 * r1 * t;
		const hy = 4 / 3 * r2 * t;
		const m1 = [x1, y1];
		const m2 = [x1 + hx * s1, y1 - hy * c1];
		const m3 = [x2 + hx * s2, y2 - hy * c2];
		const m4 = [x2, y2];
		m2[0] = 2 * m1[0] - m2[0];
		m2[1] = 2 * m1[1] - m2[1];
		if (recursive) return [
			m2,
			m3,
			m4
		].concat(params);
		else {
			params = [
				m2,
				m3,
				m4
			].concat(params);
			const curves = [];
			for (let i = 0; i < params.length; i += 3) {
				const r1 = rotate(params[i][0], params[i][1], angleRad);
				const r2 = rotate(params[i + 1][0], params[i + 1][1], angleRad);
				const r3 = rotate(params[i + 2][0], params[i + 2][1], angleRad);
				curves.push([
					r1[0],
					r1[1],
					r2[0],
					r2[1],
					r3[0],
					r3[1]
				]);
			}
			return curves;
		}
	}
	/**
	* Internal shared path parsing and bezier math.
	* Used by path.ts, svg/draw.ts, and svg/morph.ts.
	* NOT exported to consumers.
	*/
	/** Point on a cubic bezier at parameter t (De Casteljau) */
	function cubicPoint(x0, y0, c1x, c1y, c2x, c2y, x1, y1, t) {
		const mt = 1 - t;
		const mt2 = mt * mt;
		const t2 = t * t;
		return {
			x: mt2 * mt * x0 + 3 * mt2 * t * c1x + 3 * mt * t2 * c2x + t2 * t * x1,
			y: mt2 * mt * y0 + 3 * mt2 * t * c1y + 3 * mt * t2 * c2y + t2 * t * y1
		};
	}
	/** Tangent vector of a cubic bezier at parameter t */
	function cubicTangent(x0, y0, c1x, c1y, c2x, c2y, x1, y1, t) {
		const mt = 1 - t;
		return {
			x: 3 * mt * mt * (c1x - x0) + 6 * mt * t * (c2x - c1x) + 3 * t * t * (x1 - c2x),
			y: 3 * mt * mt * (c1y - y0) + 6 * mt * t * (c2y - c1y) + 3 * t * t * (y1 - c2y)
		};
	}
	const LUT_SAMPLES = 64;
	function buildCubicLUT(seg) {
		const lut = [0];
		let total = 0;
		let px = seg.x0, py = seg.y0;
		for (let i = 1; i <= LUT_SAMPLES; i++) {
			const t = i / LUT_SAMPLES;
			const pt = cubicPoint(seg.x0, seg.y0, seg.c1x, seg.c1y, seg.c2x, seg.c2y, seg.x1, seg.y1, t);
			const dx = pt.x - px;
			const dy = pt.y - py;
			total += Math.sqrt(dx * dx + dy * dy);
			lut.push(total);
			px = pt.x;
			py = pt.y;
		}
		return {
			lut,
			length: total
		};
	}
	/** Find bezier parameter t for a target arc length using binary search on LUT */
	function lutLookup(lut, targetLen) {
		const total = lut[lut.length - 1] ?? 0;
		if (targetLen <= 0) return 0;
		if (targetLen >= total) return 1;
		let lo = 0, hi = lut.length - 1;
		while (lo < hi - 1) {
			const mid = lo + hi >> 1;
			if ((lut[mid] ?? 0) < targetLen) lo = mid;
			else hi = mid;
		}
		const loVal = lut[lo] ?? 0;
		const segLen = (lut[hi] ?? 0) - loVal;
		const frac = segLen > 0 ? (targetLen - loVal) / segLen : 0;
		return (lo + frac) / LUT_SAMPLES;
	}
	const cache = /* @__PURE__ */ new Map();
	/** Parse and normalize an SVG path string. Results are cached. */
	function normalizePath(d) {
		const cached = cache.get(d);
		if (cached) return cached;
		const raw = normalize(absolutize(parsePath(d)));
		const segments = [];
		const cumulative = [];
		let cx = 0, cy = 0;
		let total = 0;
		for (const seg of raw) switch (seg.key) {
			case "M": {
				const mx = seg.data[0];
				const my = seg.data[1];
				if (mx !== void 0 && my !== void 0) {
					cx = mx;
					cy = my;
				}
				break;
			}
			case "L": {
				const x1 = seg.data[0];
				const y1 = seg.data[1];
				if (x1 === void 0 || y1 === void 0) break;
				const dx = x1 - cx, dy = y1 - cy;
				const length = Math.sqrt(dx * dx + dy * dy);
				segments.push({
					type: "L",
					x0: cx,
					y0: cy,
					x1,
					y1,
					length
				});
				total += length;
				cumulative.push(total);
				cx = x1;
				cy = y1;
				break;
			}
			case "C": {
				const c1x = seg.data[0];
				const c1y = seg.data[1];
				const c2x = seg.data[2];
				const c2y = seg.data[3];
				const x1 = seg.data[4];
				const y1 = seg.data[5];
				if (c1x === void 0 || c1y === void 0 || c2x === void 0 || c2y === void 0 || x1 === void 0 || y1 === void 0) break;
				const base = {
					type: "C",
					x0: cx,
					y0: cy,
					c1x,
					c1y,
					c2x,
					c2y,
					x1,
					y1
				};
				const { lut, length } = buildCubicLUT(base);
				segments.push({
					...base,
					lut,
					length
				});
				total += length;
				cumulative.push(total);
				cx = x1;
				cy = y1;
				break;
			}
		}
		const result = {
			rawSegments: raw,
			segments,
			cumulative,
			totalLength: total
		};
		cache.set(d, result);
		return result;
	}
	/** Get {x, y} at a fractional position (0-1) along the path */
	function pointAtProgress(np, t) {
		t = Math.max(0, Math.min(1, t));
		if (np.segments.length === 0) return {
			x: 0,
			y: 0
		};
		const targetLen = t * np.totalLength;
		let segIdx = 0;
		for (; segIdx < np.cumulative.length - 1; segIdx++) if ((np.cumulative[segIdx] ?? 0) >= targetLen) break;
		const seg = np.segments[segIdx];
		if (!seg) return {
			x: 0,
			y: 0
		};
		const localLen = targetLen - (segIdx > 0 ? np.cumulative[segIdx - 1] ?? 0 : 0);
		if (seg.type === "L") {
			const frac = seg.length > 0 ? localLen / seg.length : 0;
			return {
				x: seg.x0 + (seg.x1 - seg.x0) * frac,
				y: seg.y0 + (seg.y1 - seg.y0) * frac
			};
		}
		const bt = lutLookup(seg.lut, localLen);
		return cubicPoint(seg.x0, seg.y0, seg.c1x, seg.c1y, seg.c2x, seg.c2y, seg.x1, seg.y1, bt);
	}
	/** Get tangent angle in degrees at a fractional position (0-1) along the path */
	function angleAtProgress(np, t) {
		t = Math.max(0, Math.min(1, t));
		if (np.segments.length === 0) return 0;
		const targetLen = t * np.totalLength;
		let segIdx = 0;
		for (; segIdx < np.cumulative.length - 1; segIdx++) if ((np.cumulative[segIdx] ?? 0) >= targetLen) break;
		const seg = np.segments[segIdx];
		if (!seg) return 0;
		const localLen = targetLen - (segIdx > 0 ? np.cumulative[segIdx - 1] ?? 0 : 0);
		if (seg.type === "L") return Math.atan2(seg.y1 - seg.y0, seg.x1 - seg.x0) * (180 / Math.PI);
		const bt = lutLookup(seg.lut, localLen);
		const tan = cubicTangent(seg.x0, seg.y0, seg.c1x, seg.c1y, seg.c2x, seg.c2y, seg.x1, seg.y1, bt);
		return Math.atan2(tan.y, tan.x) * (180 / Math.PI);
	}
	/** Serialize normalized segments back to a d string */
	function serializePath(segments) {
		return segments.map((s) => {
			if (s.key === "Z") return "Z";
			return `${s.key}${s.data.map((n) => Math.round(n * 1e3) / 1e3).join(",")}`;
		}).join(" ");
	}
	// packages/superimg-stdlib/dist/bezier.js
	var bezier_exports = /* @__PURE__ */ __exportAll({
		bounds: () => bounds,
		cubic: () => cubic,
		pointAt: () => pointAt,
		quadratic: () => quadratic,
		smooth: () => smooth,
		tangentAt: () => tangentAt
	});
	function r3$1(n) {
		return Math.round(n * 1e3) / 1e3;
	}
	/** Cubic bezier segment as SVG path fragment (no leading M). */
	function cubic(p0, c1, c2, p1) {
		return `M${r3$1(p0.x)},${r3$1(p0.y)} C${r3$1(c1.x)},${r3$1(c1.y)} ${r3$1(c2.x)},${r3$1(c2.y)} ${r3$1(p1.x)},${r3$1(p1.y)}`;
	}
	/** Quadratic bezier as SVG path (converted to cubic for consistency). */
	function quadratic(p0, c, p1) {
		const c1x = p0.x + 2 / 3 * (c.x - p0.x);
		const c1y = p0.y + 2 / 3 * (c.y - p0.y);
		const c2x = p1.x + 2 / 3 * (c.x - p1.x);
		const c2y = p1.y + 2 / 3 * (c.y - p1.y);
		return cubic(p0, {
			x: c1x,
			y: c1y
		}, {
			x: c2x,
			y: c2y
		}, p1);
	}
	/** Catmull-Rom spline through points → single closed/open path d string. */
	function smooth(points, tension = .5, closed = false) {
		if (points.length < 2) return "";
		const parts = [`M${r3$1(points[0].x)},${r3$1(points[0].y)}`];
		const n = points.length;
		const last = closed ? n : n - 1;
		for (let i = 0; i < last; i++) {
			const p0 = points[(i - 1 + n) % n];
			const p1 = points[i % n];
			const p2 = points[(i + 1) % n];
			const p3 = points[(i + 2) % n];
			const c1x = p1.x + (p2.x - p0.x) / 6 * tension;
			const c1y = p1.y + (p2.y - p0.y) / 6 * tension;
			const c2x = p2.x - (p3.x - p1.x) / 6 * tension;
			const c2y = p2.y - (p3.y - p1.y) / 6 * tension;
			parts.push(`C${r3$1(c1x)},${r3$1(c1y)} ${r3$1(c2x)},${r3$1(c2y)} ${r3$1(p2.x)},${r3$1(p2.y)}`);
		}
		if (closed) parts.push("Z");
		return parts.join(" ");
	}
	function pointAt(d, t) {
		return pointAtProgress(normalizePath(d), t);
	}
	function tangentAt(d, t) {
		return angleAtProgress(normalizePath(d), t);
	}
	/**
	* Sample points along one SVG elliptical arc using the endpoint-to-center
	* conversion from SVG 1.1 F.6.5. The shared normalizer rounds arc angles, so a
	* full-circle idiom (`A r r 0 1 1 x-0.001 y`) collapses there; the browser
	* still paints the whole ring, so bounds sample the arc directly.
	*/
	function arcSamples(x1, y1, rxIn, ryIn, phiDeg, largeArc, sweep, x2, y2) {
		if (x1 === x2 && y1 === y2) return [];
		let rx = Math.abs(rxIn), ry = Math.abs(ryIn);
		if (rx === 0 || ry === 0) return [{
			x: x1,
			y: y1
		}, {
			x: x2,
			y: y2
		}];
		const phi = phiDeg * Math.PI / 180;
		const cos = Math.cos(phi), sin = Math.sin(phi);
		const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
		const x1p = cos * dx + sin * dy;
		const y1p = -sin * dx + cos * dy;
		const lambda = x1p * x1p / (rx * rx) + y1p * y1p / (ry * ry);
		if (lambda > 1) {
			rx *= Math.sqrt(lambda);
			ry *= Math.sqrt(lambda);
		}
		const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
		const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
		const coef = (largeArc !== sweep ? 1 : -1) * Math.sqrt(Math.max(0, den === 0 ? 0 : num / den));
		const cxp = coef * rx * y1p / ry;
		const cyp = -coef * ry * x1p / rx;
		const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
		const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
		const angle = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
		const ux = (x1p - cxp) / rx, uy = (y1p - cyp) / ry;
		const vx = (-x1p - cxp) / rx, vy = (-y1p - cyp) / ry;
		const theta = angle(1, 0, ux, uy);
		let delta = angle(ux, uy, vx, vy);
		if (!sweep && delta > 0) delta -= Math.PI * 2;
		if (sweep && delta < 0) delta += Math.PI * 2;
		const steps = 64;
		const points = [];
		for (let i = 0; i <= steps; i++) {
			const t = theta + delta * i / steps;
			const ct = Math.cos(t), st = Math.sin(t);
			points.push({
				x: cx + rx * ct * cos - ry * st * sin,
				y: cy + rx * ct * sin + ry * st * cos
			});
		}
		return points;
	}
	/** Endpoints of every arc command, tracked through absolute path data. */
	function arcPoints(d) {
		const out = [];
		let cx = 0, cy = 0, sx = 0, sy = 0;
		for (const seg of absolutize(parsePath(d))) {
			const v = seg.data;
			switch (seg.key) {
				case "M":
					cx = sx = v[0];
					cy = sy = v[1];
					break;
				case "H":
					cx = v[0];
					break;
				case "V":
					cy = v[0];
					break;
				case "Z":
					cx = sx;
					cy = sy;
					break;
				case "A":
					out.push(...arcSamples(cx, cy, v[0], v[1], v[2], v[3], v[4], v[5], v[6]));
					cx = v[5];
					cy = v[6];
					break;
				default: if (v.length >= 2) {
					cx = v[v.length - 2];
					cy = v[v.length - 1];
				}
			}
		}
		return out;
	}
	/**
	* Rough axis-aligned bounds of a path (samples along length, plus sampled arc
	* extents). A zero-length path keeps the location of its first point.
	*/
	function bounds(d) {
		const np = normalizePath(d);
		let minX = 1e400, minY = 1e400, maxX = -1e400, maxY = -1e400;
		const include = (p) => {
			minX = Math.min(minX, p.x);
			minY = Math.min(minY, p.y);
			maxX = Math.max(maxX, p.x);
			maxY = Math.max(maxY, p.y);
		};
		if (np.totalLength > 0) {
			const samples = 32;
			for (let i = 0; i <= samples; i++) include(pointAtProgress(np, i / samples));
		} else {
			const first = np.rawSegments[0]?.data;
			if (first && first.length >= 2) include({
				x: first[0],
				y: first[1]
			});
		}
		if (/[Aa]/.test(d)) arcPoints(d).forEach(include);
		if (!Number.isFinite(minX)) return {
			x: 0,
			y: 0,
			width: 0,
			height: 0
		};
		return {
			x: minX,
			y: minY,
			width: maxX - minX,
			height: maxY - minY
		};
	}
	// packages/superimg-stdlib/dist/tree.js
	//! Layout-aware media tree → real SVG. Browser-only nodes are omitted; `needsBrowser` reports them.
	//! Layout-aware media tree -> canonical cross-OS DisplayList v1 Frame IR.
	const DISPLAY_LIST_KIND = "@foxworth/superimg/display-list";
	const GROUP_TYPES = /* @__PURE__ */ new Set([
		"Frame",
		"Stack",
		"Safe",
		"Spacer"
	]);
	function round4(value) {
		if (!Number.isFinite(value)) return 0;
		const rounded = Math.round(value * 1e4) / 1e4;
		return Object.is(rounded, -0) ? 0 : rounded;
	}
	function finite(value) {
		if (typeof value === "number" && Number.isFinite(value)) return value;
		if (typeof value === "string" && value.trim()) {
			const n = Number(value.trim());
			if (Number.isFinite(n)) return n;
		}
	}
	function clamp01(value) {
		if (!Number.isFinite(value)) return 1;
		return Math.max(0, Math.min(1, value));
	}
	function isIdentityMatrix(m) {
		return Math.abs(m.a - 1) < 1e-6 && Math.abs(m.b) < 1e-6 && Math.abs(m.c) < 1e-6 && Math.abs(m.d - 1) < 1e-6 && Math.abs(m.e) < 1e-6 && Math.abs(m.f) < 1e-6;
	}
	function cleanMatrix(m) {
		if (isIdentityMatrix(m)) return void 0;
		return {
			a: round4(m.a),
			b: round4(m.b),
			c: round4(m.c),
			d: round4(m.d),
			e: round4(m.e),
			f: round4(m.f)
		};
	}
	function cleanRect(r) {
		return {
			x: round4(r.x),
			y: round4(r.y),
			width: round4(Math.max(0, r.width)),
			height: round4(Math.max(0, r.height))
		};
	}
	function normalizeColor(raw, extraAlpha) {
		const trimmed = raw.trim();
		if (!trimmed || trimmed.toLowerCase() === "none") return void 0;
		const parsed = q(trimmed);
		if (!parsed.isValid()) return void 0;
		const rgba = parsed.toRgb();
		const alpha = extraAlpha !== void 0 ? clamp01(rgba.a * extraAlpha) : clamp01(rgba.a);
		const r = Math.round(rgba.r).toString(16).padStart(2, "0");
		const g = Math.round(rgba.g).toString(16).padStart(2, "0");
		const b = Math.round(rgba.b).toString(16).padStart(2, "0");
		if (alpha >= 1 - 1 / 510) return `#${r}${g}${b}`;
		return `#${r}${g}${b}${Math.round(alpha * 255).toString(16).padStart(2, "0")}`;
	}
	function parsePercentOrNumber(value, fallback) {
		if (typeof value === "number" && Number.isFinite(value)) return value;
		if (typeof value === "string") {
			const t = value.trim();
			if (t.endsWith("%")) {
				const n = Number(t.slice(0, -1));
				if (Number.isFinite(n)) return n / 100;
			}
			const n = Number(t);
			if (Number.isFinite(n)) return n;
		}
		return fallback;
	}
	function convertGradient(g) {
		const stops = [];
		for (const s of g.stops) {
			const color = normalizeColor(s.color);
			if (!color) return void 0;
			const offset = clamp01(parsePercentOrNumber(s.offset, 0));
			stops.push({
				color,
				offset: round4(offset)
			});
		}
		if (stops.length === 0) return void 0;
		if (g.kind === "linear") return {
			kind: "linearGradient",
			x1: round4(g.x1),
			y1: round4(g.y1),
			x2: round4(g.x2),
			y2: round4(g.y2),
			stops
		};
		return {
			kind: "radialGradient",
			cx: round4(g.cx),
			cy: round4(g.cy),
			r: round4(g.r),
			stops
		};
	}
	function motionToMatrix(motion, box) {
		const cx = box.x + box.width / 2;
		const cy = box.y + box.height / 2;
		let m = {
			a: 1,
			b: 0,
			c: 0,
			d: 1,
			e: motion.x,
			f: motion.y
		};
		if (Math.abs(motion.rotate) > 1e-6 || Math.abs(motion.scale - 1) > 1e-6) {
			const rad = motion.rotate * Math.PI / 180;
			const cos = Math.cos(rad) * motion.scale;
			const sin = Math.sin(rad) * motion.scale;
			const toCenter = {
				a: 1,
				b: 0,
				c: 0,
				d: 1,
				e: cx,
				f: cy
			};
			const rotScale = {
				a: cos,
				b: sin,
				c: -sin,
				d: cos,
				e: 0,
				f: 0
			};
			const fromCenter = {
				a: 1,
				b: 0,
				c: 0,
				d: 1,
				e: -cx,
				f: -cy
			};
			m = multiplySceneMatrices(m, multiplySceneMatrices(toCenter, multiplySceneMatrices(rotScale, fromCenter)));
		}
		return m;
	}
	function parseSvgTransform(value) {
		if (!value) return IDENTITY_MATRIX;
		if (typeof value === "object" && !Array.isArray(value)) {
			const t = value;
			let m = IDENTITY_MATRIX;
			const x = finite(t.x) ?? 0;
			const y = finite(t.y) ?? 0;
			if (x !== 0 || y !== 0) m = multiplySceneMatrices(m, {
				a: 1,
				b: 0,
				c: 0,
				d: 1,
				e: x,
				f: y
			});
			const ox = finite(t.originX) ?? 0;
			const oy = finite(t.originY) ?? 0;
			const rotate = finite(t.rotate) ?? 0;
			const sx = finite(t.scaleX) ?? finite(t.scale) ?? 1;
			const sy = finite(t.scaleY) ?? finite(t.scale) ?? 1;
			if (rotate !== 0 || sx !== 1 || sy !== 1) {
				if (ox !== 0 || oy !== 0) m = multiplySceneMatrices(m, {
					a: 1,
					b: 0,
					c: 0,
					d: 1,
					e: ox,
					f: oy
				});
				if (rotate !== 0) {
					const rad = rotate * Math.PI / 180;
					const c = Math.cos(rad);
					const s = Math.sin(rad);
					m = multiplySceneMatrices(m, {
						a: c,
						b: s,
						c: -s,
						d: c,
						e: 0,
						f: 0
					});
				}
				if (sx !== 1 || sy !== 1) m = multiplySceneMatrices(m, {
					a: sx,
					b: 0,
					c: 0,
					d: sy,
					e: 0,
					f: 0
				});
				if (ox !== 0 || oy !== 0) m = multiplySceneMatrices(m, {
					a: 1,
					b: 0,
					c: 0,
					d: 1,
					e: -ox,
					f: -oy
				});
			}
			return m;
		}
		if (typeof value !== "string") return IDENTITY_MATRIX;
		let m = IDENTITY_MATRIX;
		const re = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi;
		let match;
		while (match = re.exec(value)) {
			const fn = match[1].toLowerCase();
			const nums = match[2].trim().split(/[\s,]+/).filter(Boolean).map(Number).filter(Number.isFinite);
			let next = IDENTITY_MATRIX;
			if (fn === "matrix" && nums.length === 6) next = {
				a: nums[0],
				b: nums[1],
				c: nums[2],
				d: nums[3],
				e: nums[4],
				f: nums[5]
			};
			else if (fn === "translate" && nums.length >= 1) next = {
				a: 1,
				b: 0,
				c: 0,
				d: 1,
				e: nums[0],
				f: nums[1] ?? 0
			};
			else if (fn === "scale" && nums.length >= 1) next = {
				a: nums[0],
				b: 0,
				c: 0,
				d: nums[1] ?? nums[0],
				e: 0,
				f: 0
			};
			else if (fn === "rotate" && nums.length >= 1) {
				const rad = nums[0] * Math.PI / 180;
				const cos = Math.cos(rad);
				const sin = Math.sin(rad);
				if (nums.length >= 3) {
					const cx = nums[1];
					const cy = nums[2];
					next = multiplySceneMatrices({
						a: 1,
						b: 0,
						c: 0,
						d: 1,
						e: cx,
						f: cy
					}, multiplySceneMatrices({
						a: cos,
						b: sin,
						c: -sin,
						d: cos,
						e: 0,
						f: 0
					}, {
						a: 1,
						b: 0,
						c: 0,
						d: 1,
						e: -cx,
						f: -cy
					}));
				} else next = {
					a: cos,
					b: sin,
					c: -sin,
					d: cos,
					e: 0,
					f: 0
				};
			} else if (fn === "skewx" && nums.length >= 1) next = {
				a: 1,
				b: 0,
				c: Math.tan(nums[0] * Math.PI / 180),
				d: 1,
				e: 0,
				f: 0
			};
			else if (fn === "skewy" && nums.length >= 1) next = {
				a: 1,
				b: Math.tan(nums[0] * Math.PI / 180),
				c: 0,
				d: 1,
				e: 0,
				f: 0
			};
			m = multiplySceneMatrices(m, next);
		}
		return m;
	}
	function allocId(state, preferred, fallbackPrefix) {
		const base = preferred && preferred.trim().length > 0 ? preferred.trim() : `${fallbackPrefix}-${++state.seq}`;
		if (!state.usedIds.has(base)) {
			state.usedIds.add(base);
			return base;
		}
		let n = 1;
		while (state.usedIds.has(`${base}#${n}`)) n += 1;
		const id = `${base}#${n}`;
		state.usedIds.add(id);
		return id;
	}
	function preferredNodeId(el) {
		if (typeof el.props["data-si-part"] === "string" && el.props["data-si-part"]) return el.props["data-si-part"];
		if (typeof el.props.id === "string" && el.props.id) return el.props.id;
	}
	function pushIssue(state, el, code, message) {
		const nodeId = el && typeof el.props.id === "string" && el.props.id ? el.props.id : void 0;
		state.issues.push({
			...nodeId ? { nodeId } : {},
			code,
			message
		});
	}
	function toDisplayBlendMode(mode) {
		if (mode === "normal" || mode === "multiply" || mode === "screen" || mode === "overlay") return mode;
	}
	function checkPaintIssues(el, paint, state) {
		if (paint.rawStyle) pushIssue(state, el, "UNSUPPORTED_STYLE", `Raw CSS style string on ${el.type}`);
		for (const key of paint.unsupportedStyle) pushIssue(state, el, `UNSUPPORTED_STYLE:${key}`, `Unsupported CSS style property "${key}" on ${el.type}`);
		if (paint.opacityInvalid) pushIssue(state, el, "INVALID_OPACITY", `Invalid opacity on ${el.type}`);
		if (paint.blendModeInvalid || paint.blendMode !== void 0 && !toDisplayBlendMode(paint.blendMode)) pushIssue(state, el, "UNSUPPORTED_BLEND_MODE", `Unsupported blendMode on ${el.type}`);
		if (paint.gradientInvalid) pushIssue(state, el, "UNSUPPORTED_GRADIENT", `Unsupported gradient on ${el.type}`);
		if (paint.borderInvalid) pushIssue(state, el, "UNSUPPORTED_BORDER", `Unsupported border on ${el.type}`);
		if (paint.radiusInvalid) pushIssue(state, el, "UNSUPPORTED_RADIUS", `Unsupported radius on ${el.type}`);
		if (el.props.kenBurns != null && el.props.kenBurns !== false) pushIssue(state, el, "UNSUPPORTED_KEN_BURNS", `kenBurns is browser-only on ${el.type}`);
		if (motionHasBlur(paint.motion)) pushIssue(state, el, "UNSUPPORTED_BLUR", `Motion blur filter is browser-only on ${el.type}`);
		if (paint.motion && hasPresentFilter(paint.motion.filter)) pushIssue(state, el, "UNSUPPORTED_FILTER", `CSS filter "${paint.motion.filter}" is browser-only on ${el.type}`);
	}
	function boxOf(el, inherited) {
		const raw = el.layout ?? {
			x: 0,
			y: 0,
			width: 0,
			height: 0
		};
		const ox = inherited?.borderOffsetX ?? 0;
		const oy = inherited?.borderOffsetY ?? 0;
		if (ox === 0 && oy === 0) return raw;
		return {
			x: raw.x + ox,
			y: raw.y + oy,
			width: raw.width,
			height: raw.height
		};
	}
	function childText(el) {
		const parts = [];
		const walk = (child) => {
			if (typeof child === "string" || typeof child === "number") parts.push(String(child));
			else if (Array.isArray(child)) child.forEach(walk);
			else if (isMediaElement(child)) child.children.forEach(walk);
		};
		el.children.forEach(walk);
		return parts.join("");
	}
	function resolvePad(pad) {
		if (typeof pad === "number" && Number.isFinite(pad)) return {
			top: pad,
			right: pad,
			bottom: pad,
			left: pad
		};
		if (pad && typeof pad === "object") {
			const p = pad;
			const x = finite(p.x) ?? 0;
			const y = finite(p.y) ?? 0;
			return {
				top: finite(p.top) ?? y,
				right: finite(p.right) ?? x,
				bottom: finite(p.bottom) ?? y,
				left: finite(p.left) ?? x
			};
		}
		return {
			top: 0,
			right: 0,
			bottom: 0,
			left: 0
		};
	}
	function verticalMetrics(state, family, size, weight, fontStyle, letterSpacing) {
		if (!state.measurer) return {
			ascent: size * .8,
			descent: size * .2
		};
		const measured = state.measurer.measure("Mg", {
			fontFamily: family,
			fontSize: size,
			fontWeight: weight,
			fontStyle,
			...letterSpacing !== void 0 ? { letterSpacing } : {}
		});
		return {
			ascent: measured.ascent,
			descent: measured.descent
		};
	}
	function baselineOffset(lineBox, ascent, descent) {
		return (lineBox - (ascent + descent)) / 2 + ascent;
	}
	function extractNodeProvenance(el, inherited) {
		const props = el.props;
		const rawEntity = typeof props.entity === "string" && props.entity.trim() ? props.entity.trim() : typeof props["data-si-entity"] === "string" && props["data-si-entity"].trim() ? props["data-si-entity"].trim() : inherited.entity;
		const rawSourceRef = typeof props.sourceRef === "string" && props.sourceRef.trim() ? props.sourceRef.trim() : typeof props["data-si-source-ref"] === "string" && props["data-si-source-ref"].trim() ? props["data-si-source-ref"].trim() : inherited.sourceRef;
		const semantic = props.semantic;
		const rawOrigin = semantic && typeof semantic === "object" && semantic.origin && typeof semantic.origin.file === "string" ? semantic.origin : inherited.origin;
		return {
			...rawEntity ? { entity: rawEntity } : {},
			...rawSourceRef ? { sourceRef: rawSourceRef } : {},
			...rawOrigin ? { origin: rawOrigin } : {}
		};
	}
	function extractNodeMask(el) {
		const raw = el.props.mask;
		if (typeof raw === "string") {
			const d = raw.trim();
			return d ? {
				kind: "path",
				d
			} : void 0;
		}
		if (raw && typeof raw === "object" && !Array.isArray(raw)) {
			const obj = raw;
			const d = typeof obj.d === "string" ? obj.d.trim() : "";
			if (!d) return void 0;
			const kind = obj.kind === "alpha" ? "alpha" : "path";
			const fillRule = obj.fillRule === "evenodd" ? "evenodd" : obj.fillRule === "nonzero" ? "nonzero" : void 0;
			return {
				kind,
				d,
				...fillRule ? { fillRule } : {}
			};
		}
	}
	function extractNodeShadow(el) {
		const raw = el.props.shadow;
		if (!raw || typeof raw !== "object" || Array.isArray(raw)) return void 0;
		const obj = raw;
		if (typeof obj.color !== "string") return void 0;
		const color = normalizeColor(obj.color);
		if (!color) return void 0;
		const blur = finite(obj.blur);
		if (blur === void 0 || blur < 0) return void 0;
		const offsetX = finite(obj.offsetX) ?? 0;
		const offsetY = finite(obj.offsetY) ?? 0;
		return {
			color,
			offsetX: round4(offsetX),
			offsetY: round4(offsetY),
			blur: round4(blur),
			...obj.inset === true ? { inset: true } : {}
		};
	}
	function buildOpBase(id, bounds, inherited, localBlendMode, extras) {
		const matrix = cleanMatrix(inherited.matrix);
		const blendMode = localBlendMode ?? inherited.blendMode;
		return {
			id,
			bounds: cleanRect(bounds),
			...matrix ? { matrix } : {},
			opacity: round4(clamp01(inherited.opacity)),
			...blendMode && blendMode !== "normal" ? { blendMode } : {},
			...inherited.clips.length > 0 ? { clips: [...inherited.clips] } : {},
			...inherited.entity ? { entity: inherited.entity } : {},
			...inherited.sourceRef ? { sourceRef: inherited.sourceRef } : {},
			...inherited.origin ? { origin: inherited.origin } : {},
			...inherited.feather !== void 0 && inherited.feather > 0 ? { feather: round4(inherited.feather) } : {},
			...extras?.mask ? { mask: extras.mask } : {},
			...extras?.shadow ? { shadow: extras.shadow } : {}
		};
	}
	function transformClipRect(clip, matrix) {
		if (isIdentityMatrix(matrix)) return {
			x: round4(clip.x),
			y: round4(clip.y),
			width: round4(Math.max(0, clip.width)),
			height: round4(Math.max(0, clip.height)),
			...clip.radius !== void 0 && clip.radius > 0 ? { radius: round4(clip.radius) } : {}
		};
		const corners = [
			{
				x: clip.x,
				y: clip.y
			},
			{
				x: clip.x + clip.width,
				y: clip.y
			},
			{
				x: clip.x,
				y: clip.y + clip.height
			},
			{
				x: clip.x + clip.width,
				y: clip.y + clip.height
			}
		].map((p) => ({
			x: matrix.a * p.x + matrix.c * p.y + matrix.e,
			y: matrix.b * p.x + matrix.d * p.y + matrix.f
		}));
		const minX = Math.min(...corners.map((p) => p.x));
		const minY = Math.min(...corners.map((p) => p.y));
		const maxX = Math.max(...corners.map((p) => p.x));
		const maxY = Math.max(...corners.map((p) => p.y));
		const scaleAvg = (Math.hypot(matrix.a, matrix.b) + Math.hypot(matrix.c, matrix.d)) / 2;
		return {
			x: round4(minX),
			y: round4(minY),
			width: round4(Math.max(0, maxX - minX)),
			height: round4(Math.max(0, maxY - minY)),
			...clip.radius !== void 0 && clip.radius > 0 ? { radius: round4(clip.radius * scaleAvg) } : {}
		};
	}
	function deriveNodeState(el, paint, inherited, pushClip) {
		const box = boxOf(el, inherited);
		const localOpacity = paint.motion ? paint.motion.opacity : paint.opacity ?? 1;
		const nextMatrix = paint.motion ? multiplySceneMatrices(inherited.matrix, motionToMatrix(paint.motion, box)) : inherited.matrix;
		const nextOpacity = clamp01(inherited.opacity * clamp01(localOpacity));
		const nextBlendMode = toDisplayBlendMode(paint.blendMode) ?? inherited.blendMode;
		const nextClips = pushClip ? [...inherited.clips, transformClipRect({
			x: box.x,
			y: box.y,
			width: box.width,
			height: box.height,
			...paint.radius !== void 0 && paint.radius > 0 ? { radius: paint.radius } : {}
		}, nextMatrix)] : inherited.clips;
		const provenance = extractNodeProvenance(el, inherited);
		return {
			matrix: nextMatrix,
			opacity: nextOpacity,
			...nextBlendMode ? { blendMode: nextBlendMode } : {},
			clips: nextClips,
			...inherited.borderOffsetX ? { borderOffsetX: inherited.borderOffsetX } : {},
			...inherited.borderOffsetY ? { borderOffsetY: inherited.borderOffsetY } : {},
			...provenance
		};
	}
	function emitBoxPaint(el, paint, box, nodeState, state) {
		if (nodeState.opacity <= 0) return;
		let fill;
		if (paint.gradient) fill = convertGradient(paint.gradient);
		else if (paint.fill) {
			const color = normalizeColor(paint.fill);
			if (color) fill = {
				kind: "solid",
				color
			};
		}
		let stroke;
		if (paint.border && paint.border.width > 0) {
			const color = normalizeColor(paint.border.color);
			if (color) stroke = {
				color,
				width: round4(paint.border.width)
			};
		}
		if (!fill && !stroke) return;
		const id = allocId(state, preferredNodeId(el), el.type.toLowerCase());
		const mask = extractNodeMask(el);
		const shadow = extractNodeShadow(el);
		state.ops.push({
			...buildOpBase(id, box, nodeState, toDisplayBlendMode(paint.blendMode), {
				mask,
				shadow
			}),
			kind: "rect",
			...fill ? { fill } : {},
			...stroke ? {
				stroke,
				borderBox: true
			} : {},
			...paint.radius !== void 0 && paint.radius > 0 ? { radius: round4(paint.radius) } : {}
		});
	}
	function emitText(el, state, inherited) {
		const paint = resolvePaint(el);
		checkPaintIssues(el, paint, state);
		const box = boxOf(el, inherited);
		const nodeState = deriveNodeState(el, paint, inherited, paint.clip);
		if (nodeState.opacity <= 0) return;
		const type = typographyForPaint(el, state.canvasWidth);
		const rawRuns = Array.isArray(el.props.runs) && el.props.runs.length > 0 ? el.props.runs : void 0;
		const runFullText = rawRuns ? rawRuns.map((r) => typeof r === "string" ? r : typeof r.text === "string" ? r.text : "").join("") : void 0;
		const rawLines = type.lines && type.lines.length > 0 ? type.lines : [runFullText ?? childText(el)];
		const reveal = clampReveal(el.props.reveal);
		const linesText = reveal !== void 0 && reveal < 1 ? sliceStringLinesByReveal(rawLines, reveal) : rawLines;
		const fontStyle = el.props.fontStyle === "italic" ? "italic" : "normal";
		const align = type.textAlign === "center" || type.textAlign === "middle" ? "center" : type.textAlign === "right" || type.textAlign === "end" ? "right" : "left";
		const color = normalizeColor(typeof el.props.color === "string" && isPlainColor(el.props.color) ? el.props.color : "#111827") ?? "#111827";
		const metrics = verticalMetrics(state, type.fontFamily, type.fontSize, type.fontWeight, fontStyle, type.letterSpacing);
		const lineBox = type.lineHeight * type.fontSize;
		const bOffset = baselineOffset(lineBox, metrics.ascent, metrics.descent);
		const measureSegment = (seg, segSize, segWeight, segStyle) => state.measurer ? state.measurer.measure(seg, {
			fontFamily: type.fontFamily,
			fontSize: segSize,
			fontWeight: segWeight,
			fontStyle: segStyle,
			...type.letterSpacing !== void 0 ? { letterSpacing: type.letterSpacing } : {}
		}).width : seg.length * segSize * .55;
		const lines = linesText.map((text, index) => {
			let builtRuns;
			let computedRunWidth;
			if (rawRuns && linesText.length === 1 && index === 0) {
				let remainingChars = reveal !== void 0 && reveal < 1 ? Array.from(text).length : 1e400;
				const tempRuns = [];
				let totalW = 0;
				for (const r of rawRuns) {
					if (remainingChars <= 0) break;
					const rText = typeof r === "string" ? r : typeof r.text === "string" ? r.text : "";
					if (!rText) continue;
					const chars = Array.from(rText);
					const sliced = Number.isFinite(remainingChars) ? chars.slice(0, remainingChars).join("") : rText;
					remainingChars -= chars.length;
					if (!sliced) continue;
					const rColor = typeof r === "object" && typeof r.color === "string" ? normalizeColor(r.color) : void 0;
					const rWeight = typeof r === "object" ? finite(r.weight) ?? finite(r.fontWeight) : void 0;
					const rStyle = typeof r === "object" ? r.italic === true || r.fontStyle === "italic" ? "italic" : r.italic === false || r.fontStyle === "normal" ? "normal" : void 0 : void 0;
					const rSize = typeof r === "object" ? finite(r.size) ?? finite(r.fontSize) : void 0;
					const segW = measureSegment(sliced, rSize ?? type.fontSize, rWeight ?? type.fontWeight, rStyle ?? fontStyle);
					totalW += segW;
					tempRuns.push({
						text: sliced,
						width: segW,
						...rColor ? { color: rColor } : {},
						...rWeight !== void 0 ? { fontWeight: Math.round(rWeight) } : {},
						...rStyle ? { fontStyle: rStyle } : {},
						...rSize !== void 0 ? { fontSize: round4(rSize) } : {}
					});
				}
				computedRunWidth = totalW;
				let cursorX = align === "center" ? box.x + (box.width - totalW) / 2 : align === "right" ? box.x + (box.width - totalW) : box.x;
				builtRuns = tempRuns.map((tr) => {
					const out = {
						text: tr.text,
						x: round4(cursorX),
						width: round4(tr.width),
						...tr.color ? { color: tr.color } : {},
						...tr.fontWeight !== void 0 ? { fontWeight: tr.fontWeight } : {},
						...tr.fontStyle ? { fontStyle: tr.fontStyle } : {},
						...tr.fontSize !== void 0 ? { fontSize: tr.fontSize } : {}
					};
					cursorX += tr.width;
					return out;
				});
			}
			const measuredWidth = computedRunWidth !== void 0 ? computedRunWidth : type.lineWidths?.[index] !== void 0 && text === rawLines[index] ? type.lineWidths[index] : measureSegment(text, type.fontSize, type.fontWeight, fontStyle);
			const x = align === "center" ? box.x + (box.width - measuredWidth) / 2 : align === "right" ? box.x + (box.width - measuredWidth) : box.x;
			const y = box.y + index * lineBox;
			return {
				text,
				x: round4(x),
				y: round4(y),
				baselineY: round4(y + bOffset),
				width: round4(measuredWidth),
				...builtRuns && builtRuns.length > 0 ? { runs: builtRuns } : {}
			};
		});
		const id = allocId(state, preferredNodeId(el), "text");
		const shadow = extractNodeShadow(el);
		state.ops.push({
			...buildOpBase(id, box, nodeState, toDisplayBlendMode(paint.blendMode), { shadow }),
			kind: "text",
			lines,
			fontFamily: type.fontFamily,
			fontSize: round4(type.fontSize),
			fontWeight: Math.round(type.fontWeight),
			fontStyle,
			...type.letterSpacing !== void 0 ? { letterSpacing: round4(type.letterSpacing) } : {},
			lineHeight: round4(type.lineHeight),
			align,
			color,
			metricsExact: type.metricsExact === true
		});
	}
	function emitImage(el, state, inherited) {
		const paint = resolvePaint(el);
		checkPaintIssues(el, paint, state);
		const box = boxOf(el, inherited);
		const radius = paint.radius !== void 0 && paint.radius > 0 ? paint.radius : void 0;
		const nodeState = deriveNodeState(el, paint, inherited, paint.clip);
		if (nodeState.opacity <= 0) return;
		const src = typeof el.props.src === "string" ? el.props.src : typeof el.props.href === "string" ? el.props.href : "";
		if (!src) {
			pushIssue(state, el, "MISSING_IMAGE_SRC", "Image node is missing src");
			return;
		}
		const fit = el.props.fit === "contain" || el.props.fit === "fill" ? el.props.fit : "cover";
		const pixelArt = el.props.pixelArt === true ? true : void 0;
		const id = allocId(state, preferredNodeId(el), "image");
		const mask = extractNodeMask(el);
		const shadow = extractNodeShadow(el);
		state.ops.push({
			...buildOpBase(id, box, nodeState, toDisplayBlendMode(paint.blendMode), {
				mask,
				shadow
			}),
			kind: "image",
			asset: src,
			fit,
			...pixelArt !== void 0 ? { pixelArt } : {},
			...radius !== void 0 ? { radius: round4(radius) } : {}
		});
	}
	function emitVideo(el, state, inherited) {
		if (typeof el.props.html === "string" && el.props.html.length > 0) {
			pushIssue(state, el, "UNSUPPORTED_NODE", "Video with raw html is browser-only and cannot be lowered to DisplayList");
			return;
		}
		const paint = resolvePaint(el);
		checkPaintIssues(el, paint, state);
		const box = boxOf(el, inherited);
		const radius = paint.radius !== void 0 && paint.radius > 0 ? paint.radius : void 0;
		const nodeState = deriveNodeState(el, paint, inherited, paint.clip);
		if (nodeState.opacity <= 0) return;
		const src = typeof el.props.src === "string" ? el.props.src : "";
		if (!src) {
			pushIssue(state, el, "MISSING_VIDEO_SRC", "Video node is missing src");
			return;
		}
		const fit = el.props.fit === "contain" || el.props.fit === "fill" ? el.props.fit : "cover";
		const atSeconds = finite(el.props.at) ?? finite(el.props.start);
		const id = allocId(state, preferredNodeId(el), "video");
		const mask = extractNodeMask(el);
		const shadow = extractNodeShadow(el);
		state.ops.push({
			...buildOpBase(id, box, nodeState, toDisplayBlendMode(paint.blendMode), {
				mask,
				shadow
			}),
			kind: "video",
			asset: src,
			fit,
			...radius !== void 0 ? { radius: round4(radius) } : {},
			...atSeconds !== void 0 ? { atSeconds: round4(atSeconds) } : {}
		});
	}
	function emitCode(el, state, inherited) {
		const paint = resolvePaint(el);
		checkPaintIssues(el, paint, state);
		const box = boxOf(el, inherited);
		const nodeState = deriveNodeState(el, paint, inherited, false);
		if (nodeState.opacity <= 0) return;
		const blendMode = toDisplayBlendMode(paint.blendMode);
		if (!isStructuredCodeProps(el.props)) {
			emitBoxPaint(el, paint, box, nodeState, state);
			return;
		}
		const props = el.props;
		const bg = normalizeColor(props.background) ?? "#1e1e1e";
		const fg = normalizeColor(props.foreground) ?? "#d4d4d4";
		const baseNodeId = preferredNodeId(el);
		const bgId = allocId(state, baseNodeId ? `${baseNodeId}/bg` : void 0, "code-bg");
		let stroke;
		if (paint.border && paint.border.width > 0) {
			const color = normalizeColor(paint.border.color);
			if (color) stroke = {
				color,
				width: round4(paint.border.width)
			};
		}
		state.ops.push({
			...buildOpBase(bgId, box, nodeState, blendMode),
			kind: "rect",
			fill: {
				kind: "solid",
				color: bg
			},
			...stroke ? { stroke } : {},
			...paint.radius !== void 0 && paint.radius > 0 ? { radius: round4(paint.radius) } : {}
		});
		const viewportClip = transformClipRect({
			x: box.x,
			y: box.y,
			width: box.width,
			height: box.height,
			...paint.radius !== void 0 && paint.radius > 0 ? { radius: paint.radius } : {}
		}, nodeState.matrix);
		const cam = props.camera;
		const camX = cam && finite(cam.x) !== void 0 ? cam.x : 0;
		const camY = cam && finite(cam.y) !== void 0 ? cam.y : 0;
		const camZoom = cam && finite(cam.zoom) !== void 0 ? cam.zoom : 1;
		const hasCamera = cam !== void 0 && (camX !== 0 || camY !== 0 || camZoom !== 1);
		const cameraMatrix = hasCamera ? {
			a: camZoom,
			b: 0,
			c: 0,
			d: camZoom,
			e: box.x + camX,
			f: box.y + camY
		} : IDENTITY_MATRIX;
		const childState = {
			...nodeState,
			matrix: multiplySceneMatrices(nodeState.matrix, cameraMatrix),
			clips: [...nodeState.clips, viewportClip]
		};
		const pad = resolvePad(props.pad);
		const originX = (hasCamera ? 0 : box.x) + pad.left;
		const originY = (hasCamera ? 0 : box.y) + pad.top;
		const fontSize = finite(props.fontSize) ?? 14;
		const lineHeight = finite(props.lineHeight) ?? 1.45;
		const fontWeight = Math.round(finite(props.fontWeight) ?? 400);
		const cellWidth = finite(props.cellWidth) ?? fontSize * .6;
		const lineBox = lineHeight * fontSize;
		const metrics = verticalMetrics(state, props.fontFamily, fontSize, fontWeight, "normal", void 0);
		const bOffset = baselineOffset(lineBox, metrics.ascent, metrics.descent);
		const metricsExact = Boolean(state.measurer);
		const measureWidth = (text, weight, style) => state.measurer ? state.measurer.measure(text, {
			fontFamily: props.fontFamily,
			fontSize,
			fontWeight: weight,
			fontStyle: style
		}).width : Array.from(text).length * cellWidth;
		const emitOverlayRect = (r, layer) => {
			const opOpacity = clamp01(childState.opacity * clamp01(r.opacity ?? 1));
			if (opOpacity <= 0) return;
			const opState = {
				...childState,
				opacity: opOpacity
			};
			const rx = originX + r.x;
			const ry = originY + r.y;
			const rw = Math.max(0, r.width);
			const rh = Math.max(0, r.height);
			const fillColor = r.fill ? normalizeColor(r.fill) : void 0;
			const strokeColor = r.stroke ? normalizeColor(r.stroke) : void 0;
			if (fillColor || strokeColor) {
				const rid = allocId(state, r.id ? `${baseNodeId ?? "code"}/${r.id}` : void 0, `code-${layer}-rect`);
				state.ops.push({
					...buildOpBase(rid, {
						x: rx,
						y: ry,
						width: rw,
						height: rh
					}, opState, blendMode),
					kind: "rect",
					...fillColor ? { fill: {
						kind: "solid",
						color: fillColor
					} } : {},
					...strokeColor ? { stroke: {
						color: strokeColor,
						width: round4(r.strokeWidth ?? 1)
					} } : {},
					...r.radius !== void 0 && r.radius > 0 ? { radius: round4(r.radius) } : {}
				});
			}
			if (r.borderLeft && r.borderLeft.width > 0) {
				const bColor = normalizeColor(r.borderLeft.color);
				if (bColor) {
					const bid = allocId(state, void 0, `code-${layer}-border`);
					state.ops.push({
						...buildOpBase(bid, {
							x: rx,
							y: ry,
							width: r.borderLeft.width,
							height: rh
						}, opState, blendMode),
						kind: "rect",
						fill: {
							kind: "solid",
							color: bColor
						}
					});
				}
			}
		};
		const emitOverlayPath = (p, layer) => {
			const d = p.d.trim();
			if (!d) return;
			const opOpacity = clamp01(childState.opacity * clamp01(p.opacity ?? 1));
			if (opOpacity <= 0) return;
			const fillColor = p.fill ? normalizeColor(p.fill) : void 0;
			const strokeColor = p.stroke ? normalizeColor(p.stroke) : void 0;
			if (!fillColor && !strokeColor) return;
			const opState = {
				...childState,
				matrix: originX !== 0 || originY !== 0 ? multiplySceneMatrices(childState.matrix, {
					a: 1,
					b: 0,
					c: 0,
					d: 1,
					e: originX,
					f: originY
				}) : childState.matrix,
				opacity: opOpacity
			};
			const pid = allocId(state, void 0, `code-${layer}-path`);
			state.ops.push({
				...buildOpBase(pid, {
					x: 0,
					y: 0,
					width: props.contentWidth ?? box.width,
					height: props.contentHeight ?? box.height
				}, opState, blendMode),
				kind: "path",
				d,
				...fillColor ? { fill: {
					kind: "solid",
					color: fillColor
				} } : {},
				...strokeColor ? { stroke: {
					color: strokeColor,
					width: round4(p.strokeWidth ?? 1)
				} } : {}
			});
		};
		const allRects = props.rects ?? [];
		for (const r of allRects) if (r.layer !== "over") emitOverlayRect(r, "under");
		const allPaths = props.paths ?? [];
		for (const p of allPaths) if (p.layer !== "over") emitOverlayPath(p, "under");
		if (props.gutter) {
			const gutterWidth = finite(props.gutter.width) ?? 0;
			const gutterFallbackColor = normalizeColor(props.gutter.color) ?? fg;
			for (const cell of props.gutter.cells) {
				if (!cell.text) continue;
				const cellOpacity = clamp01(childState.opacity * clamp01(cell.opacity ?? props.gutter.opacity ?? 1));
				if (cellOpacity <= 0) continue;
				const cellColor = (cell.color ? normalizeColor(cell.color) : void 0) ?? gutterFallbackColor;
				const cellY = originY + cell.y;
				const cellW = Math.max(gutterWidth, measureWidth(cell.text, fontWeight, "normal"));
				const gid = allocId(state, void 0, "code-gutter");
				state.ops.push({
					...buildOpBase(gid, {
						x: originX,
						y: cellY,
						width: cellW,
						height: lineBox
					}, {
						...childState,
						opacity: cellOpacity
					}, blendMode),
					kind: "text",
					lines: [{
						text: cell.text,
						x: round4(originX),
						y: round4(cellY),
						baselineY: round4(cellY + bOffset),
						width: round4(measureWidth(cell.text, fontWeight, "normal"))
					}],
					fontFamily: props.fontFamily,
					fontSize: round4(fontSize),
					fontWeight,
					fontStyle: "normal",
					lineHeight: round4(lineHeight),
					align: "left",
					color: cellColor,
					metricsExact
				});
			}
		}
		if (props.tokens && props.tokens.length > 0) for (const tok of props.tokens) {
			const tokOpacity = clamp01(childState.opacity * clamp01(tok.opacity ?? 1));
			if (tokOpacity <= 0) continue;
			const px = originX + tok.x;
			const py = originY + tok.y;
			const tokWeight = tok.bold ? 700 : fontWeight;
			const tokStyle = tok.italic ? "italic" : "normal";
			const tokW = measureWidth(tok.text, tokWeight, tokStyle);
			const tx = tok.tx ?? 0;
			const ty = tok.ty ?? 0;
			const scale = tok.scale ?? 1;
			let tokMatrix = childState.matrix;
			if (tx !== 0 || ty !== 0 || Math.abs(scale - 1) > 1e-4) {
				const localFlip = {
					a: scale,
					b: 0,
					c: 0,
					d: scale,
					e: px + tx - px * scale,
					f: py + ty - py * scale
				};
				tokMatrix = multiplySceneMatrices(childState.matrix, localFlip);
			}
			const tokState = {
				...childState,
				matrix: tokMatrix,
				opacity: tokOpacity
			};
			if (tok.background) {
				const bgColor = normalizeColor(tok.background);
				if (bgColor) {
					const tbgId = allocId(state, void 0, "code-tok-bg");
					state.ops.push({
						...buildOpBase(tbgId, {
							x: px,
							y: py,
							width: tokW,
							height: lineBox
						}, tokState, blendMode),
						kind: "rect",
						fill: {
							kind: "solid",
							color: bgColor
						}
					});
				}
			}
			if (!tok.text) continue;
			const tokColor = (tok.color ? normalizeColor(tok.color) : void 0) ?? fg;
			const tid = allocId(state, `${baseNodeId ?? "code"}/tok/${tok.id}`, "code-tok");
			state.ops.push({
				...buildOpBase(tid, {
					x: px,
					y: py,
					width: tokW,
					height: lineBox
				}, tokState, blendMode),
				kind: "text",
				lines: [{
					text: tok.text,
					x: round4(px),
					y: round4(py),
					baselineY: round4(py + bOffset),
					width: round4(tokW)
				}],
				fontFamily: props.fontFamily,
				fontSize: round4(fontSize),
				fontWeight: tokWeight,
				fontStyle: tokStyle,
				lineHeight: round4(lineHeight),
				align: "left",
				color: tokColor,
				metricsExact
			});
		}
		else if (props.lines && props.lines.length > 0) {
			const gutterW = finite(props.gutter?.width) ?? 0;
			for (const line of props.lines) {
				const lineOpacity = clamp01(childState.opacity * clamp01(line.opacity ?? 1));
				if (lineOpacity <= 0) continue;
				let cursorX = originX + gutterW;
				const lineY = originY + line.y;
				for (const run of line.runs) {
					const runWeight = run.bold ? 700 : fontWeight;
					const runStyle = run.italic ? "italic" : "normal";
					const runW = measureWidth(run.text, runWeight, runStyle);
					const runOpacity = clamp01(lineOpacity * clamp01(run.opacity ?? 1));
					if (runOpacity > 0) {
						if (run.background) {
							const bgColor = normalizeColor(run.background);
							if (bgColor) {
								const rbgId = allocId(state, void 0, "code-run-bg");
								state.ops.push({
									...buildOpBase(rbgId, {
										x: cursorX,
										y: lineY,
										width: runW,
										height: lineBox
									}, {
										...childState,
										opacity: runOpacity
									}, blendMode),
									kind: "rect",
									fill: {
										kind: "solid",
										color: bgColor
									}
								});
							}
						}
						if (/\S/.test(run.text)) {
							const runColor = (run.color ? normalizeColor(run.color) : void 0) ?? fg;
							const rid = allocId(state, void 0, "code-run");
							state.ops.push({
								...buildOpBase(rid, {
									x: cursorX,
									y: lineY,
									width: runW,
									height: lineBox
								}, {
									...childState,
									opacity: runOpacity
								}, blendMode),
								kind: "text",
								lines: [{
									text: run.text,
									x: round4(cursorX),
									y: round4(lineY),
									baselineY: round4(lineY + bOffset),
									width: round4(runW)
								}],
								fontFamily: props.fontFamily,
								fontSize: round4(fontSize),
								fontWeight: runWeight,
								fontStyle: runStyle,
								lineHeight: round4(lineHeight),
								align: "left",
								color: runColor,
								metricsExact
							});
						}
					}
					cursorX += runW;
				}
			}
		}
		for (const r of allRects) if (r.layer === "over") emitOverlayRect(r, "over");
		for (const p of allPaths) if (p.layer === "over") emitOverlayPath(p, "over");
	}
	function parseUrlRef(value) {
		if (typeof value !== "string") return void 0;
		const trimmed = value.trim();
		const match = trimmed.match(/^url\(\s*#([^)]+)\s*\)$/i);
		if (match) return match[1].trim();
		if (trimmed.startsWith("#")) return void 0;
	}
	function collectVectorDefs(el, defs) {
		for (const child of el.children) {
			if (!isMediaElement(child)) continue;
			if (child.type === "VectorDefs" || child.type === "defs") for (const def of child.children) {
				if (!isMediaElement(def)) continue;
				const id = typeof def.props.id === "string" ? def.props.id : void 0;
				if (!id) continue;
				if (def.type === "VectorLinearGradient" || def.type === "linearGradient") {
					const stops = collectGradientStops(def);
					if (stops.length > 0) defs.paints.set(id, {
						kind: "linearGradient",
						x1: round4(parsePercentOrNumber(def.props.x1, 0)),
						y1: round4(parsePercentOrNumber(def.props.y1, 0)),
						x2: round4(parsePercentOrNumber(def.props.x2, 1)),
						y2: round4(parsePercentOrNumber(def.props.y2, 0)),
						stops
					});
				} else if (def.type === "VectorRadialGradient" || def.type === "radialGradient") {
					const stops = collectGradientStops(def);
					if (stops.length > 0) defs.paints.set(id, {
						kind: "radialGradient",
						cx: round4(parsePercentOrNumber(def.props.cx, .5)),
						cy: round4(parsePercentOrNumber(def.props.cy, .5)),
						r: round4(parsePercentOrNumber(def.props.r, .5)),
						stops
					});
				} else if (def.type === "VectorClip" || def.type === "clipPath") {
					const rect = def.children.find((c) => isMediaElement(c) && (c.type === "rect" || c.type === "VectorRect"));
					if (rect) {
						const rx = finite(rect.props.rx) ?? finite(rect.props.ry);
						defs.clips.set(id, {
							x: round4(finite(rect.props.x) ?? 0),
							y: round4(finite(rect.props.y) ?? 0),
							width: round4(Math.max(0, finite(rect.props.width) ?? 0)),
							height: round4(Math.max(0, finite(rect.props.height) ?? 0)),
							...rx !== void 0 && rx > 0 ? { radius: round4(rx) } : {}
						});
					}
				}
			}
			else collectVectorDefs(child, defs);
		}
	}
	function collectGradientStops(gradEl) {
		const stops = [];
		for (const child of gradEl.children) {
			if (!isMediaElement(child)) continue;
			if (child.type !== "VectorStop" && child.type !== "stop") continue;
			const rawColor = typeof child.props.stopColor === "string" ? child.props.stopColor : typeof child.props["stop-color"] === "string" ? child.props["stop-color"] : void 0;
			if (!rawColor) continue;
			const color = normalizeColor(rawColor, finite(child.props.stopOpacity) ?? finite(child.props["stop-opacity"]));
			if (!color) continue;
			const offset = clamp01(parsePercentOrNumber(child.props.offset, 0));
			stops.push({
				color,
				offset: round4(offset)
			});
		}
		return stops;
	}
	function resolveVectorFill(el, inherited, defs) {
		const rawFill = el.props.fill !== void 0 ? el.props.fill : inherited.vectorPaint?.fill;
		const fillOpacity = finite(el.props.fillOpacity) ?? finite(el.props["fill-opacity"]) ?? inherited.vectorPaint?.fillOpacity;
		if (rawFill === void 0) {
			const color = normalizeColor("#000000", fillOpacity);
			return color ? {
				kind: "solid",
				color
			} : void 0;
		}
		if (typeof rawFill !== "string") return void 0;
		const trimmed = rawFill.trim();
		if (!trimmed || trimmed.toLowerCase() === "none" || trimmed.toLowerCase() === "transparent") return void 0;
		const urlId = parseUrlRef(trimmed);
		if (urlId && defs.paints.has(urlId)) return defs.paints.get(urlId);
		if (defs.paints.has(trimmed)) return defs.paints.get(trimmed);
		const color = normalizeColor(trimmed, fillOpacity);
		return color ? {
			kind: "solid",
			color
		} : void 0;
	}
	function resolveVectorStroke(el, inherited) {
		const rawStroke = el.props.stroke !== void 0 ? el.props.stroke : inherited.vectorPaint?.stroke;
		if (typeof rawStroke !== "string") return void 0;
		const trimmed = rawStroke.trim();
		if (!trimmed || trimmed.toLowerCase() === "none" || trimmed.toLowerCase() === "transparent") return void 0;
		const color = normalizeColor(trimmed, finite(el.props.strokeOpacity) ?? finite(el.props["stroke-opacity"]) ?? inherited.vectorPaint?.strokeOpacity);
		if (!color) return void 0;
		const width = finite(el.props.strokeWidth) ?? finite(el.props["stroke-width"]) ?? inherited.vectorPaint?.strokeWidth ?? 1;
		if (width <= 0) return void 0;
		const cap = el.props.strokeLinecap ?? el.props["stroke-linecap"];
		const join = el.props.strokeLinejoin ?? el.props["stroke-linejoin"];
		const rawDash = el.props.strokeDasharray ?? el.props["stroke-dasharray"];
		let dashArray;
		if (typeof rawDash === "number" && Number.isFinite(rawDash) && rawDash > 0) dashArray = [round4(rawDash)];
		else if (typeof rawDash === "string" && rawDash.trim() && rawDash.trim() !== "none") {
			const parsed = rawDash.trim().split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n) && n >= 0).map(round4);
			if (parsed.length > 0) dashArray = parsed;
		}
		const dashOffset = finite(el.props.strokeDashoffset) ?? finite(el.props["stroke-dashoffset"]);
		return {
			color,
			width: round4(width),
			...cap === "butt" || cap === "round" || cap === "square" ? { lineCap: cap } : {},
			...join === "miter" || join === "round" || join === "bevel" ? { lineJoin: join } : {},
			...dashArray ? { dashArray } : {},
			...dashOffset !== void 0 ? { dashOffset: round4(dashOffset) } : {}
		};
	}
	function parsePointsList(points) {
		if (!points) return [];
		const nums = (typeof points === "string" ? points : formatVectorPoints(points)).trim().split(/[\s,]+/).filter(Boolean).map(Number).filter(Number.isFinite);
		const out = [];
		for (let i = 0; i + 1 < nums.length; i += 2) out.push([nums[i], nums[i + 1]]);
		return out;
	}
	function pointsBounds(pts) {
		if (pts.length === 0) return {
			x: 0,
			y: 0,
			width: 0,
			height: 0
		};
		let minX = 1e400;
		let minY = 1e400;
		let maxX = -1e400;
		let maxY = -1e400;
		for (const [x, y] of pts) {
			if (x < minX) minX = x;
			if (y < minY) minY = y;
			if (x > maxX) maxX = x;
			if (y > maxY) maxY = y;
		}
		return {
			x: minX,
			y: minY,
			width: Math.max(0, maxX - minX),
			height: Math.max(0, maxY - minY)
		};
	}
	function viewBoxMatrix(box, viewBox, fit) {
		if (viewBox.width <= 0 || viewBox.height <= 0 || box.width <= 0 || box.height <= 0) return {
			a: 1,
			b: 0,
			c: 0,
			d: 1,
			e: box.x,
			f: box.y
		};
		const sx = box.width / viewBox.width;
		const sy = box.height / viewBox.height;
		if (fit === "fill") return {
			a: sx,
			b: 0,
			c: 0,
			d: sy,
			e: box.x - viewBox.x * sx,
			f: box.y - viewBox.y * sy
		};
		const scale = fit === "cover" ? Math.max(sx, sy) : Math.min(sx, sy);
		return {
			a: scale,
			b: 0,
			c: 0,
			d: scale,
			e: box.x + (box.width - viewBox.width * scale) / 2 - viewBox.x * scale,
			f: box.y + (box.height - viewBox.height * scale) / 2 - viewBox.y * scale
		};
	}
	function emitVectorNode(el, state, inherited, defs, fallbackId) {
		if (el.props["data-si-hit"] === "1") return;
		if (typeof el.props.style === "string" && /display\s*:\s*none/i.test(el.props.style)) return;
		if (el.type === "VectorDefs" || el.type === "defs") return;
		if (el.type === "Html" || el.type === "Video" || el.type === "Plate") {
			pushIssue(state, el, "UNSUPPORTED_NODE", `${el.type} is browser-only`);
			return;
		}
		if (el.type === "foreignObject") {
			if (fallbackId !== void 0) {
				const fx = finite(el.props.x) ?? 0;
				const fy = finite(el.props.y) ?? 0;
				const fw = finite(el.props.width) ?? 0;
				const fh = finite(el.props.height) ?? 0;
				const childEls = el.children.filter(isMediaElement);
				const unwrapped = childEls.length === 1 && childEls[0].type === "div" ? childEls[0].children.filter(isMediaElement) : childEls;
				if (unwrapped.length === 1 && unwrapped[0].type === "Image") {
					const img = unwrapped[0];
					const asset = typeof img.props.src === "string" ? img.props.src : typeof img.props.href === "string" ? img.props.href : "";
					if (asset) {
						const ix = finite(img.props.x) ?? 0;
						const iy = finite(img.props.y) ?? 0;
						const iw = img.props.width === "fill" ? fw : finite(img.props.width) ?? fw;
						const ih = img.props.height === "fill" ? fh : finite(img.props.height) ?? fh;
						const fit = img.props.fit === "cover" || img.props.fit === "contain" || img.props.fit === "fill" ? img.props.fit : "fill";
						const imgOpacity = clamp01(inherited.opacity * clamp01(finite(img.props.opacity) ?? 1));
						if (imgOpacity > 0) {
							const id = allocId(state, preferredNodeId(img) ?? fallbackId, "image");
							state.ops.push({
								...buildOpBase(id, {
									x: fx + ix,
									y: fy + iy,
									width: iw,
									height: ih
								}, {
									...inherited,
									opacity: imgOpacity
								}),
								kind: "image",
								asset,
								fit,
								...img.props.pixelArt === true ? { pixelArt: true } : {}
							});
						}
						return;
					}
				}
			}
			pushIssue(state, el, "UNSUPPORTED_NODE", `foreignObject is browser-only`);
			return;
		}
		const localOpacity = finite(el.props.opacity) ?? 1;
		const nextOpacity = clamp01(inherited.opacity * clamp01(localOpacity));
		if (nextOpacity <= 0) return;
		const localTransform = parseSvgTransform(el.props.transform);
		const nextMatrix = multiplySceneMatrices(inherited.matrix, localTransform);
		const rawClip = typeof el.props.clip === "string" ? el.props.clip : parseUrlRef(el.props["clip-path"]);
		const nextClips = [...inherited.clips];
		if (rawClip && defs.clips.has(rawClip)) nextClips.push(transformClipRect(defs.clips.get(rawClip), nextMatrix));
		const nextVectorPaint = {
			fill: typeof el.props.fill === "string" ? el.props.fill : inherited.vectorPaint?.fill,
			fillOpacity: finite(el.props.fillOpacity) ?? finite(el.props["fill-opacity"]) ?? inherited.vectorPaint?.fillOpacity,
			stroke: typeof el.props.stroke === "string" ? el.props.stroke : inherited.vectorPaint?.stroke,
			strokeWidth: finite(el.props.strokeWidth) ?? finite(el.props["stroke-width"]) ?? inherited.vectorPaint?.strokeWidth,
			strokeOpacity: finite(el.props.strokeOpacity) ?? finite(el.props["stroke-opacity"]) ?? inherited.vectorPaint?.strokeOpacity
		};
		const nextBlendMode = el.props.blendMode === "normal" || el.props.blendMode === "multiply" || el.props.blendMode === "screen" || el.props.blendMode === "overlay" ? el.props.blendMode : inherited.blendMode;
		const provenance = extractNodeProvenance(el, inherited);
		const localFeather = finite(el.props.feather);
		const nextFeather = localFeather !== void 0 && localFeather > 0 ? localFeather : inherited.feather;
		const nodeState = {
			matrix: nextMatrix,
			opacity: nextOpacity,
			...nextBlendMode ? { blendMode: nextBlendMode } : {},
			clips: nextClips,
			...provenance,
			...nextFeather !== void 0 && nextFeather > 0 ? { feather: nextFeather } : {},
			vectorPaint: nextVectorPaint
		};
		const partId = preferredNodeId(el) ?? fallbackId;
		if (el.type === "VectorGroup" || el.type === "g") {
			const childFallback = typeof el.props["data-si-part"] === "string" ? el.props["data-si-part"] : fallbackId;
			for (const child of el.children) if (isMediaElement(child)) emitVectorNode(child, state, nodeState, defs, childFallback);
			return;
		}
		if (el.type === "VectorViewport" || el.type === "svg") {
			const x = finite(el.props.x) ?? 0;
			const y = finite(el.props.y) ?? 0;
			const w = finite(el.props.width) ?? 0;
			const h = finite(el.props.height) ?? 0;
			const vb = el.props.viewBox;
			const subMatrix = vb && typeof vb === "object" ? viewBoxMatrix({
				x,
				y,
				width: w,
				height: h
			}, {
				x: vb.x ?? 0,
				y: vb.y ?? 0,
				width: vb.width ?? w,
				height: vb.height ?? h
			}, el.props.fit) : {
				a: 1,
				b: 0,
				c: 0,
				d: 1,
				e: x,
				f: y
			};
			const subState = {
				...nodeState,
				matrix: multiplySceneMatrices(nodeState.matrix, subMatrix)
			};
			for (const child of el.children) if (isMediaElement(child)) emitVectorNode(child, state, subState, defs, partId);
			return;
		}
		if (el.type === "VectorRect" || el.type === "rect") {
			const x = finite(el.props.x) ?? 0;
			const y = finite(el.props.y) ?? 0;
			const width = finite(el.props.width) ?? 0;
			const height = finite(el.props.height) ?? 0;
			const radius = finite(el.props.rx) ?? finite(el.props.ry);
			const fill = resolveVectorFill(el, inherited, defs);
			const stroke = resolveVectorStroke(el, inherited);
			if (!fill && !stroke) return;
			const id = allocId(state, partId, "rect");
			state.ops.push({
				...buildOpBase(id, {
					x,
					y,
					width,
					height
				}, nodeState),
				kind: "rect",
				...fill ? { fill } : {},
				...stroke ? { stroke } : {},
				...radius !== void 0 && radius > 0 ? { radius: round4(radius) } : {}
			});
			return;
		}
		if (el.type === "VectorCircle" || el.type === "circle") {
			const cx = finite(el.props.cx) ?? 0;
			const cy = finite(el.props.cy) ?? 0;
			const r = finite(el.props.r) ?? 0;
			const fill = resolveVectorFill(el, inherited, defs);
			const stroke = resolveVectorStroke(el, inherited);
			if (!fill && !stroke) return;
			const id = allocId(state, partId, "ellipse");
			state.ops.push({
				...buildOpBase(id, {
					x: cx - r,
					y: cy - r,
					width: 2 * r,
					height: 2 * r
				}, nodeState),
				kind: "ellipse",
				...fill ? { fill } : {},
				...stroke ? { stroke } : {}
			});
			return;
		}
		if (el.type === "VectorEllipse" || el.type === "ellipse") {
			const cx = finite(el.props.cx) ?? 0;
			const cy = finite(el.props.cy) ?? 0;
			const rx = finite(el.props.rx) ?? 0;
			const ry = finite(el.props.ry) ?? 0;
			const fill = resolveVectorFill(el, inherited, defs);
			const stroke = resolveVectorStroke(el, inherited);
			if (!fill && !stroke) return;
			const id = allocId(state, partId, "ellipse");
			state.ops.push({
				...buildOpBase(id, {
					x: cx - rx,
					y: cy - ry,
					width: 2 * rx,
					height: 2 * ry
				}, nodeState),
				kind: "ellipse",
				...fill ? { fill } : {},
				...stroke ? { stroke } : {}
			});
			return;
		}
		if (el.type === "VectorLine" || el.type === "line") {
			const x1 = finite(el.props.x1) ?? 0;
			const y1 = finite(el.props.y1) ?? 0;
			const x2 = finite(el.props.x2) ?? 0;
			const y2 = finite(el.props.y2) ?? 0;
			const stroke = resolveVectorStroke(el, inherited);
			if (!stroke) return;
			const bounds = pointsBounds([[x1, y1], [x2, y2]]);
			const id = allocId(state, partId, "line");
			state.ops.push({
				...buildOpBase(id, bounds, nodeState),
				kind: "path",
				d: `M ${round4(x1)} ${round4(y1)} L ${round4(x2)} ${round4(y2)}`,
				stroke
			});
			return;
		}
		if (el.type === "VectorPolyline" || el.type === "polyline" || el.type === "VectorPolygon" || el.type === "polygon") {
			const pts = parsePointsList(el.props.points);
			if (pts.length === 0) return;
			const closed = el.type === "VectorPolygon" || el.type === "polygon";
			const d = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${round4(x)} ${round4(y)}`).join(" ") + (closed ? " Z" : "");
			const fill = resolveVectorFill(el, inherited, defs);
			const stroke = resolveVectorStroke(el, inherited);
			if (!fill && !stroke) return;
			const fillRule = el.props.fillRule === "evenodd" || el.props["fill-rule"] === "evenodd" ? "evenodd" : void 0;
			const id = allocId(state, partId, closed ? "polygon" : "polyline");
			state.ops.push({
				...buildOpBase(id, pointsBounds(pts), nodeState),
				kind: "path",
				d,
				...fill ? { fill } : {},
				...fillRule ? { fillRule } : {},
				...stroke ? { stroke } : {}
			});
			return;
		}
		if (el.type === "VectorPath" || el.type === "path") {
			const d = typeof el.props.d === "string" ? el.props.d.trim() : "";
			if (!d) return;
			const fill = resolveVectorFill(el, inherited, defs);
			const stroke = resolveVectorStroke(el, inherited);
			if (!fill && !stroke) return;
			const fillRule = el.props.fillRule === "evenodd" || el.props["fill-rule"] === "evenodd" ? "evenodd" : void 0;
			const rawTrimStart = finite(el.props.trimStart);
			const rawTrimEnd = finite(el.props.trimEnd);
			const rawTrimOffset = finite(el.props.trimOffset);
			const trimStart = rawTrimStart !== void 0 ? round4(clamp01(rawTrimStart)) : void 0;
			const trimEnd = rawTrimEnd !== void 0 ? round4(clamp01(rawTrimEnd)) : void 0;
			const trimOffset = rawTrimOffset !== void 0 ? round4(rawTrimOffset) : void 0;
			const bounds = el.layout ?? {
				x: 0,
				y: 0,
				width: state.canvasWidth,
				height: state.canvasWidth
			};
			const id = allocId(state, partId, "path");
			state.ops.push({
				...buildOpBase(id, bounds, nodeState),
				kind: "path",
				d,
				...fill ? { fill } : {},
				...fillRule ? { fillRule } : {},
				...stroke ? { stroke } : {},
				...trimStart !== void 0 ? { trimStart } : {},
				...trimEnd !== void 0 ? { trimEnd } : {},
				...trimOffset !== void 0 ? { trimOffset } : {}
			});
			return;
		}
		if (el.type === "VectorImage" || el.type === "image" || el.type === "Image") {
			const asset = typeof el.props.href === "string" ? el.props.href : typeof el.props.src === "string" ? el.props.src : "";
			if (!asset) return;
			const x = finite(el.props.x) ?? 0;
			const y = finite(el.props.y) ?? 0;
			const width = finite(el.props.width) ?? 0;
			const height = finite(el.props.height) ?? 0;
			const par = typeof el.props.preserveAspectRatio === "string" ? el.props.preserveAspectRatio : "";
			const fit = el.props.fit === "cover" || el.props.fit === "contain" || el.props.fit === "fill" ? el.props.fit : par === "none" ? "fill" : !par && el.type === "VectorImage" || par.includes("meet") ? "contain" : "cover";
			const pixelArt = el.props.pixelArt === true || el.props.imageRendering === "pixelated" || el.props["image-rendering"] === "pixelated" ? true : void 0;
			const id = allocId(state, partId, "image");
			state.ops.push({
				...buildOpBase(id, {
					x,
					y,
					width,
					height
				}, nodeState),
				kind: "image",
				asset,
				fit,
				...pixelArt !== void 0 ? { pixelArt } : {}
			});
			return;
		}
		if (el.type === "VectorText" || el.type === "text") {
			const text = childText(el);
			const x = finite(el.props.x) ?? 0;
			const baselineY = finite(el.props.y) ?? 0;
			const fontSize = finite(el.props.size) ?? finite(el.props["font-size"]) ?? 16;
			const fontWeight = finite(el.props.weight) ?? finite(el.props["font-weight"]) ?? 400;
			const fontFamily = typeof el.props.family === "string" ? el.props.family : typeof el.props["font-family"] === "string" ? el.props["font-family"] : "Inter, system-ui, sans-serif";
			const fontStyle = el.props.styleName === "italic" || el.props["font-style"] === "italic" ? "italic" : "normal";
			const anchor = el.props.anchor ?? el.props["text-anchor"];
			const align = anchor === "middle" ? "center" : anchor === "end" ? "right" : "left";
			const fillColor = typeof el.props.fill === "string" ? normalizeColor(el.props.fill) : normalizeColor("#000000");
			const width = state.measurer ? state.measurer.measure(text, {
				fontFamily,
				fontSize,
				fontWeight,
				fontStyle
			}).width : text.length * fontSize * .55;
			const lineX = align === "center" ? x - width / 2 : align === "right" ? x - width : x;
			const topY = baselineY - fontSize * .8;
			const id = allocId(state, partId, "vtext");
			state.ops.push({
				...buildOpBase(id, {
					x: lineX,
					y: topY,
					width,
					height: fontSize * 1.2
				}, nodeState),
				kind: "text",
				lines: [{
					text,
					x: round4(lineX),
					y: round4(topY),
					baselineY: round4(baselineY),
					width: round4(width)
				}],
				fontFamily,
				fontSize: round4(fontSize),
				fontWeight: Math.round(fontWeight),
				fontStyle,
				lineHeight: 1.2,
				align,
				color: fillColor ?? "#000000",
				metricsExact: Boolean(state.measurer)
			});
			return;
		}
		for (const child of el.children) if (isMediaElement(child)) emitVectorNode(child, state, nodeState, defs, partId);
	}
	function emitVectorRoot(el, state, inherited) {
		const paint = resolvePaint(el);
		checkPaintIssues(el, paint, state);
		const box = boxOf(el, inherited);
		const nodeState = deriveNodeState(el, paint, inherited, paint.clip);
		if (nodeState.opacity <= 0) return;
		const defs = {
			paints: /* @__PURE__ */ new Map(),
			clips: /* @__PURE__ */ new Map()
		};
		collectVectorDefs(el, defs);
		const vb = el.props.viewBox;
		const vbMatrix = vb && typeof vb === "object" ? viewBoxMatrix(box, vb, el.props.fit) : {
			a: 1,
			b: 0,
			c: 0,
			d: 1,
			e: box.x,
			f: box.y
		};
		const vectorState = {
			...nodeState,
			matrix: multiplySceneMatrices(nodeState.matrix, vbMatrix)
		};
		for (const child of el.children) if (isMediaElement(child)) emitVectorNode(child, state, vectorState, defs);
	}
	function emitNode(el, state, inherited) {
		if (el.type === "Html" || el.type === "Plate" || el.type === "foreignObject") {
			pushIssue(state, el, "UNSUPPORTED_NODE", `${el.type} is browser-only and cannot be lowered to DisplayList`);
			return;
		}
		if (el.type === "Video") {
			emitVideo(el, state, inherited);
			return;
		}
		const className = [el.props.class, el.props.className].filter((v) => typeof v === "string" && v.length > 0);
		if (className.length > 0) pushIssue(state, el, "UNSUPPORTED_CLASSNAME", `className "${className.join(" ")}" requires browser CSS`);
		if (el.type === "Text") {
			emitText(el, state, inherited);
			return;
		}
		if (el.type === "Image") {
			emitImage(el, state, inherited);
			return;
		}
		if (el.type === "Code") {
			emitCode(el, state, inherited);
			return;
		}
		if (el.type === "Vector") {
			emitVectorRoot(el, state, inherited);
			return;
		}
		const paint = resolvePaint(el);
		checkPaintIssues(el, paint, state);
		const box = boxOf(el, inherited);
		const nodeState = deriveNodeState(el, paint, inherited, paint.clip);
		if (nodeState.opacity <= 0) return;
		if (el.type === "Fill" || GROUP_TYPES.has(el.type)) emitBoxPaint(el, paint, box, nodeState, state);
		const borderInset = paint.border && paint.border.width > 0 ? paint.border.width : 0;
		const childState = borderInset > 0 ? {
			...nodeState,
			borderOffsetX: (nodeState.borderOffsetX ?? 0) + borderInset,
			borderOffsetY: (nodeState.borderOffsetY ?? 0) + borderInset
		} : nodeState;
		for (const child of el.children) if (isMediaElement(child)) emitNode(child, state, childState);
	}
	function collectAnchors(snapshots) {
		const anchors = [];
		const seen = /* @__PURE__ */ new Set();
		for (const snapshot of snapshots) {
			const visible = new Set(snapshot.nodes.filter((n) => n.visible && n.opacity > 0).map((n) => n.id));
			for (const instance of snapshot.instances) {
				if (!visible.has(instance.id)) continue;
				const entity = instance.entityId ?? instance.id;
				for (const [name, point] of Object.entries(instance.anchors)) {
					const key = `${entity}\0${name}`;
					if (seen.has(key)) continue;
					seen.add(key);
					anchors.push({
						entity,
						name,
						x: round4(point.x),
						y: round4(point.y)
					});
				}
			}
		}
		return anchors;
	}
	/**
	* Lower a media tree (including spatial Scenes, layout primitives, text, images, and Vector trees)
	* to a canonical, JSON-serializable, cross-OS DisplayList v1 frame.
	*/
	function lowerDisplayList(node, options = {}) {
		const resolved = resolveSceneTree(node);
		const width = finite(resolved.props.width) ?? options.width ?? finite(resolved.layout?.width) ?? 1920;
		const height = finite(resolved.props.height) ?? options.height ?? finite(resolved.layout?.height) ?? 1080;
		const laidOut = layoutTree(resolved, {
			width,
			height,
			...options.measurer !== void 0 ? { measurer: options.measurer } : {}
		});
		const state = {
			canvasWidth: width,
			...options.measurer !== void 0 ? { measurer: options.measurer } : {},
			ops: [],
			issues: [],
			usedIds: /* @__PURE__ */ new Set(),
			seq: 0
		};
		if (typeof options.background === "string" && options.background.trim()) {
			const bgColor = normalizeColor(options.background);
			if (bgColor) state.ops.push({
				id: allocId(state, "__background", "bg"),
				kind: "rect",
				bounds: cleanRect({
					x: 0,
					y: 0,
					width,
					height
				}),
				opacity: 1,
				fill: {
					kind: "solid",
					color: bgColor
				}
			});
			else state.issues.push({
				code: "UNSUPPORTED_BACKGROUND",
				message: `Background "${options.background}" is not a plain color`
			});
		}
		emitNode(laidOut, state, {
			matrix: IDENTITY_MATRIX,
			opacity: 1,
			clips: []
		});
		const snapshots = [];
		if (resolved.sceneSnapshot) snapshots.push(resolved.sceneSnapshot);
		if (resolved.sceneSnapshots) {
			for (const s of resolved.sceneSnapshots) if (!snapshots.includes(s)) snapshots.push(s);
		}
		const frame = {
			kind: DISPLAY_LIST_KIND,
			schemaVersion: 1,
			width: round4(width),
			height: round4(height),
			ops: state.ops,
			anchors: collectAnchors(snapshots),
			issues: state.issues
		};
		if (options.strict && frame.issues.length > 0) {
			const first = frame.issues[0];
			throw new TypeError(`DisplayList lowering failed (${first.code}${first.nodeId ? ` at ${first.nodeId}` : ""}): ${first.message}`);
		}
		return frame;
	}
	//! Compact zero-dependency binary wire codec for DisplayList v1 frames (`SIDL` v1).
	//!
	//! Deduplicates repeated strings (colors, font families, entity IDs, asset keys) into a
	//! UTF-8 string table and encodes coordinates/matrices as little-endian IEEE-754 floats.
	//! Mirrors `DisplayListBinary.swift` and `DisplayListBinary.kt` byte-for-byte.
	const MAGIC_BYTES = [
		83,
		73,
		68,
		76
	];
	const KIND_RECT = 0;
	const KIND_ELLIPSE = 1;
	const KIND_PATH = 2;
	const KIND_IMAGE = 3;
	const KIND_TEXT = 4;
	const KIND_VIDEO = 5;
	const BASE_MATRIX = 1;
	const BASE_OPACITY = 2;
	const BASE_BLEND_MODE = 4;
	const BASE_CLIPS = 8;
	const BASE_ENTITY = 16;
	const BASE_SOURCE_REF = 32;
	const BASE_ORIGIN = 64;
	const BASE_FEATHER = 128;
	const BASE_MASK = 256;
	const BASE_SHADOW = 512;
	const ORIGIN_LINE = 1;
	const ORIGIN_COLUMN = 2;
	const ORIGIN_PATH = 4;
	const ORIGIN_BLOCK_ID = 8;
	const PAINT_SOLID = 1;
	const PAINT_LINEAR = 2;
	const PAINT_RADIAL = 3;
	const BLEND_MODES = [
		"normal",
		"multiply",
		"screen",
		"overlay"
	];
	const LINE_CAPS = [
		"butt",
		"round",
		"square"
	];
	const LINE_JOINS = [
		"miter",
		"round",
		"bevel"
	];
	const IMAGE_FITS = [
		"cover",
		"contain",
		"fill"
	];
	const TEXT_ALIGNS = [
		"left",
		"center",
		"right"
	];
	const nativeEncoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
	typeof TextDecoder !== "undefined" && new TextDecoder();
	function encodeUtf8(str) {
		if (nativeEncoder) return nativeEncoder.encode(str);
		const out = [];
		for (let i = 0; i < str.length; i++) {
			let cp = str.charCodeAt(i);
			if (cp >= 55296 && cp <= 56319 && i + 1 < str.length) {
				const lo = str.charCodeAt(i + 1);
				if (lo >= 56320 && lo <= 57343) {
					cp = 65536 + (cp - 55296 << 10) + (lo - 56320);
					i++;
				}
			}
			if (cp < 128) out.push(cp);
			else if (cp < 2048) out.push(192 | cp >> 6, 128 | cp & 63);
			else if (cp < 65536) out.push(224 | cp >> 12, 128 | cp >> 6 & 63, 128 | cp & 63);
			else out.push(240 | cp >> 18, 128 | cp >> 12 & 63, 128 | cp >> 6 & 63, 128 | cp & 63);
		}
		return new Uint8Array(out);
	}
	var ByteWriter = class {
		buf;
		view;
		pos = 0;
		constructor(initialCapacity = 1024) {
			this.buf = new Uint8Array(initialCapacity);
			this.view = new DataView(this.buf.buffer);
		}
		ensure(extra) {
			const needed = this.pos + extra;
			if (needed <= this.buf.length) return;
			let nextLen = this.buf.length * 2;
			while (nextLen < needed) nextLen *= 2;
			const next = new Uint8Array(nextLen);
			next.set(this.buf.subarray(0, this.pos));
			this.buf = next;
			this.view = new DataView(this.buf.buffer);
		}
		u8(v) {
			this.ensure(1);
			this.buf[this.pos++] = v & 255;
		}
		u16(v) {
			this.ensure(2);
			this.view.setUint16(this.pos, v, true);
			this.pos += 2;
		}
		i32(v) {
			this.ensure(4);
			this.view.setInt32(this.pos, v, true);
			this.pos += 4;
		}
		f64(v) {
			this.ensure(8);
			this.view.setFloat64(this.pos, v, true);
			this.pos += 8;
		}
		varint(v) {
			let n = v >>> 0;
			this.ensure(5);
			while (n >= 128) {
				this.buf[this.pos++] = n & 127 | 128;
				n >>>= 7;
			}
			this.buf[this.pos++] = n;
		}
		bytes(src) {
			this.ensure(src.length);
			this.buf.set(src, this.pos);
			this.pos += src.length;
		}
		finish() {
			return this.buf.slice(0, this.pos);
		}
	};
	var StringTable = class {
		map = /* @__PURE__ */ new Map();
		list = [];
		intern(value) {
			const existing = this.map.get(value);
			if (existing !== void 0) return existing;
			const idx = this.list.length;
			this.map.set(value, idx);
			this.list.push(value);
			return idx;
		}
	};
	function writePaint(w, paint, strings) {
		if (paint.kind === "solid") {
			w.u8(PAINT_SOLID);
			w.varint(strings.intern(paint.color));
			return;
		}
		if (paint.kind === "linearGradient") {
			w.u8(PAINT_LINEAR);
			w.f64(paint.x1);
			w.f64(paint.y1);
			w.f64(paint.x2);
			w.f64(paint.y2);
			w.varint(paint.stops.length);
			for (const stop of paint.stops) {
				w.varint(strings.intern(stop.color));
				w.f64(stop.offset);
			}
			return;
		}
		w.u8(PAINT_RADIAL);
		w.f64(paint.cx);
		w.f64(paint.cy);
		w.f64(paint.r);
		w.varint(paint.stops.length);
		for (const stop of paint.stops) {
			w.varint(strings.intern(stop.color));
			w.f64(stop.offset);
		}
	}
	function writeStroke(w, stroke, strings) {
		w.varint(strings.intern(stroke.color));
		w.f64(stroke.width);
		const capCode = stroke.lineCap ? LINE_CAPS.indexOf(stroke.lineCap) + 1 : 0;
		const joinCode = stroke.lineJoin ? LINE_JOINS.indexOf(stroke.lineJoin) + 1 : 0;
		const hasDash = stroke.dashArray !== void 0 && stroke.dashArray.length > 0;
		const hasOffset = stroke.dashOffset !== void 0;
		const flags = capCode & 3 | (joinCode & 3) << 2 | (hasDash ? 16 : 0) | (hasOffset ? 32 : 0);
		w.u8(flags);
		if (hasDash) {
			w.varint(stroke.dashArray.length);
			for (const d of stroke.dashArray) w.f64(d);
		}
		if (hasOffset) w.f64(stroke.dashOffset);
	}
	/**
	* Encode a canonical `DisplayListFrame` into a compact `SIDL` v1 binary buffer.
	*/
	function encodeDisplayListBinary(frame) {
		const strings = new StringTable();
		const body = new ByteWriter(Math.max(256, frame.ops.length * 48));
		body.varint(frame.ops.length);
		for (const op of frame.ops) {
			const kindCode = op.kind === "rect" ? KIND_RECT : op.kind === "ellipse" ? KIND_ELLIPSE : op.kind === "path" ? KIND_PATH : op.kind === "image" ? KIND_IMAGE : op.kind === "video" ? KIND_VIDEO : KIND_TEXT;
			body.u8(kindCode);
			let baseFlags = 0;
			if (op.matrix) baseFlags |= BASE_MATRIX;
			if (op.opacity !== 1) baseFlags |= BASE_OPACITY;
			if (op.blendMode !== void 0) baseFlags |= BASE_BLEND_MODE;
			if (op.clips && op.clips.length > 0) baseFlags |= BASE_CLIPS;
			if (op.entity !== void 0) baseFlags |= BASE_ENTITY;
			if (op.sourceRef !== void 0) baseFlags |= BASE_SOURCE_REF;
			if (op.origin !== void 0) baseFlags |= BASE_ORIGIN;
			if (op.feather !== void 0) baseFlags |= BASE_FEATHER;
			if (op.mask !== void 0) baseFlags |= BASE_MASK;
			if (op.shadow !== void 0) baseFlags |= BASE_SHADOW;
			body.u16(baseFlags);
			body.varint(strings.intern(op.id));
			body.f64(op.bounds.x);
			body.f64(op.bounds.y);
			body.f64(op.bounds.width);
			body.f64(op.bounds.height);
			if (op.matrix) {
				body.f64(op.matrix.a);
				body.f64(op.matrix.b);
				body.f64(op.matrix.c);
				body.f64(op.matrix.d);
				body.f64(op.matrix.e);
				body.f64(op.matrix.f);
			}
			if (op.opacity !== 1) body.f64(op.opacity);
			if (op.blendMode !== void 0) body.u8(Math.max(0, BLEND_MODES.indexOf(op.blendMode)));
			if (op.clips && op.clips.length > 0) {
				body.varint(op.clips.length);
				for (const clip of op.clips) {
					body.f64(clip.x);
					body.f64(clip.y);
					body.f64(clip.width);
					body.f64(clip.height);
					if (clip.radius !== void 0) {
						body.u8(1);
						body.f64(clip.radius);
					} else body.u8(0);
				}
			}
			if (op.entity !== void 0) body.varint(strings.intern(op.entity));
			if (op.sourceRef !== void 0) body.varint(strings.intern(op.sourceRef));
			if (op.origin !== void 0) {
				let oFlags = 0;
				if (op.origin.line !== void 0) oFlags |= ORIGIN_LINE;
				if (op.origin.column !== void 0) oFlags |= ORIGIN_COLUMN;
				if (op.origin.path !== void 0) oFlags |= ORIGIN_PATH;
				if (op.origin.blockId !== void 0) oFlags |= ORIGIN_BLOCK_ID;
				body.u8(oFlags);
				body.varint(strings.intern(op.origin.file));
				if (op.origin.line !== void 0) body.i32(op.origin.line);
				if (op.origin.column !== void 0) body.i32(op.origin.column);
				if (op.origin.path !== void 0) body.varint(strings.intern(op.origin.path));
				if (op.origin.blockId !== void 0) body.varint(strings.intern(op.origin.blockId));
			}
			if (op.feather !== void 0) body.f64(op.feather);
			if (op.mask !== void 0) {
				let mFlags = 0;
				if (op.mask.kind === "alpha") mFlags |= 1;
				if (op.mask.fillRule !== void 0) {
					mFlags |= 2;
					if (op.mask.fillRule === "evenodd") mFlags |= 4;
				}
				body.u8(mFlags);
				body.varint(strings.intern(op.mask.d));
			}
			if (op.shadow !== void 0) {
				body.u8(op.shadow.inset === true ? 1 : 0);
				body.varint(strings.intern(op.shadow.color));
				body.f64(op.shadow.offsetX);
				body.f64(op.shadow.offsetY);
				body.f64(op.shadow.blur);
			}
			switch (op.kind) {
				case "rect": {
					let f = 0;
					if (op.fill) f |= 1;
					if (op.stroke) f |= 2;
					if (op.radius !== void 0) f |= 4;
					if (op.borderBox === true) f |= 8;
					body.u8(f);
					if (op.fill) writePaint(body, op.fill, strings);
					if (op.stroke) writeStroke(body, op.stroke, strings);
					if (op.radius !== void 0) body.f64(op.radius);
					break;
				}
				case "ellipse": {
					let f = 0;
					if (op.fill) f |= 1;
					if (op.stroke) f |= 2;
					body.u8(f);
					if (op.fill) writePaint(body, op.fill, strings);
					if (op.stroke) writeStroke(body, op.stroke, strings);
					break;
				}
				case "path": {
					let f = 0;
					if (op.fill) f |= 1;
					if (op.fillRule !== void 0) f |= 2;
					if (op.fillRule === "evenodd") f |= 4;
					if (op.stroke) f |= 8;
					if (op.trimStart !== void 0) f |= 16;
					if (op.trimEnd !== void 0) f |= 32;
					if (op.trimOffset !== void 0) f |= 64;
					body.u8(f);
					body.varint(strings.intern(op.d));
					if (op.fill) writePaint(body, op.fill, strings);
					if (op.stroke) writeStroke(body, op.stroke, strings);
					if (op.trimStart !== void 0) body.f64(op.trimStart);
					if (op.trimEnd !== void 0) body.f64(op.trimEnd);
					if (op.trimOffset !== void 0) body.f64(op.trimOffset);
					break;
				}
				case "image": {
					let f = Math.max(0, IMAGE_FITS.indexOf(op.fit)) & 3;
					if (op.pixelArt !== void 0) {
						f |= 4;
						if (op.pixelArt) f |= 8;
					}
					if (op.radius !== void 0) f |= 16;
					body.u8(f);
					body.varint(strings.intern(op.asset));
					if (op.radius !== void 0) body.f64(op.radius);
					break;
				}
				case "text": {
					const alignCode = Math.max(0, TEXT_ALIGNS.indexOf(op.align));
					const hasRuns = op.lines.some((l) => l.runs && l.runs.length > 0);
					let f = (op.fontStyle === "italic" ? 1 : 0) | (alignCode & 3) << 1 | (op.metricsExact ? 8 : 0) | (op.letterSpacing !== void 0 ? 16 : 0) | (hasRuns ? 32 : 0);
					body.u8(f);
					body.varint(strings.intern(op.fontFamily));
					body.f64(op.fontSize);
					body.i32(Math.round(op.fontWeight));
					if (op.letterSpacing !== void 0) body.f64(op.letterSpacing);
					body.f64(op.lineHeight);
					body.varint(strings.intern(op.color));
					body.varint(op.lines.length);
					for (const line of op.lines) {
						body.varint(strings.intern(line.text));
						body.f64(line.x);
						body.f64(line.y);
						body.f64(line.baselineY);
						body.f64(line.width);
						if (hasRuns) {
							const runs = line.runs ?? [];
							body.varint(runs.length);
							for (const run of runs) {
								let rFlags = 0;
								if (run.color !== void 0) rFlags |= 1;
								if (run.fontWeight !== void 0) rFlags |= 2;
								if (run.fontStyle !== void 0) {
									rFlags |= 4;
									if (run.fontStyle === "italic") rFlags |= 8;
								}
								if (run.fontSize !== void 0) rFlags |= 16;
								body.u8(rFlags);
								body.varint(strings.intern(run.text));
								body.f64(run.x);
								body.f64(run.width);
								if (run.color !== void 0) body.varint(strings.intern(run.color));
								if (run.fontWeight !== void 0) body.i32(Math.round(run.fontWeight));
								if (run.fontSize !== void 0) body.f64(run.fontSize);
							}
						}
					}
					break;
				}
				case "video": {
					let f = Math.max(0, IMAGE_FITS.indexOf(op.fit)) & 3;
					if (op.radius !== void 0) f |= 4;
					if (op.atSeconds !== void 0) f |= 8;
					body.u8(f);
					body.varint(strings.intern(op.asset));
					if (op.radius !== void 0) body.f64(op.radius);
					if (op.atSeconds !== void 0) body.f64(op.atSeconds);
					break;
				}
			}
		}
		body.varint(frame.anchors.length);
		for (const anchor of frame.anchors) {
			body.varint(strings.intern(anchor.entity));
			body.varint(strings.intern(anchor.name));
			body.f64(anchor.x);
			body.f64(anchor.y);
		}
		body.varint(frame.issues.length);
		for (const issue of frame.issues) {
			if (issue.nodeId !== void 0) {
				body.u8(1);
				body.varint(strings.intern(issue.nodeId));
			} else body.u8(0);
			body.varint(strings.intern(issue.code));
			body.varint(strings.intern(issue.message));
		}
		const bodyBytes = body.finish();
		const out = new ByteWriter(24 + strings.list.length * 16 + bodyBytes.length);
		for (const b of MAGIC_BYTES) out.u8(b);
		out.u16(1);
		out.u16(0);
		out.f64(frame.width);
		out.f64(frame.height);
		out.varint(strings.list.length);
		for (const str of strings.list) {
			const encoded = encodeUtf8(str);
			out.varint(encoded.length);
			out.bytes(encoded);
		}
		out.bytes(bodyBytes);
		return out.finish();
	}
	//! Which trees (and delivery config) cannot be painted by `lowerSvg`.
	//! Code primitive — lives outside primitives.ts so the browser player graph
	//! can import Html/Image/Video without pulling the lazy `code` capability.
	var require_ed5 = /* @__PURE__ */ __commonJSMin(((exports) => {
		/**
		* Character classes and associated utilities for the 5th edition of XML 1.0.
		*
		* @author Louis-Dominique Dubeau
		* @license MIT
		* @copyright Louis-Dominique Dubeau
		*/
		Object.defineProperty(exports, "__esModule", { value: true });
		exports.CHAR = "	\n\r -퟿-�𐀀-􏿿";
		exports.S = " 	\r\n";
		exports.NAME_START_CHAR = ":A-Z_a-zÀ-ÖØ-öø-˿Ͱ-ͽͿ-῿‌‍⁰-↏Ⰰ-⿯、-퟿豈-﷏ﷰ-�𐀀-󯿿";
		exports.NAME_CHAR = "-" + exports.NAME_START_CHAR + ".0-9·̀-ͯ‿-⁀";
		exports.CHAR_RE = new RegExp("^[" + exports.CHAR + "]$", "u");
		exports.S_RE = new RegExp("^[" + exports.S + "]+$", "u");
		exports.NAME_START_CHAR_RE = new RegExp("^[" + exports.NAME_START_CHAR + "]$", "u");
		exports.NAME_CHAR_RE = new RegExp("^[" + exports.NAME_CHAR + "]$", "u");
		exports.NAME_RE = new RegExp("^[" + exports.NAME_START_CHAR + "][" + exports.NAME_CHAR + "]*$", "u");
		exports.NMTOKEN_RE = new RegExp("^[" + exports.NAME_CHAR + "]+$", "u");
		var TAB = 9;
		var NL = 10;
		var CR = 13;
		var SPACE = 32;
		/** All characters in the ``S`` production. */
		exports.S_LIST = [
			SPACE,
			NL,
			CR,
			TAB
		];
		/**
		* Determines whether a codepoint matches the ``CHAR`` production.
		*
		* @param c The code point.
		*
		* @returns ``true`` if the codepoint matches ``CHAR``.
		*/
		function isChar(c) {
			return c >= SPACE && c <= 55295 || c === NL || c === CR || c === TAB || c >= 57344 && c <= 65533 || c >= 65536 && c <= 1114111;
		}
		exports.isChar = isChar;
		/**
		* Determines whether a codepoint matches the ``S`` (space) production.
		*
		* @param c The code point.
		*
		* @returns ``true`` if the codepoint matches ``S``.
		*/
		function isS(c) {
			return c === SPACE || c === NL || c === CR || c === TAB;
		}
		exports.isS = isS;
		/**
		* Determines whether a codepoint matches the ``NAME_START_CHAR`` production.
		*
		* @param c The code point.
		*
		* @returns ``true`` if the codepoint matches ``NAME_START_CHAR``.
		*/
		function isNameStartChar(c) {
			return c >= 65 && c <= 90 || c >= 97 && c <= 122 || c === 58 || c === 95 || c === 8204 || c === 8205 || c >= 192 && c <= 214 || c >= 216 && c <= 246 || c >= 248 && c <= 767 || c >= 880 && c <= 893 || c >= 895 && c <= 8191 || c >= 8304 && c <= 8591 || c >= 11264 && c <= 12271 || c >= 12289 && c <= 55295 || c >= 63744 && c <= 64975 || c >= 65008 && c <= 65533 || c >= 65536 && c <= 983039;
		}
		exports.isNameStartChar = isNameStartChar;
		/**
		* Determines whether a codepoint matches the ``NAME_CHAR`` production.
		*
		* @param c The code point.
		*
		* @returns ``true`` if the codepoint matches ``NAME_CHAR``.
		*/
		function isNameChar(c) {
			return isNameStartChar(c) || c >= 48 && c <= 57 || c === 45 || c === 46 || c === 183 || c >= 768 && c <= 879 || c >= 8255 && c <= 8256;
		}
		exports.isNameChar = isNameChar;
	}));
	var require_ed2 = /* @__PURE__ */ __commonJSMin(((exports) => {
		/**
		* Character classes and associated utilities for the 2nd edition of XML 1.1.
		*
		* @author Louis-Dominique Dubeau
		* @license MIT
		* @copyright Louis-Dominique Dubeau
		*/
		Object.defineProperty(exports, "__esModule", { value: true });
		exports.CHAR = "-퟿-�𐀀-􏿿";
		exports.RESTRICTED_CHAR = "-\b\v\f---";
		exports.S = " 	\r\n";
		exports.NAME_START_CHAR = ":A-Z_a-zÀ-ÖØ-öø-˿Ͱ-ͽͿ-῿‌‍⁰-↏Ⰰ-⿯、-퟿豈-﷏ﷰ-�𐀀-󯿿";
		exports.NAME_CHAR = "-" + exports.NAME_START_CHAR + ".0-9·̀-ͯ‿-⁀";
		exports.CHAR_RE = new RegExp("^[" + exports.CHAR + "]$", "u");
		exports.RESTRICTED_CHAR_RE = new RegExp("^[" + exports.RESTRICTED_CHAR + "]$", "u");
		exports.S_RE = new RegExp("^[" + exports.S + "]+$", "u");
		exports.NAME_START_CHAR_RE = new RegExp("^[" + exports.NAME_START_CHAR + "]$", "u");
		exports.NAME_CHAR_RE = new RegExp("^[" + exports.NAME_CHAR + "]$", "u");
		exports.NAME_RE = new RegExp("^[" + exports.NAME_START_CHAR + "][" + exports.NAME_CHAR + "]*$", "u");
		exports.NMTOKEN_RE = new RegExp("^[" + exports.NAME_CHAR + "]+$", "u");
		var TAB = 9;
		var NL = 10;
		var CR = 13;
		var SPACE = 32;
		/** All characters in the ``S`` production. */
		exports.S_LIST = [
			SPACE,
			NL,
			CR,
			TAB
		];
		/**
		* Determines whether a codepoint matches the ``CHAR`` production.
		*
		* @param c The code point.
		*
		* @returns ``true`` if the codepoint matches ``CHAR``.
		*/
		function isChar(c) {
			return c >= 1 && c <= 55295 || c >= 57344 && c <= 65533 || c >= 65536 && c <= 1114111;
		}
		exports.isChar = isChar;
		/**
		* Determines whether a codepoint matches the ``RESTRICTED_CHAR`` production.
		*
		* @param c The code point.
		*
		* @returns ``true`` if the codepoint matches ``RESTRICTED_CHAR``.
		*/
		function isRestrictedChar(c) {
			return c >= 1 && c <= 8 || c === 11 || c === 12 || c >= 14 && c <= 31 || c >= 127 && c <= 132 || c >= 134 && c <= 159;
		}
		exports.isRestrictedChar = isRestrictedChar;
		/**
		* Determines whether a codepoint matches the ``CHAR`` production and does not
		* match the ``RESTRICTED_CHAR`` production. ``isCharAndNotRestricted(x)`` is
		* equivalent to ``isChar(x) && !isRestrictedChar(x)``. This function is faster
		* than running the two-call equivalent.
		*
		* @param c The code point.
		*
		* @returns ``true`` if the codepoint matches ``CHAR`` and does not match
		* ``RESTRICTED_CHAR``.
		*/
		function isCharAndNotRestricted(c) {
			return c === 9 || c === 10 || c === 13 || c > 31 && c < 127 || c === 133 || c > 159 && c <= 55295 || c >= 57344 && c <= 65533 || c >= 65536 && c <= 1114111;
		}
		exports.isCharAndNotRestricted = isCharAndNotRestricted;
		/**
		* Determines whether a codepoint matches the ``S`` (space) production.
		*
		* @param c The code point.
		*
		* @returns ``true`` if the codepoint matches ``S``.
		*/
		function isS(c) {
			return c === SPACE || c === NL || c === CR || c === TAB;
		}
		exports.isS = isS;
		/**
		* Determines whether a codepoint matches the ``NAME_START_CHAR`` production.
		*
		* @param c The code point.
		*
		* @returns ``true`` if the codepoint matches ``NAME_START_CHAR``.
		*/
		function isNameStartChar(c) {
			return c >= 65 && c <= 90 || c >= 97 && c <= 122 || c === 58 || c === 95 || c === 8204 || c === 8205 || c >= 192 && c <= 214 || c >= 216 && c <= 246 || c >= 248 && c <= 767 || c >= 880 && c <= 893 || c >= 895 && c <= 8191 || c >= 8304 && c <= 8591 || c >= 11264 && c <= 12271 || c >= 12289 && c <= 55295 || c >= 63744 && c <= 64975 || c >= 65008 && c <= 65533 || c >= 65536 && c <= 983039;
		}
		exports.isNameStartChar = isNameStartChar;
		/**
		* Determines whether a codepoint matches the ``NAME_CHAR`` production.
		*
		* @param c The code point.
		*
		* @returns ``true`` if the codepoint matches ``NAME_CHAR``.
		*/
		function isNameChar(c) {
			return isNameStartChar(c) || c >= 48 && c <= 57 || c === 45 || c === 46 || c === 183 || c >= 768 && c <= 879 || c >= 8255 && c <= 8256;
		}
		exports.isNameChar = isNameChar;
	}));
	var require_ed3 = /* @__PURE__ */ __commonJSMin(((exports) => {
		/**
		* Character class utilities for XML NS 1.0 edition 3.
		*
		* @author Louis-Dominique Dubeau
		* @license MIT
		* @copyright Louis-Dominique Dubeau
		*/
		Object.defineProperty(exports, "__esModule", { value: true });
		exports.NC_NAME_START_CHAR = "A-Z_a-zÀ-ÖØ-öø-˿Ͱ-ͽͿ-῿‌-‍⁰-↏Ⰰ-⿯、-퟿豈-﷏ﷰ-�𐀀-󯿿";
		exports.NC_NAME_CHAR = "-" + exports.NC_NAME_START_CHAR + ".0-9·̀-ͯ‿-⁀";
		exports.NC_NAME_START_CHAR_RE = new RegExp("^[" + exports.NC_NAME_START_CHAR + "]$", "u");
		exports.NC_NAME_CHAR_RE = new RegExp("^[" + exports.NC_NAME_CHAR + "]$", "u");
		exports.NC_NAME_RE = new RegExp("^[" + exports.NC_NAME_START_CHAR + "][" + exports.NC_NAME_CHAR + "]*$", "u");
		/**
		* Determines whether a codepoint matches [[NC_NAME_START_CHAR]].
		*
		* @param c The code point.
		*
		* @returns ``true`` if the codepoint matches.
		*/
		function isNCNameStartChar(c) {
			return c >= 65 && c <= 90 || c === 95 || c >= 97 && c <= 122 || c >= 192 && c <= 214 || c >= 216 && c <= 246 || c >= 248 && c <= 767 || c >= 880 && c <= 893 || c >= 895 && c <= 8191 || c >= 8204 && c <= 8205 || c >= 8304 && c <= 8591 || c >= 11264 && c <= 12271 || c >= 12289 && c <= 55295 || c >= 63744 && c <= 64975 || c >= 65008 && c <= 65533 || c >= 65536 && c <= 983039;
		}
		exports.isNCNameStartChar = isNCNameStartChar;
		/**
		* Determines whether a codepoint matches [[NC_NAME_CHAR]].
		*
		* @param c The code point.
		*
		* @returns ``true`` if the codepoint matches.
		*/
		function isNCNameChar(c) {
			return isNCNameStartChar(c) || c === 45 || c === 46 || c >= 48 && c <= 57 || c === 183 || c >= 768 && c <= 879 || c >= 8255 && c <= 8256;
		}
		exports.isNCNameChar = isNCNameChar;
	}));
	(/* @__PURE__ */ __commonJSMin(((exports) => {
		Object.defineProperty(exports, "__esModule", { value: true });
		exports.SaxesParser = exports.EVENTS = void 0;
		const ed5 = require_ed5();
		const ed2 = require_ed2();
		const NSed3 = require_ed3();
		var isS = ed5.isS;
		var isChar10 = ed5.isChar;
		var isNameStartChar = ed5.isNameStartChar;
		var isNameChar = ed5.isNameChar;
		var S_LIST = ed5.S_LIST;
		var NAME_RE = ed5.NAME_RE;
		var isChar11 = ed2.isChar;
		var isNCNameStartChar = NSed3.isNCNameStartChar;
		var isNCNameChar = NSed3.isNCNameChar;
		var NC_NAME_RE = NSed3.NC_NAME_RE;
		const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
		const XMLNS_NAMESPACE = "http://www.w3.org/2000/xmlns/";
		const rootNS = {
			__proto__: null,
			xml: XML_NAMESPACE,
			xmlns: XMLNS_NAMESPACE
		};
		const XML_ENTITIES = {
			__proto__: null,
			amp: "&",
			gt: ">",
			lt: "<",
			quot: "\"",
			apos: "'"
		};
		const EOC = -1;
		const NL_LIKE = -2;
		const S_BEGIN = 0;
		const S_BEGIN_WHITESPACE = 1;
		const S_DOCTYPE = 2;
		const S_DOCTYPE_QUOTE = 3;
		const S_DTD = 4;
		const S_DTD_QUOTED = 5;
		const S_DTD_OPEN_WAKA = 6;
		const S_DTD_OPEN_WAKA_BANG = 7;
		const S_DTD_COMMENT = 8;
		const S_DTD_COMMENT_ENDING = 9;
		const S_DTD_COMMENT_ENDED = 10;
		const S_DTD_PI = 11;
		const S_DTD_PI_ENDING = 12;
		const S_TEXT = 13;
		const S_ENTITY = 14;
		const S_OPEN_WAKA = 15;
		const S_OPEN_WAKA_BANG = 16;
		const S_COMMENT = 17;
		const S_COMMENT_ENDING = 18;
		const S_COMMENT_ENDED = 19;
		const S_CDATA = 20;
		const S_CDATA_ENDING = 21;
		const S_CDATA_ENDING_2 = 22;
		const S_PI_FIRST_CHAR = 23;
		const S_PI_REST = 24;
		const S_PI_BODY = 25;
		const S_PI_ENDING = 26;
		const S_XML_DECL_NAME_START = 27;
		const S_XML_DECL_NAME = 28;
		const S_XML_DECL_EQ = 29;
		const S_XML_DECL_VALUE_START = 30;
		const S_XML_DECL_VALUE = 31;
		const S_XML_DECL_SEPARATOR = 32;
		const S_XML_DECL_ENDING = 33;
		const S_OPEN_TAG = 34;
		const S_OPEN_TAG_SLASH = 35;
		const S_ATTRIB = 36;
		const S_ATTRIB_NAME = 37;
		const S_ATTRIB_NAME_SAW_WHITE = 38;
		const S_ATTRIB_VALUE = 39;
		const S_ATTRIB_VALUE_QUOTED = 40;
		const S_ATTRIB_VALUE_CLOSED = 41;
		const S_ATTRIB_VALUE_UNQUOTED = 42;
		const S_CLOSE_TAG = 43;
		const S_CLOSE_TAG_SAW_WHITE = 44;
		const TAB = 9;
		const NL = 10;
		const CR = 13;
		const SPACE = 32;
		const BANG = 33;
		const DQUOTE = 34;
		const AMP = 38;
		const SQUOTE = 39;
		const MINUS = 45;
		const FORWARD_SLASH = 47;
		const SEMICOLON = 59;
		const LESS = 60;
		const EQUAL = 61;
		const GREATER = 62;
		const QUESTION = 63;
		const OPEN_BRACKET = 91;
		const CLOSE_BRACKET = 93;
		const NEL = 133;
		const LS = 8232;
		const isQuote = (c) => c === DQUOTE || c === SQUOTE;
		const QUOTES = [DQUOTE, SQUOTE];
		const DOCTYPE_TERMINATOR = [
			...QUOTES,
			OPEN_BRACKET,
			GREATER
		];
		const DTD_TERMINATOR = [
			...QUOTES,
			LESS,
			CLOSE_BRACKET
		];
		const XML_DECL_NAME_TERMINATOR = [
			EQUAL,
			QUESTION,
			...S_LIST
		];
		const ATTRIB_VALUE_UNQUOTED_TERMINATOR = [
			...S_LIST,
			GREATER,
			AMP,
			LESS
		];
		function nsPairCheck(parser, prefix, uri) {
			switch (prefix) {
				case "xml":
					if (uri !== XML_NAMESPACE) parser.fail(`xml prefix must be bound to ${XML_NAMESPACE}.`);
					break;
				case "xmlns": if (uri !== XMLNS_NAMESPACE) parser.fail(`xmlns prefix must be bound to ${XMLNS_NAMESPACE}.`);
			}
			switch (uri) {
				case XMLNS_NAMESPACE:
					parser.fail(prefix === "" ? `the default namespace may not be set to ${uri}.` : `may not assign a prefix (even "xmlns") to the URI \
${XMLNS_NAMESPACE}.`);
					break;
				case XML_NAMESPACE: switch (prefix) {
					case "xml": break;
					case "":
						parser.fail(`the default namespace may not be set to ${uri}.`);
						break;
					default: parser.fail("may not assign the xml namespace to another prefix.");
				}
			}
		}
		function nsMappingCheck(parser, mapping) {
			for (const local of Object.keys(mapping)) nsPairCheck(parser, local, mapping[local]);
		}
		const isNCName = (name) => NC_NAME_RE.test(name);
		const isName = (name) => NAME_RE.test(name);
		const FORBIDDEN_START = 0;
		const FORBIDDEN_BRACKET = 1;
		const FORBIDDEN_BRACKET_BRACKET = 2;
		/**
		* The list of supported events.
		*/
		exports.EVENTS = [
			"xmldecl",
			"text",
			"processinginstruction",
			"doctype",
			"comment",
			"opentagstart",
			"attribute",
			"opentag",
			"closetag",
			"cdata",
			"error",
			"end",
			"ready"
		];
		const EVENT_NAME_TO_HANDLER_NAME = {
			xmldecl: "xmldeclHandler",
			text: "textHandler",
			processinginstruction: "piHandler",
			doctype: "doctypeHandler",
			comment: "commentHandler",
			opentagstart: "openTagStartHandler",
			attribute: "attributeHandler",
			opentag: "openTagHandler",
			closetag: "closeTagHandler",
			cdata: "cdataHandler",
			error: "errorHandler",
			end: "endHandler",
			ready: "readyHandler"
		};
		var SaxesParser = class {
			/**
			* @param opt The parser options.
			*/
			constructor(opt) {
				this.opt = opt !== null && opt !== void 0 ? opt : {};
				this.fragmentOpt = !!this.opt.fragment;
				const xmlnsOpt = this.xmlnsOpt = !!this.opt.xmlns;
				this.trackPosition = this.opt.position !== false;
				this.fileName = this.opt.fileName;
				if (xmlnsOpt) {
					this.nameStartCheck = isNCNameStartChar;
					this.nameCheck = isNCNameChar;
					this.isName = isNCName;
					this.processAttribs = this.processAttribsNS;
					this.pushAttrib = this.pushAttribNS;
					this.ns = Object.assign({ __proto__: null }, rootNS);
					const additional = this.opt.additionalNamespaces;
					if (additional != null) {
						nsMappingCheck(this, additional);
						Object.assign(this.ns, additional);
					}
				} else {
					this.nameStartCheck = isNameStartChar;
					this.nameCheck = isNameChar;
					this.isName = isName;
					this.processAttribs = this.processAttribsPlain;
					this.pushAttrib = this.pushAttribPlain;
				}
				this.stateTable = [
					this.sBegin,
					this.sBeginWhitespace,
					this.sDoctype,
					this.sDoctypeQuote,
					this.sDTD,
					this.sDTDQuoted,
					this.sDTDOpenWaka,
					this.sDTDOpenWakaBang,
					this.sDTDComment,
					this.sDTDCommentEnding,
					this.sDTDCommentEnded,
					this.sDTDPI,
					this.sDTDPIEnding,
					this.sText,
					this.sEntity,
					this.sOpenWaka,
					this.sOpenWakaBang,
					this.sComment,
					this.sCommentEnding,
					this.sCommentEnded,
					this.sCData,
					this.sCDataEnding,
					this.sCDataEnding2,
					this.sPIFirstChar,
					this.sPIRest,
					this.sPIBody,
					this.sPIEnding,
					this.sXMLDeclNameStart,
					this.sXMLDeclName,
					this.sXMLDeclEq,
					this.sXMLDeclValueStart,
					this.sXMLDeclValue,
					this.sXMLDeclSeparator,
					this.sXMLDeclEnding,
					this.sOpenTag,
					this.sOpenTagSlash,
					this.sAttrib,
					this.sAttribName,
					this.sAttribNameSawWhite,
					this.sAttribValue,
					this.sAttribValueQuoted,
					this.sAttribValueClosed,
					this.sAttribValueUnquoted,
					this.sCloseTag,
					this.sCloseTagSawWhite
				];
				this._init();
			}
			/**
			* Indicates whether or not the parser is closed. If ``true``, wait for
			* the ``ready`` event to write again.
			*/
			get closed() {
				return this._closed;
			}
			_init() {
				var _a;
				this.openWakaBang = "";
				this.text = "";
				this.name = "";
				this.piTarget = "";
				this.entity = "";
				this.q = null;
				this.tags = [];
				this.tag = null;
				this.topNS = null;
				this.chunk = "";
				this.chunkPosition = 0;
				this.i = 0;
				this.prevI = 0;
				this.carriedFromPrevious = void 0;
				this.forbiddenState = FORBIDDEN_START;
				this.attribList = [];
				const { fragmentOpt } = this;
				this.state = fragmentOpt ? S_TEXT : S_BEGIN;
				this.reportedTextBeforeRoot = this.reportedTextAfterRoot = this.closedRoot = this.sawRoot = fragmentOpt;
				this.xmlDeclPossible = !fragmentOpt;
				this.xmlDeclExpects = ["version"];
				this.entityReturnState = void 0;
				let { defaultXMLVersion } = this.opt;
				if (defaultXMLVersion === void 0) {
					if (this.opt.forceXMLVersion === true) throw new Error("forceXMLVersion set but defaultXMLVersion is not set");
					defaultXMLVersion = "1.0";
				}
				this.setXMLVersion(defaultXMLVersion);
				this.positionAtNewLine = 0;
				this.doctype = false;
				this._closed = false;
				this.xmlDecl = {
					version: void 0,
					encoding: void 0,
					standalone: void 0
				};
				this.line = 1;
				this.column = 0;
				this.ENTITIES = Object.create(XML_ENTITIES);
				(_a = this.readyHandler) === null || _a === void 0 || _a.call(this);
			}
			/**
			* The stream position the parser is currently looking at. This field is
			* zero-based.
			*
			* This field is not based on counting Unicode characters but is to be
			* interpreted as a plain index into a JavaScript string.
			*/
			get position() {
				return this.chunkPosition + this.i;
			}
			/**
			* The column number of the next character to be read by the parser.  *
			* This field is zero-based. (The first column in a line is 0.)
			*
			* This field reports the index at which the next character would be in the
			* line if the line were represented as a JavaScript string.  Note that this
			* *can* be different to a count based on the number of *Unicode characters*
			* due to how JavaScript handles astral plane characters.
			*
			* See [[column]] for a number that corresponds to a count of Unicode
			* characters.
			*/
			get columnIndex() {
				return this.position - this.positionAtNewLine;
			}
			/**
			* Set an event listener on an event. The parser supports one handler per
			* event type. If you try to set an event handler over an existing handler,
			* the old handler is silently overwritten.
			*
			* @param name The event to listen to.
			*
			* @param handler The handler to set.
			*/
			on(name, handler) {
				this[EVENT_NAME_TO_HANDLER_NAME[name]] = handler;
			}
			/**
			* Unset an event handler.
			*
			* @parma name The event to stop listening to.
			*/
			off(name) {
				this[EVENT_NAME_TO_HANDLER_NAME[name]] = void 0;
			}
			/**
			* Make an error object. The error object will have a message that contains
			* the ``fileName`` option passed at the creation of the parser. If position
			* tracking was turned on, it will also have line and column number
			* information.
			*
			* @param message The message describing the error to report.
			*
			* @returns An error object with a properly formatted message.
			*/
			makeError(message) {
				var _a;
				let msg = (_a = this.fileName) !== null && _a !== void 0 ? _a : "";
				if (this.trackPosition) {
					if (msg.length > 0) msg += ":";
					msg += `${this.line}:${this.column}`;
				}
				if (msg.length > 0) msg += ": ";
				return new Error(msg + message);
			}
			/**
			* Report a parsing error. This method is made public so that client code may
			* check for issues that are outside the scope of this project and can report
			* errors.
			*
			* @param message The error to report.
			*
			* @returns this
			*/
			fail(message) {
				const err = this.makeError(message);
				const handler = this.errorHandler;
				if (handler === void 0) throw err;
				else handler(err);
				return this;
			}
			/**
			* Write a XML data to the parser.
			*
			* @param chunk The XML data to write.
			*
			* @returns this
			*/
			write(chunk) {
				if (this.closed) return this.fail("cannot write after close; assign an onready handler.");
				let end = false;
				if (chunk === null) {
					end = true;
					chunk = "";
				} else if (typeof chunk === "object") chunk = chunk.toString();
				if (this.carriedFromPrevious !== void 0) {
					chunk = `${this.carriedFromPrevious}${chunk}`;
					this.carriedFromPrevious = void 0;
				}
				let limit = chunk.length;
				const lastCode = chunk.charCodeAt(limit - 1);
				if (!end && (lastCode === CR || lastCode >= 55296 && lastCode <= 56319)) {
					this.carriedFromPrevious = chunk[limit - 1];
					limit--;
					chunk = chunk.slice(0, limit);
				}
				const { stateTable } = this;
				this.chunk = chunk;
				this.i = 0;
				while (this.i < limit) stateTable[this.state].call(this);
				this.chunkPosition += limit;
				return end ? this.end() : this;
			}
			/**
			* Close the current stream. Perform final well-formedness checks and reset
			* the parser tstate.
			*
			* @returns this
			*/
			close() {
				return this.write(null);
			}
			/**
			* Get a single code point out of the current chunk. This updates the current
			* position if we do position tracking.
			*
			* This is the algorithm to use for XML 1.0.
			*
			* @returns The character read.
			*/
			getCode10() {
				const { chunk, i } = this;
				this.prevI = i;
				this.i = i + 1;
				if (i >= chunk.length) return EOC;
				const code = chunk.charCodeAt(i);
				this.column++;
				if (code < 55296) {
					if (code >= SPACE || code === TAB) return code;
					switch (code) {
						case NL:
							this.line++;
							this.column = 0;
							this.positionAtNewLine = this.position;
							return NL;
						case CR:
							if (chunk.charCodeAt(i + 1) === NL) this.i = i + 2;
							this.line++;
							this.column = 0;
							this.positionAtNewLine = this.position;
							return NL_LIKE;
						default:
							this.fail("disallowed character.");
							return code;
					}
				}
				if (code > 56319) {
					if (!(code >= 57344 && code <= 65533)) this.fail("disallowed character.");
					return code;
				}
				const final = 65536 + (code - 55296) * 1024 + (chunk.charCodeAt(i + 1) - 56320);
				this.i = i + 2;
				if (final > 1114111) this.fail("disallowed character.");
				return final;
			}
			/**
			* Get a single code point out of the current chunk. This updates the current
			* position if we do position tracking.
			*
			* This is the algorithm to use for XML 1.1.
			*
			* @returns {number} The character read.
			*/
			getCode11() {
				const { chunk, i } = this;
				this.prevI = i;
				this.i = i + 1;
				if (i >= chunk.length) return EOC;
				const code = chunk.charCodeAt(i);
				this.column++;
				if (code < 55296) {
					if (code > 31 && code < 127 || code > 159 && code !== LS || code === TAB) return code;
					switch (code) {
						case NL:
							this.line++;
							this.column = 0;
							this.positionAtNewLine = this.position;
							return NL;
						case CR: {
							const next = chunk.charCodeAt(i + 1);
							if (next === NL || next === NEL) this.i = i + 2;
						}
						case NEL:
						case LS:
							this.line++;
							this.column = 0;
							this.positionAtNewLine = this.position;
							return NL_LIKE;
						default:
							this.fail("disallowed character.");
							return code;
					}
				}
				if (code > 56319) {
					if (!(code >= 57344 && code <= 65533)) this.fail("disallowed character.");
					return code;
				}
				const final = 65536 + (code - 55296) * 1024 + (chunk.charCodeAt(i + 1) - 56320);
				this.i = i + 2;
				if (final > 1114111) this.fail("disallowed character.");
				return final;
			}
			/**
			* Like ``getCode`` but with the return value normalized so that ``NL`` is
			* returned for ``NL_LIKE``.
			*/
			getCodeNorm() {
				const c = this.getCode();
				return c === NL_LIKE ? NL : c;
			}
			unget() {
				this.i = this.prevI;
				this.column--;
			}
			/**
			* Capture characters into a buffer until encountering one of a set of
			* characters.
			*
			* @param chars An array of codepoints. Encountering a character in the array
			* ends the capture. (``chars`` may safely contain ``NL``.)
			*
			* @return The character code that made the capture end, or ``EOC`` if we hit
			* the end of the chunk. The return value cannot be NL_LIKE: NL is returned
			* instead.
			*/
			captureTo(chars) {
				let { i: start } = this;
				const { chunk } = this;
				while (true) {
					const c = this.getCode();
					const isNLLike = c === NL_LIKE;
					const final = isNLLike ? NL : c;
					if (final === EOC || chars.includes(final)) {
						this.text += chunk.slice(start, this.prevI);
						return final;
					}
					if (isNLLike) {
						this.text += `${chunk.slice(start, this.prevI)}\n`;
						start = this.i;
					}
				}
			}
			/**
			* Capture characters into a buffer until encountering a character.
			*
			* @param char The codepoint that ends the capture. **NOTE ``char`` MAY NOT
			* CONTAIN ``NL``.** Passing ``NL`` will result in buggy behavior.
			*
			* @return ``true`` if we ran into the character. Otherwise, we ran into the
			* end of the current chunk.
			*/
			captureToChar(char) {
				let { i: start } = this;
				const { chunk } = this;
				while (true) {
					let c = this.getCode();
					switch (c) {
						case NL_LIKE:
							this.text += `${chunk.slice(start, this.prevI)}\n`;
							start = this.i;
							c = NL;
							break;
						case EOC:
							this.text += chunk.slice(start);
							return false;
					}
					if (c === char) {
						this.text += chunk.slice(start, this.prevI);
						return true;
					}
				}
			}
			/**
			* Capture characters that satisfy ``isNameChar`` into the ``name`` field of
			* this parser.
			*
			* @return The character code that made the test fail, or ``EOC`` if we hit
			* the end of the chunk. The return value cannot be NL_LIKE: NL is returned
			* instead.
			*/
			captureNameChars() {
				const { chunk, i: start } = this;
				while (true) {
					const c = this.getCode();
					if (c === EOC) {
						this.name += chunk.slice(start);
						return EOC;
					}
					if (!isNameChar(c)) {
						this.name += chunk.slice(start, this.prevI);
						return c === NL_LIKE ? NL : c;
					}
				}
			}
			/**
			* Skip white spaces.
			*
			* @return The character that ended the skip, or ``EOC`` if we hit
			* the end of the chunk. The return value cannot be NL_LIKE: NL is returned
			* instead.
			*/
			skipSpaces() {
				while (true) {
					const c = this.getCodeNorm();
					if (c === EOC || !isS(c)) return c;
				}
			}
			setXMLVersion(version) {
				this.currentXMLVersion = version;
				if (version === "1.0") {
					this.isChar = isChar10;
					this.getCode = this.getCode10;
				} else {
					this.isChar = isChar11;
					this.getCode = this.getCode11;
				}
			}
			sBegin() {
				if (this.chunk.charCodeAt(0) === 65279) {
					this.i++;
					this.column++;
				}
				this.state = S_BEGIN_WHITESPACE;
			}
			sBeginWhitespace() {
				const iBefore = this.i;
				const c = this.skipSpaces();
				if (this.prevI !== iBefore) this.xmlDeclPossible = false;
				switch (c) {
					case LESS:
						this.state = S_OPEN_WAKA;
						if (this.text.length !== 0) throw new Error("no-empty text at start");
						break;
					case EOC: break;
					default:
						this.unget();
						this.state = S_TEXT;
						this.xmlDeclPossible = false;
				}
			}
			sDoctype() {
				var _a;
				const c = this.captureTo(DOCTYPE_TERMINATOR);
				switch (c) {
					case GREATER:
						(_a = this.doctypeHandler) === null || _a === void 0 || _a.call(this, this.text);
						this.text = "";
						this.state = S_TEXT;
						this.doctype = true;
						break;
					case EOC: break;
					default:
						this.text += String.fromCodePoint(c);
						if (c === OPEN_BRACKET) this.state = S_DTD;
						else if (isQuote(c)) {
							this.state = S_DOCTYPE_QUOTE;
							this.q = c;
						}
				}
			}
			sDoctypeQuote() {
				const q = this.q;
				if (this.captureToChar(q)) {
					this.text += String.fromCodePoint(q);
					this.q = null;
					this.state = S_DOCTYPE;
				}
			}
			sDTD() {
				const c = this.captureTo(DTD_TERMINATOR);
				if (c === EOC) return;
				this.text += String.fromCodePoint(c);
				if (c === CLOSE_BRACKET) this.state = S_DOCTYPE;
				else if (c === LESS) this.state = S_DTD_OPEN_WAKA;
				else if (isQuote(c)) {
					this.state = S_DTD_QUOTED;
					this.q = c;
				}
			}
			sDTDQuoted() {
				const q = this.q;
				if (this.captureToChar(q)) {
					this.text += String.fromCodePoint(q);
					this.state = S_DTD;
					this.q = null;
				}
			}
			sDTDOpenWaka() {
				const c = this.getCodeNorm();
				this.text += String.fromCodePoint(c);
				switch (c) {
					case BANG:
						this.state = S_DTD_OPEN_WAKA_BANG;
						this.openWakaBang = "";
						break;
					case QUESTION:
						this.state = S_DTD_PI;
						break;
					default: this.state = S_DTD;
				}
			}
			sDTDOpenWakaBang() {
				const char = String.fromCodePoint(this.getCodeNorm());
				const owb = this.openWakaBang += char;
				this.text += char;
				if (owb !== "-") {
					this.state = owb === "--" ? S_DTD_COMMENT : S_DTD;
					this.openWakaBang = "";
				}
			}
			sDTDComment() {
				if (this.captureToChar(MINUS)) {
					this.text += "-";
					this.state = S_DTD_COMMENT_ENDING;
				}
			}
			sDTDCommentEnding() {
				const c = this.getCodeNorm();
				this.text += String.fromCodePoint(c);
				this.state = c === MINUS ? S_DTD_COMMENT_ENDED : S_DTD_COMMENT;
			}
			sDTDCommentEnded() {
				const c = this.getCodeNorm();
				this.text += String.fromCodePoint(c);
				if (c === GREATER) this.state = S_DTD;
				else {
					this.fail("malformed comment.");
					this.state = S_DTD_COMMENT;
				}
			}
			sDTDPI() {
				if (this.captureToChar(QUESTION)) {
					this.text += "?";
					this.state = S_DTD_PI_ENDING;
				}
			}
			sDTDPIEnding() {
				const c = this.getCodeNorm();
				this.text += String.fromCodePoint(c);
				if (c === GREATER) this.state = S_DTD;
			}
			sText() {
				if (this.tags.length !== 0) this.handleTextInRoot();
				else this.handleTextOutsideRoot();
			}
			sEntity() {
				let { i: start } = this;
				const { chunk } = this;
				loop: while (true) switch (this.getCode()) {
					case NL_LIKE:
						this.entity += `${chunk.slice(start, this.prevI)}\n`;
						start = this.i;
						break;
					case SEMICOLON: {
						const { entityReturnState } = this;
						const entity = this.entity + chunk.slice(start, this.prevI);
						this.state = entityReturnState;
						let parsed;
						if (entity === "") {
							this.fail("empty entity name.");
							parsed = "&;";
						} else {
							parsed = this.parseEntity(entity);
							this.entity = "";
						}
						if (entityReturnState !== S_TEXT || this.textHandler !== void 0) this.text += parsed;
						break loop;
					}
					case EOC:
						this.entity += chunk.slice(start);
						break loop;
				}
			}
			sOpenWaka() {
				const c = this.getCode();
				if (isNameStartChar(c)) {
					this.state = S_OPEN_TAG;
					this.unget();
					this.xmlDeclPossible = false;
				} else switch (c) {
					case FORWARD_SLASH:
						this.state = S_CLOSE_TAG;
						this.xmlDeclPossible = false;
						break;
					case BANG:
						this.state = S_OPEN_WAKA_BANG;
						this.openWakaBang = "";
						this.xmlDeclPossible = false;
						break;
					case QUESTION:
						this.state = S_PI_FIRST_CHAR;
						break;
					default:
						this.fail("disallowed character in tag name");
						this.state = S_TEXT;
						this.xmlDeclPossible = false;
				}
			}
			sOpenWakaBang() {
				this.openWakaBang += String.fromCodePoint(this.getCodeNorm());
				switch (this.openWakaBang) {
					case "[CDATA[":
						if (!this.sawRoot && !this.reportedTextBeforeRoot) {
							this.fail("text data outside of root node.");
							this.reportedTextBeforeRoot = true;
						}
						if (this.closedRoot && !this.reportedTextAfterRoot) {
							this.fail("text data outside of root node.");
							this.reportedTextAfterRoot = true;
						}
						this.state = S_CDATA;
						this.openWakaBang = "";
						break;
					case "--":
						this.state = S_COMMENT;
						this.openWakaBang = "";
						break;
					case "DOCTYPE":
						this.state = S_DOCTYPE;
						if (this.doctype || this.sawRoot) this.fail("inappropriately located doctype declaration.");
						this.openWakaBang = "";
						break;
					default: if (this.openWakaBang.length >= 7) this.fail("incorrect syntax.");
				}
			}
			sComment() {
				if (this.captureToChar(MINUS)) this.state = S_COMMENT_ENDING;
			}
			sCommentEnding() {
				var _a;
				const c = this.getCodeNorm();
				if (c === MINUS) {
					this.state = S_COMMENT_ENDED;
					(_a = this.commentHandler) === null || _a === void 0 || _a.call(this, this.text);
					this.text = "";
				} else {
					this.text += `-${String.fromCodePoint(c)}`;
					this.state = S_COMMENT;
				}
			}
			sCommentEnded() {
				const c = this.getCodeNorm();
				if (c !== GREATER) {
					this.fail("malformed comment.");
					this.text += `--${String.fromCodePoint(c)}`;
					this.state = S_COMMENT;
				} else this.state = S_TEXT;
			}
			sCData() {
				if (this.captureToChar(CLOSE_BRACKET)) this.state = S_CDATA_ENDING;
			}
			sCDataEnding() {
				const c = this.getCodeNorm();
				if (c === CLOSE_BRACKET) this.state = S_CDATA_ENDING_2;
				else {
					this.text += `]${String.fromCodePoint(c)}`;
					this.state = S_CDATA;
				}
			}
			sCDataEnding2() {
				var _a;
				const c = this.getCodeNorm();
				switch (c) {
					case GREATER:
						(_a = this.cdataHandler) === null || _a === void 0 || _a.call(this, this.text);
						this.text = "";
						this.state = S_TEXT;
						break;
					case CLOSE_BRACKET:
						this.text += "]";
						break;
					default:
						this.text += `]]${String.fromCodePoint(c)}`;
						this.state = S_CDATA;
				}
			}
			sPIFirstChar() {
				const c = this.getCodeNorm();
				if (this.nameStartCheck(c)) {
					this.piTarget += String.fromCodePoint(c);
					this.state = S_PI_REST;
				} else if (c === QUESTION || isS(c)) {
					this.fail("processing instruction without a target.");
					this.state = c === QUESTION ? S_PI_ENDING : S_PI_BODY;
				} else {
					this.fail("disallowed character in processing instruction name.");
					this.piTarget += String.fromCodePoint(c);
					this.state = S_PI_REST;
				}
			}
			sPIRest() {
				const { chunk, i: start } = this;
				while (true) {
					const c = this.getCodeNorm();
					if (c === EOC) {
						this.piTarget += chunk.slice(start);
						return;
					}
					if (!this.nameCheck(c)) {
						this.piTarget += chunk.slice(start, this.prevI);
						const isQuestion = c === QUESTION;
						if (isQuestion || isS(c)) {
							if (this.piTarget === "xml") {
								if (!this.xmlDeclPossible) this.fail("an XML declaration must be at the start of the document.");
								this.state = isQuestion ? S_XML_DECL_ENDING : S_XML_DECL_NAME_START;
							} else this.state = isQuestion ? S_PI_ENDING : S_PI_BODY;
						} else {
							this.fail("disallowed character in processing instruction name.");
							this.piTarget += String.fromCodePoint(c);
						}
						break;
					}
				}
			}
			sPIBody() {
				if (this.text.length === 0) {
					const c = this.getCodeNorm();
					if (c === QUESTION) this.state = S_PI_ENDING;
					else if (!isS(c)) this.text = String.fromCodePoint(c);
				} else if (this.captureToChar(QUESTION)) this.state = S_PI_ENDING;
			}
			sPIEnding() {
				var _a;
				const c = this.getCodeNorm();
				if (c === GREATER) {
					const { piTarget } = this;
					if (piTarget.toLowerCase() === "xml") this.fail("the XML declaration must appear at the start of the document.");
					(_a = this.piHandler) === null || _a === void 0 || _a.call(this, {
						target: piTarget,
						body: this.text
					});
					this.piTarget = this.text = "";
					this.state = S_TEXT;
				} else if (c === QUESTION) this.text += "?";
				else {
					this.text += `?${String.fromCodePoint(c)}`;
					this.state = S_PI_BODY;
				}
				this.xmlDeclPossible = false;
			}
			sXMLDeclNameStart() {
				const c = this.skipSpaces();
				if (c === QUESTION) {
					this.state = S_XML_DECL_ENDING;
					return;
				}
				if (c !== EOC) {
					this.state = S_XML_DECL_NAME;
					this.name = String.fromCodePoint(c);
				}
			}
			sXMLDeclName() {
				const c = this.captureTo(XML_DECL_NAME_TERMINATOR);
				if (c === QUESTION) {
					this.state = S_XML_DECL_ENDING;
					this.name += this.text;
					this.text = "";
					this.fail("XML declaration is incomplete.");
					return;
				}
				if (!(isS(c) || c === EQUAL)) return;
				this.name += this.text;
				this.text = "";
				if (!this.xmlDeclExpects.includes(this.name)) switch (this.name.length) {
					case 0:
						this.fail("did not expect any more name/value pairs.");
						break;
					case 1:
						this.fail(`expected the name ${this.xmlDeclExpects[0]}.`);
						break;
					default: this.fail(`expected one of ${this.xmlDeclExpects.join(", ")}`);
				}
				this.state = c === EQUAL ? S_XML_DECL_VALUE_START : S_XML_DECL_EQ;
			}
			sXMLDeclEq() {
				const c = this.getCodeNorm();
				if (c === QUESTION) {
					this.state = S_XML_DECL_ENDING;
					this.fail("XML declaration is incomplete.");
					return;
				}
				if (isS(c)) return;
				if (c !== EQUAL) this.fail("value required.");
				this.state = S_XML_DECL_VALUE_START;
			}
			sXMLDeclValueStart() {
				const c = this.getCodeNorm();
				if (c === QUESTION) {
					this.state = S_XML_DECL_ENDING;
					this.fail("XML declaration is incomplete.");
					return;
				}
				if (isS(c)) return;
				if (!isQuote(c)) {
					this.fail("value must be quoted.");
					this.q = SPACE;
				} else this.q = c;
				this.state = S_XML_DECL_VALUE;
			}
			sXMLDeclValue() {
				const c = this.captureTo([this.q, QUESTION]);
				if (c === QUESTION) {
					this.state = S_XML_DECL_ENDING;
					this.text = "";
					this.fail("XML declaration is incomplete.");
					return;
				}
				if (c === EOC) return;
				const value = this.text;
				this.text = "";
				switch (this.name) {
					case "version": {
						this.xmlDeclExpects = ["encoding", "standalone"];
						const version = value;
						this.xmlDecl.version = version;
						if (!/^1\.[0-9]+$/.test(version)) this.fail("version number must match /^1\\.[0-9]+$/.");
						else if (!this.opt.forceXMLVersion) this.setXMLVersion(version);
						break;
					}
					case "encoding":
						if (!/^[A-Za-z][A-Za-z0-9._-]*$/.test(value)) this.fail("encoding value must match /^[A-Za-z0-9][A-Za-z0-9._-]*$/.");
						this.xmlDeclExpects = ["standalone"];
						this.xmlDecl.encoding = value;
						break;
					case "standalone":
						if (value !== "yes" && value !== "no") this.fail("standalone value must match \"yes\" or \"no\".");
						this.xmlDeclExpects = [];
						this.xmlDecl.standalone = value;
				}
				this.name = "";
				this.state = S_XML_DECL_SEPARATOR;
			}
			sXMLDeclSeparator() {
				const c = this.getCodeNorm();
				if (c === QUESTION) {
					this.state = S_XML_DECL_ENDING;
					return;
				}
				if (!isS(c)) {
					this.fail("whitespace required.");
					this.unget();
				}
				this.state = S_XML_DECL_NAME_START;
			}
			sXMLDeclEnding() {
				var _a;
				if (this.getCodeNorm() === GREATER) {
					if (this.piTarget !== "xml") this.fail("processing instructions are not allowed before root.");
					else if (this.name !== "version" && this.xmlDeclExpects.includes("version")) this.fail("XML declaration must contain a version.");
					(_a = this.xmldeclHandler) === null || _a === void 0 || _a.call(this, this.xmlDecl);
					this.name = "";
					this.piTarget = this.text = "";
					this.state = S_TEXT;
				} else this.fail("The character ? is disallowed anywhere in XML declarations.");
				this.xmlDeclPossible = false;
			}
			sOpenTag() {
				var _a;
				const c = this.captureNameChars();
				if (c === EOC) return;
				const tag = this.tag = {
					name: this.name,
					attributes: Object.create(null)
				};
				this.name = "";
				if (this.xmlnsOpt) this.topNS = tag.ns = Object.create(null);
				(_a = this.openTagStartHandler) === null || _a === void 0 || _a.call(this, tag);
				this.sawRoot = true;
				if (!this.fragmentOpt && this.closedRoot) this.fail("documents may contain only one root.");
				switch (c) {
					case GREATER:
						this.openTag();
						break;
					case FORWARD_SLASH:
						this.state = S_OPEN_TAG_SLASH;
						break;
					default:
						if (!isS(c)) this.fail("disallowed character in tag name.");
						this.state = S_ATTRIB;
				}
			}
			sOpenTagSlash() {
				if (this.getCode() === GREATER) this.openSelfClosingTag();
				else {
					this.fail("forward-slash in opening tag not followed by >.");
					this.state = S_ATTRIB;
				}
			}
			sAttrib() {
				const c = this.skipSpaces();
				if (c === EOC) return;
				if (isNameStartChar(c)) {
					this.unget();
					this.state = S_ATTRIB_NAME;
				} else if (c === GREATER) this.openTag();
				else if (c === FORWARD_SLASH) this.state = S_OPEN_TAG_SLASH;
				else this.fail("disallowed character in attribute name.");
			}
			sAttribName() {
				const c = this.captureNameChars();
				if (c === EQUAL) this.state = S_ATTRIB_VALUE;
				else if (isS(c)) this.state = S_ATTRIB_NAME_SAW_WHITE;
				else if (c === GREATER) {
					this.fail("attribute without value.");
					this.pushAttrib(this.name, this.name);
					this.name = this.text = "";
					this.openTag();
				} else if (c !== EOC) this.fail("disallowed character in attribute name.");
			}
			sAttribNameSawWhite() {
				const c = this.skipSpaces();
				switch (c) {
					case EOC: return;
					case EQUAL:
						this.state = S_ATTRIB_VALUE;
						break;
					default:
						this.fail("attribute without value.");
						this.text = "";
						this.name = "";
						if (c === GREATER) this.openTag();
						else if (isNameStartChar(c)) {
							this.unget();
							this.state = S_ATTRIB_NAME;
						} else {
							this.fail("disallowed character in attribute name.");
							this.state = S_ATTRIB;
						}
				}
			}
			sAttribValue() {
				const c = this.getCodeNorm();
				if (isQuote(c)) {
					this.q = c;
					this.state = S_ATTRIB_VALUE_QUOTED;
				} else if (!isS(c)) {
					this.fail("unquoted attribute value.");
					this.state = S_ATTRIB_VALUE_UNQUOTED;
					this.unget();
				}
			}
			sAttribValueQuoted() {
				const { q, chunk } = this;
				let { i: start } = this;
				while (true) switch (this.getCode()) {
					case q:
						this.pushAttrib(this.name, this.text + chunk.slice(start, this.prevI));
						this.name = this.text = "";
						this.q = null;
						this.state = S_ATTRIB_VALUE_CLOSED;
						return;
					case AMP:
						this.text += chunk.slice(start, this.prevI);
						this.state = S_ENTITY;
						this.entityReturnState = S_ATTRIB_VALUE_QUOTED;
						return;
					case NL:
					case NL_LIKE:
					case TAB:
						this.text += `${chunk.slice(start, this.prevI)} `;
						start = this.i;
						break;
					case LESS:
						this.text += chunk.slice(start, this.prevI);
						this.fail("disallowed character.");
						return;
					case EOC:
						this.text += chunk.slice(start);
						return;
				}
			}
			sAttribValueClosed() {
				const c = this.getCodeNorm();
				if (isS(c)) this.state = S_ATTRIB;
				else if (c === GREATER) this.openTag();
				else if (c === FORWARD_SLASH) this.state = S_OPEN_TAG_SLASH;
				else if (isNameStartChar(c)) {
					this.fail("no whitespace between attributes.");
					this.unget();
					this.state = S_ATTRIB_NAME;
				} else this.fail("disallowed character in attribute name.");
			}
			sAttribValueUnquoted() {
				const c = this.captureTo(ATTRIB_VALUE_UNQUOTED_TERMINATOR);
				switch (c) {
					case AMP:
						this.state = S_ENTITY;
						this.entityReturnState = S_ATTRIB_VALUE_UNQUOTED;
						break;
					case LESS:
						this.fail("disallowed character.");
						break;
					case EOC: break;
					default:
						if (this.text.includes("]]>")) this.fail("the string \"]]>\" is disallowed in char data.");
						this.pushAttrib(this.name, this.text);
						this.name = this.text = "";
						if (c === GREATER) this.openTag();
						else this.state = S_ATTRIB;
				}
			}
			sCloseTag() {
				const c = this.captureNameChars();
				if (c === GREATER) this.closeTag();
				else if (isS(c)) this.state = S_CLOSE_TAG_SAW_WHITE;
				else if (c !== EOC) this.fail("disallowed character in closing tag.");
			}
			sCloseTagSawWhite() {
				switch (this.skipSpaces()) {
					case GREATER:
						this.closeTag();
						break;
					case EOC: break;
					default: this.fail("disallowed character in closing tag.");
				}
			}
			handleTextInRoot() {
				let { i: start, forbiddenState } = this;
				const { chunk, textHandler: handler } = this;
				scanLoop: while (true) switch (this.getCode()) {
					case LESS:
						this.state = S_OPEN_WAKA;
						if (handler !== void 0) {
							const { text } = this;
							const slice = chunk.slice(start, this.prevI);
							if (text.length !== 0) {
								handler(text + slice);
								this.text = "";
							} else if (slice.length !== 0) handler(slice);
						}
						forbiddenState = FORBIDDEN_START;
						break scanLoop;
					case AMP:
						this.state = S_ENTITY;
						this.entityReturnState = S_TEXT;
						if (handler !== void 0) this.text += chunk.slice(start, this.prevI);
						forbiddenState = FORBIDDEN_START;
						break scanLoop;
					case CLOSE_BRACKET:
						switch (forbiddenState) {
							case FORBIDDEN_START:
								forbiddenState = FORBIDDEN_BRACKET;
								break;
							case FORBIDDEN_BRACKET:
								forbiddenState = FORBIDDEN_BRACKET_BRACKET;
								break;
							case FORBIDDEN_BRACKET_BRACKET: break;
							default: throw new Error("impossible state");
						}
						break;
					case GREATER:
						if (forbiddenState === FORBIDDEN_BRACKET_BRACKET) this.fail("the string \"]]>\" is disallowed in char data.");
						forbiddenState = FORBIDDEN_START;
						break;
					case NL_LIKE:
						if (handler !== void 0) this.text += `${chunk.slice(start, this.prevI)}\n`;
						start = this.i;
						forbiddenState = FORBIDDEN_START;
						break;
					case EOC:
						if (handler !== void 0) this.text += chunk.slice(start);
						break scanLoop;
					default: forbiddenState = FORBIDDEN_START;
				}
				this.forbiddenState = forbiddenState;
			}
			handleTextOutsideRoot() {
				let { i: start } = this;
				const { chunk, textHandler: handler } = this;
				let nonSpace = false;
				outRootLoop: while (true) {
					const code = this.getCode();
					switch (code) {
						case LESS:
							this.state = S_OPEN_WAKA;
							if (handler !== void 0) {
								const { text } = this;
								const slice = chunk.slice(start, this.prevI);
								if (text.length !== 0) {
									handler(text + slice);
									this.text = "";
								} else if (slice.length !== 0) handler(slice);
							}
							break outRootLoop;
						case AMP:
							this.state = S_ENTITY;
							this.entityReturnState = S_TEXT;
							if (handler !== void 0) this.text += chunk.slice(start, this.prevI);
							nonSpace = true;
							break outRootLoop;
						case NL_LIKE:
							if (handler !== void 0) this.text += `${chunk.slice(start, this.prevI)}\n`;
							start = this.i;
							break;
						case EOC:
							if (handler !== void 0) this.text += chunk.slice(start);
							break outRootLoop;
						default: if (!isS(code)) nonSpace = true;
					}
				}
				if (!nonSpace) return;
				if (!this.sawRoot && !this.reportedTextBeforeRoot) {
					this.fail("text data outside of root node.");
					this.reportedTextBeforeRoot = true;
				}
				if (this.closedRoot && !this.reportedTextAfterRoot) {
					this.fail("text data outside of root node.");
					this.reportedTextAfterRoot = true;
				}
			}
			pushAttribNS(name, value) {
				var _a;
				const { prefix, local } = this.qname(name);
				const attr = {
					name,
					prefix,
					local,
					value
				};
				this.attribList.push(attr);
				(_a = this.attributeHandler) === null || _a === void 0 || _a.call(this, attr);
				if (prefix === "xmlns") {
					const trimmed = value.trim();
					if (this.currentXMLVersion === "1.0" && trimmed === "") this.fail("invalid attempt to undefine prefix in XML 1.0");
					this.topNS[local] = trimmed;
					nsPairCheck(this, local, trimmed);
				} else if (name === "xmlns") {
					const trimmed = value.trim();
					this.topNS[""] = trimmed;
					nsPairCheck(this, "", trimmed);
				}
			}
			pushAttribPlain(name, value) {
				var _a;
				const attr = {
					name,
					value
				};
				this.attribList.push(attr);
				(_a = this.attributeHandler) === null || _a === void 0 || _a.call(this, attr);
			}
			/**
			* End parsing. This performs final well-formedness checks and resets the
			* parser to a clean state.
			*
			* @returns this
			*/
			end() {
				var _a, _b;
				if (!this.sawRoot) this.fail("document must contain a root element.");
				const { tags } = this;
				while (tags.length > 0) {
					const tag = tags.pop();
					this.fail(`unclosed tag: ${tag.name}`);
				}
				if (this.state !== S_BEGIN && this.state !== S_TEXT) this.fail("unexpected end.");
				const { text } = this;
				if (text.length !== 0) {
					(_a = this.textHandler) === null || _a === void 0 || _a.call(this, text);
					this.text = "";
				}
				this._closed = true;
				(_b = this.endHandler) === null || _b === void 0 || _b.call(this);
				this._init();
				return this;
			}
			/**
			* Resolve a namespace prefix.
			*
			* @param prefix The prefix to resolve.
			*
			* @returns The namespace URI or ``undefined`` if the prefix is not defined.
			*/
			resolve(prefix) {
				var _a, _b;
				let uri = this.topNS[prefix];
				if (uri !== void 0) return uri;
				const { tags } = this;
				for (let index = tags.length - 1; index >= 0; index--) {
					uri = tags[index].ns[prefix];
					if (uri !== void 0) return uri;
				}
				uri = this.ns[prefix];
				if (uri !== void 0) return uri;
				return (_b = (_a = this.opt).resolvePrefix) === null || _b === void 0 ? void 0 : _b.call(_a, prefix);
			}
			/**
			* Parse a qname into its prefix and local name parts.
			*
			* @param name The name to parse
			*
			* @returns
			*/
			qname(name) {
				const colon = name.indexOf(":");
				if (colon === -1) return {
					prefix: "",
					local: name
				};
				const local = name.slice(colon + 1);
				const prefix = name.slice(0, colon);
				if (prefix === "" || local === "" || local.includes(":")) this.fail(`malformed name: ${name}.`);
				return {
					prefix,
					local
				};
			}
			processAttribsNS() {
				var _a;
				const { attribList } = this;
				const tag = this.tag;
				{
					const { prefix, local } = this.qname(tag.name);
					tag.prefix = prefix;
					tag.local = local;
					const uri = tag.uri = (_a = this.resolve(prefix)) !== null && _a !== void 0 ? _a : "";
					if (prefix !== "") {
						if (prefix === "xmlns") this.fail("tags may not have \"xmlns\" as prefix.");
						if (uri === "") {
							this.fail(`unbound namespace prefix: ${JSON.stringify(prefix)}.`);
							tag.uri = prefix;
						}
					}
				}
				if (attribList.length === 0) return;
				const { attributes } = tag;
				const seen = /* @__PURE__ */ new Set();
				for (const attr of attribList) {
					const { name, prefix, local } = attr;
					let uri;
					let eqname;
					if (prefix === "") {
						uri = name === "xmlns" ? XMLNS_NAMESPACE : "";
						eqname = name;
					} else {
						uri = this.resolve(prefix);
						if (uri === void 0) {
							this.fail(`unbound namespace prefix: ${JSON.stringify(prefix)}.`);
							uri = prefix;
						}
						eqname = `{${uri}}${local}`;
					}
					if (seen.has(eqname)) this.fail(`duplicate attribute: ${eqname}.`);
					seen.add(eqname);
					attr.uri = uri;
					attributes[name] = attr;
				}
				this.attribList = [];
			}
			processAttribsPlain() {
				const { attribList } = this;
				const attributes = this.tag.attributes;
				for (const { name, value } of attribList) {
					if (attributes[name] !== void 0) this.fail(`duplicate attribute: ${name}.`);
					attributes[name] = value;
				}
				this.attribList = [];
			}
			/**
			* Handle a complete open tag. This parser code calls this once it has seen
			* the whole tag. This method checks for well-formeness and then emits
			* ``onopentag``.
			*/
			openTag() {
				var _a;
				this.processAttribs();
				const { tags } = this;
				const tag = this.tag;
				tag.isSelfClosing = false;
				(_a = this.openTagHandler) === null || _a === void 0 || _a.call(this, tag);
				tags.push(tag);
				this.state = S_TEXT;
				this.name = "";
			}
			/**
			* Handle a complete self-closing tag. This parser code calls this once it has
			* seen the whole tag. This method checks for well-formeness and then emits
			* ``onopentag`` and ``onclosetag``.
			*/
			openSelfClosingTag() {
				var _a, _b, _c;
				this.processAttribs();
				const { tags } = this;
				const tag = this.tag;
				tag.isSelfClosing = true;
				(_a = this.openTagHandler) === null || _a === void 0 || _a.call(this, tag);
				(_b = this.closeTagHandler) === null || _b === void 0 || _b.call(this, tag);
				if ((this.tag = (_c = tags[tags.length - 1]) !== null && _c !== void 0 ? _c : null) === null) this.closedRoot = true;
				this.state = S_TEXT;
				this.name = "";
			}
			/**
			* Handle a complete close tag. This parser code calls this once it has seen
			* the whole tag. This method checks for well-formeness and then emits
			* ``onclosetag``.
			*/
			closeTag() {
				const { tags, name } = this;
				this.state = S_TEXT;
				this.name = "";
				if (name === "") {
					this.fail("weird empty close tag.");
					this.text += "</>";
					return;
				}
				const handler = this.closeTagHandler;
				let l = tags.length;
				while (l-- > 0) {
					const tag = this.tag = tags.pop();
					this.topNS = tag.ns;
					handler === null || handler === void 0 || handler(tag);
					if (tag.name === name) break;
					this.fail("unexpected close tag.");
				}
				if (l === 0) this.closedRoot = true;
				else if (l < 0) {
					this.fail(`unmatched closing tag: ${name}.`);
					this.text += `</${name}>`;
				}
			}
			/**
			* Resolves an entity. Makes any necessary well-formedness checks.
			*
			* @param entity The entity to resolve.
			*
			* @returns The parsed entity.
			*/
			parseEntity(entity) {
				if (entity[0] !== "#") {
					const defined = this.ENTITIES[entity];
					if (defined !== void 0) return defined;
					this.fail(this.isName(entity) ? "undefined entity." : "disallowed character in entity name.");
					return `&${entity};`;
				}
				let num = NaN;
				if (entity[1] === "x" && /^#x[0-9a-f]+$/i.test(entity)) num = parseInt(entity.slice(2), 16);
				else if (/^#[0-9]+$/.test(entity)) num = parseInt(entity.slice(1), 10);
				if (!this.isChar(num)) {
					this.fail("malformed character entity.");
					return `&${entity};`;
				}
				return String.fromCodePoint(num);
			}
		};
		exports.SaxesParser = SaxesParser;
	})))();
	//! Fixed CSS named colors. System colors and currentColor depend on the host.
	new Set(`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen`.split(" "));
	//! Pure immutable SVG document tree and bounded named paint edits.
	//! Parsing, reference validation and serialization remain separate owners.
	//! Validation for the explicitly supported local SVG reference syntax.
	//! Parse SVG into the immutable document tree. Unsupported document features
	//! are rejected explicitly; this module does not fetch external resources.
	//! Deterministic XML serialization for the parsed SVG document tree.
	//! Realize validated SVG documents through the existing Vector tree.
	//! Trusted host-prepared native surface. Public source-module preparation and
	//! host admission remain separate from this low-level rendering primitive.
	new Map(Object.entries({
		g: "VectorGroup",
		path: "VectorPath",
		rect: "VectorRect",
		circle: "VectorCircle",
		ellipse: "VectorEllipse",
		line: "VectorLine",
		polyline: "VectorPolyline",
		polygon: "VectorPolygon",
		svg: "VectorViewport",
		text: "VectorText",
		tspan: "VectorRun",
		image: "VectorImage",
		defs: "VectorDefs",
		clipPath: "VectorClip",
		mask: "VectorMask",
		filter: "VectorFilter",
		linearGradient: "VectorLinearGradient",
		radialGradient: "VectorRadialGradient",
		stop: "VectorStop",
		pattern: "VectorPattern",
		feGaussianBlur: "VectorGaussianBlur",
		feMerge: "VectorMerge",
		feMergeNode: "VectorMergeNode",
		feTurbulence: "VectorTurbulence",
		feDisplacementMap: "VectorDisplacementMap",
		feColorMatrix: "VectorColorMatrix"
	}));
	new Map(Object.entries({
		"clip-path": "clip",
		"mask-type": "mode",
		"xlink:href": "href",
		"fill-opacity": "fillOpacity",
		"fill-rule": "fillRule",
		"stroke-width": "strokeWidth",
		"stroke-opacity": "strokeOpacity",
		"stroke-linecap": "strokeLinecap",
		"stroke-linejoin": "strokeLinejoin",
		"stroke-dasharray": "strokeDasharray",
		"stroke-dashoffset": "strokeDashoffset",
		"vector-effect": "vectorEffect",
		"shape-rendering": "shapeRendering",
		"image-rendering": "imageRendering",
		"stop-color": "stopColor",
		"stop-opacity": "stopOpacity",
		"dominant-baseline": "dominantBaseline",
		"letter-spacing": "letterSpacing",
		"white-space": "whiteSpace"
	}));
	new Map(Object.entries({
		"font-size": "size",
		"font-family": "family",
		"font-weight": "weight",
		"text-anchor": "anchor",
		"font-style": "styleName"
	}));
	new RegExp(`^(?:${SVG_NUMBER}|NaN|[+-]?Infinity)$`);
	//! Pure, deterministic 2D spatial constraint solver for callouts, speech bubbles,
	//! chart labels, and anchored annotations across arbitrary aspect ratios.
	// packages/superimg-stdlib/dist/morph.js
	/**
	* SVG path morphing — interpolate between two path d strings.
	*
	* Both paths must normalize to the same number and type of segments.
	* Use std.svg.shape generators for guaranteed-compatible shapes.
	*
	* @example
	* ```ts
	* const a = std.svg.shape.polygon(100, 100, 80, 10);
	* const b = std.svg.shape.star(100, 100, 80, 35, 5);
	* const d = std.svg.morph(a, b, timeline.progress);
	* // arc path (Manim path_along_arc feel):
	* const d2 = std.svg.morph(a, b, p, { arc: Math.PI / 2 });
	* ```
	*/
	const pairCache = /* @__PURE__ */ new Map();
	function getMorphPair(pathA, pathB) {
		const key = pathA + "|" + pathB;
		const cached = pairCache.get(key);
		if (cached) return cached;
		const npA = normalizePath(pathA);
		const npB = normalizePath(pathB);
		const segA = npA.rawSegments;
		const segB = npB.rawSegments;
		if (segA.length !== segB.length) throw new Error(`svg.morph: paths must have the same number of segments after normalization. Path A has ${segA.length} segments, path B has ${segB.length}. Use std.svg.shape generators for compatible shapes.`);
		for (let i = 0; i < segA.length; i++) {
			const a = segA[i];
			const b = segB[i];
			if (!a || !b) continue;
			if (a.key !== b.key) throw new Error(`svg.morph: segment ${i} type mismatch — path A has "${a.key}", path B has "${b.key}".`);
			if (a.data.length !== b.data.length) throw new Error(`svg.morph: segment ${i} data length mismatch — path A has ${a.data.length} values, path B has ${b.data.length}.`);
		}
		const pair = {
			segA,
			segB
		};
		pairCache.set(key, pair);
		return pair;
	}
	/**
	* Interpolate path coordinates. With `arc`, midpoints swing off the chord
	* for more organic morph motion.
	*/
	function morph(pathA, pathB, progress, opts = {}) {
		const t = Math.max(0, Math.min(1, progress));
		const { segA, segB } = getMorphPair(pathA, pathB);
		const arc = opts.arc ?? 0;
		const bow = arc !== 0 ? Math.sin(t * Math.PI) : 0;
		const cosA = arc !== 0 ? Math.cos(arc) : 1;
		const sinA = arc !== 0 ? Math.sin(arc) : 0;
		return serializePath(segA.map((sa, i) => {
			const sb = segB[i];
			return {
				key: sa.key,
				data: sa.data.map((val, j) => {
					const target = sb.data[j] ?? val;
					const linear = val + (target - val) * t;
					if (bow === 0) return linear;
					const dx = target - val;
					if (j % 2 === 0 && j + 1 < sa.data.length) {
						const dy = (sb.data[j + 1] ?? sa.data[j + 1] ?? 0) - (sa.data[j + 1] ?? 0);
						return linear + (dx * cosA - dy * sinA) * bow * .35;
					}
					if (j % 2 === 1) {
						const dxPrev = (sb.data[j - 1] ?? sa.data[j - 1] ?? 0) - (sa.data[j - 1] ?? 0);
						const dy = dx;
						return linear + (dxPrev * sinA + dy * cosA) * bow * .35;
					}
					return linear;
				})
			};
		}));
	}
	/**
	* Position lerp with arc path (for element centers, not path d strings).
	* Returns { x, y } along an arc from a→b.
	*/
	function arcPoint(from, to, progress, arcRadians = Math.PI / 2) {
		const t = Math.max(0, Math.min(1, progress));
		const mx = from.x + (to.x - from.x) * t;
		const my = from.y + (to.y - from.y) * t;
		const dx = to.x - from.x;
		const dy = to.y - from.y;
		const bow = Math.sin(t * Math.PI);
		const len = Math.hypot(dx, dy) || 1;
		const px = -dy / len;
		const py = dx / len;
		const mag = arcRadians / (Math.PI / 2) * (len * .35) * bow;
		return {
			x: mx + px * mag,
			y: my + py * mag
		};
	}
	// packages/superimg-stdlib/dist/draw.js
	/**
	* SVG stroke drawing (line reveal) animation.
	*
	* Returns stroke-dasharray and stroke-dashoffset values
	* for animating an SVG path being "drawn" from start to end.
	*
	* @example
	* ```ts
	* const d = "M10,80 Q95,10 180,80";
	* const draw = std.svg.draw(d, timeline.progress);
	* return `<path d="${d}" fill="none" stroke="white" stroke-width="3"
	*           stroke-dasharray="${draw.strokeDasharray}"
	*           stroke-dashoffset="${draw.strokeDashoffset}" />`;
	* ```
	*/
	const EASING_MAP$2 = easing_exports$1;
	function draw(d, progress, opts) {
		const { totalLength } = normalizePath(d);
		const start = opts?.start ?? 0;
		const end = opts?.end ?? 1;
		let t;
		if (start >= end) t = progress >= start ? 1 : 0;
		else {
			t = (progress - start) / (end - start);
			t = clamp01$1(t);
		}
		const easingOpt = opts?.easing;
		if (easingOpt) {
			const fn = typeof easingOpt === "function" ? easingOpt : EASING_MAP$2[easingOpt];
			if (fn) t = fn(t);
		}
		const offset = totalLength * (1 - t);
		return {
			strokeDasharray: `${Math.round(totalLength * 1e3) / 1e3}`,
			strokeDashoffset: `${Math.round(offset * 1e3) / 1e3}`
		};
	}
	/**
	* Draw multiple paths with lag_ratio-style stagger (shared reveal contract).
	*/
	function drawMany(paths, progress, opts) {
		const n = paths.length;
		if (n === 0) return [];
		const lag = opts?.lag ?? .15;
		const start = opts?.start ?? 0;
		const end = opts?.end ?? 1;
		let global = progress;
		if (start < end) global = clamp01$1((progress - start) / (end - start));
		else global = progress >= start ? 1 : 0;
		return paths.map((d, i) => {
			let local;
			if (n === 1 || lag <= 0) local = global;
			else {
				const fullLength = (n - 1) * lag + 1;
				local = clamp01$1(global * fullLength - i * lag);
			}
			return draw(d, local, { easing: opts?.easing });
		});
	}
	// packages/superimg-stdlib/dist/mix.js
	var r = function(r, t, a) {
		return void 0 === t && (t = 0), void 0 === a && (a = 1), r > a ? a : r > t ? r : t;
	};
	var t = function(r) {
		var t = r / 255;
		return t < .04045 ? t / 12.92 : Math.pow((t + .055) / 1.055, 2.4);
	};
	var a = function(r) {
		return 255 * (r > .0031308 ? 1.055 * Math.pow(r, 1 / 2.4) - .055 : 12.92 * r);
	};
	var n = 96.422;
	var o = 100;
	var u = 82.521;
	var e = function(t) {
		var n, o, u = {
			x: .9555766 * (n = t).x + -.0230393 * n.y + .0631636 * n.z,
			y: -.0282895 * n.x + 1.0099416 * n.y + .0210077 * n.z,
			z: .0122982 * n.x + -.020483 * n.y + 1.3299098 * n.z
		};
		return o = {
			r: a(.032404542 * u.x - .015371385 * u.y - .004985314 * u.z),
			g: a(-.00969266 * u.x + .018760108 * u.y + 41556e-8 * u.z),
			b: a(556434e-9 * u.x - .002040259 * u.y + .010572252 * u.z),
			a: t.a
		}, {
			r: r(o.r, 0, 255),
			g: r(o.g, 0, 255),
			b: r(o.b, 0, 255),
			a: r(o.a)
		};
	};
	var i = function(a) {
		var e = t(a.r), i = t(a.g), f = t(a.b);
		return function(t) {
			return {
				x: r(t.x, 0, n),
				y: r(t.y, 0, o),
				z: r(t.z, 0, u),
				a: r(t.a)
			};
		}(function(r) {
			return {
				x: 1.0478112 * r.x + .0228866 * r.y + -.050127 * r.z,
				y: .0295424 * r.x + .9904844 * r.y + -.0170491 * r.z,
				z: -.0092345 * r.x + .0150436 * r.y + .7521316 * r.z,
				a: r.a
			};
		}({
			x: 100 * (.4124564 * e + .3575761 * i + .1804375 * f),
			y: 100 * (.2126729 * e + .7151522 * i + .072175 * f),
			z: 100 * (.0193339 * e + .119192 * i + .9503041 * f),
			a: a.a
		}));
	};
	var f = 216 / 24389;
	var b = 24389 / 27;
	var h = function(r) {
		var t = i(r), a = t.x / n, e = t.y / o, h = t.z / u;
		a = a > f ? Math.cbrt(a) : (b * a + 16) / 116, e = e > f ? Math.cbrt(e) : (b * e + 16) / 116, h = h > f ? Math.cbrt(h) : (b * h + 16) / 116;
		var p = r.r === r.g && r.g === r.b;
		return {
			l: 116 * e - 16,
			a: p ? 0 : 500 * (a - e),
			b: p ? 0 : 200 * (e - h),
			alpha: t.a
		};
	};
	var p = function(t, a, i, p) {
		var c = function(r, t) {
			return r + (t - r) * i;
		};
		if (0 === i || 1 === i) return i ? a : t;
		if ("rgb" === p || t.r === a.r && t.g === a.g && t.b === a.b) {
			var y = function(r, t) {
				return Math.round(1e9 * c(r, t)) / 1e9;
			};
			return {
				r: y(t.r, a.r),
				g: y(t.g, a.g),
				b: y(t.b, a.b),
				a: c(t.a, a.a)
			};
		}
		var x, l = h(t), v = h(a);
		return function(r) {
			var t = (r.l + 16) / 116, a = r.a / 500 + t, i = t - r.b / 200, h = e({
				x: (Math.pow(a, 3) > f ? Math.pow(a, 3) : (116 * a - 16) / b) * n,
				y: (r.l > 8 ? Math.pow((r.l + 16) / 116, 3) : r.l / b) * o,
				z: (Math.pow(i, 3) > f ? Math.pow(i, 3) : (116 * i - 16) / b) * u,
				a: r.alpha
			});
			return r.a || r.b || (h.r = h.b = h.g), h;
		}((x = {
			l: c(l.l, v.l),
			a: c(l.a, v.a),
			b: c(l.b, v.b),
			alpha: c(l.alpha, v.alpha)
		}, {
			l: r(x.l, 0, 100),
			a: x.a,
			b: x.b,
			alpha: r(x.alpha)
		}));
	};
	var c = function(r) {
		function t(r, t, a, n) {
			void 0 === a && (a = 5);
			for (var o = [], u = a > 1 ? 1 / (a - 1) : 0, e = 0; e <= a - 1; e++) o.push(r.mix(t, e === a - 1 && a > 1 ? 1 : u * e, n));
			return o;
		}
		r.prototype.mix = function(t, a, n) {
			void 0 === a && (a = .5);
			var o = t instanceof r ? t : new r(t);
			return new r(p(this.toRgb(), o.toRgb(), a, n));
		}, r.prototype.tints = function(r, a) {
			return t(this, "#fff", r, a);
		}, r.prototype.shades = function(r, a) {
			return t(this, "#000", r, a);
		}, r.prototype.tones = function(r, a) {
			return t(this, "#808080", r, a);
		};
	};
	// packages/superimg-stdlib/dist/gradient.js
	function formatStop(stop) {
		const offset = typeof stop.offset === "number" ? `${Math.round(stop.offset * 1e3) / 10}%` : stop.offset;
		return `${q(stop.color).toRgbString()} ${offset}`;
	}
	/** CSS `linear-gradient(...)` background value. */
	function linearGradient(stops, opts = {}) {
		return `linear-gradient(${opts.angle ?? 180}deg, ${stops.map(formatStop).join(", ")})`;
	}
	/** CSS `radial-gradient(...)` background value. */
	function radialGradient(stops, opts = {}) {
		const cx = opts.cx ?? "50%";
		const cy = opts.cy ?? "50%";
		opts.r;
		return `radial-gradient(circle at ${cx} ${cy}, ${stops.map(formatStop).join(", ")})`;
	}
	/** Interpolate between two stop lists for animated gradient morphs. */
	function animateGradientStops(stopsA, stopsB, progress) {
		const n = Math.max(stopsA.length, stopsB.length);
		const result = [];
		for (let i = 0; i < n; i++) {
			const a = stopsA[Math.min(i, stopsA.length - 1)];
			const b = stopsB[Math.min(i, stopsB.length - 1)];
			const offA = typeof a.offset === "number" ? a.offset : parseFloat(a.offset) / 100;
			const offset = offA + ((typeof b.offset === "number" ? b.offset : parseFloat(b.offset) / 100) - offA) * progress;
			const ca = q(a.color);
			const cb = q(b.color);
			result.push({
				offset,
				color: ca.mix(cb, progress).toHex()
			});
		}
		return result;
	}
	// packages/superimg-stdlib/dist/gradient2.js
	const COLOR_PRESETS = {
		cinematic: "1.1 0.1 -0.1 0 0.02  -0.05 1.05 0.05 0 0  -0.1 0.05 1.2 0 0.05  0 0 0 1 0",
		sepia: "0.393 0.769 0.189 0 0  0.349 0.686 0.168 0 0  0.272 0.534 0.131 0 0  0 0 0 1 0",
		noir: "0.5 0.5 0.5 0 -0.1  0.5 0.5 0.5 0 -0.1  0.5 0.5 0.5 0 -0.1  0 0 0 1 0",
		desaturate: "0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0 0 0 1 0"
	};
	/** Simple djb2 hash for deterministic IDs */
	function djb2(str) {
		let hash = 5381;
		for (let i = 0; i < str.length; i++) hash = (hash << 5) + hash + str.charCodeAt(i) | 0;
		return "f" + Math.abs(hash).toString(36);
	}
	function buildEffect(effect, idx) {
		const inName = idx === 0 ? "SourceGraphic" : `e${idx - 1}`;
		const outName = `e${idx}`;
		switch (effect.type) {
			case "blur": return `<feGaussianBlur in="${inName}" stdDeviation="${effect.radius}" result="${outName}"/>`;
			case "grain": {
				const freq = effect.frequency ?? .65;
				const oct = effect.octaves ?? 3;
				const seed = effect.seed ?? 0;
				const opacity = effect.opacity ?? .3;
				return [
					`<feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="${oct}" seed="${seed}" result="${outName}_noise"/>`,
					`<feColorMatrix in="${outName}_noise" type="saturate" values="0" result="${outName}_gray"/>`,
					`<feBlend in="${inName}" in2="${outName}_gray" mode="multiply" result="${outName}_blend"/>`,
					`<feComponentTransfer in="${outName}_blend" result="${outName}">`,
					`  <feFuncA type="linear" slope="${opacity}" intercept="${1 - opacity}"/>`,
					`</feComponentTransfer>`
				].join("\n    ");
			}
			case "colorMatrix": return `<feColorMatrix in="${inName}" type="matrix" values="${effect.values ? effect.values.join(" ") : COLOR_PRESETS[effect.preset ?? "cinematic"] ?? COLOR_PRESETS.cinematic}" result="${outName}"/>`;
			case "glow": {
				const color = effect.color ?? "white";
				const opacity = effect.opacity ?? .6;
				return [
					`<feGaussianBlur in="${inName}" stdDeviation="${effect.radius}" result="${outName}_blur"/>`,
					`<feFlood flood-color="${color}" flood-opacity="${opacity}" result="${outName}_color"/>`,
					`<feComposite in="${outName}_color" in2="${outName}_blur" operator="in" result="${outName}_glow"/>`,
					`<feMerge result="${outName}">`,
					`  <feMergeNode in="${outName}_glow"/>`,
					`  <feMergeNode in="${inName}"/>`,
					`</feMerge>`
				].join("\n    ");
			}
			case "displace": return [`<feTurbulence type="turbulence" baseFrequency="${effect.frequency ?? .05}" numOctaves="2" seed="${effect.seed ?? 0}" result="${outName}_turb"/>`, `<feDisplacementMap in="${inName}" in2="${outName}_turb" scale="${effect.scale}" xChannelSelector="R" yChannelSelector="G" result="${outName}"/>`].join("\n    ");
		}
	}
	function filter(effects) {
		const id = djb2(JSON.stringify(effects));
		effects.length > 0 && effects.length - 1;
		return {
			id,
			svg: `<filter id="${id}" x="-20%" y="-20%" width="140%" height="140%">\n${effects.map((e, i) => `    ${buildEffect(e, i)}`).join("\n")}\n  </filter>`,
			css: `url(#${id})`
		};
	}
	/**
	* SVG shape generators — return path d strings.
	* Designed for compatibility with morph().
	*/
	const { PI, cos, sin, round } = Math;
	const TAU = PI * 2;
	function r3(n) {
		return round(n * 1e3) / 1e3;
	}
	/** Circle as SVG path (4 cubic bezier arcs) */
	function circle(cx, cy, r) {
		const k = r * .5522847498;
		return [
			`M${r3(cx)},${r3(cy - r)}`,
			`C${r3(cx + k)},${r3(cy - r)} ${r3(cx + r)},${r3(cy - k)} ${r3(cx + r)},${r3(cy)}`,
			`C${r3(cx + r)},${r3(cy + k)} ${r3(cx + k)},${r3(cy + r)} ${r3(cx)},${r3(cy + r)}`,
			`C${r3(cx - k)},${r3(cy + r)} ${r3(cx - r)},${r3(cy + k)} ${r3(cx - r)},${r3(cy)}`,
			`C${r3(cx - r)},${r3(cy - k)} ${r3(cx - k)},${r3(cy - r)} ${r3(cx)},${r3(cy - r)}`,
			"Z"
		].join(" ");
	}
	/** Star shape with alternating inner/outer vertices */
	function star(cx, cy, outerR, innerR, points) {
		const verts = [];
		const total = points * 2;
		for (let i = 0; i < total; i++) {
			const angle = i / total * TAU - PI / 2;
			const r = i % 2 === 0 ? outerR : innerR;
			const x = cx + cos(angle) * r;
			const y = cy + sin(angle) * r;
			verts.push(`${i === 0 ? "M" : "L"}${r3(x)},${r3(y)}`);
		}
		verts.push("Z");
		return verts.join(" ");
	}
	/** Regular polygon */
	function polygon(cx, cy, r, sides) {
		const verts = [];
		for (let i = 0; i < sides; i++) {
			const angle = i / sides * TAU - PI / 2;
			const x = cx + cos(angle) * r;
			const y = cy + sin(angle) * r;
			verts.push(`${i === 0 ? "M" : "L"}${r3(x)},${r3(y)}`);
		}
		verts.push("Z");
		return verts.join(" ");
	}
	/** Sine wave path */
	function wave(width, height, amplitude, frequency, phase = 0) {
		const cy = height / 2;
		const steps = Math.max(Math.ceil(frequency * 20), 40);
		const parts = [];
		for (let i = 0; i <= steps; i++) {
			const t = i / steps;
			const x = t * width;
			const y = cy + sin(t * TAU * frequency + phase) * amplitude;
			parts.push(`${i === 0 ? "M" : "L"}${r3(x)},${r3(y)}`);
		}
		return parts.join(" ");
	}
	/** Circular arc segment */
	function arc(cx, cy, r, startAngle, endAngle) {
		const startRad = startAngle * PI / 180;
		const endRad = endAngle * PI / 180;
		const x1 = cx + cos(startRad) * r;
		const y1 = cy + sin(startRad) * r;
		const x2 = cx + cos(endRad) * r;
		const y2 = cy + sin(endRad) * r;
		let sweep = endAngle - startAngle;
		if (sweep < 0) sweep += 360;
		const largeArc = sweep > 180 ? 1 : 0;
		return `M${r3(x1)},${r3(y1)} A${r3(r)},${r3(r)} 0 ${largeArc} 1 ${r3(x2)},${r3(y2)}`;
	}
	/** Rounded rectangle */
	function roundedRect(x, y, w, h, r) {
		r = Math.min(r, w / 2, h / 2);
		return [
			`M${r3(x + r)},${r3(y)}`,
			`L${r3(x + w - r)},${r3(y)}`,
			`Q${r3(x + w)},${r3(y)} ${r3(x + w)},${r3(y + r)}`,
			`L${r3(x + w)},${r3(y + h - r)}`,
			`Q${r3(x + w)},${r3(y + h)} ${r3(x + w - r)},${r3(y + h)}`,
			`L${r3(x + r)},${r3(y + h)}`,
			`Q${r3(x)},${r3(y + h)} ${r3(x)},${r3(y + h - r)}`,
			`L${r3(x)},${r3(y + r)}`,
			`Q${r3(x)},${r3(y)} ${r3(x + r)},${r3(y)}`,
			"Z"
		].join(" ");
	}
	const shape = {
		circle,
		star,
		polygon,
		wave,
		arc,
		roundedRect
	};
	/** Simple hash for auto-generating path IDs */
	function hashId(s) {
		let h = 5381;
		for (let i = 0; i < s.length; i++) h = (h << 5) + h + s.charCodeAt(i) | 0;
		return "tp" + Math.abs(h).toString(36);
	}
	function textPath(text, pathD, opts) {
		const id = opts?.id ?? hashId(pathD);
		const offset = opts?.offset ?? 0;
		const fontSize = opts?.fontSize ?? 48;
		const fill = opts?.fill ?? "white";
		const fontFamily = opts?.fontFamily ?? "inherit";
		const fontWeight = opts?.fontWeight ?? "normal";
		const letterSpacing = opts?.letterSpacing ?? "normal";
		return [
			`<defs><path id="${id}" d="${pathD}" fill="none"/></defs>`,
			`<text font-size="${fontSize}" fill="${fill}" font-family="${fontFamily}" font-weight="${fontWeight}" letter-spacing="${letterSpacing}">`,
			`  <textPath href="#${id}" startOffset="${Math.round(offset * 100) / 100}%">${text}</textPath>`,
			`</text>`
		].join("\n");
	}
	var gradient_exports = /* @__PURE__ */ __exportAll({
		animate: () => animate,
		linear: () => linear,
		radial: () => radial
	});
	D([c]);
	function stableId(prefix, value) {
		const input = JSON.stringify(value);
		let hash = 5381;
		for (let i = 0; i < input.length; i++) hash = (hash << 5) + hash + input.charCodeAt(i) | 0;
		return `grad-${prefix}-${Math.abs(hash).toString(36)}`;
	}
	function stopEls(stops) {
		return stops.map((s) => {
			return `<stop offset="${typeof s.offset === "number" ? `${Math.round(s.offset * 1e3) / 10}%` : s.offset}" stop-color="${q(s.color).toRgbString()}"/>`;
		}).join("");
	}
	function angleToCoords(angle) {
		const rad = (angle - 90) * Math.PI / 180;
		return {
			x1: `${50 - Math.cos(rad) * 50}%`,
			y1: `${50 - Math.sin(rad) * 50}%`,
			x2: `${50 + Math.cos(rad) * 50}%`,
			y2: `${50 + Math.sin(rad) * 50}%`
		};
	}
	function linear(stops, opts = {}) {
		const id = opts.id ?? stableId("lin", {
			stops,
			opts
		});
		const coords = opts.angle != null ? angleToCoords(opts.angle) : {
			x1: "0%",
			y1: "0%",
			x2: "0%",
			y2: "100%"
		};
		return {
			id,
			defs: `<linearGradient id="${id}" x1="${opts.x1 ?? coords.x1}" y1="${opts.y1 ?? coords.y1}" x2="${opts.x2 ?? coords.x2}" y2="${opts.y2 ?? coords.y2}">${stopEls(stops)}</linearGradient>`,
			fill: `url(#${id})`
		};
	}
	function radial(stops, opts = {}) {
		const id = opts.id ?? stableId("rad", {
			stops,
			opts
		});
		return {
			id,
			defs: `<radialGradient id="${id}" cx="${opts.cx ?? "50%"}" cy="${opts.cy ?? "50%"}" r="${opts.r ?? "50%"}">${stopEls(stops)}</radialGradient>`,
			fill: `url(#${id})`
		};
	}
	function animate(stopsA, stopsB, progress, kind = "linear", opts) {
		const morphed = animateGradientStops(stopsA, stopsB, progress);
		const id = opts?.id ?? stableId(kind === "radial" ? "rad" : "lin", {
			stopsA,
			stopsB,
			kind,
			opts
		});
		return kind === "radial" ? radial(morphed, {
			...opts,
			id
		}) : linear(morphed, {
			...opts,
			id
		});
	}
	// packages/superimg-stdlib/dist/svg/woff.js
	//! Pure-TypeScript WOFF1 (`wOFF`, 0x774F4646) to SFNT unpacker and RFC 1950/1951
	//! zlib/DEFLATE decompressor. Keeps `@superimg/stdlib` runtime-neutral (no `node:zlib`).
	const WOFF1_MAGIC = 0x774f4646;
	function isWoff1(bytes) {
		if (bytes.byteLength < 44) return false;
		return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, false) === WOFF1_MAGIC;
	}
	const FIXED_LIT_LENGTHS = (() => {
		const lengths = /* @__PURE__ */ new Uint8Array(288);
		lengths.fill(8, 0, 144);
		lengths.fill(9, 144, 256);
		lengths.fill(7, 256, 280);
		lengths.fill(8, 280, 288);
		return lengths;
	})();
	const FIXED_DIST_LENGTHS = (() => {
		const lengths = /* @__PURE__ */ new Uint8Array(32);
		lengths.fill(5);
		return lengths;
	})();
	const CL_ORDER = [
		16,
		17,
		18,
		0,
		8,
		7,
		9,
		6,
		10,
		5,
		11,
		4,
		12,
		3,
		13,
		2,
		14,
		1,
		15
	];
	const LENGTH_BASE = [
		3,
		4,
		5,
		6,
		7,
		8,
		9,
		10,
		11,
		13,
		15,
		17,
		19,
		23,
		27,
		31,
		35,
		43,
		51,
		59,
		67,
		83,
		99,
		115,
		131,
		163,
		195,
		227,
		258
	];
	const LENGTH_EXTRA = [
		0,
		0,
		0,
		0,
		0,
		0,
		0,
		0,
		1,
		1,
		1,
		1,
		2,
		2,
		2,
		2,
		3,
		3,
		3,
		3,
		4,
		4,
		4,
		4,
		5,
		5,
		5,
		5,
		0
	];
	const DIST_BASE = [
		1,
		2,
		3,
		4,
		5,
		7,
		9,
		13,
		17,
		25,
		33,
		49,
		65,
		97,
		129,
		193,
		257,
		385,
		513,
		769,
		1025,
		1537,
		2049,
		3073,
		4097,
		6145,
		8193,
		12289,
		16385,
		24577
	];
	const DIST_EXTRA = [
		0,
		0,
		0,
		0,
		1,
		1,
		2,
		2,
		3,
		3,
		4,
		4,
		5,
		5,
		6,
		6,
		7,
		7,
		8,
		8,
		9,
		9,
		10,
		10,
		11,
		11,
		12,
		12,
		13,
		13
	];
	function buildHuffman(lengths) {
		let maxBits = 0;
		for (let i = 0; i < lengths.length; i++) if (lengths[i] > maxBits) maxBits = lengths[i];
		if (maxBits === 0) return {
			maxBits: 0,
			map: /* @__PURE__ */ new Map()
		};
		const blCount = new Uint16Array(maxBits + 1);
		for (let i = 0; i < lengths.length; i++) {
			const len = lengths[i];
			if (len > 0) blCount[len]++;
		}
		const nextCode = new Uint32Array(maxBits + 1);
		let code = 0;
		for (let bits = 1; bits <= maxBits; bits++) {
			code = code + blCount[bits - 1] << 1;
			nextCode[bits] = code;
		}
		const map = /* @__PURE__ */ new Map();
		for (let symbol = 0; symbol < lengths.length; symbol++) {
			const len = lengths[symbol];
			if (len !== 0) {
				const c = nextCode[len];
				nextCode[len] = c + 1;
				map.set(len << 16 | c, symbol);
			}
		}
		return {
			maxBits,
			map
		};
	}
	const FIXED_LIT_TABLE = buildHuffman(FIXED_LIT_LENGTHS);
	const FIXED_DIST_TABLE = buildHuffman(FIXED_DIST_LENGTHS);
	/**
	* Inflate a zlib-wrapped (RFC 1950) or raw DEFLATE (RFC 1951) byte stream.
	*/
	function inflateZlibOrDeflate(input, expectedLength) {
		if (input.byteLength < 2) return void 0;
		let pos = 0;
		const cmf = input[0];
		const flg = input[1];
		if ((cmf & 15) === 8 && cmf >>> 4 <= 7 && ((cmf << 8) + flg) % 31 === 0) {
			pos = 2;
			if ((flg & 32) !== 0) {
				if (input.byteLength < 6) return void 0;
				pos = 6;
			}
		}
		let bitPos = pos * 8;
		const totalBits = input.byteLength * 8;
		const readBits = (n) => {
			if (n === 0) return 0;
			if (bitPos + n > totalBits) throw new RangeError("Unexpected EOF in DEFLATE stream");
			let val = 0;
			for (let i = 0; i < n; i++) {
				const byteIdx = bitPos >>> 3;
				const bitIdx = bitPos & 7;
				val |= (input[byteIdx] >>> bitIdx & 1) << i;
				bitPos++;
			}
			return val;
		};
		const decodeSymbol = (table) => {
			let code = 0;
			for (let len = 1; len <= table.maxBits; len++) {
				if (bitPos >= totalBits) throw new RangeError("Unexpected EOF in Huffman code");
				const byteIdx = bitPos >>> 3;
				const bitIdx = bitPos & 7;
				code = (code << 1 | input[byteIdx] >>> bitIdx & 1) >>> 0;
				bitPos++;
				const sym = table.map.get(len << 16 | code);
				if (sym !== void 0) return sym;
			}
			throw new Error("Invalid Huffman code");
		};
		let out = new Uint8Array(expectedLength && expectedLength > 0 ? expectedLength : Math.max(256, input.byteLength * 3));
		let outLen = 0;
		const ensureCapacity = (extra) => {
			if (outLen + extra <= out.length) return;
			let nextCap = Math.max(out.length * 2, outLen + extra);
			const next = new Uint8Array(nextCap);
			next.set(out.subarray(0, outLen));
			out = next;
		};
		try {
			let bfinal = 0;
			while (bfinal === 0) {
				bfinal = readBits(1);
				const btype = readBits(2);
				if (btype === 0) {
					bitPos = bitPos + 7 & -8;
					const byteIdx = bitPos >>> 3;
					if (byteIdx + 4 > input.byteLength) return void 0;
					const len = input[byteIdx] | input[byteIdx + 1] << 8;
					const nlen = input[byteIdx + 2] | input[byteIdx + 3] << 8;
					if ((len ^ 65535) !== nlen) return void 0;
					bitPos += 32;
					const dataStart = bitPos >>> 3;
					if (dataStart + len > input.byteLength) return void 0;
					ensureCapacity(len);
					out.set(input.subarray(dataStart, dataStart + len), outLen);
					outLen += len;
					bitPos += len * 8;
				} else if (btype === 1 || btype === 2) {
					let litTable = FIXED_LIT_TABLE;
					let distTable = FIXED_DIST_TABLE;
					if (btype === 2) {
						const hlit = readBits(5) + 257;
						const hdist = readBits(5) + 1;
						const hclen = readBits(4) + 4;
						const clLengths = /* @__PURE__ */ new Uint8Array(19);
						for (let i = 0; i < hclen; i++) clLengths[CL_ORDER[i]] = readBits(3);
						const clTable = buildHuffman(clLengths);
						const allLengths = new Uint8Array(hlit + hdist);
						let idx = 0;
						while (idx < hlit + hdist) {
							const sym = decodeSymbol(clTable);
							if (sym < 16) allLengths[idx++] = sym;
							else if (sym === 16) {
								if (idx === 0) return void 0;
								const prev = allLengths[idx - 1];
								const repeat = readBits(2) + 3;
								for (let r = 0; r < repeat && idx < allLengths.length; r++) allLengths[idx++] = prev;
							} else if (sym === 17) {
								const repeat = readBits(3) + 3;
								for (let r = 0; r < repeat && idx < allLengths.length; r++) allLengths[idx++] = 0;
							} else if (sym === 18) {
								const repeat = readBits(7) + 11;
								for (let r = 0; r < repeat && idx < allLengths.length; r++) allLengths[idx++] = 0;
							} else return;
						}
						litTable = buildHuffman(allLengths.subarray(0, hlit));
						distTable = buildHuffman(allLengths.subarray(hlit));
					}
					while (true) {
						const sym = decodeSymbol(litTable);
						if (sym === 256) break;
						if (sym < 256) {
							ensureCapacity(1);
							out[outLen++] = sym;
						} else {
							const lenIdx = sym - 257;
							if (lenIdx < 0 || lenIdx >= LENGTH_BASE.length) return void 0;
							const length = LENGTH_BASE[lenIdx] + readBits(LENGTH_EXTRA[lenIdx]);
							const distSym = decodeSymbol(distTable);
							if (distSym < 0 || distSym >= DIST_BASE.length) return void 0;
							const distance = DIST_BASE[distSym] + readBits(DIST_EXTRA[distSym]);
							if (distance > outLen) return void 0;
							ensureCapacity(length);
							for (let i = 0; i < length; i++) {
								out[outLen] = out[outLen - distance];
								outLen++;
							}
						}
					}
				} else return;
			}
		} catch {
			return;
		}
		if (expectedLength !== void 0 && outLen !== expectedLength) return void 0;
		return out.subarray(0, outLen);
	}
	/**
	* Unpack a WOFF 1.0 (`wOFF`) container into a standard SFNT (`.ttf` / `.otf`) byte buffer.
	*/
	function decodeWoff1ToSfnt(bytes) {
		if (!isWoff1(bytes)) return void 0;
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		const flavor = view.getUint32(4, false);
		const numTables = view.getUint16(12, false);
		if (numTables === 0 || 44 + numTables * 20 > bytes.byteLength) return void 0;
		const entries = [];
		let sfntSize = 12 + numTables * 16;
		for (let i = 0; i < numTables; i++) {
			const base = 44 + i * 20;
			const tag = view.getUint32(base, false);
			const offset = view.getUint32(base + 4, false);
			const compLength = view.getUint32(base + 8, false);
			const origLength = view.getUint32(base + 12, false);
			const origChecksum = view.getUint32(base + 16, false);
			if (offset + compLength > bytes.byteLength || compLength > origLength) return;
			entries.push({
				tag,
				offset,
				compLength,
				origLength,
				origChecksum
			});
			sfntSize += origLength + 3 & -4;
		}
		const sfnt = new Uint8Array(sfntSize);
		const sfntView = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength);
		let maxPow2 = 1;
		let entrySelector = 0;
		while (maxPow2 * 2 <= numTables) {
			maxPow2 *= 2;
			entrySelector++;
		}
		const searchRange = maxPow2 * 16;
		const rangeShift = numTables * 16 - searchRange;
		sfntView.setUint32(0, flavor, false);
		sfntView.setUint16(4, numTables, false);
		sfntView.setUint16(6, searchRange, false);
		sfntView.setUint16(8, entrySelector, false);
		sfntView.setUint16(10, rangeShift, false);
		let writeOffset = 12 + numTables * 16;
		for (let i = 0; i < numTables; i++) {
			const entry = entries[i];
			const slice = bytes.subarray(entry.offset, entry.offset + entry.compLength);
			let tableBytes;
			if (entry.compLength === entry.origLength) tableBytes = slice;
			else {
				tableBytes = inflateZlibOrDeflate(slice, entry.origLength);
				if (!tableBytes || tableBytes.byteLength !== entry.origLength) return void 0;
			}
			const dirOffset = 12 + i * 16;
			sfntView.setUint32(dirOffset, entry.tag, false);
			sfntView.setUint32(dirOffset + 4, entry.origChecksum, false);
			sfntView.setUint32(dirOffset + 8, writeOffset, false);
			sfntView.setUint32(dirOffset + 12, entry.origLength, false);
			sfnt.set(tableBytes, writeOffset);
			writeOffset += entry.origLength + 3 & -4;
		}
		return sfnt;
	}
	// packages/superimg-stdlib/dist/svg.js
	//! Synchronous TTF/OTF/WOFF1 metrics. Glyph outlines are unused: advances come from
	//! hmtx, mapping from cmap, optional pair adjustments from kern format 0.
	const HEADER_SIZE = 12;
	const RECORD_SIZE = 16;
	function parseFontMetrics(rawBytes) {
		let bytes = rawBytes;
		if (isWoff1(rawBytes)) {
			const unpacked = decodeWoff1ToSfnt(rawBytes);
			if (!unpacked) throw new Error("Failed to unpack WOFF1 font container");
			bytes = unpacked;
		}
		if (bytes.byteLength < HEADER_SIZE) throw new Error("Font is too small to be SFNT");
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		const scaler = view.getUint32(0);
		if (scaler !== 65536 && scaler !== 0x4f54544f && scaler !== 0x74727565) throw new Error("Font is not a TrueType or CFF OpenType file");
		const tables = readTables(bytes, view);
		const head = required(tables, "head");
		const hhea = required(tables, "hhea");
		const hmtx = required(tables, "hmtx");
		const cmap = required(tables, "cmap");
		if (head.length < 20 || hhea.length < 36) throw new Error("Font head/hhea tables are truncated");
		const unitsPerEm = view.getUint16(head.offset + 18);
		if (unitsPerEm === 0) throw new Error("Font unitsPerEm is 0");
		const hheaAscent = view.getInt16(hhea.offset + 4);
		const hheaDescent = view.getInt16(hhea.offset + 6);
		const numberOfHMetrics = view.getUint16(hhea.offset + 34);
		if (numberOfHMetrics === 0) throw new Error("Font has no horizontal metrics");
		const typo = typoMetrics(view, tables.get("OS/2"));
		const ascent = typo?.ascent ?? hheaAscent;
		const descent = Math.abs(typo?.descent ?? hheaDescent);
		const glyphOf = readCmap(view, cmap);
		const advanceOf = glyphAdvance(view, hmtx, numberOfHMetrics);
		const pairs = readKern(view, tables.get("kern"));
		return {
			unitsPerEm,
			ascent,
			descent,
			advance(codePoint) {
				return advanceOf(glyphOf(codePoint) ?? 0);
			},
			kerning(left, right) {
				const a = glyphOf(left);
				const b = glyphOf(right);
				if (a === void 0 || b === void 0) return 0;
				return pairs.get(a << 16 | b) ?? 0;
			}
		};
	}
	function readTables(bytes, view) {
		const count = view.getUint16(4);
		const tables = /* @__PURE__ */ new Map();
		for (let index = 0; index < count; index++) {
			const record = HEADER_SIZE + index * RECORD_SIZE;
			if (record + RECORD_SIZE > bytes.byteLength) throw new Error("Font table directory is truncated");
			const tag = String.fromCharCode(bytes[record], bytes[record + 1], bytes[record + 2], bytes[record + 3]);
			const offset = view.getUint32(record + 8);
			const length = view.getUint32(record + 12);
			if (offset + length > bytes.byteLength) throw new Error(`Font table ${tag} is out of range`);
			tables.set(tag, {
				offset,
				length
			});
		}
		return tables;
	}
	function required(tables, tag) {
		const table = tables.get(tag);
		if (!table) throw new Error(`Font is missing the ${tag} table`);
		return table;
	}
	function typoMetrics(view, os2) {
		if (!os2 || os2.length < 72) return void 0;
		if ((view.getUint16(os2.offset + 62) & 128) === 0) return void 0;
		const ascent = view.getInt16(os2.offset + 68);
		const descent = view.getInt16(os2.offset + 70);
		if (ascent === 0 && descent === 0) return void 0;
		return {
			ascent,
			descent
		};
	}
	function glyphAdvance(view, hmtx, numberOfHMetrics) {
		const last = view.getUint16(hmtx.offset + (numberOfHMetrics - 1) * 4);
		return (glyphId) => {
			if (glyphId < numberOfHMetrics) return view.getUint16(hmtx.offset + glyphId * 4);
			return last;
		};
	}
	function readCmap(view, cmap) {
		if (cmap.length < 4) throw new Error("Font cmap is truncated");
		const start = cmap.offset;
		const count = view.getUint16(start + 2);
		const format4 = [];
		const format12 = [];
		for (let index = 0; index < count; index++) {
			const record = start + 4 + index * 8;
			if (record + 8 > start + cmap.length) throw new Error("Font cmap records are truncated");
			const platform = view.getUint16(record);
			const encoding = view.getUint16(record + 2);
			const offset = view.getUint32(record + 4);
			if (!(platform === 3 && (encoding === 1 || encoding === 10) || platform === 0)) continue;
			const sub = start + offset;
			if (sub + 2 > view.byteLength) continue;
			const format = view.getUint16(sub);
			const rank = platform === 3 ? 0 : 1;
			if (format === 12 && (encoding === 10 || platform === 0)) format12.push(parseCmap12(view, sub, rank));
			else if (format === 4 && (encoding === 1 || platform === 0)) format4.push(parseCmap4(view, sub, rank));
		}
		const usable = [...format12, ...format4].sort((left, right) => rankOf(left) - rankOf(right));
		return (codePoint) => {
			if (codePoint < 0) return void 0;
			for (const map of usable) {
				const glyph = map.glyphId(codePoint);
				if (glyph !== void 0 && glyph !== 0) return glyph;
			}
			for (const map of usable) {
				const glyph = map.glyphId(codePoint);
				if (glyph !== void 0) return glyph;
			}
		};
	}
	function rankOf(map) {
		return map.rank ?? 0;
	}
	function parseCmap4(view, offset, rank) {
		const length = view.getUint16(offset + 2);
		const segCount = view.getUint16(offset + 6) / 2;
		let cursor = offset + 14;
		const endCode = readU16s(view, cursor, segCount);
		cursor += segCount * 2 + 2;
		const startCode = readU16s(view, cursor, segCount);
		cursor += segCount * 2;
		const idDelta = readI16s(view, cursor, segCount);
		cursor += segCount * 2;
		const idRangeOffsetAt = cursor;
		const idRangeOffset = readU16s(view, cursor, segCount);
		const limit = offset + length;
		return {
			rank,
			glyphId(codePoint) {
				if (codePoint < 0 || codePoint > 65535) return void 0;
				let index = 0;
				while (index < segCount && (endCode[index] ?? 0) < codePoint) index++;
				if (index >= segCount) return void 0;
				const start = startCode[index] ?? 0;
				if (codePoint < start) return void 0;
				const delta = idDelta[index] ?? 0;
				const range = idRangeOffset[index] ?? 0;
				if (range === 0) return codePoint + delta & 65535;
				const glyphOffset = idRangeOffsetAt + index * 2 + range + (codePoint - start) * 2;
				if (glyphOffset + 2 > limit) return 0;
				const glyph = view.getUint16(glyphOffset);
				if (glyph === 0) return 0;
				return glyph + delta & 65535;
			}
		};
	}
	function parseCmap12(view, offset, rank) {
		const groups = view.getUint32(offset + 12);
		const records = [];
		let cursor = offset + 16;
		for (let index = 0; index < groups; index++) {
			records.push({
				start: view.getUint32(cursor),
				end: view.getUint32(cursor + 4),
				glyph: view.getUint32(cursor + 8)
			});
			cursor += 12;
		}
		return {
			rank,
			glyphId(codePoint) {
				if (codePoint < 0) return void 0;
				let lo = 0;
				let hi = records.length - 1;
				while (lo <= hi) {
					const mid = lo + hi >> 1;
					const group = records[mid];
					if (codePoint < group.start) hi = mid - 1;
					else if (codePoint > group.end) lo = mid + 1;
					else return group.glyph + (codePoint - group.start);
				}
			}
		};
	}
	function readKern(view, kern) {
		const pairs = /* @__PURE__ */ new Map();
		if (!kern || kern.length < 4) return pairs;
		if (view.getUint16(kern.offset) === 0) readMicrosoftKern(view, kern, pairs);
		else if (view.getUint32(kern.offset) === 65536) readAppleKern(view, kern, pairs);
		return pairs;
	}
	function readMicrosoftKern(view, kern, pairs) {
		const tables = view.getUint16(kern.offset + 2);
		let cursor = kern.offset + 4;
		const end = kern.offset + kern.length;
		for (let index = 0; index < tables && cursor + 6 <= end; index++) {
			const length = view.getUint16(cursor + 2);
			const coverage = view.getUint16(cursor + 4);
			const next = cursor + length;
			if (isFormat0Horizontal(coverage)) readKernPairs(view, cursor + 6, next, pairs);
			cursor = next;
		}
	}
	function readAppleKern(view, kern, pairs) {
		const tables = view.getUint32(kern.offset + 4);
		let cursor = kern.offset + 8;
		const end = kern.offset + kern.length;
		for (let index = 0; index < tables && cursor + 8 <= end; index++) {
			const length = view.getUint32(cursor);
			const coverage = view.getUint16(cursor + 4);
			const next = cursor + length;
			if (isFormat0Horizontal(coverage)) readKernPairs(view, cursor + 8, next, pairs);
			cursor = next;
		}
	}
	/** OpenType stores the subtable format in the high byte and horizontal in bit 0. */
	function isFormat0Horizontal(coverage) {
		return coverage >> 8 === 0 && ((coverage & 1) !== 0 || coverage === 0);
	}
	function readKernPairs(view, offset, end, pairs) {
		if (offset + 8 > end) return;
		const count = view.getUint16(offset);
		let cursor = offset + 8;
		for (let index = 0; index < count && cursor + 6 <= end; index++) {
			const left = view.getUint16(cursor);
			const right = view.getUint16(cursor + 2);
			pairs.set(left << 16 | right, view.getInt16(cursor + 4));
			cursor += 6;
		}
	}
	function readU16s(view, offset, count) {
		const values = [];
		for (let index = 0; index < count; index++) values.push(view.getUint16(offset + index * 2));
		return values;
	}
	function readI16s(view, offset, count) {
		const values = [];
		for (let index = 0; index < count; index++) values.push(view.getInt16(offset + index * 2));
		return values;
	}
	// packages/superimg-stdlib/dist/alea.js
	/**
	* Mash hash function for seeding
	*/
	function Mash() {
		let n = 0xefc8249d;
		const mash = function(data) {
			data = data.toString();
			for (let i = 0; i < data.length; i++) {
				n += data.charCodeAt(i);
				let h = .02519603282416938 * n;
				n = h >>> 0;
				h -= n;
				h *= n;
				n = h >>> 0;
				h -= n;
				n += h * 4294967296;
			}
			return (n >>> 0) * 23283064365386963e-26;
		};
		mash.version = "Mash 0.9";
		return mash;
	}
	/**
	* Create a new Alea PRNG instance
	* @param args - Seed arguments (strings or numbers)
	* @returns PRNG function
	*/
	function Alea(...args) {
		let s0 = 0;
		let s1 = 0;
		let s2 = 0;
		let c = 1;
		if (args.length === 0) args = [+/* @__PURE__ */ new Date()];
		const mash = Mash();
		s0 = mash(" ");
		s1 = mash(" ");
		s2 = mash(" ");
		for (let i = 0; i < args.length; i++) {
			const arg = args[i];
			if (arg === void 0) continue;
			s0 -= mash(arg);
			if (s0 < 0) s0 += 1;
			s1 -= mash(arg);
			if (s1 < 0) s1 += 1;
			s2 -= mash(arg);
			if (s2 < 0) s2 += 1;
		}
		const random = function() {
			const t = 2091639 * s0 + c * 23283064365386963e-26;
			s0 = s1;
			s1 = s2;
			return s2 = t - (c = t | 0);
		};
		random.next = random;
		random.uint32 = function() {
			return random() * 4294967296;
		};
		random.fract53 = function() {
			return random() + (random() * 2097152 | 0) * 11102230246251565e-32;
		};
		random.version = "Alea 0.9";
		random.args = args;
		random.exportState = function() {
			return [
				s0,
				s1,
				s2,
				c
			];
		};
		random.importState = function(state) {
			s0 = +state[0] || 0;
			s1 = +state[1] || 0;
			s2 = +state[2] || 0;
			c = +state[3] || 0;
		};
		return random;
	}
	const AleaFunction = Alea;
	AleaFunction.importState = function(state) {
		const random = Alea();
		random.importState(state);
		return random;
	};
	// packages/superimg-stdlib/dist/math2.js
	const SQRT3 = /*#__PURE__*/ Math.sqrt(3);
	const SQRT5 = /*#__PURE__*/ Math.sqrt(5);
	const F2 = .5 * (SQRT3 - 1);
	const G2 = (3 - SQRT3) / 6;
	const F3 = 1 / 3;
	const G3 = 1 / 6;
	(SQRT5 - 1) / 4;
	(5 - SQRT5) / 20;
	const fastFloor = (x) => Math.floor(x) | 0;
	const grad2 = /*#__PURE__*/ new Float64Array([
		1,
		1,
		-1,
		1,
		1,
		-1,
		-1,
		-1,
		1,
		0,
		-1,
		0,
		1,
		0,
		-1,
		0,
		0,
		1,
		0,
		-1,
		0,
		1,
		0,
		-1
	]);
	const grad3 = /*#__PURE__*/ new Float64Array([
		1,
		1,
		0,
		-1,
		1,
		0,
		1,
		-1,
		0,
		-1,
		-1,
		0,
		1,
		0,
		1,
		-1,
		0,
		1,
		1,
		0,
		-1,
		-1,
		0,
		-1,
		0,
		1,
		1,
		0,
		-1,
		1,
		0,
		1,
		-1,
		0,
		-1,
		-1
	]);
	/**
	* Creates a 2D noise function
	* @param random the random function that will be used to build the permutation table
	* @returns {NoiseFunction2D}
	*/
	function createNoise2D(random = Math.random) {
		const perm = buildPermutationTable(random);
		const permGrad2x = new Float64Array(perm).map((v) => grad2[v % 12 * 2]);
		const permGrad2y = new Float64Array(perm).map((v) => grad2[v % 12 * 2 + 1]);
		return function noise2D(x, y) {
			let n0 = 0;
			let n1 = 0;
			let n2 = 0;
			const s = (x + y) * F2;
			const i = fastFloor(x + s);
			const j = fastFloor(y + s);
			const t = (i + j) * G2;
			const X0 = i - t;
			const Y0 = j - t;
			const x0 = x - X0;
			const y0 = y - Y0;
			let i1, j1;
			if (x0 > y0) {
				i1 = 1;
				j1 = 0;
			} else {
				i1 = 0;
				j1 = 1;
			}
			const x1 = x0 - i1 + G2;
			const y1 = y0 - j1 + G2;
			const x2 = x0 - 1 + 2 * G2;
			const y2 = y0 - 1 + 2 * G2;
			const ii = i & 255;
			const jj = j & 255;
			let t0 = .5 - x0 * x0 - y0 * y0;
			if (t0 >= 0) {
				const gi0 = ii + perm[jj];
				const g0x = permGrad2x[gi0];
				const g0y = permGrad2y[gi0];
				t0 *= t0;
				n0 = t0 * t0 * (g0x * x0 + g0y * y0);
			}
			let t1 = .5 - x1 * x1 - y1 * y1;
			if (t1 >= 0) {
				const gi1 = ii + i1 + perm[jj + j1];
				const g1x = permGrad2x[gi1];
				const g1y = permGrad2y[gi1];
				t1 *= t1;
				n1 = t1 * t1 * (g1x * x1 + g1y * y1);
			}
			let t2 = .5 - x2 * x2 - y2 * y2;
			if (t2 >= 0) {
				const gi2 = ii + 1 + perm[jj + 1];
				const g2x = permGrad2x[gi2];
				const g2y = permGrad2y[gi2];
				t2 *= t2;
				n2 = t2 * t2 * (g2x * x2 + g2y * y2);
			}
			return 70 * (n0 + n1 + n2);
		};
	}
	/**
	* Creates a 3D noise function
	* @param random the random function that will be used to build the permutation table
	* @returns {NoiseFunction3D}
	*/
	function createNoise3D(random = Math.random) {
		const perm = buildPermutationTable(random);
		const permGrad3x = new Float64Array(perm).map((v) => grad3[v % 12 * 3]);
		const permGrad3y = new Float64Array(perm).map((v) => grad3[v % 12 * 3 + 1]);
		const permGrad3z = new Float64Array(perm).map((v) => grad3[v % 12 * 3 + 2]);
		return function noise3D(x, y, z) {
			let n0, n1, n2, n3;
			const s = (x + y + z) * F3;
			const i = fastFloor(x + s);
			const j = fastFloor(y + s);
			const k = fastFloor(z + s);
			const t = (i + j + k) * G3;
			const X0 = i - t;
			const Y0 = j - t;
			const Z0 = k - t;
			const x0 = x - X0;
			const y0 = y - Y0;
			const z0 = z - Z0;
			let i1, j1, k1;
			let i2, j2, k2;
			if (x0 >= y0) {
				if (y0 >= z0) {
					i1 = 1;
					j1 = 0;
					k1 = 0;
					i2 = 1;
					j2 = 1;
					k2 = 0;
				} else if (x0 >= z0) {
					i1 = 1;
					j1 = 0;
					k1 = 0;
					i2 = 1;
					j2 = 0;
					k2 = 1;
				} else {
					i1 = 0;
					j1 = 0;
					k1 = 1;
					i2 = 1;
					j2 = 0;
					k2 = 1;
				}
			} else if (y0 < z0) {
				i1 = 0;
				j1 = 0;
				k1 = 1;
				i2 = 0;
				j2 = 1;
				k2 = 1;
			} else if (x0 < z0) {
				i1 = 0;
				j1 = 1;
				k1 = 0;
				i2 = 0;
				j2 = 1;
				k2 = 1;
			} else {
				i1 = 0;
				j1 = 1;
				k1 = 0;
				i2 = 1;
				j2 = 1;
				k2 = 0;
			}
			const x1 = x0 - i1 + G3;
			const y1 = y0 - j1 + G3;
			const z1 = z0 - k1 + G3;
			const x2 = x0 - i2 + 2 * G3;
			const y2 = y0 - j2 + 2 * G3;
			const z2 = z0 - k2 + 2 * G3;
			const x3 = x0 - 1 + 3 * G3;
			const y3 = y0 - 1 + 3 * G3;
			const z3 = z0 - 1 + 3 * G3;
			const ii = i & 255;
			const jj = j & 255;
			const kk = k & 255;
			let t0 = .6 - x0 * x0 - y0 * y0 - z0 * z0;
			if (t0 < 0) n0 = 0;
			else {
				const gi0 = ii + perm[jj + perm[kk]];
				t0 *= t0;
				n0 = t0 * t0 * (permGrad3x[gi0] * x0 + permGrad3y[gi0] * y0 + permGrad3z[gi0] * z0);
			}
			let t1 = .6 - x1 * x1 - y1 * y1 - z1 * z1;
			if (t1 < 0) n1 = 0;
			else {
				const gi1 = ii + i1 + perm[jj + j1 + perm[kk + k1]];
				t1 *= t1;
				n1 = t1 * t1 * (permGrad3x[gi1] * x1 + permGrad3y[gi1] * y1 + permGrad3z[gi1] * z1);
			}
			let t2 = .6 - x2 * x2 - y2 * y2 - z2 * z2;
			if (t2 < 0) n2 = 0;
			else {
				const gi2 = ii + i2 + perm[jj + j2 + perm[kk + k2]];
				t2 *= t2;
				n2 = t2 * t2 * (permGrad3x[gi2] * x2 + permGrad3y[gi2] * y2 + permGrad3z[gi2] * z2);
			}
			let t3 = .6 - x3 * x3 - y3 * y3 - z3 * z3;
			if (t3 < 0) n3 = 0;
			else {
				const gi3 = ii + 1 + perm[jj + 1 + perm[kk + 1]];
				t3 *= t3;
				n3 = t3 * t3 * (permGrad3x[gi3] * x3 + permGrad3y[gi3] * y3 + permGrad3z[gi3] * z3);
			}
			return 32 * (n0 + n1 + n2 + n3);
		};
	}
	/**
	* Builds a random permutation table.
	* This is exported only for (internal) testing purposes.
	* Do not rely on this export.
	* @private
	*/
	function buildPermutationTable(random) {
		const tableSize = 512;
		const p = new Uint8Array(tableSize);
		for (let i = 0; i < tableSize / 2; i++) p[i] = i;
		for (let i = 0; i < tableSize / 2 - 1; i++) {
			const r = i + ~~(random() * (256 - i));
			const aux = p[i];
			p[i] = p[r];
			p[r] = aux;
		}
		for (let i = 256; i < tableSize; i++) p[i] = p[i - 256];
		return p;
	}
	//! Pure time-window and deterministic PRNG helpers usable outside `render(ctx)`.
	function resolveWindowEasing(ease) {
		if (ease === void 0) return void 0;
		if (typeof ease === "function") return ease;
		const fn = easing_exports$1[ease];
		if (typeof fn !== "function") throw new Error(`Unknown easing "${ease}". Valid names: ${EASING_NAMES.join(", ")}`);
		return fn;
	}
	/**
	* Pure clamped 0→1 window over `[start, end]` with optional easing.
	* Works with seconds, frames, or normalized progress — no `ctx.director()` required.
	*/
	function span(t, start, end, easing) {
		let raw;
		if (end === start) raw = t >= start ? 1 : 0;
		else {
			raw = (t - start) / (end - start);
			if (raw <= 0) raw = 0;
			else if (raw >= 1) raw = 1;
		}
		const fn = resolveWindowEasing(easing);
		return fn ? fn(raw) : raw;
	}
	/**
	* Pure fade-in → hold → fade-out visibility envelope over `[start, end]`.
	* Ramps 0→1 across `[start, start + fadeIn]`, holds at 1, ramps 1→0 across `[end - fadeOut, end]`.
	*/
	function env(t, start, end, fadeIn = .25, fadeOut = fadeIn, easing) {
		if (t <= start || t >= end || end <= start) return 0;
		const enter = fadeIn > 0 ? span(t, start, start + fadeIn, easing) : 1;
		const exit = fadeOut > 0 ? 1 - span(t, end - fadeOut, end, easing) : 1;
		return Math.min(enter, exit);
	}
	/**
	* Create a deterministic seeded PRNG returning numbers in `[0, 1)`.
	*/
	function seededRandom(seed = 0) {
		return AleaFunction(seed);
	}
	/**
	* Math utilities for SuperImg templates
	*
	* Provides common mathematical functions for animations, transformations, and calculations.
	*/
	/**
	* Linear interpolation between two values.
	* @ai-hint t is NOT clamped — values outside [0,1] extrapolate. Clamp first if needed: `lerp(a, b, clamp(t, 0, 1))`.
	* @param a - Start value
	* @param b - End value
	* @param t - Interpolation factor (typically 0-1, but not clamped)
	* @returns Interpolated value: `a + (b - a) * t`
	*/
	function lerp(a, b, t) {
		return a + (b - a) * t;
	}
	/**
	* Clamp a value between min and max.
	* @ai-hint Commonly used with time: `clamp(time / 1.5, 0, 1)` creates a 0→1 ramp over 1.5 s.
	* @param val - Value to clamp
	* @param min - Minimum value
	* @param max - Maximum value
	* @returns Value restricted to [min, max]
	*/
	function clamp(val, min, max) {
		return Math.min(Math.max(val, min), max);
	}
	/**
	* Inverse of lerp: given a value between a and b, return the normalized t in [0, 1].
	* @ai-hint Use to convert a value back to progress: `inverseLerp(0, 100, 50)` → 0.5
	* @param a - Start of range
	* @param b - End of range
	* @param value - Value within (or outside) the range
	* @returns Normalized position: (value - a) / (b - a). Not clamped. When a === b (degenerate range), returns 0.
	*/
	function inverseLerp(a, b, value) {
		if (a === b) return 0;
		return (value - a) / (b - a);
	}
	/**
	* Map a value from one range to another, clamping output to [outMin, outMax].
	* @ai-hint Use when you want mapped values to never exceed the output range.
	* @param val - Input value
	* @param inMin - Input range minimum
	* @param inMax - Input range maximum
	* @param outMin - Output range minimum
	* @param outMax - Output range maximum
	* @returns Mapped and clamped value
	*/
	function mapClamp(val, inMin, inMax, outMin, outMax) {
		const t = inverseLerp(inMin, inMax, val);
		const clamped = Math.max(0, Math.min(1, t));
		return outMin + (outMax - outMin) * clamped;
	}
	/**
	* Map a value from one range to another.
	* @ai-hint Does NOT clamp — output can exceed [outMin, outMax] if input exceeds [inMin, inMax].
	* @param val - Input value
	* @param inMin - Input range minimum
	* @param inMax - Input range maximum
	* @param outMin - Output range minimum
	* @param outMax - Output range maximum
	* @returns Mapped value: `outMin + (val - inMin) * (outMax - outMin) / (inMax - inMin)`
	*/
	function map(val, inMin, inMax, outMin, outMax) {
		return (val - inMin) * (outMax - outMin) / (inMax - inMin) + outMin;
	}
	/**
	* Generate a random number between min and max.
	* @ai-hint Not deterministic — different result every frame. For smooth randomness, use `noise()` instead.
	* @param min - Minimum value (inclusive)
	* @param max - Maximum value (exclusive)
	* @returns Random float in [min, max)
	*/
	function random(min, max) {
		return Math.random() * (max - min) + min;
	}
	/**
	* Generate a random integer between min and max (inclusive)
	* @param min - Minimum value
	* @param max - Maximum value
	* @returns Random integer
	*/
	function randomInt(min, max) {
		return Math.floor(Math.random() * (max - min + 1)) + min;
	}
	/**
	* Shuffle an array using Fisher-Yates algorithm
	* @param array - Array to shuffle
	* @returns New shuffled array
	*/
	function shuffle(array) {
		const result = [...array];
		for (let i = result.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			const tmp = result[i];
			result[i] = result[j];
			result[j] = tmp;
		}
		return result;
	}
	let noise2DFn = createNoise2D();
	let noise3DFn = createNoise3D();
	/**
	* Set the noise seed for reproducible noise
	* @param seed - Seed value
	*/
	function setNoiseSeed(seed) {
		const prng = AleaFunction(seed);
		noise2DFn = createNoise2D(prng);
		noise3DFn = createNoise3D(prng);
	}
	/**
	* Simple 1D noise function for smooth random values
	* Uses 2D noise with y=0 for 1D output
	* @param x - Input coordinate
	* @returns Noise value between -1 and 1
	*/
	function noise$1(x) {
		return noise2DFn(x, 0);
	}
	/**
	* 2D noise function for smooth random values
	* @param x - X coordinate
	* @param y - Y coordinate
	* @returns Noise value between -1 and 1
	*/
	function noise2D(x, y) {
		return noise2DFn(x, y);
	}
	/**
	* 3D noise function for smooth random values
	* @param x - X coordinate
	* @param y - Y coordinate
	* @param z - Z coordinate
	* @returns Noise value between -1 and 1
	*/
	function noise3D(x, y, z) {
		return noise3DFn(x, y, z);
	}
	/**
	* Convert degrees to radians
	* @param deg - Degrees
	* @returns Radians
	*/
	function degToRad(deg) {
		return deg * (Math.PI / 180);
	}
	/**
	* Convert radians to degrees
	* @param rad - Radians
	* @returns Degrees
	*/
	function radToDeg(rad) {
		return rad * (180 / Math.PI);
	}
	/**
	* Hermite interpolation: smooth 0→1 transition between edge0 and edge1.
	* @ai-hint Used in shaders and smooth transitions. Returns 0 for x ≤ edge0, 1 for x ≥ edge1.
	* @param edge0 - Start of transition
	* @param edge1 - End of transition
	* @param x - Input value
	* @returns Value in [0, 1] with smooth edges
	*/
	function smoothstep(edge0, edge1, x) {
		const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
		return t * t * (3 - 2 * t);
	}
	/**
	* Step function: returns 0 if x < edge, 1 otherwise.
	* @ai-hint Fundamental in graphics. Use for hard cutoffs.
	* @param edge - Threshold
	* @param x - Input value
	* @returns 0 or 1
	*/
	function step(edge, x) {
		return x < edge ? 0 : 1;
	}
	/**
	* Fractional part of x (x - floor(x)).
	* @ai-hint Common for looping animations: fract(time) gives 0→1 each cycle.
	* @param x - Input value
	* @returns Value in [0, 1)
	*/
	function fract(x) {
		return x - Math.floor(x);
	}
	/**
	* Sign of x: -1 if negative, 0 if zero, 1 if positive.
	* @param x - Input value
	* @returns -1, 0, or 1
	*/
	function sign(x) {
		if (x > 0) return 1;
		if (x < 0) return -1;
		return 0;
	}
	/**
	* Wrap t to [0, length). Use for looping animations.
	* @ai-hint repeat(time, 2) gives 0→2, 0→2, ... for a 2-second loop.
	* @param t - Time or value
	* @param length - Period length
	* @returns Value in [0, length)
	*/
	function repeat$1(t, length) {
		return clamp(t - Math.floor(t / length) * length, 0, length);
	}
	/**
	* Oscillate between 0 and length (ping-pong). Use for back-and-forth motion.
	* @ai-hint pingPong(time, 1) goes 0→1→0→1... over time.
	* @param t - Time or value
	* @param length - Amplitude/period
	* @returns Value in [0, length]
	*/
	function pingPong(t, length) {
		const x = repeat$1(t, length * 2);
		return length - Math.abs(x - length);
	}
	// packages/superimg-stdlib/dist/math.js
	var math_exports = /* @__PURE__ */ __exportAll$1({
		clamp: () => clamp,
		degToRad: () => degToRad,
		env: () => env,
		fract: () => fract,
		inverseLerp: () => inverseLerp,
		lerp: () => lerp,
		map: () => map,
		mapClamp: () => mapClamp,
		noise: () => noise$1,
		noise2D: () => noise2D,
		noise3D: () => noise3D,
		pingPong: () => pingPong,
		radToDeg: () => radToDeg,
		random: () => random,
		randomInt: () => randomInt,
		repeat: () => repeat$1,
		seededRandom: () => seededRandom,
		setNoiseSeed: () => setNoiseSeed,
		shuffle: () => shuffle,
		sign: () => sign,
		smoothstep: () => smoothstep,
		span: () => span,
		step: () => step
	});
	// packages/superimg-stdlib/dist/color.js
	var color_exports = /* @__PURE__ */ __exportAll$1({
		alpha: () => alpha,
		animateGradientStops: () => animateGradientStops,
		darken: () => darken,
		desaturate: () => desaturate,
		hexToRgb: () => hexToRgb,
		hsl: () => hsl,
		hslToRgb: () => hslToRgb,
		isLight: () => isLight,
		lighten: () => lighten,
		linearGradient: () => linearGradient,
		mix: () => mix,
		parseColor: () => parseColor,
		radialGradient: () => radialGradient,
		rgbToHex: () => rgbToHex,
		rgbToHsl: () => rgbToHsl,
		saturate: () => saturate
	});
	/**
	* Color manipulation utilities for SuperImg templates
	*
	* Provides functions for color conversion, manipulation, and formatting.
	* Uses colord library for robust color operations.
	*/
	D([c]);
	/**
	* Convert hex color to RGB.
	* @ai-hint Accepts both "#FF0000" and "FF0000" (with or without `#`). Throws on invalid input.
	* @param hex - Hex color string (e.g., "#FF0000" or "FF0000")
	* @returns RGB object `{ r: number, g: number, b: number }` with values in [0, 255]
	*/
	function hexToRgb(hex) {
		const c = q(hex.startsWith("#") ? hex : `#${hex}`);
		if (!c.isValid()) throw new Error(`Invalid hex color: ${hex}`);
		const { r, g, b } = c.toRgb();
		return {
			r,
			g,
			b
		};
	}
	/**
	* Convert RGB to hex color
	* @param r - Red (0-255)
	* @param g - Green (0-255)
	* @param b - Blue (0-255)
	* @returns Hex color string
	*/
	function rgbToHex(r, g, b) {
		return q({
			r,
			g,
			b
		}).toHex();
	}
	/**
	* Convert HSL to RGB
	* @param h - Hue (0-360)
	* @param s - Saturation (0-100)
	* @param l - Lightness (0-100)
	* @returns RGB object
	*/
	function hslToRgb(h, s, l) {
		const { r, g, b } = q({
			h,
			s,
			l
		}).toRgb();
		return {
			r,
			g,
			b
		};
	}
	/**
	* Convert RGB to HSL
	* @param r - Red (0-255)
	* @param g - Green (0-255)
	* @param b - Blue (0-255)
	* @returns HSL object
	*/
	function rgbToHsl(r, g, b) {
		const { h, s, l } = q({
			r,
			g,
			b
		}).toHsl();
		return {
			h: Math.round(h),
			s: Math.round(s),
			l: Math.round(l)
		};
	}
	/**
	* Create an HSL color string from hue, saturation, and lightness values.
	* @ai-hint Returns a CSS `hsl()` string, safe to use directly in style attributes.
	* @param h - Hue (0-360)
	* @param s - Saturation (0-100)
	* @param l - Lightness (0-100)
	* @returns CSS HSL color string, e.g. `"hsl(180, 50%, 50%)"`
	*/
	function hsl(h, s, l) {
		return `hsl(${Math.round(h)}, ${Math.round(s)}%, ${Math.round(l)}%)`;
	}
	/**
	* Parse a color string to RGB
	* Supports hex (#FF0000), rgb(r,g,b), hsl(h,s%,l%), and named colors
	* @param str - Color string
	* @returns RGB object
	*/
	function parseColor(str) {
		const c = q(str);
		if (!c.isValid()) throw new Error(`Invalid color format: ${str}`);
		const { r, g, b } = c.toRgb();
		return {
			r,
			g,
			b
		};
	}
	/**
	* Darken a color by a percentage.
	* @ai-hint amount is 0-100 (percentage), not 0-1. `darken('#fff', 50)` → mid-gray.
	* @param color - Color string (hex, rgb, hsl, named)
	* @param amount - Amount to darken (0-100), where 100 = black
	* @returns Darkened color as hex string
	*/
	function darken(color, amount) {
		return q(color).darken(amount / 100).toHex();
	}
	/**
	* Lighten a color by a percentage.
	* @ai-hint amount is 0-100 (percentage), not 0-1. `lighten('#000', 50)` → mid-gray.
	* @param color - Color string (hex, rgb, hsl, named)
	* @param amount - Amount to lighten (0-100), where 100 = white
	* @returns Lightened color as hex string
	*/
	function lighten(color, amount) {
		return q(color).lighten(amount / 100).toHex();
	}
	/**
	* Add alpha channel to a color.
	* @ai-hint Returns `rgba(...)` string, safe to use directly in CSS/HTML style attributes.
	* @param color - Color string (hex, rgb, hsl, named)
	* @param opacity - Opacity value in [0, 1] where 0 = transparent, 1 = opaque
	* @returns RGBA color string, e.g. `"rgba(255, 0, 0, 0.5)"`
	*/
	function alpha(color, opacity) {
		const { r, g, b, a } = q(color).alpha(opacity).toRgb();
		return `rgba(${r}, ${g}, ${b}, ${a})`;
	}
	/**
	* Mix two colors.
	* @ai-hint weight=1 returns c1, weight=0 returns c2 — opposite of CSS `color-mix()`.
	* @param c1 - First color
	* @param c2 - Second color
	* @param weight - Weight of first color in [0, 1]. 1 = all c1, 0 = all c2.
	* @returns Mixed color as hex string
	*/
	function mix(c1, c2, weight) {
		return q(c1).mix(c2, 1 - weight).toHex();
	}
	/**
	* Saturate a color by a percentage
	* @param color - Color string
	* @param amount - Amount to saturate (0-100)
	* @returns Saturated color as hex
	*/
	function saturate(color, amount) {
		return q(color).saturate(amount / 100).toHex();
	}
	/**
	* Desaturate a color by a percentage
	* @param color - Color string
	* @param amount - Amount to desaturate (0-100)
	* @returns Desaturated color as hex
	*/
	function desaturate(color, amount) {
		return q(color).desaturate(amount / 100).toHex();
	}
	/**
	* Check if a color is light (useful for text color decisions)
	* @param color - Color string
	* @returns True if color is light
	*/
	function isLight(color) {
		return q(color).isLight();
	}
	// packages/superimg-stdlib/dist/text.js
	var text_exports = /* @__PURE__ */ __exportAll$1({
		cursor: () => cursor,
		escapeHtml: () => escapeHtml,
		formatCompact: () => formatCompact,
		formatCurrency: () => formatCurrency,
		formatNumber: () => formatNumber,
		pad: () => pad,
		pluralize: () => pluralize,
		slugify: () => slugify,
		truncate: () => truncate,
		type: () => type,
		typeDuration: () => typeDuration,
		wrap: () => wrap
	});
	/**
	* Text manipulation utilities for SuperImg templates
	*
	* Provides functions for text formatting, truncation, and formatting.
	*/
	/**
	* Truncate a string to a maximum length
	* @param str - String to truncate
	* @param len - Maximum length
	* @param suffix - Suffix to append (default: "...")
	* @returns Truncated string
	*/
	function truncate(str, len, suffix = "...") {
		if (str.length <= len) return str;
		return str.substring(0, len - suffix.length) + suffix;
	}
	/**
	* Pluralize a word based on count
	* @param n - Count
	* @param singular - Singular form
	* @param plural - Plural form (optional, defaults to singular + 's')
	* @returns Pluralized word
	*/
	function pluralize(n, singular, plural) {
		if (n === 1) return singular;
		return plural || singular + "s";
	}
	/**
	* Format a number with locale-specific formatting
	* @param num - Number to format
	* @param locale - Locale string (e.g., "en-US", "de-DE")
	* @returns Formatted number string
	*/
	function formatNumber(num, locale = "en-US") {
		return new Intl.NumberFormat(locale).format(num);
	}
	/**
	* Format a number with compact notation (e.g. 1234 → "1.2K", 1_500_000 → "1.5M").
	* Uses Intl.NumberFormat's "compact" notation for proper i18n.
	*
	* @param num - Number to format
	* @param locale - Locale string (default: "en-US")
	* @returns Compact-notation string
	*/
	function formatCompact(num, locale = "en-US") {
		return new Intl.NumberFormat(locale, {
			notation: "compact",
			maximumFractionDigits: 1
		}).format(num);
	}
	/**
	* Format a number as currency
	* @param num - Number to format
	* @param currency - Currency code (e.g., "USD", "EUR")
	* @param locale - Locale string (e.g., "en-US", "de-DE")
	* @returns Formatted currency string
	*/
	function formatCurrency(num, currency = "USD", locale = "en-US") {
		return new Intl.NumberFormat(locale, {
			style: "currency",
			currency
		}).format(num);
	}
	/**
	* Convert a string to a URL-friendly slug
	* @param str - String to slugify
	* @returns Slug string
	*/
	function slugify(str) {
		return str.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
	}
	/**
	* Pad a string to a specific length
	* @param str - String to pad
	* @param len - Target length
	* @param char - Padding character (default: " ")
	* @param side - Side to pad ("left", "right", or "both", default: "right")
	* @returns Padded string
	*/
	function pad(str, len, char = " ", side = "right") {
		const strLen = str.length;
		if (strLen >= len) return str;
		const padding = char.repeat(len - strLen);
		switch (side) {
			case "left": return padding + str;
			case "both": {
				const leftPad = Math.floor((len - strLen) / 2);
				const rightPad = len - strLen - leftPad;
				return char.repeat(leftPad) + str + char.repeat(rightPad);
			}
			default: return str + padding;
		}
	}
	/**
	* Wrap text into lines based on maximum characters per line
	* @param text - Text to wrap
	* @param maxCharsPerLine - Maximum characters per line
	* @returns Array of wrapped lines
	*/
	function wrap(text, maxCharsPerLine) {
		if (maxCharsPerLine <= 0) return [text];
		const words = text.split(" ");
		const lines = [];
		let currentLine = "";
		for (const word of words) {
			const testLine = currentLine ? currentLine + " " + word : word;
			if (testLine.length > maxCharsPerLine) {
				if (currentLine) {
					lines.push(currentLine);
					currentLine = word;
				} else {
					lines.push(word);
					currentLine = "";
				}
			} else currentLine = testLine;
		}
		if (currentLine) lines.push(currentLine);
		return lines.length > 0 ? lines : [""];
	}
	/**
	* Progress-driven text reveal.
	*
	* Takes a string and a progress value (0–1) and returns the visible portion.
	* Compose with `std.code.highlight()` for syntax-highlighted code typing,
	* or with `ctx.director()` / `track().*` to score and sync typing events.
	*
	* @param text - Full text to reveal
	* @param progress - Progress value, typically 0–1 (clamped internally)
	* @param options - Options for granularity
	* @returns TypeResult with visible text and state
	*
	* @example
	* ```ts
	* // Character-by-character (default)
	* const { visible, typing } = std.text.type("Hello!", progress);
	*
	* // Word-by-word
	* const { visible } = std.text.type("Hello World", progress, { by: 'word' });
	*
	* // Line-by-line (great for code)
	* const { visible } = std.text.type(CODE, progress, { by: 'line' });
	* const highlighted = std.code.highlight(visible, { lang: 'typescript' });
	* ```
	*/
	function type(text, progress, options) {
		const clamped = Math.max(0, Math.min(1, progress));
		const by = options?.by ?? "char";
		const variance = Math.max(0, Math.min(1, options?.variance ?? 0));
		let total;
		let index;
		let visible;
		switch (by) {
			case "word": {
				const words = text.split(/(\s+)/);
				const wordTokens = [];
				for (let i = 0; i < words.length; i++) if ((words[i] ?? "").trim().length > 0) wordTokens.push(i);
				total = wordTokens.length;
				index = Math.floor(clamped * total);
				if (index >= total) visible = text;
				else if (index <= 0) visible = "";
				else {
					const lastWordIdx = wordTokens[index - 1] ?? 0;
					visible = words.slice(0, lastWordIdx + 1).join("");
				}
				break;
			}
			case "line": {
				const lines = text.split("\n");
				total = lines.length;
				index = Math.floor(clamped * total);
				if (index >= total) visible = text;
				else if (index <= 0) visible = "";
				else visible = lines.slice(0, index).join("\n");
				break;
			}
			default:
				total = text.length;
				if (variance > 0 && total > 0) index = weightedCharIndex(text, clamped, variance);
				else index = Math.floor(clamped * total);
				visible = text.slice(0, Math.min(index, total));
		}
		const isTyping = clamped > 0 && clamped < 1;
		const cursorVisible = isTyping ? true : cursor(options?.time ?? 0, options?.cursorRate ?? 3);
		return {
			visible,
			typing: isTyping,
			done: clamped >= 1,
			index,
			total,
			cursorVisible
		};
	}
	/**
	* Compute character index using weighted progress for natural typing rhythm.
	* Heavier weights = more time spent on that character (slower typing).
	*/
	function weightedCharIndex(text, progress, variance) {
		const len = text.length;
		if (progress <= 0) return 0;
		if (progress >= 1) return len;
		let totalWeight = 0;
		const cumulative = new Float64Array(len + 1);
		for (let i = 0; i < len; i++) {
			let w = 1;
			const ch = text[i] ?? "";
			if (ch === "\n") w += 3 * variance;
			else if ("{()}[];:<>=".includes(ch)) w += 1.5 * variance;
			else if (i > 0 && (text[i - 1] ?? "") === " ") w += .5 * variance;
			totalWeight += w;
			cumulative[i + 1] = totalWeight;
		}
		const target = progress * totalWeight;
		let lo = 0;
		let hi = len;
		while (lo < hi) {
			const mid = lo + hi >> 1;
			if ((cumulative[mid + 1] ?? 0) <= target) lo = mid + 1;
			else hi = mid;
		}
		return lo;
	}
	/**
	* Calculate how many seconds a typing animation should take.
	*
	* Use the returned duration to derive progress:
	* ```ts
	* const dur = std.text.typeDuration(text, { speed: 40 });
	* const progress = std.math.clamp(time / dur, 0, 1);
	* const { visible } = std.text.type(text, progress);
	* ```
	*
	* @param text - The text that will be typed
	* @param options - Speed and granularity options
	* @returns Duration in seconds
	*/
	function typeDuration(text, options) {
		const by = options?.by ?? "char";
		const speed = options?.speed ?? {
			char: 30,
			word: 5,
			line: 2
		}[by];
		if (speed <= 0) return 0;
		let unitCount;
		switch (by) {
			case "word":
				unitCount = text.split(/\s+/).filter((w) => w.length > 0).length;
				break;
			case "line":
				unitCount = text.split("\n").length;
				break;
			default: unitCount = text.length;
		}
		return unitCount / speed;
	}
	/**
	* Blinking cursor helper.
	*
	* Returns true when cursor should be visible, false when hidden.
	* Toggles at the given rate (blinks per second).
	*
	* @param time - Current time in seconds (e.g., ctx.timeline.seconds)
	* @param rate - Blinks per second (default: 3)
	* @returns Whether the cursor should be visible
	*
	* @example
	* ```ts
	* const show = std.text.cursor(time);
	* return `${visible}${show ? '▋' : ''}`;
	* ```
	*/
	function cursor(time, rate = 3) {
		return Math.floor(time * rate) % 2 === 0;
	}
	// packages/superimg-stdlib/dist/responsive.js
	var responsive_exports = /* @__PURE__ */ __exportAll$1({
		createResponsive: () => createResponsive,
		responsive: () => responsive
	});
	function responsive(options, ctx) {
		if (ctx.isSquare && options.square !== void 0) return options.square;
		if (ctx.isPortrait && options.portrait !== void 0) return options.portrait;
		if (ctx.isLandscape && options.landscape !== void 0) return options.landscape;
		return options.default ?? options.landscape ?? options.portrait;
	}
	function createResponsive(ctx) {
		function select(options) {
			return responsive(options, ctx);
		}
		return select;
	}
	// packages/superimg-stdlib/dist/layout-timeline.js
	/**
	* Map absolute-second segments to a director phase layout.
	*
	* @param segments - name → duration in seconds (must be > 0). Object key order is preserved.
	* @returns percent phases (sum 100%), totalSeconds, and stable order
	*
	* @example
	* ```ts
	* const { phases, totalSeconds } = layoutTimeline({ boot: 1, type: 2, event_0: 0.9 });
	* // resolve: return { duration: `${totalSeconds}s`, phases }
	* // render:  const d = ctx.director(phases)
	* ```
	*/
	function layoutTimeline(segments) {
		const order = Object.keys(segments);
		if (order.length === 0) throw new Error("layoutTimeline(): segments must have at least one phase");
		const seconds = order.map((name) => {
			const s = segments[name];
			if (!Number.isFinite(s) || s <= 0) throw new Error(`layoutTimeline(): segment "${name}" must be a finite number > 0 (got ${s})`);
			return s;
		});
		const totalSeconds = seconds.reduce((a, b) => a + b, 0);
		const phases = {};
		for (let i = 0; i < order.length; i++) {
			const name = order[i];
			phases[name] = `${seconds[i] / totalSeconds * 100}%`;
		}
		return {
			phases,
			totalSeconds,
			order
		};
	}
	// packages/superimg-stdlib/dist/oscillate.js
	/**
	* Continuous motion primitives — pure functions of time, render-safe.
	*
	* All functions accept time in seconds (from `ctx.timeline.seconds`).
	* `period` can be a string ("1s", "500ms") or a number (seconds).
	*/
	function parsePeriod(period) {
		if (typeof period === "number") return period;
		const s = period.trim();
		if (s.endsWith("ms")) return parseFloat(s) / 1e3;
		if (s.endsWith("s")) return parseFloat(s);
		throw new Error(`oscillate: period "${period}" must end with "s" or "ms"`);
	}
	/**
	* Smooth sine oscillation between `from` and `to` over `period`.
	*
	* @example
	* // Float a card up and down
	* const floatY = std.oscillate(time, { period: "2s", from: -4, to: 4 });
	* const pulseScale = std.oscillate(time, { period: "1s", from: 0.98, to: 1.02 });
	*/
	function oscillate(time, opts) {
		const period = parsePeriod(opts.period);
		const from = opts.from ?? -1;
		const to = opts.to ?? 1;
		const t = time / period * Math.PI * 2;
		const sine = (Math.sin(t) + 1) / 2;
		return from + (to - from) * sine;
	}
	/**
	* 0→1 sawtooth that resets each period.
	*
	* @example
	* const spinAngle = std.loop(time, { period: "3s" }) * 360;
	*/
	function loop(time, opts) {
		const period = parsePeriod(opts.period);
		return repeat$2(time, period) / period;
	}
	/**
	* 0→1→0 triangle that bounces each period.
	*
	* @example
	* const breathe = std.pingpong(time, { period: "2s" });
	*/
	function pingpong(time, opts) {
		const period = parsePeriod(opts.period);
		return pingPong$1(time, period / 2) / (period / 2);
	}
	/**
	* Seeded smooth noise — deterministic, no `Math.random()`.
	* Different seeds produce different patterns; same seed + time always gives the same value.
	*
	* @example
	* const jitterX = std.wiggle(time, 0, { freq: 2, amp: 8 });
	* const jitterY = std.wiggle(time, 1, { freq: 2, amp: 8 });
	*/
	function wiggle(time, seed, opts) {
		const freq = opts?.freq ?? 1;
		const amp = opts?.amp ?? 1;
		const t = time * freq + seed * 1234.5678;
		return amp * (Math.sin(t * 1) * .5 + Math.sin(t * 1.7) * .25 + Math.sin(t * 3.1) * .125 + Math.sin(t * 5.3) * .063);
	}
	// packages/superimg-stdlib/dist/exposure.js
	/**
	* Hold on the first frame in each group of `n` frames.
	* @example onN(7, 3) // 6
	*/
	const onN = Object.assign((frame, n) => {
		if (!Number.isFinite(frame) || !Number.isSafeInteger(n) || n < 1) throw new RangeError("onN requires a finite frame and a positive integer cadence");
		return Math.floor(frame / n) * n;
	}, {
	/**
	* The same frame hold expressed in seconds at a positive frame rate.
	* @example onN.seconds(7 / 24, 3, 24) // 0.25
	*/
seconds(seconds, n, fps) {
		if (!Number.isFinite(fps) || fps <= 0) throw new RangeError("onN.seconds requires a positive finite frame rate");
		const frame = onN(seconds * fps, n);
		const start = frame / fps;
		const next = (frame + n) / fps;
		if (seconds < start) return (frame - n) / fps;
		return next > start && seconds >= next ? next : start;
	} });
	function exposure(sheet, { loop = false } = {}) {
		let entries;
		if (typeof sheet === "string") {
			const runs = [];
			for (const key of sheet) {
				const last = runs.at(-1);
				if (last?.[0] === key) last[1]++;
				else runs.push([key, 1]);
			}
			entries = runs;
		} else entries = sheet;
		if (entries.length === 0) throw new RangeError("exposure requires at least one drawing");
		let total = 0;
		const rows = /* @__PURE__ */ new Map();
		const exposures = entries.map(([key, frames], index) => {
			if (!Number.isSafeInteger(frames) || frames < 1 || !Number.isSafeInteger(total + frames)) throw new RangeError("exposure requires positive integer holds and a safe total frame count");
			const cell = {
				index,
				startFrame: total,
				frames
			};
			let row = rows.get(key);
			if (!row) {
				row = {
					key,
					cells: []
				};
				rows.set(key, row);
			}
			row.cells.push(cell);
			total += frames;
			return {
				key,
				...cell
			};
		});
		return {
			total,
			drawings: exposures.length,
			keys: Object.freeze([...rows.keys()]),
			at(frame) {
				if (!Number.isFinite(frame)) throw new RangeError("exposure.at requires a finite frame");
				const whole = Math.floor(frame);
				const remainder = whole % total || 0;
				const sample = loop ? remainder < 0 ? remainder + total : remainder : clamp$1(whole, 0, total - 1);
				let low = 0;
				let high = exposures.length - 1;
				while (low < high) {
					const mid = Math.floor((low + high + 1) / 2);
					if (exposures[mid].startFrame <= sample) low = mid;
					else high = mid - 1;
				}
				const { key, index, startFrame } = exposures[low];
				return {
					key,
					index,
					frameInDrawing: sample - startFrame
				};
			},
			toDopeSheet() {
				return {
					total,
					rows: Array.from(rows.values(), ({ key, cells }) => ({
						key,
						cells: cells.map((cell) => ({ ...cell }))
					}))
				};
			}
		};
	}
	// packages/superimg-stdlib/dist/noise.js
	function sampler(sample) {
		return (x, y, z, options) => sample(x, typeof y === "number" ? y : 0, typeof z === "number" ? z : 0, typeof y === "object" ? y : typeof z === "object" ? z : options);
	}
	function hash(value) {
		value = Math.imul(value ^ value >>> 16, 569420461);
		value = Math.imul(value ^ value >>> 15, 0x735a2d97);
		return (value ^ value >>> 15) >>> 0;
	}
	function lattice(x, y, z, seed) {
		return hash(seed ^ Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(z, 0xc2b2ae3d)) / 0x80000000 - 1;
	}
	function fade(t) {
		return t * t * t * (t * (6 * t - 15) + 10);
	}
	function sampleNoise(x, y, z, seed) {
		if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new RangeError("noise requires finite coordinates");
		const ix = Math.floor(x);
		const iy = Math.floor(y);
		const iz = Math.floor(z);
		const u = fade(x - ix);
		const v = fade(y - iy);
		const w = fade(z - iz);
		const plane = (layer) => lerp$1(lerp$1(lattice(ix, iy, layer, seed), lattice(ix + 1, iy, layer, seed), u), lerp$1(lattice(ix, iy + 1, layer, seed), lattice(ix + 1, iy + 1, layer, seed), u), v);
		return clamp$1(lerp$1(plane(iz), plane(iz + 1), w), -1, 1);
	}
	function checkSeed(seed) {
		if (!Number.isSafeInteger(seed)) throw new RangeError("noise requires a safe integer seed");
	}
	const fbm = sampler((x, y, z, { seed = 0, octaves = 4, gain = .5, lacunarity = 2 } = {}) => {
		checkSeed(seed);
		if (!Number.isInteger(octaves) || octaves < 1 || octaves > 32 || !(gain >= 0 && gain <= 1) || !Number.isFinite(lacunarity) || lacunarity <= 0) throw new RangeError("invalid noise.fbm octave count, gain, or lacunarity");
		let sum = 0;
		let weight = 0;
		let amplitude = 1;
		for (let octave = 0; octave < octaves && amplitude > 0; octave++) {
			const frequency = lacunarity ** octave;
			const octaveSeed = seed ^ Math.imul(octave, 0x9e3779b1);
			sum += amplitude * sampleNoise(x * frequency, y * frequency, z * frequency, octaveSeed);
			weight += amplitude;
			amplitude *= gain;
		}
		return clamp$1(sum / weight, -1, 1);
	});
	/**
	* Seeded smooth value noise in [-1, 1]. Omitted axes are zero.
	* @example noise(0.25, 0.75, { seed: 7 })
	*/
	const noise = Object.assign(sampler((x, y, z, { seed = 0 } = {}) => {
		checkSeed(seed);
		return sampleNoise(x, y, z, seed);
	}), {
	/**
	* Sample normalized fractal Brownian motion in [-1, 1].
	* @example noise.fbm(0.25, 0.75, { seed: 7, octaves: 3 })
	*/
fbm });
	/**
	* Create a smooth spatial displacement field that changes on a frame cadence.
	* @example boil({ every: 2, size: 1.5, seed: 7 })(3, 20, 40) // [dx, dy] for the hold at frame 2
	*/
	function boil({ every, size, seed = 0 }) {
		onN(0, every);
		checkSeed(seed);
		if (!Number.isFinite(size) || size < 0) throw new RangeError("boil requires a nonnegative finite size");
		return (frame, x, y) => {
			const hold = onN(frame, every) / every;
			const holdSeed = seed ^ Math.imul(hold, 0x9e3779b1);
			return [size * sampleNoise(x / 32, y / 32, 0, holdSeed ^ 0x517cc1b7), size * sampleNoise(x / 32, y / 32, 0, holdSeed ^ 0x68bc21eb)];
		};
	}
	// packages/superimg-stdlib/dist/spring2.js
	function coefficients({ k, c, m = 1 }) {
		const stiffness = k / m;
		const damping = c / m;
		if (k <= 0 || c < 0 || m <= 0 || !Number.isFinite(m) || !Number.isFinite(stiffness) || stiffness <= 0 || !Number.isFinite(damping)) throw new RangeError("spring requires finite positive stiffness and mass, and finite nonnegative damping");
		return {
			stiffness,
			damping
		};
	}
	function initialState(config) {
		const { from, to, v0 = 0 } = config;
		const displacement = from - to;
		if (!Number.isFinite(displacement) || !Number.isFinite(v0)) throw new RangeError("spring requires a finite initial displacement and velocity");
		return {
			...coefficients(config),
			from,
			to,
			displacement,
			v0
		};
	}
	/**
	* Physical damping ratio ζ = c / (2√(km)).
	* @example spring.dampingRatio({ k: 100, c: 10, m: 1 }) // 0.5
	*/
	function dampingRatio(config) {
		const { stiffness, damping } = coefficients(config);
		return damping / 2 / Math.sqrt(stiffness);
	}
	/**
	* First-peak overshoot as a fraction of the travel for an exact spring released from rest.
	* @example spring.overshoot(0.5) // about 0.163
	*/
	function overshoot(zeta) {
		if (!Number.isFinite(zeta) || zeta < 0) throw new RangeError("spring.overshoot requires a finite nonnegative damping ratio");
		return zeta >= 1 ? 0 : Math.exp(-Math.PI * zeta / Math.sqrt(1 - zeta * zeta));
	}
	/**
	* Solve m*x'' + c*x' + k*(x - to) = 0 at elapsed seconds using the initial position and velocity.
	* @example spring.exact({ k: 100, c: 10, m: 1, from: 0, to: 1 })(0.25)
	*/
	function exact(config) {
		const { stiffness, damping, from, to, displacement, v0 } = initialState(config);
		const decay = damping / 2;
		const omega = Math.sqrt(stiffness);
		const velocityTerm = v0 + decay * displacement;
		let sample;
		if (decay < omega) {
			const frequency = Math.sqrt(omega - decay) * Math.sqrt(omega + decay);
			sample = (t) => Math.exp(-decay * t) * (displacement * Math.cos(frequency * t) + velocityTerm * (Math.sin(frequency * t) / frequency));
		} else if (decay === omega) sample = (t) => {
			const envelope = Math.exp(-decay * t);
			return displacement * envelope + velocityTerm * (t * envelope);
		};
		else {
			const root = Math.sqrt(decay - omega) * Math.sqrt(decay + omega);
			const slow = -(stiffness / (decay + root));
			sample = (t) => {
				const decayGap = 2 * root;
				return Math.exp(slow * t) * (displacement + (v0 - slow * displacement) * (-Math.expm1(-decayGap * t) / decayGap));
			};
		}
		return (seconds) => {
			if (!Number.isFinite(seconds) || seconds < 0) throw new RangeError("spring.exact requires finite nonnegative seconds");
			return seconds === 0 ? from : to + sample(seconds);
		};
	}
	/**
	* Sample semi-implicit Euler at a zero-based frame. Each step updates velocity before position.
	* Cost is linear in frame. Use a small enough dt for stability.
	* @example spring.stepped({ k: 100, c: 10, from: 0, to: 1 }, { dt: 1 / 24, method: "semi-implicit-euler" })(6)
	*/
	function stepped(config, { dt, method }) {
		const { stiffness, damping, from, to, v0 } = initialState(config);
		if (!Number.isFinite(dt) || dt <= 0 || method !== "semi-implicit-euler") throw new RangeError("spring.stepped requires positive finite dt and semi-implicit-euler");
		return (frame) => {
			if (!Number.isSafeInteger(frame) || frame < 0) throw new RangeError("spring.stepped requires a nonnegative integer frame");
			let position = from;
			let velocity = v0;
			for (let step = 0; step < frame; step++) {
				velocity += (stiffness * (to - position) - damping * velocity) * dt;
				position += velocity * dt;
			}
			return position;
		};
	}
	/**
	* Evaluate an analytical damped harmonic oscillator (`0 → 1`) at wall-clock `seconds`,
	* without stretching settle time to a normalized phase fraction.
	*/
	function springAt(seconds, config, initialVelocity = 0) {
		if (!Number.isFinite(seconds) || seconds <= 0) return 0;
		const { stiffness, damping, mass } = resolveSpring(config);
		const safeMass = Math.max(1e-6, mass);
		const omega = Math.sqrt(Math.max(0, stiffness) / safeMass);
		if (omega === 0) return initialVelocity * seconds;
		const decay = Math.max(0, damping) / (2 * safeMass);
		const v0 = Number.isFinite(initialVelocity) ? initialVelocity : 0;
		if (decay < omega * .999999999) {
			const omegaD = Math.sqrt((omega - decay) * (omega + decay));
			const b = (v0 - decay) / omegaD;
			return 1 + Math.exp(-decay * seconds) * (-Math.cos(omegaD * seconds) + b * Math.sin(omegaD * seconds));
		}
		if (decay <= omega * 1.000000001) return 1 + Math.exp(-omega * seconds) * (-1 + (v0 - omega) * seconds);
		const gamma = Math.sqrt((decay - omega) * (decay + omega));
		const slow = -(omega * omega) / (decay + gamma);
		const gap = 2 * gamma;
		return 1 + Math.exp(slow * seconds) * (-1 + (v0 + slow) * (-Math.expm1(-gap * seconds) / gap));
	}
	/**
	* Analytical velocity (`dx/dt` in units per second) of `springAt(seconds, config, initialVelocity)`.
	*/
	function springVelocityAt(seconds, config, initialVelocity = 0) {
		const v0 = Number.isFinite(initialVelocity) ? initialVelocity : 0;
		if (!Number.isFinite(seconds) || seconds < 0) return 0;
		if (seconds === 0) return v0;
		const { stiffness, damping, mass } = resolveSpring(config);
		const safeMass = Math.max(1e-6, mass);
		const omega = Math.sqrt(Math.max(0, stiffness) / safeMass);
		if (omega === 0) return v0;
		const decay = Math.max(0, damping) / (2 * safeMass);
		if (decay < omega * .999999999) {
			const omegaD = Math.sqrt((omega - decay) * (omega + decay));
			const sinCoeff = (omega * omega - decay * v0) / omegaD;
			return Math.exp(-decay * seconds) * (v0 * Math.cos(omegaD * seconds) + sinCoeff * Math.sin(omegaD * seconds));
		}
		if (decay <= omega * 1.000000001) return Math.exp(-omega * seconds) * (v0 + omega * (omega - v0) * seconds);
		const gamma = Math.sqrt((decay - omega) * (decay + omega));
		const slow = -(omega * omega) / (decay + gamma);
		const fast = -decay - gamma;
		const gap = 2 * gamma;
		return Math.exp(slow * seconds) * (v0 + (omega * omega + fast * v0) * (-Math.expm1(-gap * seconds) / gap));
	}
	/**
	* Spring physics interpolation for SuperImg animations.
	*
	* Single entry point: `spring(from, to, progress, config?)` returns an
	* interpolated value driven by an analytical damped harmonic oscillator.
	*
	* Named presets encode craft defaults (critically damped by default).
	*
	* @example
	* ```ts
	* const x = std.spring(0, 500, p, "gentle");
	* d.motion({ scale: 0.92, easing: "playful" });
	* ```
	*/
	function interpolateSpring(from, to, progress, config) {
		return lerp$1(from, to, springCurve(progress, config));
	}
	/**
	* Interpolate between two values using spring physics.
	*
	* @example
	* ```ts
	* const scale = std.spring(0.8, 1, p, "gentle");
	* const x = std.spring(0, 100, p, { stiffness: 200, damping: 20 });
	* ```
	*/
	const spring = Object.assign(interpolateSpring, {
		exact,
		stepped,
		dampingRatio,
		overshoot,
		at: springAt,
		velocityAt: springVelocityAt,
		fromDurationBounce: springFromDurationBounce
	});
	// packages/superimg-stdlib/dist/timing.js
	/**
	* Timing craft helpers — duration, readability, and ms↔fraction conversion.
	*
	* Encodes animator skill tables as pure functions of text/distance/time.
	*/
	/** Count whitespace-separated words (empty → 0). */
	function wordCount(text) {
		return text.trim().split(/\s+/).filter(Boolean).length;
	}
	/**
	* Settled on-screen hold for readable text (animator skill).
	* `max(min, words / 3)` seconds — ~3 words/s, floor 0.8s.
	*/
	function readTimeSeconds(textOrWords, opts) {
		const words = typeof textOrWords === "number" ? textOrWords : wordCount(textOrWords);
		const wordsPerSec = (opts?.wpm ?? 180) / 60;
		const min = opts?.min ?? .8;
		if (words <= 0) return min;
		return Math.max(min, words / wordsPerSec);
	}
	/**
	* Build a full scene length: enter + settled hold + faster exit.
	*/
	function sceneDuration(opts) {
		const enter = opts.enter ?? .5;
		const exit = opts.exit ?? enter / 1.25;
		const hasText = opts.text != null || opts.words != null;
		return enter + Math.max(opts.holdMin ?? 0, hasText ? readTimeSeconds(opts.text ?? opts.words, { min: .8 }) + (opts.pad ?? .5) : 1.5) + exit;
	}
	/**
	* Sub-linear travel duration (Carbon-style): 2× distance ≈ 1.3× time.
	*/
	function durationForDistance(baseMs, distancePx, refPx = 100) {
		const ratio = Math.max(.25, distancePx / Math.max(1, refPx));
		return baseMs * Math.pow(ratio, .4);
	}
	/** Convert milliseconds to a 0–1 fraction of a parent window in seconds. */
	function msToFraction(ms, windowSeconds) {
		if (windowSeconds <= 0) return 0;
		return Math.min(1, Math.max(0, ms / 1e3 / windowSeconds));
	}
	/** Quantize seconds to a beat grid (default 120bpm). */
	function snapToBeat(seconds, bpm = 120, subdivision = 1) {
		const beat = 60 / bpm / Math.max(1, subdivision);
		if (beat <= 0) return seconds;
		return Math.round(seconds / beat) * beat;
	}
	/** Namespace object for `std.timing`. */
	const timing = {
		wordCount,
		readTimeSeconds,
		/** Alias matching skill wording. */
		readTime: readTimeSeconds,
		sceneDuration,
		durationForDistance,
		msToFraction,
		snapToBeat
	};
	// packages/superimg-stdlib/dist/stagger.js
	/**
	* Stagger utilities for SuperImg animations
	*
	* Distributes progress across multiple items so each starts
	* slightly after the previous, creating cascading animations.
	*
	* Omakase: default easing is easeOutCubic; use `stagger.ms` for
	* 30–80ms gaps with a hard 500ms total cascade cap.
	*/
	const EASING_NAME_SET = new Set(EASING_NAMES);
	/**
	* Compute fraction options that honor eachMs + capMs (and optional maxStaggered / from).
	* Shrinks each when steps * eachMs would exceed capMs.
	*/
	function staggerPlan(count, opts) {
		const eachMs0 = opts.eachMs ?? 50;
		const capMs = opts.capMs ?? 500;
		const { maxRank } = computeRanks(Math.max(1, count), opts.from ?? "start", opts.maxStaggered);
		const steps = Math.max(0, maxRank);
		const totalGap = Math.min(capMs, eachMs0 * steps);
		const eachMs = steps <= 0 ? 0 : totalGap / steps;
		const each = msToFraction(eachMs, opts.windowSeconds);
		const totalGapSec = totalGap / 1e3;
		const durSec = Math.max(.05, opts.windowSeconds - totalGapSec);
		const duration = Math.min(1, durSec / Math.max(1e-9, opts.windowSeconds));
		if (steps > 0 && each * steps >= .95) {
			const cappedEach = .5 / steps;
			return {
				each: cappedEach,
				duration: Math.max(.05, 1 - cappedEach * steps),
				eachMs,
				totalMs: totalGap
			};
		}
		return {
			each,
			duration: Math.max(.05, duration),
			eachMs,
			totalMs: totalGap
		};
	}
	/**
	* Distribute progress across items for staggered animations.
	*
	* @example Count-based
	* ```ts
	* const progresses = std.stagger(3, timeline.progress, { duration: 0.4 });
	* ```
	*
	* @example Items-based
	* ```ts
	* const staggered = std.stagger(["A", "B", "C"], timeline.progress, { from: "center" });
	* ```
	*/
	function staggerImpl(countOrItems, progress, options, meta) {
		const isArray = Array.isArray(countOrItems);
		const count = isArray ? countOrItems.length : countOrItems;
		const easing = options?.easing ?? "easeOutCubic";
		if (count <= 0) return [];
		if (count === 1) {
			const p = applyEasing(clamp01$1(progress), easing);
			if (isArray) return [{
				item: countOrItems[0],
				progress: p,
				index: 0,
				active: p > 0 && p < 1,
				done: p >= 1,
				...meta !== void 0 ? {
					startMs: 0,
					eachMs: meta.eachMs,
					totalStaggerMs: meta.totalMs
				} : {}
			}];
			return [p];
		}
		const { delays, maxRank } = computeDelays(count, options?.from ?? "start", options?.delayEase, options?.maxStaggered);
		let totalDelaySpan;
		let dur;
		if (options?.each != null) {
			totalDelaySpan = options.each * maxRank;
			dur = Math.max(.05, 1 - totalDelaySpan);
		} else if (options?.duration != null) {
			dur = options.duration;
			totalDelaySpan = 1 - dur;
		} else if (maxRank <= 0) {
			totalDelaySpan = 0;
			dur = 1;
		} else {
			totalDelaySpan = 1 / (maxRank + 2) * maxRank;
			dur = 1 - totalDelaySpan;
		}
		const results = [];
		for (let i = 0; i < count; i++) {
			const start = (delays[i] ?? 0) * totalDelaySpan;
			const end = start + dur;
			let itemProgress;
			if (start === end) itemProgress = progress >= start ? 1 : 0;
			else itemProgress = clamp01$1((progress - start) / (end - start));
			results.push(applyEasing(itemProgress, easing));
		}
		if (isArray) return results.map((p, i) => ({
			item: countOrItems[i],
			progress: p,
			index: i,
			active: p > 0 && p < 1,
			done: p >= 1,
			...meta !== void 0 ? {
				startMs: (delays[i] ?? 0) * meta.totalMs,
				eachMs: meta.eachMs,
				totalStaggerMs: meta.totalMs
			} : {}
		}));
		return results;
	}
	/** Enrich items with correct startMs from plan. */
	function staggerMsImpl(items, progress, opts) {
		const plan = staggerPlan(items.length, opts);
		return staggerImpl(items, progress, {
			each: plan.each,
			easing: opts.easing ?? "easeOutCubic",
			...opts.from !== void 0 ? { from: opts.from } : {},
			...opts.delayEase !== void 0 ? { delayEase: opts.delayEase } : {},
			...opts.maxStaggered !== void 0 ? { maxStaggered: opts.maxStaggered } : {}
		}, {
			eachMs: plan.eachMs,
			totalMs: plan.totalMs
		});
	}
	function staggerBase(countOrItems, progress, options) {
		return staggerImpl(countOrItems, progress, options);
	}
	const stagger = staggerBase;
	function resolveEasingFn(easing) {
		if (typeof easing === "function") return easing;
		if (EASING_NAME_SET.has(easing)) {
			const fn = easing_exports$1[easing];
			if (typeof fn === "function") return fn;
		}
		throw new Error(`Unknown easing "${easing}". Valid names: ${EASING_NAMES.join(", ")}`);
	}
	function applyEasing(t, easing) {
		if (!easing || t === 0 || t === 1) return t;
		return resolveEasingFn(easing)(clamp01$1(t));
	}
	function computeRanks(count, from, maxStaggered) {
		if (count <= 1) return {
			ranks: count === 1 ? [0] : [],
			maxRank: 0
		};
		const last = count - 1;
		const rawRanks = [];
		if (typeof from === "number") {
			const origin = Number.isFinite(from) ? Math.max(0, Math.min(last, from)) : 0;
			let minDist = 1e400;
			for (let i = 0; i < count; i++) {
				const d = Math.abs(i - origin);
				rawRanks.push(d);
				if (d < minDist) minDist = d;
			}
			for (let i = 0; i < count; i++) rawRanks[i] = (rawRanks[i] ?? 0) - minDist;
		} else switch (from) {
			case "start":
				for (let i = 0; i < count; i++) rawRanks.push(i);
				break;
			case "end":
				for (let i = 0; i < count; i++) rawRanks.push(last - i);
				break;
			case "center": {
				const mid = last / 2;
				const minDist = count % 2 === 0 ? .5 : 0;
				for (let i = 0; i < count; i++) rawRanks.push(Math.abs(i - mid) - minDist);
				break;
			}
			case "edges": {
				const mid = last / 2;
				for (let i = 0; i < count; i++) rawRanks.push(mid - Math.abs(i - mid));
				break;
			}
		}
		const capRank = maxStaggered !== void 0 && Number.isFinite(maxStaggered) ? Math.max(0, Math.floor(maxStaggered) - 1) : 1e400;
		let maxRank = 0;
		return {
			ranks: rawRanks.map((r) => {
				const capped = Math.min(r, capRank);
				if (capped > maxRank) maxRank = capped;
				return capped;
			}),
			maxRank
		};
	}
	/**
	* Compute normalized delay multipliers (0-1) for each index.
	* 0 = starts first, 1 = starts last.
	*/
	function computeDelays(count, from, delayEase, maxStaggered) {
		const { ranks, maxRank } = computeRanks(count, from, maxStaggered);
		if (maxRank <= 0) return {
			delays: ranks.map(() => 0),
			maxRank: 0
		};
		return {
			delays: ranks.map((r) => applyEasing(r / maxRank, delayEase)),
			maxRank
		};
	}
	/**
	* Index of the item currently leading a stagger (highest progress above threshold).
	* Useful for syncing external UI (e.g. phone mockup) with staggered cards.
	*/
	function staggerLead(items, progress, options) {
		if (items.length === 0) return 0;
		const threshold = options?.threshold ?? .35;
		const staggered = stagger(items, progress, options);
		let best = 0;
		let bestP = -1;
		for (const entry of staggered) if (entry.progress >= threshold && entry.progress > bestP) {
			bestP = entry.progress;
			best = entry.index;
		}
		return bestP < 0 ? 0 : best;
	}
	function staggerMsOverload(countOrItems, progress, opts) {
		if (Array.isArray(countOrItems)) return staggerMsImpl(countOrItems, progress, opts);
		return staggerImpl(countOrItems, progress, {
			each: staggerPlan(countOrItems, opts).each,
			easing: opts.easing ?? "easeOutCubic",
			...opts.from !== void 0 ? { from: opts.from } : {},
			...opts.delayEase !== void 0 ? { delayEase: opts.delayEase } : {},
			...opts.maxStaggered !== void 0 ? { maxStaggered: opts.maxStaggered } : {}
		});
	}
	function staggerWaveOverload(countOrItems, progress, opts) {
		return staggerMsOverload(countOrItems, progress, {
			...opts,
			eachMs: opts.eachMs ?? 55,
			capMs: opts.capMs ?? 450,
			delayEase: opts.delayEase ?? "easeOutQuad",
			maxStaggered: opts.maxStaggered ?? 6
		});
	}
	stagger.lead = staggerLead;
	stagger.plan = staggerPlan;
	stagger.ms = staggerMsOverload;
	stagger.wave = staggerWaveOverload;
	// packages/superimg-stdlib/dist/interpolate2.js
	/**
	* Tween utilities for SuperImg animations
	*
	* Composes easing + interpolation into a single call.
	*/
	const EASING_MAP$1 = {
		linear: linear$1,
		easeInQuad,
		easeOutQuad,
		easeInOutQuad,
		easeInSine,
		easeOutSine,
		easeInOutSine,
		easeInCubic,
		easeOutCubic,
		easeInOutCubic,
		easeInQuart,
		easeOutQuart,
		easeInOutQuart,
		easeInQuint,
		easeOutQuint,
		easeInOutQuint,
		easeInExpo,
		easeOutExpo,
		easeInOutExpo,
		easeInCirc,
		easeOutCirc,
		easeInOutCirc,
		easeInBack,
		easeOutBack,
		easeInOutBack,
		easeInElastic,
		easeOutElastic,
		easeInOutElastic,
		easeInBounce,
		easeOutBounce,
		easeInOutBounce,
		easeOutUi,
		easeInOutUi,
		easeDrawer,
		easeMaterial
	};
	function resolveEasing$1(easingOpt) {
		if (easingOpt === void 0) return linear$1;
		if (typeof easingOpt === "function") return easingOpt;
		const fn = EASING_MAP$1[easingOpt];
		if (!fn) throw new Error(`Unknown easing "${easingOpt}". Valid names: ${EASING_NAMES.join(", ")}`);
		return fn;
	}
	/**
	* Interpolate from `from` to `to` with optional easing and time window.
	*
	* @param from - Start value
	* @param to - End value
	* @param progress - Progress in [0, 1] (or use options.start/end to remap)
	* @param easingOrOptions - Easing name, easing function, or options object
	* @returns Interpolated value
	*
	* Internal-only. Not exposed on `ctx.std`; template authors should use
	* `ctx.director()` for phased choreography or `std.interpolate()` for custom progress.
	* @example
	* ```ts
	* // Simple: linear interpolation
	* tween(0, 100, 0.5)  // 50
	*
	* // With easing
	* tween(0, 100, 0.5, 'easeOutCubic')  // ~87.5
	*
	* // With time window (animate only between 20% and 60% of scene)
	* tween(0, 100, timeline, { easing: 'easeOutCubic', start: 0.2, end: 0.6 })
	* ```
	*/
	function tween(from, to, progress, easingOrOptions) {
		let start = 0;
		let end = 1;
		let easingFn = linear$1;
		if (easingOrOptions === void 0) {} else if (typeof easingOrOptions === "string" || typeof easingOrOptions === "function") easingFn = resolveEasing$1(easingOrOptions);
		else {
			const opts = easingOrOptions;
			start = opts.start ?? 0;
			end = opts.end ?? 1;
			if (start > end) throw new Error(`tween options: start (${start}) must be <= end (${end})`);
			easingFn = resolveEasing$1(opts.easing);
		}
		let t;
		if (start === end) t = progress >= start ? 1 : 0;
		else {
			t = (progress - start) / (end - start);
			t = clamp01$1(t);
		}
		const eased = easingFn(t);
		return lerp$1(from, to, eased);
	}
	/**
	* Multi-segment interpolation for SuperImg animations
	*
	* Maps a progress value through multiple keyframes, like Remotion's interpolate().
	* Supports arbitrary input ranges (not just 0-1) and per-segment easing.
	*
	* @example
	* ```ts
	* // Fade in, hold, fade out
	* const opacity = std.interpolate(timeline.progress, [0, 0.2, 0.8, 1], [0, 1, 1, 0]);
	*
	* // Color transition through multiple stops
	* const bg = std.interpolateColor(timeline, [0, 0.5, 1], ["#f00", "#0f0", "#00f"]);
	* ```
	*/
	D([c]);
	/**
	* Multi-segment numeric interpolation.
	*
	* Maps `progress` through paired input/output ranges. Each adjacent pair
	* of values defines a segment. Values outside the input range clamp to the
	* nearest endpoint. Easing is applied per segment.
	*
	* @example
	* ```ts
	* // Linear ramp
	* std.interpolate(0.5, [0, 1], [0, 100])  // 50
	*
	* // Multi-segment: fade in, hold, fade out
	* std.interpolate(0.9, [0, 0.2, 0.8, 1], [0, 1, 1, 0])  // 0.5
	*
	* // With easing
	* std.interpolate(0.5, [0, 1], [0, 100], "easeOutCubic")
	* ```
	*/
	/**
	* Multi-segment color interpolation.
	*
	* Maps `progress` through paired input ranges and color stops.
	* Interpolates in RGB color space using colord. Values outside the input
	* range clamp to the nearest color.
	*
	* @example
	* ```ts
	* // Two-stop gradient
	* std.interpolateColor(0.5, [0, 1], ["#ff0000", "#0000ff"])
	*
	* // Multi-stop: red → green → blue
	* std.interpolateColor(0.25, [0, 0.5, 1], ["#ff0000", "#00ff00", "#0000ff"])
	* ```
	*/
	function interpolateColor(progress, inputRange, colors, easing) {
		if (inputRange.length < 2) throw new Error("interpolateColor: inputRange must have at least 2 values");
		if (inputRange.length !== colors.length) throw new Error("interpolateColor: inputRange and colors must have the same length");
		const last = inputRange.length - 1;
		const firstInput = inputRange[0];
		const lastInput = inputRange[last];
		const firstColor = colors[0];
		const lastColor = colors[last];
		if (progress <= firstInput) return firstColor;
		if (progress >= lastInput) return lastColor;
		let i = 1;
		while (i < last && progress > (inputRange[i] ?? lastInput)) i++;
		const inLo = inputRange[i - 1] ?? firstInput;
		const inHi = inputRange[i] ?? lastInput;
		const colorLo = colors[i - 1] ?? firstColor;
		const colorHi = colors[i] ?? lastColor;
		let segT = clamp01$1(inverseLerp(inLo, inHi, progress));
		if (easing) segT = tween(0, 1, segT, easing);
		return q(colorLo).mix(colorHi, segT).toHex();
	}
	// packages/superimg-stdlib/dist/phase-recipes.js
	/**
	* Named phase layouts — establish → develop → resolve craft recipes.
	*/
	/** Percent phase configs (sum 100%). */
	const PHASE_RECIPES = {
		/** Current director default — balanced card. */
		card: {
			enter: "15%",
			hold: "70%",
			exit: "15%"
		},
		/** General video: slightly longer establish, exit band for resolve. */
		establish: {
			enter: "20%",
			hold: "62%",
			exit: "18%"
		},
		/** Social / short-form beats. */
		punchy: {
			enter: "25%",
			hold: "50%",
			exit: "25%"
		},
		/** Data / reading — long settle. */
		"hold-heavy": {
			enter: "12%",
			hold: "76%",
			exit: "12%"
		},
		/** Short-form openers. */
		hook: {
			enter: "30%",
			hold: "50%",
			exit: "20%"
		}
	};
	function recipe(name) {
		const r = PHASE_RECIPES[name];
		if (!r) throw new Error(`Unknown phase recipe "${name}". Known: ${Object.keys(PHASE_RECIPES).join(", ")}`);
		return { ...r };
	}
	/**
	* Text-driven scene: enter + readTime hold + faster exit → layoutTimeline.
	*/
	function fromText(text, opts) {
		const enter = opts?.enter ?? .5;
		const exitSpeed = opts?.exitSpeed ?? 1.25;
		return layoutTimeline({
			enter,
			hold: Math.max(opts?.holdMin ?? 0, readTimeSeconds(text)) + (opts?.pad ?? .5),
			exit: enter / exitSpeed
		});
	}
	/** Namespace for `std.phases`. */
	const phases = {
		recipe,
		fromText,
		RECIPES: PHASE_RECIPES
	};
	// packages/superimg-stdlib/dist/path.js
	/**
	* Motion along SVG paths.
	*
	* Get position, angle, and CSS transform at any point along an SVG path.
	* Caches parsed paths so calling every frame is free after the first parse.
	*
	* @example
	* ```ts
	* const pt = std.path("M0,0 C100,0 100,100 200,100", timeline.progress);
	* return `<div style="position:absolute; ${pt.transform}">🚀</div>`;
	* ```
	*/
	const EASING_MAP = easing_exports$1;
	function resolveEasing(e) {
		if (e === void 0) return void 0;
		if (typeof e === "function") return e;
		return EASING_MAP[e];
	}
	function buildPoint(np, progress, opts) {
		let t = clamp01$1(progress);
		const easingFn = resolveEasing(opts?.easing);
		if (easingFn) t = easingFn(t);
		const { x, y } = pointAtProgress(np, t);
		const angle = angleAtProgress(np, t);
		const showRotate = opts?.rotate !== false;
		const finalAngle = angle + (opts?.rotateOffset ?? 0);
		return {
			x,
			y,
			angle: finalAngle,
			transform: showRotate ? `translate(${Math.round(x * 100) / 100}px, ${Math.round(y * 100) / 100}px) rotate(${Math.round(finalAngle * 100) / 100}deg)` : `translate(${Math.round(x * 100) / 100}px, ${Math.round(y * 100) / 100}px)`
		};
	}
	/**
	* Get position along an SVG path at a given progress (0-1).
	*
	* @example
	* ```ts
	* const pos = std.path("M0,540 C480,100 1440,100 1920,540", timeline.progress);
	* return `<div style="position:absolute; transform: ${pos.transform}">✈️</div>`;
	* ```
	*/
	function path(d, progress, opts) {
		return buildPoint(normalizePath(d), progress, opts);
	}
	/**
	* Pre-parse a path for metadata access and explicit reuse.
	*
	* @example
	* ```ts
	* const flight = std.path.parse("M0,540 C480,100 1440,100 1920,540");
	* console.log(flight.length); // total arc length
	* const pos = flight.at(timeline.progress);
	* ```
	*/
	function createMotionPath(d) {
		const np = normalizePath(d);
		return {
			at(progress, opts) {
				return buildPoint(np, progress, opts);
			},
			get length() {
				return np.totalLength;
			}
		};
	}
	path.parse = createMotionPath;
	// packages/superimg-stdlib/dist/state-machine.js
	//! Pure, deterministic, interruptible state machines (`defineStateMachine` /
	//! `evaluateStateMachine` / `lintStateMachine`).
	//!
	//! Runs identically across Web, Swift/JSC, Kotlin/QuickJS, Edge, `recordPath()`,
	//! and `verify()` with zero mutable hidden state.
	function isHexColor(value) {
		return /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/iu.test(value.trim());
	}
	function sampleTransitionProgress(elapsed, duration, easing) {
		if (duration <= 0) return 1;
		const raw = Math.max(0, Math.min(1, elapsed / duration));
		if (raw >= 1) return 1;
		if (raw <= 0) return 0;
		if (easing && typeof easing === "object") return spring.at(elapsed, {
			duration: easing.duration ?? duration,
			bounce: easing.bounce ?? .2
		});
		const candidate = easing_exports$1[typeof easing === "string" ? easing : "easeOutCubic"];
		return (typeof candidate === "function" ? candidate : easeOutCubic)(raw);
	}
	function blendStateValues(from, to, t) {
		const keys = /* @__PURE__ */ new Set([...Object.keys(from), ...Object.keys(to)]);
		const out = {};
		for (const key of keys) {
			const a = from[key];
			const b = to[key];
			if (typeof a === "number" && typeof b === "number") out[key] = a + (b - a) * t;
			else if (typeof a === "string" && typeof b === "string" && isHexColor(a) && isHexColor(b)) out[key] = interpolateColor(Math.max(0, Math.min(1, t)), [0, 1], [a, b]);
			else out[key] = t >= .5 - 1e-9 ? b !== void 0 ? b : a : a !== void 0 ? a : b;
		}
		return out;
	}
	/**
	* Pure deterministic evaluation of a `StateMachineDefinition` at `atSeconds`
	* given a sequence of timestamped input patches and triggers. Mid-flight
	* interruptions capture the exact blended pose at the event timestamp so
	* transitions stay smooth without hidden mutable runtime state.
	*/
	function evaluateStateMachine(machine, events, atSeconds, initialInputs) {
		const t = Number.isFinite(atSeconds) ? Math.max(0, atSeconds) : 0;
		let currentInputs = {
			...machine.defaultInputs ?? {},
			...initialInputs ?? {}
		};
		let activeState = machine.initial;
		let previousState = null;
		let fromValues = { ...machine.states[machine.initial] };
		let toValues = { ...machine.states[machine.initial] };
		let transitionStart = 0;
		let transitionDuration = 0;
		let transitionEasing;
		let transitionInterruptible = true;
		const sortedEvents = [...events].filter((ev) => Number.isFinite(ev.atSeconds) && ev.atSeconds <= t + 1e-9).sort((a, b) => a.atSeconds - b.atSeconds);
		const sampleAt = (time) => {
			if (transitionDuration <= 0 || time >= transitionStart + transitionDuration) return {
				values: toValues,
				progress: 1,
				transitioning: false
			};
			const elapsed = Math.max(0, time - transitionStart);
			const p = sampleTransitionProgress(elapsed, transitionDuration, transitionEasing);
			return {
				values: blendStateValues(fromValues, toValues, p),
				progress: Math.max(0, Math.min(1, elapsed / transitionDuration)),
				transitioning: true
			};
		};
		const tryFireTransition = (time, trigger) => {
			const snap = sampleAt(time);
			if (snap.transitioning && !transitionInterruptible) return;
			const candidates = machine.transitions.map((rule, index) => ({
				rule,
				index
			})).filter(({ rule }) => {
				if (rule.from !== "*" && rule.from !== activeState) return false;
				if (rule.to === activeState) return false;
				if (rule.trigger !== void 0 && rule.trigger !== trigger) return false;
				if (rule.when && !rule.when(currentInputs)) return false;
				if (rule.trigger === void 0 && !rule.when) return false;
				return true;
			});
			if (candidates.length === 0) return;
			candidates.sort((a, b) => {
				const pDiff = (b.rule.priority ?? 0) - (a.rule.priority ?? 0);
				return pDiff !== 0 ? pDiff : a.index - b.index;
			});
			const winner = candidates[0].rule;
			const targetValues = machine.states[winner.to];
			if (!targetValues) return;
			previousState = activeState;
			activeState = winner.to;
			fromValues = { ...snap.values };
			toValues = { ...targetValues };
			transitionStart = time;
			transitionDuration = Math.max(0, winner.duration ?? .35);
			transitionEasing = winner.easing;
			transitionInterruptible = winner.interruptible ?? true;
		};
		tryFireTransition(0, void 0);
		for (const ev of sortedEvents) {
			if (ev.inputs) currentInputs = {
				...currentInputs,
				...ev.inputs
			};
			tryFireTransition(Math.max(0, ev.atSeconds), ev.trigger);
		}
		const final = sampleAt(t);
		const weights = {};
		if (final.transitioning && previousState && previousState !== activeState) {
			weights[previousState] = Number((1 - final.progress).toFixed(4));
			weights[activeState] = Number(final.progress.toFixed(4));
		} else weights[activeState] = 1;
		return {
			state: activeState,
			previousState: final.transitioning ? previousState : null,
			transitioning: final.transitioning,
			progress: Number(final.progress.toFixed(4)),
			weights: Object.freeze(weights),
			values: Object.freeze(final.values),
			inputs: Object.freeze({ ...currentInputs })
		};
	}
	/** Define a validated, frozen, pure interruptible state machine. */
	function defineStateMachine(spec) {
		if (!spec.states || !Object.prototype.hasOwnProperty.call(spec.states, spec.initial)) throw new TypeError(`defineStateMachine: initial state "${String(spec.initial)}" does not exist in states.`);
		const machine = Object.freeze({
			kind: "@foxworth/superimg/state-machine",
			...spec.id !== void 0 ? { id: spec.id } : {},
			initial: spec.initial,
			states: Object.freeze({ ...spec.states }),
			transitions: Object.freeze([...spec.transitions]),
			...spec.defaultInputs !== void 0 ? { defaultInputs: Object.freeze({ ...spec.defaultInputs }) } : {},
			evaluate(events, atSeconds, initialInputs) {
				return evaluateStateMachine(machine, events, atSeconds, initialInputs);
			}
		});
		return machine;
	}
	// packages/superimg-stdlib/dist/svg/base.js
	var base_exports = /* @__PURE__ */ __exportAll$1({
		arcPoint: () => arcPoint,
		bezier: () => bezier_exports,
		draw: () => draw,
		drawMany: () => drawMany,
		filter: () => filter,
		fitText: () => fitText,
		gradient: () => gradient_exports,
		measureText: () => measureText,
		morph: () => morph,
		shape: () => shape,
		textPath: () => textPath,
		wrapText: () => wrapText
	});
	// packages/superimg-stdlib/dist/layout3.js
	function assertFiniteNonNegative(value, label) {
		if (!Number.isFinite(value) || value < 0) throw new Error(`layout: ${label} must be a finite non-negative number, got ${value}`);
	}
	/**
	* Vertically partition `area` into rows. Returns one Box per input row, in order.
	*
	* - Each row with a fixed `height` consumes that many pixels from the top.
	* - At most one row may set `fill: true`; it receives the remaining height.
	* - `gap` is inserted between rows (not before the first or after the last).
	* - If fixed rows + gaps exceed `area.height`, throws.
	*
	* Rows do not need to fill the area; unused space is simply left below the last row.
	*/
	function partitionY(area, rows, opts = {}) {
		const gap = opts.gap ?? 0;
		assertFiniteNonNegative(gap, "options.gap");
		let fillIndex = -1;
		let fixedTotal = 0;
		for (let i = 0; i < rows.length; i++) {
			const row = rows[i];
			if (!row) continue;
			if (row.fill) {
				if (fillIndex !== -1) throw new Error(`layout.partitionY: at most one row may set fill:true (rows ${fillIndex} and ${i})`);
				fillIndex = i;
			} else {
				const h = row.height ?? 0;
				assertFiniteNonNegative(h, `rows[${i}].height`);
				fixedTotal += h;
			}
		}
		const gapTotal = rows.length > 0 ? gap * (rows.length - 1) : 0;
		const consumedWithoutFill = fixedTotal + gapTotal;
		if (consumedWithoutFill > area.height + 1e-6) throw new Error(`layout.partitionY: rows + gaps (${consumedWithoutFill}) exceed area height (${area.height})`);
		const fillHeight = fillIndex === -1 ? 0 : area.height - consumedWithoutFill;
		const result = [];
		let y = area.y;
		for (let i = 0; i < rows.length; i++) {
			const row = rows[i];
			if (!row) continue;
			const h = row.fill ? fillHeight : row.height ?? 0;
			result.push({
				x: area.x,
				y,
				width: area.width,
				height: h
			});
			y += h;
			if (i < rows.length - 1) y += gap;
		}
		return result;
	}
	/**
	* Shrink a box by padding. Convenience alias for the four subtractions you'd
	* otherwise write inline; the value is in naming the concept.
	*
	* `x` / `y` are shorthands for `left`+`right` / `top`+`bottom`. Explicit
	* `top`/`bottom`/`left`/`right` take precedence over `x`/`y` when both are set.
	*/
	function inset(area, pad = {}) {
		const top = pad.top ?? pad.y ?? 0;
		const bottom = pad.bottom ?? pad.y ?? 0;
		const left = pad.left ?? pad.x ?? 0;
		const right = pad.right ?? pad.x ?? 0;
		for (const [v, label] of [
			[top, "top"],
			[bottom, "bottom"],
			[left, "left"],
			[right, "right"]
		]) assertFiniteNonNegative(v, label);
		return {
			x: area.x + left,
			y: area.y + top,
			width: Math.max(0, area.width - left - right),
			height: Math.max(0, area.height - top - bottom)
		};
	}
	/**
	* Content box inside a safe-area preset (broadcast, social, title, …).
	* Pair with the Safe primitive or getSafeArea() for insets.
	*/
	function safeBox(width, height, preset = "broadcast") {
		return getSafeBox(width, height, preset);
	}
	/** Horizontally partition `area` into columns (mirror of partitionY). */
	function partitionX(area, cols, opts = {}) {
		const gap = opts.gap ?? 0;
		assertFiniteNonNegative(gap, "options.gap");
		let fillIndex = -1;
		let fixedTotal = 0;
		for (let i = 0; i < cols.length; i++) {
			const col = cols[i];
			if (!col) continue;
			if (col.fill) {
				if (fillIndex !== -1) throw new Error(`layout.partitionX: at most one col may set fill:true`);
				fillIndex = i;
			} else {
				const w = col.width ?? 0;
				assertFiniteNonNegative(w, `cols[${i}].width`);
				fixedTotal += w;
			}
		}
		const gapTotal = cols.length > 0 ? gap * (cols.length - 1) : 0;
		const consumed = fixedTotal + gapTotal;
		if (consumed > area.width + 1e-6) throw new Error(`layout.partitionX: cols + gaps (${consumed}) exceed area width (${area.width})`);
		const fillWidth = fillIndex === -1 ? 0 : area.width - consumed;
		const result = [];
		let x = area.x;
		for (let i = 0; i < cols.length; i++) {
			const col = cols[i];
			if (!col) continue;
			const w = col.fill ? fillWidth : col.width ?? 0;
			result.push({
				x,
				y: area.y,
				width: w,
				height: area.height
			});
			x += w;
			if (i < cols.length - 1) x += gap;
		}
		return result;
	}
	/** Divide area into a cols×rows grid of equal cells. */
	function grid(area, opts) {
		const { cols, rows, gap = 0 } = opts;
		assertFiniteNonNegative(gap, "options.gap");
		if (cols < 1 || rows < 1) throw new Error("layout.grid: cols and rows must be >= 1");
		const cellW = (area.width - gap * (cols - 1)) / cols;
		const cellH = (area.height - gap * (rows - 1)) / rows;
		const cells = [];
		for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push({
			x: area.x + c * (cellW + gap),
			y: area.y + r * (cellH + gap),
			width: cellW,
			height: cellH
		});
		return cells;
	}
	/** Address a cell (or span) within a grid produced by `grid()`. */
	function place(gridArea, gridOpts, cell) {
		const cells = grid(gridArea, gridOpts);
		const { col, row, colSpan = 1, rowSpan = 1 } = cell;
		const origin = cells[row * gridOpts.cols + col];
		if (!origin) throw new Error(`layout.place: invalid col=${col} row=${row}`);
		if (colSpan === 1 && rowSpan === 1) return origin;
		const gap = gridOpts.gap ?? 0;
		const cellW = (gridArea.width - gap * (gridOpts.cols - 1)) / gridOpts.cols;
		const cellH = (gridArea.height - gap * (gridOpts.rows - 1)) / gridOpts.rows;
		return {
			x: origin.x,
			y: origin.y,
			width: cellW * colSpan + gap * (colSpan - 1),
			height: cellH * rowSpan + gap * (rowSpan - 1)
		};
	}
	/** Tile `tile` count times along an axis within `area`. */
	function repeat(area, tile, count, opts = {}) {
		const axis = opts.axis ?? "x";
		const gap = opts.gap ?? 0;
		assertFiniteNonNegative(gap, "options.gap");
		const result = [];
		for (let i = 0; i < count; i++) if (axis === "x") result.push({
			x: area.x + i * (tile.width + gap),
			y: area.y,
			width: tile.width,
			height: tile.height
		});
		else result.push({
			x: area.x,
			y: area.y + i * (tile.height + gap),
			width: tile.width,
			height: tile.height
		});
		return result;
	}
	/** Equal spacing for N items along an axis inside `track`. */
	function distribute(track, count, itemSize, axis = "x") {
		if (count < 1) return [];
		const trackSize = axis === "x" ? track.width : track.height;
		const totalItem = count * itemSize;
		const gap = count > 1 ? (trackSize - totalItem) / (count - 1) : 0;
		const result = [];
		for (let i = 0; i < count; i++) {
			const offset = i * (itemSize + gap);
			result.push(axis === "x" ? {
				x: track.x + offset,
				y: track.y,
				width: itemSize,
				height: track.height
			} : {
				x: track.x,
				y: track.y + offset,
				width: track.width,
				height: itemSize
			});
		}
		return result;
	}
	/** Position `child` within `parent` at an anchor point. */
	function align(parent, child, anchor = "center") {
		let x = parent.x;
		let y = parent.y;
		switch (anchor) {
			case "top-left": break;
			case "top":
				x = parent.x + (parent.width - child.width) / 2;
				break;
			case "top-right":
				x = parent.x + parent.width - child.width;
				break;
			case "left":
				y = parent.y + (parent.height - child.height) / 2;
				break;
			case "center":
				x = parent.x + (parent.width - child.width) / 2;
				y = parent.y + (parent.height - child.height) / 2;
				break;
			case "right":
				x = parent.x + parent.width - child.width;
				y = parent.y + (parent.height - child.height) / 2;
				break;
			case "bottom-left":
				y = parent.y + parent.height - child.height;
				break;
			case "bottom":
				x = parent.x + (parent.width - child.width) / 2;
				y = parent.y + parent.height - child.height;
				break;
			case "bottom-right":
				x = parent.x + parent.width - child.width;
				y = parent.y + parent.height - child.height;
		}
		return {
			x,
			y,
			width: child.width,
			height: child.height
		};
	}
	// packages/superimg-stdlib/dist/layout.js
	var layout_exports = /* @__PURE__ */ __exportAll$1({
		align: () => align,
		distribute: () => distribute,
		grid: () => grid,
		inset: () => inset,
		partitionX: () => partitionX,
		partitionY: () => partitionY,
		place: () => place,
		repeat: () => repeat,
		safeBox: () => safeBox
	});
	// packages/superimg-core/src/native/jsc-runtime.ts
	function createPreparedNativeStdlib() {
		const std = createStaticStdlib();
		setDirectorFactory(std, createDirector);
		setTrackFactory(std, createTrack);
		Object.assign(std, {
			math: math_exports,
			color: color_exports,
			text: text_exports,
			responsive: responsive_exports,
			code: code_exports,
			layoutTimeline,
			oscillate,
			loop,
			pingpong,
			wiggle,
			onN,
			exposure,
			noise,
			boil,
			spring,
			stagger,
			interpolateColor,
			mergeMotion,
			timing,
			phases,
			motion,
			getSafeArea,
			getSafeBox,
			path,
			createMotionPath,
			defineStateMachine,
			evaluateStateMachine,
			layout: layout_exports
		});
		Object.assign(std.svg, base_exports);
		return std;
	}
	function encodeBase64(bytes) {
		const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
		let out = "";
		for (let i = 0; i < bytes.length; i += 3) {
			const b0 = bytes[i] ?? 0;
			const b1 = bytes[i + 1] ?? 0;
			const b2 = bytes[i + 2] ?? 0;
			const n = b0 << 16 | b1 << 8 | b2;
			out += alphabet[n >>> 18 & 63];
			out += alphabet[n >>> 12 & 63];
			out += i + 1 < bytes.length ? alphabet[n >>> 6 & 63] : "=";
			out += i + 2 < bytes.length ? alphabet[n & 63] : "=";
		}
		return out;
	}
	function decodeBase64(input) {
		const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
		const clean = input.replace(/\s/g, "");
		if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(clean)) throw new TypeError("Invalid base64");
		const bytes = [];
		for (let i = 0; i < clean.length; i += 4) {
			const n = alphabet.indexOf(clean[i]) << 18 | alphabet.indexOf(clean[i + 1]) << 12 | (clean[i + 2] === "=" ? 0 : alphabet.indexOf(clean[i + 2])) << 6 | (clean[i + 3] === "=" ? 0 : alphabet.indexOf(clean[i + 3]));
			bytes.push(n >>> 16 & 255);
			if (clean[i + 2] !== "=") bytes.push(n >>> 8 & 255);
			if (clean[i + 3] !== "=") bytes.push(n & 255);
		}
		return new Uint8Array(bytes);
	}
	function createNativeRuntime() {
		const baseStdlib = createPreparedNativeStdlib();
		const sessions = /* @__PURE__ */ new Map();
		let nextId = 0;
		function resolveStateMachine(template) {
			if (!template || typeof template !== "object") return null;
			const candidate = template.stateMachine;
			if (candidate && typeof candidate === "object" && candidate.kind === "@foxworth/superimg/state-machine") return candidate;
			return null;
		}
		function snapshotState(session, atSeconds = 0) {
			const sm = resolveStateMachine(session.template);
			const stateMachine = sm ? evaluateStateMachine(sm, session.events, atSeconds, session.inputs) : null;
			return {
				revision: session.revision,
				inputs: { ...session.inputs },
				pointer: { ...session.pointer },
				stateMachine
			};
		}
		return {
			loadArtifact(payload) {
				const compiled = compileTemplate(payload.programCode);
				if (!compiled.media) throw compiled.error ?? /* @__PURE__ */ new Error("Expected a media artifact");
				const template = compiled.media;
				const faces = [];
				for (const font of payload.fonts ?? []) try {
					faces.push({
						family: font.family,
						weight: font.weight ?? 400,
						style: font.style ?? "normal",
						metrics: parseFontMetrics(decodeBase64(font.base64))
					});
				} catch {}
				const id = String(++nextId);
				const initialInputs = {
					...typeof template.inputs?.defaults === "function" ? template.inputs.defaults() : {},
					...template.sample ?? {},
					...payload.job.data ?? {}
				};
				sessions.set(id, {
					template,
					job: payload.job,
					measurer: createTextMeasurer(faces),
					inputs: initialInputs,
					events: [],
					pointer: {
						x: 0,
						y: 0,
						down: false,
						entity: null,
						kind: "leave",
						pointerId: 0
					},
					revision: 0
				});
				const { width, height, fps, durationSeconds, totalFrames, animated } = payload.job;
				return {
					id,
					width: Number(width),
					height: Number(height),
					fps: Number(fps),
					durationSeconds: Number(durationSeconds),
					totalFrames: Number(totalFrames),
					animated: Boolean(animated),
					editions: Object.keys(template.editions ?? {}),
					defaultData: initialInputs
				};
			},
			setInputs(id, patch = {}, atSeconds = 0) {
				const session = sessions.get(id);
				if (!session) throw new Error(`Unknown artifact: ${id}`);
				const nextPatch = patch && typeof patch === "object" ? patch : {};
				Object.assign(session.inputs, nextPatch);
				session.events.push({
					atSeconds: Number.isFinite(atSeconds) ? Math.max(0, atSeconds) : 0,
					inputs: { ...nextPatch }
				});
				session.revision += 1;
				return snapshotState(session, atSeconds);
			},
			fireTrigger(id, name, atSeconds = 0) {
				const session = sessions.get(id);
				if (!session) throw new Error(`Unknown artifact: ${id}`);
				const prev = typeof session.inputs[name] === "number" ? session.inputs[name] : 0;
				session.inputs[name] = prev + 1;
				session.events.push({
					atSeconds: Number.isFinite(atSeconds) ? Math.max(0, atSeconds) : 0,
					trigger: name,
					inputs: { [name]: prev + 1 }
				});
				session.revision += 1;
				return snapshotState(session, atSeconds);
			},
			dispatchPointer(id, event) {
				const session = sessions.get(id);
				if (!session) throw new Error(`Unknown artifact: ${id}`);
				const atSeconds = Number.isFinite(event.atSeconds) ? Math.max(0, event.atSeconds ?? 0) : 0;
				const entity = event.entity ?? null;
				const isDown = event.kind === "down" ? true : event.kind === "up" || event.kind === "leave" || event.kind === "tap" ? false : session.pointer.down;
				session.pointer = {
					x: Number.isFinite(event.x) ? event.x : 0,
					y: Number.isFinite(event.y) ? event.y : 0,
					down: isDown,
					entity,
					kind: event.kind,
					pointerId: event.pointerId ?? 0
				};
				const triggerName = event.kind === "tap" ? entity ? `tap:${entity}` : "tap" : event.kind === "down" ? entity ? `pointer:down:${entity}` : "pointer:down" : event.kind === "hover" ? entity ? `hover:${entity}` : "hover" : event.kind === "leave" ? "leave" : void 0;
				if (triggerName) {
					const prev = typeof session.inputs[triggerName] === "number" ? session.inputs[triggerName] : 0;
					session.inputs[triggerName] = prev + 1;
					session.events.push({
						atSeconds,
						trigger: triggerName,
						inputs: {
							[triggerName]: prev + 1,
							pointerX: session.pointer.x,
							pointerY: session.pointer.y,
							pointerDown: isDown,
							...entity ? { activeEntity: entity } : {}
						}
					});
				}
				session.revision += 1;
				return snapshotState(session, atSeconds);
			},
			getState(id, atSeconds = 0) {
				const session = sessions.get(id);
				if (!session) throw new Error(`Unknown artifact: ${id}`);
				return snapshotState(session, atSeconds);
			},
			sampleArtifact(id, request = {}) {
				const session = sessions.get(id);
				if (!session) throw new Error(`Unknown artifact: ${id}`);
				const { template, job, measurer } = session;
				const edition = request.edition ? template.editions?.[request.edition] : void 0;
				const width = request.width ?? edition?.size.width ?? Number(job.width);
				const height = request.height ?? edition?.size.height ?? Number(job.height);
				const fps = Number(job.fps);
				const totalFrames = Number(job.totalFrames);
				const duration = Number(job.durationSeconds);
				const seconds = Math.max(0, Math.min(duration > 0 ? duration : Number.MAX_SAFE_INTEGER, request.seconds ?? 0));
				const frame = Math.max(0, Math.min(Math.max(0, totalFrames - 1), Math.round(request.frame ?? seconds * fps)));
				const data = {
					...template.sample,
					...job.data ?? {},
					...session.inputs,
					...request.data
				};
				const sm = resolveStateMachine(template);
				const stateEval = sm ? evaluateStateMachine(sm, session.events, seconds, data) : null;
				const assetResolver = (key) => key;
				const ctx = job.animated ? createRenderContext(frame, fps, totalFrames, width, height, data, {}, assetResolver, void 0, void 0, void 0, baseStdlib, void 0, void 0, template.config?.temporal === "loop") : job.medium === "svg" ? createSvgRenderContext(width, height, {
					data,
					assetResolver,
					preparedStdlib: baseStdlib
				}) : createImageRenderContext(width, height, {
					data,
					assetResolver,
					preparedStdlib: baseStdlib
				});
				Object.assign(ctx, {
					scale: request.scale ?? 1,
					safeArea: request.safeArea ?? {
						top: 0,
						left: 0,
						bottom: 0,
						right: 0
					},
					reduceMotion: request.reduceMotion ?? false,
					inputs: data,
					pointer: { ...session.pointer },
					events: [...session.events],
					...stateEval ? { state: stateEval } : {}
				});
				return lowerDisplayList((edition?.render ?? template.render)(ctx), {
					width,
					height,
					measurer,
					...typeof job.background === "string" ? { background: job.background } : {},
					...request.strict !== void 0 ? { strict: request.strict } : {}
				});
			},
			sampleArtifactBinary(id, request = {}) {
				return encodeDisplayListBinary(this.sampleArtifact(id, request));
			},
			sampleArtifactBinaryBase64(id, request = {}) {
				return encodeBase64(this.sampleArtifactBinary(id, request));
			},
			disposeArtifact(id) {
				sessions.delete(id);
			}
		};
	}
	function installNativeRuntime(target = globalThis) {
		const runtime = createNativeRuntime();
		Object.assign(target, { __superimgNative: runtime });
		return runtime;
	}
	// packages/superimg-core/src/native/jsc-runtime-entry.ts
	installNativeRuntime(globalThis);
})();
