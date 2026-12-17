var __template = (function(exports) {

Object.defineProperties(exports, { __esModule: { value: true }, [Symbol.toStringTag]: { value: 'Module' } });
//! Serializable JSON-shaped values for template data defaults and CLI loaders.
	//! Folder-level layout & typed collection entry primitives (`_layout.ts`).
	//! Pure & browser-safe — works identically in Node, browser dev preview, edge, and native bundles.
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
	const PRORES_MASTER_ALPHA_ENCODING = {
		...PRORES_MASTER_ENCODING,
		video: {
			...PRORES_MASTER_ENCODING.video,
			alpha: "keep"
		}
	};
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
	const INTENTS = new Set(EDITORIAL_INTENTS);
	const AUDIENCES = new Set(EDITORIAL_AUDIENCES);
	const ATOM_KIND_SET = new Set(VISUAL_ATOM_KINDS);
	const ASSET_KIND_SET = new Set(CORTEX_ASSET_KINDS);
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
	const STATEFUL_SOURCE = Symbol.for("superimg.stateful-source");
	/** One replay cache per authored definition and effective frame clock. */
	function createStateBinder(state, checkpointEvery = 24) {
		if (!Number.isSafeInteger(checkpointEvery) || checkpointEvery < 1) throw new RangeError("checkpointEvery must be a positive integer");
		const { init, step } = state;
		const caches = /* @__PURE__ */ new Map();
		function bind(render) {
			const wrapped = (ctx) => {
				const { frame, fps, total, loop } = ctx.time;
				const key = `${fps}/${total}/${loop}`;
				let sample = caches.get(key);
				if (sample === void 0) {
					if (caches.size >= 4) caches.delete(caches.keys().next().value);
					let latest = {
						frame: 0,
						value: init()
					};
					const checkpoints = [latest.value];
					sample = (target) => {
						const boundary = Math.min(Math.floor(target / checkpointEvery), checkpoints.length - 1);
						const checkpointFrame = boundary * checkpointEvery;
						const start = latest.frame <= target && latest.frame > checkpointFrame ? latest : {
							frame: checkpointFrame,
							value: checkpoints[boundary]
						};
						let value = start.value;
						for (let index = start.frame + 1; index <= target; index++) {
							value = step(value, createFrameTime(index, fps, total, loop));
							if (index === checkpoints.length * checkpointEvery) checkpoints.push(value);
						}
						if (target > latest.frame) latest = {
							frame: target,
							value
						};
						return value;
					};
					caches.set(key, sample);
				}
				const at = sample;
				const descriptors = Object.getOwnPropertyDescriptors(ctx);
				const history = (offset) => {
					if (!Number.isSafeInteger(offset) || offset > 0) throw new RangeError("history offset must be a non-positive integer");
					return at(frameAddress(frame + offset, total, loop));
				};
				return render(Object.create(Object.getPrototypeOf(ctx), {
					...descriptors,
					state: {
						value: at(frame),
						enumerable: true
					},
					history: {
						value: history,
						enumerable: true
					}
				}));
			};
			const authoredSource = [
				render,
				init,
				step
			].map((fn) => Function.prototype.toString.call(fn)).join("\n");
			Object.defineProperty(wrapped, STATEFUL_SOURCE, { value: authoredSource });
			Object.defineProperty(wrapped, "toString", { value: () => render.toString() });
			return wrapped;
		}
		return bind;
	}
	//! Typed ViewModel `inputs` contract for SuperImg media definitions, live
	//! players (Web, Swift, Kotlin), Desktop/Float inspector UIs, and multi-language
	//! binding codegen (`ts` / `swift` / `kotlin`).
	function assertValidField(key, field) {
		if (!key || !/^[A-Za-z_][A-Za-z0-9_]*$/u.test(key)) throw new TypeError(`Input key "${key}" must be a valid identifier (letters, digits, underscores).`);
		switch (field.kind) {
			case "number":
				if (typeof field.default !== "number" || !Number.isFinite(field.default)) throw new TypeError(`Number input "${key}" default must be a finite number.`);
				if (field.min !== void 0 && (!Number.isFinite(field.min) || field.default < field.min)) throw new RangeError(`Number input "${key}" default ${field.default} is below min ${field.min}.`);
				if (field.max !== void 0 && (!Number.isFinite(field.max) || field.default > field.max)) throw new RangeError(`Number input "${key}" default ${field.default} exceeds max ${field.max}.`);
				if (field.min !== void 0 && field.max !== void 0 && field.min > field.max) throw new RangeError(`Number input "${key}" min (${field.min}) exceeds max (${field.max}).`);
				if (field.step !== void 0 && (!Number.isFinite(field.step) || field.step <= 0)) throw new RangeError(`Number input "${key}" step must be a positive finite number.`);
				break;
			case "boolean":
				if (typeof field.default !== "boolean") throw new TypeError(`Boolean input "${key}" default must be a boolean.`);
				break;
			case "string":
			case "color": {
				const kind = field.kind;
				if (typeof field.default !== "string") throw new TypeError(`${kind} input "${key}" default must be a string.`);
				break;
			}
			case "enum":
				if (!Array.isArray(field.values) || field.values.length === 0) throw new TypeError(`Enum input "${key}" must declare at least one allowed value.`);
				if (field.values.some((value) => typeof value !== "string") || new Set(field.values).size !== field.values.length) throw new TypeError(`Enum input "${key}" must declare distinct string values.`);
				if (!field.values.includes(field.default)) throw new RangeError(`Enum input "${key}" default "${field.default}" is not in [${field.values.join(", ")}].`);
				break;
			case "trigger": break;
			default: throw new TypeError(`Input "${key}" has an unknown field kind.`);
		}
	}
	function isMediaInputsDefinition(value) {
		return typeof value === "object" && value !== null && value.kind === "@foxworth/superimg/inputs" && typeof value.fields === "object" && value.fields !== null;
	}
	/** Extract and validate a plain `MediaInputSchema` from either a raw record or `defineInputs(...)`. */
	function normalizeInputSchema(spec) {
		const fields = isMediaInputsDefinition(spec) ? spec.fields : spec;
		const copy = {};
		for (const [key, field] of Object.entries(fields)) {
			assertValidField(key, field);
			copy[key] = field.kind === "enum" ? Object.freeze({
				...field,
				values: Object.freeze([...field.values])
			}) : Object.freeze({ ...field });
		}
		return Object.freeze(copy);
	}
	/** Build the default values object for a `MediaInputSchema` (triggers default to fire count `0`). */
	function resolveInputDefaults(spec) {
		const schema = normalizeInputSchema(spec);
		const out = {};
		for (const [key, field] of Object.entries(schema)) out[key] = field.kind === "trigger" ? 0 : field.default;
		return out;
	}
	/** Validate a partial or full input patch against a `MediaInputSchema`. */
	function validateInputValues(spec, values) {
		const schema = normalizeInputSchema(spec);
		const issues = [];
		for (const [key, value] of Object.entries(values)) {
			if (value === void 0) continue;
			const field = schema[key];
			if (!field) continue;
			switch (field.kind) {
				case "number":
					if (typeof value !== "number") issues.push({
						key,
						code: "TYPE_MISMATCH",
						message: `Expected number for "${key}".`
					});
					else if (!Number.isFinite(value)) issues.push({
						key,
						code: "NON_FINITE",
						message: `Input "${key}" must be finite.`
					});
					else if (field.min !== void 0 && value < field.min || field.max !== void 0 && value > field.max) issues.push({
						key,
						code: "OUT_OF_RANGE",
						message: `Input "${key}" value ${value} is outside [${field.min ?? "-inf"}, ${field.max ?? "+inf"}].`
					});
					break;
				case "boolean":
					if (typeof value !== "boolean") issues.push({
						key,
						code: "TYPE_MISMATCH",
						message: `Expected boolean for "${key}".`
					});
					break;
				case "string":
				case "color":
					if (typeof value !== "string") issues.push({
						key,
						code: "TYPE_MISMATCH",
						message: `Expected string for "${key}".`
					});
					break;
				case "enum":
					if (typeof value !== "string" || !field.values.includes(value)) issues.push({
						key,
						code: "INVALID_ENUM",
						message: `Input "${key}" must be one of: ${field.values.join(", ")}.`
					});
					break;
				case "trigger": if (typeof value !== "number" || !Number.isInteger(value) || value < 0) issues.push({
					key,
					code: "TYPE_MISMATCH",
					message: `Trigger "${key}" fire count must be a non-negative integer.`
				});
			}
		}
		return {
			ok: issues.length === 0,
			issues
		};
	}
	/** Concise builders for typed ViewModel inputs (`defineInputs({ zoom: input.number(1, { min: 0.5, max: 2 }) })`). */
	const input = Object.freeze({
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
	function checkedPatch(schema, patch, label) {
		if (patch === null || typeof patch !== "object" || Array.isArray(patch)) throw new TypeError(`${label} must be an object when inputs are declared.`);
		const result = validateInputValues(schema, patch);
		if (!result.ok) throw new TypeError(`${label}: ${result.issues.map((issue) => issue.message).join(" ")}`);
		const out = { ...patch };
		for (const key of Object.keys(schema)) if (out[key] === void 0) delete out[key];
		return out;
	}
	function define(input) {
		const medium = input.medium ?? "html";
		const config = "loop" in input && input.loop !== void 0 ? {
			...input.config,
			temporal: input.loop ? "loop" : "once"
		} : input.config;
		const hasResolve = typeof input.resolve === "function";
		const animated = !!config && typeof config.fps === "number" && (config.duration != null || hasResolve);
		let render = input.render;
		let editions = input.editions;
		if ("state" in input) {
			if (!animated) throw new TypeError("Frame state requires animated media");
			const bind = createStateBinder(input.state, input.checkpointEvery);
			render = bind(input.render);
			if (input.editions) editions = Object.fromEntries(Object.entries(input.editions).map(([id, edition]) => [id, edition.render ? {
				...edition,
				render: bind(edition.render)
			} : edition]));
		}
		const normalizedInputs = input.inputs !== void 0 ? normalizeInputSchema(input.inputs) : void 0;
		let resolvedSample = input.sample;
		let variants = input.variants;
		if (normalizedInputs) {
			resolvedSample = {
				...resolveInputDefaults(normalizedInputs),
				...input.sample === void 0 ? {} : checkedPatch(normalizedInputs, input.sample, "sample")
			};
			if (variants) variants = Object.fromEntries(Object.entries(variants).map(([id, patch]) => [id, checkedPatch(normalizedInputs, patch, `variant "${id}"`)]));
		}
		return {
			kind: "media",
			media: medium === "svg" ? "svg" : animated ? "video" : "image",
			fallbackFormat: medium === "svg" ? "svg" : animated ? "mp4" : "png",
			medium,
			animated,
			render,
			...input.facts !== void 0 ? { facts: input.facts } : {},
			...normalizedInputs !== void 0 ? { inputs: normalizedInputs } : {},
			...input.stateMachine !== void 0 ? { stateMachine: input.stateMachine } : {},
			...config !== void 0 ? { config } : {},
			...resolvedSample !== void 0 ? { sample: resolvedSample } : {},
			...input.resolve !== void 0 ? { resolve: input.resolve } : {},
			...editions !== void 0 ? { editions } : {},
			...variants !== void 0 ? { variants } : {},
			..."poster" in input && input.poster !== void 0 ? { poster: input.poster } : {}
		};
	}
	function recipeConfig(input, defaults) {
		const size = input.size ?? defaults;
		return {
			width: size.width,
			height: size.height,
			...input.fonts !== void 0 ? { fonts: input.fonts } : {},
			...input.inlineCss !== void 0 ? { inlineCss: input.inlineCss } : {},
			...input.stylesheets !== void 0 ? { stylesheets: input.stylesheets } : {},
			...input.tailwind !== void 0 ? { tailwind: input.tailwind } : {},
			...input.readiness !== void 0 ? { readiness: input.readiness } : {},
			...input.assets !== void 0 ? { assets: input.assets } : {},
			...input.nativeModuleSets !== void 0 ? { nativeModuleSets: input.nativeModuleSets } : {},
			...input.background !== void 0 ? { background: input.background } : {},
			...input.watermark !== void 0 ? { watermark: input.watermark } : {},
			...input.audio !== void 0 ? { audio: input.audio } : {}
		};
	}
	function video(input) {
		const config = {
			...recipeConfig(input, {
				width: 1920,
				height: 1080
			}),
			fps: input.fps ?? 30,
			...input.duration !== void 0 ? { duration: input.duration } : {},
			temporal: input.temporal ?? "once"
		};
		return define({
			...input,
			medium: "html",
			config
		});
	}
	//! Shared execution controls for bounded, cancellable render work.
	//! Result types and structured errors
	//! Discriminated unions for async operations with actionable error messages
	//! Player input guards shared across packages.
	//! Canonical PlayerOptions / PlayerEvents live in @superimg/player.
	//! MediaIR — experimental draft intermediate representation between authoring and render.
	//! Browser-safe contracts only (no DOM/Node types).
	/** Placeholder 64-char hex for stub hashes (not real content digests). */
	const MEDIA_IR_STUB_HASH = "a".repeat(64);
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

//! Local copy of the authoring-tree shape. Keep in sync with
	//! `@superimg/types` `media-node.ts`. Types stays a leaf package.
	//! Hyperscript constructor for the authoring tree.
	function isMediaElement(value) {
		return typeof value === "object" && value !== null && value.$$typeof === "@foxworth/superimg/element" && typeof value.type === "string";
	}
	function flattenChildren(children) {
		const out = [];
		for (const child of children) {
			if (child === null || child === void 0 || child === false || child === true) continue;
			if (Array.isArray(child)) {
				out.push(...flattenChildren(child));
				continue;
			}
			out.push(child);
		}
		return out;
	}
	/**
	* Hyperscript constructor. `type` is an HTML/SVG tag or a primitive name
	* (`Frame`, `Stack`, `Text`, …).
	*/
	function h(type, props, ...children) {
		const { key, ...rest } = props ?? {};
		const fromProps = rest.children;
		const nested = Array.isArray(fromProps) ? fromProps : fromProps !== void 0 ? [fromProps] : [];
		const { children: _ignored, ...attrProps } = rest;
		return {
			$$typeof: "@foxworth/superimg/element",
			type,
			props: attrProps,
			children: flattenChildren([...nested, ...children]),
			...key !== void 0 && key !== null ? { key: String(key) } : {}
		};
	}

	const prefix = "si-vref-";
	/** A stable local definition name, qualified independently for each Vector occurrence. */
	function ref(name) {
		if (!/^[\w.-]+$/.test(name)) throw new TypeError("vector.ref() needs a nonempty name containing only letters, digits, _, . or -");
		return prefix + name;
	}

//! Semantic SVG authoring nodes. `Vector` bridges layout into an SVG namespace;
	//! the namespaced factories retain native SVG concepts without widening the
	//! top-level primitive catalog.
	function formatVectorPoints(points) {
		if (typeof points === "string") return points;
		return points.map((point) => Array.isArray(point) ? `${point[0]},${point[1]}` : `${point.x},${point.y}`).join(" ");
	}
	function isPropsBag$1(value) {
		return value !== null && typeof value === "object" && !Array.isArray(value) && !isMediaElement(value);
	}
	function split$1(propsOrChild, rest) {
		if (propsOrChild === void 0) return {
			props: {},
			children: rest
		};
		if (isPropsBag$1(propsOrChild)) return {
			props: propsOrChild,
			children: rest
		};
		return {
			props: {},
			children: [propsOrChild, ...rest]
		};
	}
	function Vector(propsOrChild, ...rest) {
		const { props, children } = split$1(propsOrChild, rest);
		return h("Vector", {
			width: "fill",
			height: "fill",
			overflow: "hidden",
			fit: "contain",
			...props
		}, ...children);
	}
	function group(propsOrChild, ...rest) {
		const { props, children } = split$1(propsOrChild, rest);
		return h("VectorGroup", props, ...children);
	}
	function path(props) {
		return h("VectorPath", props);
	}
	function defs(...children) {
		return h("VectorDefs", {}, ...children);
	}
	function mask(props, ...children) {
		return h("VectorMask", props, ...children);
	}
	function clip(props, ...children) {
		return h("VectorClip", props, ...children);
	}
	function text(props, ...children) {
		return h("VectorText", props, ...children);
	}
	function run(propsOrChild, ...rest) {
		const { props, children } = split$1(propsOrChild, rest);
		return h("VectorRun", props, ...children);
	}
	function native(type) {
		return (props, ...children) => h(type, props, ...children);
	}
	const circle = native("VectorCircle");
	const rect = native("VectorRect");
	const line = native("VectorLine");
	const ellipse = native("VectorEllipse");
	const polyline = (props, ...children) => h("VectorPolyline", {
		...props,
		points: formatVectorPoints(props.points)
	}, ...children);
	const polygon = (props, ...children) => h("VectorPolygon", {
		...props,
		points: formatVectorPoints(props.points)
	}, ...children);
	const viewport = native("VectorViewport");
	const image = native("VectorImage");
	const linearGradient = native("VectorLinearGradient");
	const radialGradient = native("VectorRadialGradient");
	const stop = native("VectorStop");
	const pattern = native("VectorPattern");
	const filter = native("VectorFilter");
	const gaussianBlur = native("VectorGaussianBlur");
	const mergeNode = native("VectorMergeNode");
	const turbulence = native("VectorTurbulence");
	const displacementMap = native("VectorDisplacementMap");
	const colorMatrix = native("VectorColorMatrix");
	const merge = (...children) => h("VectorMerge", {}, ...children);
	const vector = {
		ref,
		circle,
		rect,
		line,
		ellipse,
		polyline,
		polygon,
		viewport,
		image,
		linearGradient,
		radialGradient,
		stop,
		pattern,
		filter,
		gaussianBlur,
		merge,
		mergeNode,
		turbulence,
		displacementMap,
		colorMatrix,
		group,
		path,
		defs,
		mask,
		clip,
		text,
		run
	};

//! Layout primitives — return MediaElements; layout runs in lower().
	function normalizeBoxFill(props) {
		if (props.fill !== void 0 || props.background === void 0) return props;
		const { background, ...rest } = props;
		return {
			...rest,
			fill: background
		};
	}
	function isPropsBag(value) {
		if (value == null || typeof value !== "object" || Array.isArray(value)) return false;
		if (isMediaElement(value)) return false;
		return true;
	}
	function split(propsOrChild, rest) {
		if (propsOrChild === void 0) return {
			props: {},
			children: rest
		};
		if (isPropsBag(propsOrChild)) return {
			props: propsOrChild,
			children: rest
		};
		return {
			props: {},
			children: [propsOrChild, ...rest]
		};
	}
	function Frame(propsOrChild, ...rest) {
		const { props, children } = split(propsOrChild, rest);
		return h("Frame", normalizeBoxFill(props), ...children);
	}
	/** Default ink so uncolored Text is not browser-black on a dark composite floor. */
	const DEFAULT_TEXT_COLOR = "#111827";
	function Text(propsOrChild, ...rest) {
		const { props, children } = split(propsOrChild, rest);
		return h("Text", {
			variant: "body",
			color: DEFAULT_TEXT_COLOR,
			...props
		}, ...children);
	}
	function Fill(props = {}) {
		return h("Fill", {
			width: "fill",
			height: "fill",
			...props
		});
	}
	function Video(props) {
		return h("Video", {
			width: "fill",
			height: "fill",
			fit: "cover",
			muted: true,
			...props
		});
	}

	const cardStateMachine = {
		kind: "@foxworth/superimg/state-machine",
		id: "launch-card-state",
		initial: "idle",
		states: {
			idle: {
				ctaX: 48,
				ctaScale: 1,
				ringGlow: .35,
				ctaFill: "#38bdf8",
				badgeScale: 1
			},
			celebrate: {
				ctaX: 64,
				ctaScale: 1.04,
				ringGlow: .95,
				ctaFill: "#22c55e",
				badgeScale: 1.15
			}
		},
		transitions: [
			{
				from: "idle",
				to: "celebrate",
				trigger: "tap:cta",
				duration: .35,
				easing: "easeOutCubic"
			},
			{
				from: "celebrate",
				to: "idle",
				trigger: "tap:cta",
				duration: .35,
				easing: "easeOutCubic"
			},
			{
				from: "idle",
				to: "celebrate",
				trigger: "celebrate",
				duration: .35,
				easing: "easeOutCubic"
			},
			{
				from: "celebrate",
				to: "idle",
				trigger: "celebrate",
				duration: .35,
				easing: "easeOutCubic"
			}
		]
	};
	var LaunchCard_media_default = video({
		size: {
			width: 960,
			height: 540
		},
		fps: 60,
		duration: 3,
		inputs: {
			headline: {
				kind: "string",
				default: "SuperImg Native"
			},
			subtitle: {
				kind: "string",
				default: "120 Hz Metal · Interactive · On-Device MP4"
			},
			accent: {
				kind: "color",
				default: "#38bdf8"
			},
			theme: {
				kind: "enum",
				values: [
					"midnight",
					"slate",
					"sunset"
				],
				default: "midnight"
			},
			speed: {
				kind: "number",
				default: 1,
				min: .25,
				max: 2.5
			},
			showVideo: {
				kind: "boolean",
				default: true
			},
			celebrate: { kind: "trigger" }
		},
		stateMachine: cardStateMachine,
		sample: {
			headline: "SuperImg Native",
			subtitle: "120 Hz Metal · Interactive · On-Device MP4",
			accent: "#38bdf8",
			theme: "midnight",
			speed: 1,
			showVideo: true
		},
		render(ctx) {
			const rawInputs = ctx.inputs ?? {};
			const data = {
				...ctx.data,
				...rawInputs
			};
			const st = ctx.state;
			const sv = st?.values ?? {
				ctaX: 48,
				ringGlow: .35,
				ctaFill: "#38bdf8"
			};
			const isCelebrating = st?.state === "celebrate";
			const headline = String(data.headline ?? "SuperImg Native");
			const subtitle = String(data.subtitle ?? "120 Hz Metal · Interactive · On-Device MP4");
			const accent = String(data.accent ?? "#38bdf8");
			const theme = String(data.theme ?? "midnight");
			const speed = Number(data.speed ?? 1);
			const showVideo = data.showVideo !== false;
			const p = ctx.timeline.progress * Math.max(.25, speed) % 1;
			const ringTrim = .2 + .8 * (.5 - .5 * Math.cos(p * Math.PI * 2));
			const ctaX = typeof sv.ctaX === "number" ? sv.ctaX : 48;
			const ctaFill = isCelebrating ? "#22c55e" : accent;
			const ringGlow = typeof sv.ringGlow === "number" ? sv.ringGlow : .35;
			const children = [
				Fill({
					id: "bg",
					gradient: {
						kind: "linear",
						angle: 135,
						stops: theme === "sunset" ? [
							"#1e1b4b 0%",
							"#4c1d95 55%",
							"#831843 100%"
						] : theme === "slate" ? ["#0f172a 0%", "#1e293b 100%"] : [
							"#020617 0%",
							"#0f172a 55%",
							"#172554 100%"
						]
					}
				}),
				Vector({
					id: "rings",
					width: 960,
					height: 540,
					viewBox: {
						x: 0,
						y: 0,
						width: 960,
						height: 540
					}
				}, vector.circle({
					id: "orb-glow",
					cx: 760,
					cy: 150,
					r: 110,
					fill: ctaFill,
					opacity: ringGlow * .45,
					feather: 28
				}), vector.path({
					id: "orbit-ring",
					d: "M 760 64 A 86 86 0 1 1 759.9 64 Z",
					fill: "none",
					stroke: ctaFill,
					strokeWidth: 7,
					strokeLinecap: "round",
					trimStart: 0,
					trimEnd: ringTrim
				})),
				Frame({
					id: "emblem",
					entity: "emblem",
					x: 48,
					y: 44,
					width: 56,
					height: 56,
					fill: ctaFill,
					mask: {
						kind: "path",
						d: "M 28 0 L 56 28 L 28 56 L 0 28 Z"
					}
				}),
				Frame({
					x: 48,
					y: 124,
					width: 540,
					height: 64
				}, Text({
					id: "headline",
					entity: "headline",
					size: 52,
					weight: 700,
					color: "#f8fafc",
					fontFamily: "Helvetica, Arial, sans-serif"
				}, headline)),
				Frame({
					x: 48,
					y: 196,
					width: 568,
					height: 48
				}, Text({
					id: "runs-caption",
					size: 20,
					color: "#cbd5e1",
					fontFamily: "Helvetica, Arial, sans-serif",
					runs: [{
						text: isCelebrating ? "ACTIVE · " : "LIVE · ",
						color: ctaFill,
						weight: 700
					}, subtitle]
				})),
				Frame({
					id: "cta-card",
					entity: "cta",
					x: Math.round(ctaX),
					y: 268,
					width: 320,
					height: 82,
					fill: ctaFill,
					radius: 18,
					shadow: {
						color: "rgba(0, 0, 0, 0.42)",
						offsetX: 0,
						offsetY: 14,
						blur: 24
					}
				}, Frame({
					x: 24,
					y: 24,
					width: 272,
					height: 34
				}, Text({
					id: "cta-label",
					size: 24,
					weight: 700,
					align: "center",
					color: "#020617",
					fontFamily: "Helvetica, Arial, sans-serif"
				}, isCelebrating ? "State: Celebrate!" : "Tap Card to Animate"))),
				...showVideo ? [Frame({
					id: "video-chrome",
					entity: "broll",
					x: 616,
					y: 230,
					width: 296,
					height: 224,
					fill: "#0f172a",
					radius: 20,
					border: "2px solid #334155",
					shadow: {
						color: "rgba(0, 0, 0, 0.45)",
						offsetX: 0,
						offsetY: 16,
						blur: 28
					}
				}, Video({
					id: "broll-video",
					entity: "broll",
					x: 10,
					y: 10,
					width: 272,
					height: 164,
					src: "clips/broll.mp4",
					fit: "cover",
					radius: 12,
					at: ctx.timeline.seconds % 2
				}), Frame({
					x: 16,
					y: 184,
					width: 260,
					height: 24
				}, Text({
					id: "broll-tag",
					size: 14,
					weight: 700,
					color: "#94a3b8",
					fontFamily: "Helvetica, Arial, sans-serif"
				}, "NATIVE VIDEO TEXTURE SLOT")))] : [],
				Frame({
					id: "rail-bg",
					x: 48,
					y: 472,
					width: 520,
					height: 10,
					fill: "#1e293b",
					radius: 5
				}),
				Frame({
					id: "rail-fill",
					x: 48,
					y: 472,
					width: Math.max(12, Math.round(520 * p)),
					height: 10,
					fill: ctaFill,
					radius: 5
				})
			];
			return Frame({
				id: "root",
				width: 960,
				height: 540
			}, ...children);
		}
	});

	const __siBaseCtx = {
		"config": {},
		"route": {
			"routeId": "",
			"groups": [],
			"slug": "",
			"dir": "",
			"relativePath": ""
		}
	};
	const __siLayouts = [].filter((l) => l && typeof l === "object");
	function __siMergeCfg(base, layer) {
		const out = {
			...base || {},
			...layer || {}
		};
		for (const k of [
			"width",
			"height",
			"fps",
			"duration",
			"tailwind",
			"watermark",
			"background",
			"audio"
		]) if (layer && layer[k] === void 0 && base && base[k] !== void 0) out[k] = base[k];
		if ((base?.fonts?.length || 0) + (layer?.fonts?.length || 0) > 0) out.fonts = [...base?.fonts || [], ...layer?.fonts || []];
		if ((base?.inlineCss?.length || 0) + (layer?.inlineCss?.length || 0) > 0) out.inlineCss = [...base?.inlineCss || [], ...layer?.inlineCss || []];
		if ((base?.stylesheets?.length || 0) + (layer?.stylesheets?.length || 0) > 0) out.stylesheets = [...base?.stylesheets || [], ...layer?.stylesheets || []];
		return out;
	}
	let __siCascadedCfg = {};
	for (const __l of __siLayouts) if (__l.defaults && typeof __l.defaults === "object") __siCascadedCfg = __siMergeCfg(__siCascadedCfg, __l.defaults);
	__siCascadedCfg = __siMergeCfg(__siCascadedCfg, __siBaseCtx.config || {});
	const __siLayoutCtx = Object.freeze({
		...__siBaseCtx,
		config: __siCascadedCfg
	});
	let authored = LaunchCard_media_default;
	if (authored && typeof authored === "object" && authored.$$typeof === "@foxworth/superimg/layout-entry") {
		const entryCtx = authored.fallbackContext ? {
			...__siLayoutCtx,
			...authored.fallbackContext,
			config: __siMergeCfg(__siLayoutCtx.config, authored.fallbackContext.config || {}),
			route: {
				...__siLayoutCtx.route,
				...authored.fallbackContext.route || {}
			}
		} : __siLayoutCtx;
		authored = authored.layout.create(authored.entry, entryCtx);
	}
	for (let __i = __siLayouts.length - 1; __i >= 0; __i--) {
		const __l = __siLayouts[__i];
		if (typeof __l.compose === "function" && authored) authored = __l.compose(authored, __siLayoutCtx);
	}
	if (authored && typeof authored === "object" && authored.kind === "media" && Object.keys(__siCascadedCfg).length > 0) {
		const __applyDefaults = (base, mediaCfg) => {
			const merged = { ...mediaCfg || {} };
			for (const k of [
				"width",
				"height",
				"fps",
				"duration",
				"background",
				"watermark",
				"tailwind"
			]) if (merged[k] === void 0 && base[k] !== void 0) merged[k] = base[k];
			if (base.fonts?.length) merged.fonts = [...base.fonts, ...merged.fonts || []];
			if (base.inlineCss?.length) merged.inlineCss = [...base.inlineCss, ...merged.inlineCss || []];
			if (base.stylesheets?.length) merged.stylesheets = [...base.stylesheets, ...merged.stylesheets || []];
			return merged;
		};
		authored = {
			...authored,
			config: __applyDefaults(__siCascadedCfg, authored.config)
		};
	}
	const selected = authored?.kind === "media" ? (function selectMediaDefinition(media, options = {}) {
		const variantId = options.variantId ?? "default";
		const patch = variantId === "default" ? void 0 : media.variants?.[variantId];
		if (variantId !== "default" && patch === void 0) throw new TypeError(`Unknown media variant ${JSON.stringify(variantId)}`);
		const editionId = options.editionId ?? "default";
		const edition = editionId === "default" ? void 0 : media.editions?.[editionId];
		if (editionId !== "default" && edition === void 0) throw new TypeError(`Unknown media edition ${JSON.stringify(editionId)}`);
		const sample = Object.freeze({
			...options.entryData ?? {
				...media.sample ?? {},
				...options.data ?? {}
			},
			...patch ?? {}
		});
		return {
			...media,
			sample,
			...edition === void 0 ? {} : {
				render: edition.render ?? media.render,
				config: {
					...media.config,
					width: edition.size.width,
					height: edition.size.height
				}
			}
		};
	})(authored, {}) : { ...authored };
	Object.defineProperty(selected, "mediaCapabilities", {
		value: {
			"version": 0,
			"names": []
		},
		enumerable: true,
		configurable: true,
		writable: true
	});

exports.default = selected;
return exports;
})({});
//# sourceMappingURL=LaunchCard.media.js.map