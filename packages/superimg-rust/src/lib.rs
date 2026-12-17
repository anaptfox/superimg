//! Evaluate a prepared SuperImg scene without a JavaScript engine.
//! The compiler owns SIDL layout. Only load trusted compiler artifacts.
use serde::Deserialize;
use std::collections::BTreeMap;

mod ffi;
mod fit;
mod font;
mod layout;
mod machine;
#[derive(Deserialize, Copy, Clone, PartialEq)]
pub struct Viewport {
    pub width: f64,
    pub height: f64,
}
mod text;
mod transform;
pub use machine::Event;
use machine::Machine;
type Result<T> = std::result::Result<T, String>;
pub type Inputs = BTreeMap<String, f64>;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input {
    min: f64,
    max: f64,
    default: f64,
}
impl Input {
    fn accepts(&self, x: f64) -> bool {
        x.is_finite() && x >= self.min && x <= self.max
    }
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Program {
    #[serde(default)]
    metrics: Vec<font::Metrics>,
    version: u32,
    frames: u32,
    fps: f64,
    inputs: BTreeMap<String, Input>,
    variants: Vec<Variant>,
    machine: Option<Machine>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Variant {
    name: String,
    base: Vec<u8>,
    bindings: Vec<Binding>,
    #[serde(default, rename = "layoutBindings")]
    layout_bindings: Vec<LayoutBinding>,
    layout: Option<text::Layout>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LayoutBinding {
    path: Vec<usize>,
    field: String,
    expr: Option<Vec<Token>>,
    track: Option<Vec<f64>>,
}
enum Motion {
    Expression(Vec<Op>),
    Track(Vec<f64>),
}

#[derive(Deserialize)]
struct Binding {
    offset: usize,
    expr: Option<Vec<Token>>,
    track: Option<Vec<f64>>,
}
#[derive(Deserialize)]
#[serde(untagged)]
enum Token {
    Number(f64),
    Symbol(String),
}

enum Op {
    Number(f64),
    Frame,
    Seconds,
    Progress,
    Input(String),
    State(String),
    Unary(fn(f64) -> f64),
    Binary(fn(f64, f64) -> f64),
}

// JS resolves exact half ties toward positive infinity.
fn round(x: f64) -> f64 {
    let n = x.round();
    if x < 0. && x - n == 0.5 {
        n + 1.
    } else {
        n
    }
}

fn compile(
    tokens: Vec<Token>,
    inputs: &BTreeMap<String, Input>,
    machine: Option<&Machine>,
) -> Result<Vec<Op>> {
    use Op::*;
    let mut ops = Vec::new();
    let mut depth = 0usize;
    for token in tokens {
        let op = match token {
            Token::Number(n) => Number(n),
            Token::Symbol(s) => match s.as_str() {
                "frame" => Frame,
                "progress" => Progress,
                "seconds" => Seconds,
                "add" => Binary(|a, b| a + b),
                "sub" => Binary(|a, b| a - b),
                "mul" => Binary(|a, b| a * b),
                "div" => Binary(|a, b| a / b),
                "mod" => Binary(|a, b| a % b),
                "pow" => Binary(f64::powf),
                "max" => Binary(f64::max),
                "min" => Binary(f64::min),
                "cos" => Unary(f64::cos),
                "sin" => Unary(f64::sin),
                "abs" => Unary(f64::abs),
                "ceil" => Unary(f64::ceil),
                "floor" => Unary(f64::floor),
                "neg" => Unary(|x| -x),
                "round" => Unary(round),
                "round4" => Unary(|x| round(x * 10000.) / 10000.),
                _ => {
                    if let Some(key) = s.strip_prefix("input:").filter(|k| inputs.contains_key(*k))
                    {
                        Input(key.to_owned())
                    } else if let Some(key) = s
                        .strip_prefix("state:")
                        .filter(|k| machine.is_some_and(|m| m.has_field(k)))
                    {
                        State(key.to_owned())
                    } else {
                        return Err(format!("unknown expression token: {s}"));
                    }
                }
            },
        };
        let arity = match op {
            Unary(_) => 1,
            Binary(_) => 2,
            _ => 0,
        };
        if depth < arity {
            return Err("expression stack underflow".into());
        }
        depth = depth - arity + 1;
        ops.push(op);
    }
    if depth != 1 {
        return Err("expected one expression result".into());
    }
    Ok(ops)
}

struct Prepared {
    layout: Option<text::Layout>,
    output: Vec<u8>,
    bytes: Vec<u8>,
    bindings: Vec<(usize, Motion)>,
    constraints: Vec<(Vec<usize>, String, Motion)>,
}

/// Reusable state applied across subsequent `sample_frame` calls with zero JSON per frame.
#[derive(Clone, PartialEq)]
pub struct ActiveState {
    pub variant: String,
    pub inputs: Inputs,
    pub events: Vec<Event>,
    pub text: BTreeMap<String, String>,
    pub viewport: Option<Viewport>,
}

struct SceneCore {
    duration: f64,
    frames: u32,
    fps: f64,
    inputs: BTreeMap<String, Input>,
    variants: BTreeMap<String, Prepared>,
    stack: Vec<f64>,
    variant_key: String,
    machine: Option<Machine>,
}

pub struct Scene {
    core: SceneCore,
    active: ActiveState,
}
impl Scene {
    pub fn from_json(json: &[u8]) -> Result<Self> {
        let Program {
            metrics,
            version,
            frames,
            fps,
            inputs,
            variants,
            mut machine,
        } = serde_json::from_slice(json).map_err(|e| e.to_string())?;
        let duration = frames as f64 / fps;
        if duration < 0.
            || !duration.is_finite()
            || version != 1
            || frames == 0
            || fps <= 0.
            || variants.is_empty()
        {
            return Err("invalid scene version, clock, or variant count".into());
        }
        for (key, spec) in &inputs {
            if key.is_empty() || !spec.accepts(spec.default) {
                return Err(format!("invalid input definition: {key}"));
            }
        }
        if let Some(m) = &mut machine {
            m.validate()?
        }
        let fonts: Vec<_> = metrics.into_iter().map(std::sync::Arc::new).collect();
        let mut prepared = BTreeMap::new();
        for Variant {
            name,
            base,
            mut bindings,
            layout_bindings,
            mut layout,
        } in variants
        {
            if name.is_empty() || prepared.contains_key(&name) {
                return Err(format!("invalid or duplicate variant: {name}"));
            }
            if base.len() < 28 || !base.starts_with(b"SIDL\x01\x00\x00\x00") {
                return Err(format!("invalid SIDL v1 header in {name}"));
            }
            let bind = |expr, track: Option<Vec<f64>>| -> Result<Motion> {
                match (expr, track) {
                    (Some(tokens), None) => {
                        compile(tokens, &inputs, machine.as_ref()).map(Motion::Expression)
                    }
                    (None, Some(values))
                        if values.len() == frames as usize
                            && values.iter().all(|x| x.is_finite()) =>
                    {
                        Ok(Motion::Track(values))
                    }
                    _ => Err("expected expression or full frame track".into()),
                }
            };
            let mut compiled = Vec::new();
            bindings.sort_unstable_by_key(|b| b.offset);
            let mut end = 24;
            for Binding {
                offset,
                expr,
                track,
            } in bindings
            {
                if offset < end || offset > base.len() - 8 {
                    return Err(format!(
                        "invalid or overlapping binding at {offset} in {name}"
                    ));
                }
                end = offset + 8;
                compiled.push((
                    offset,
                    bind(expr, track).map_err(|e| format!("{e} at offset {offset} in {name}"))?,
                ));
            }
            if let Some(l) = &mut layout {
                l.validate(&base, &fonts)?;
                l.prepare_cache(&base, compiled.iter().map(|(offset, _)| *offset));
            }
            let mut constraints = Vec::new();
            let mut targets = std::collections::BTreeSet::new();
            for LayoutBinding {
                path,
                field,
                expr,
                track,
            } in layout_bindings
            {
                if !targets.insert((path.clone(), field.clone()))
                    || layout
                        .as_mut()
                        .and_then(|l| l.root.as_mut())
                        .and_then(|root| root.constraint(&path, &field))
                        .is_none()
                {
                    return Err(format!(
                        "invalid or duplicate layout binding {path:?}.{field} in {name}"
                    ));
                }
                let motion =
                    bind(expr, track).map_err(|e| format!("{e} at {path:?}.{field} in {name}"))?;
                constraints.push((path, field, motion));
            }
            prepared.insert(
                name,
                Prepared {
                    bytes: base,
                    layout,
                    output: Vec::new(),
                    bindings: compiled,
                    constraints,
                },
            );
        }
        if let Some(m) = &machine {
            m.validate_variants(&prepared)?;
        } else if prepared.keys().any(|name| name.contains('@')) {
            return Err("unexpected state suffix in variant".into());
        }
        let default_variant = if prepared.contains_key("default")
            || prepared.keys().any(|name| name.starts_with("default@"))
        {
            "default".to_owned()
        } else {
            prepared
                .keys()
                .next()
                .map(|name| name.split('@').next().unwrap_or(name).to_owned())
                .unwrap_or_else(|| "default".to_owned())
        };
        Ok(Self {
            core: SceneCore {
                duration,
                frames,
                fps,
                inputs,
                variants: prepared,
                stack: Vec::new(),
                variant_key: String::new(),
                machine,
            },
            active: ActiveState {
                variant: default_variant,
                inputs: BTreeMap::new(),
                events: Vec::new(),
                text: BTreeMap::new(),
                viewport: None,
            },
        })
    }
    /// Update cached state applied by `sample_frame`. Validates variant and inputs immediately.
    pub fn set_state(&mut self, state: ActiveState) -> Result<()> {
        self.core.validate_state(&state)?;
        self.active = state;
        Ok(())
    }
    /// Evaluate `frame` against the cached `ActiveState` with zero JSON parsing or state allocations.
    pub fn sample_frame(&mut self, frame: u32) -> Result<&[u8]> {
        self.core.sample_in(
            &self.active.variant,
            frame,
            &self.active.inputs,
            &self.active.events,
            &self.active.text,
            self.active.viewport,
        )
    }
    /// The returned bytes borrow a reusable frame buffer until the next sample.
    pub fn sample(&mut self, variant: &str, frame: u32, inputs: &Inputs) -> Result<&[u8]> {
        self.sample_with_events(variant, frame, inputs, &[])
    }
    /// Supply the complete event history. Seeking never depends on prior calls.
    pub fn sample_with_events(
        &mut self,
        variant: &str,
        frame: u32,
        inputs: &Inputs,
        events: &[Event],
    ) -> Result<&[u8]> {
        self.sample_with_text(variant, frame, inputs, events, &BTreeMap::new())
    }
    pub fn sample_with_text(
        &mut self,
        variant: &str,
        frame: u32,
        inputs: &Inputs,
        events: &[Event],
        text: &BTreeMap<String, String>,
    ) -> Result<&[u8]> {
        self.sample_in(variant, frame, inputs, events, text, None)
    }
    pub fn sample_in(
        &mut self,
        variant: &str,
        frame: u32,
        inputs: &Inputs,
        events: &[Event],
        text: &BTreeMap<String, String>,
        viewport: Option<Viewport>,
    ) -> Result<&[u8]> {
        self.core
            .sample_in(variant, frame, inputs, events, text, viewport)
    }
}

impl SceneCore {
    fn validate_state(&self, state: &ActiveState) -> Result<()> {
        if state.variant.is_empty() || state.variant.contains('@') {
            return Err("invalid variant name".into());
        }
        for (key, x) in &state.inputs {
            if !self.inputs.get(key).is_some_and(|spec| spec.accepts(*x)) {
                return Err(format!("unknown or out-of-range input: {key}"));
            }
        }
        if self.machine.is_none() && !state.events.is_empty() {
            return Err("scene has no state machine".into());
        }
        let has_variant = if self.machine.is_some() {
            let prefix = format!("{}@", state.variant);
            self.variants.keys().any(|k| k.starts_with(&prefix))
        } else {
            self.variants.contains_key(&state.variant)
        };
        if !has_variant {
            return Err(format!("unknown variant: {}", state.variant));
        }
        Ok(())
    }

    fn sample_in(
        &mut self,
        variant: &str,
        frame: u32,
        inputs: &Inputs,
        events: &[Event],
        text: &BTreeMap<String, String>,
        viewport: Option<Viewport>,
    ) -> Result<&[u8]> {
        if frame >= self.frames {
            return Err(format!("frame out of range: {frame}"));
        }
        for (key, x) in inputs {
            if !self.inputs.get(key).is_some_and(|spec| spec.accepts(*x)) {
                return Err(format!("unknown or out-of-range input: {key}"));
            }
        }
        if variant.is_empty() || variant.contains('@') {
            return Err("invalid variant name".into());
        }
        let (name, state) = if let Some(m) = &mut self.machine {
            let (active, pose) = m.evaluate(events, frame, self.frames, self.fps)?;
            let key = &mut self.variant_key;
            key.clear();
            key.push_str(variant);
            key.push('@');
            key.push_str(active);
            (key.as_str(), Some(pose))
        } else {
            if !events.is_empty() {
                return Err("scene has no state machine".into());
            }
            (variant, None)
        };
        let prepared = self
            .variants
            .get_mut(name)
            .ok_or_else(|| format!("unknown variant: {name}"))?;
        let progress = if self.frames == 1 {
            1.
        } else {
            frame as f64 / (self.frames - 1) as f64
        };
        let seconds = progress * self.duration;
        let stack = &mut self.stack;
        let mut evaluate = |motion: &Motion| -> Result<f64> {
            let ops = match motion {
                Motion::Track(values) => return Ok(values[frame as usize]),
                Motion::Expression(ops) => ops,
            };
            stack.clear();
            for op in ops {
                let value = match op {
                    Op::Number(x) => *x,
                    Op::Frame => frame as f64,
                    Op::Seconds => seconds,
                    Op::Progress => progress,
                    Op::Input(k) => inputs
                        .get(k)
                        .copied()
                        .unwrap_or_else(|| self.inputs[k].default),
                    Op::State(k) => state.unwrap()[k],
                    // Operand counts and all field names were checked on load.
                    Op::Unary(f) => f(stack.pop().unwrap()),
                    Op::Binary(f) => {
                        let b = stack.pop().unwrap();
                        f(stack.pop().unwrap(), b)
                    }
                };
                if !value.is_finite() {
                    return Err("nonfinite binding value".into());
                }
                stack.push(value)
            }
            Ok(if stack[0] == 0. { 0. } else { stack[0] })
        };
        for (offset, motion) in &prepared.bindings {
            let x = evaluate(motion).map_err(|e| format!("{e} at offset {offset}"))?;
            prepared.bytes[*offset..*offset + 8].copy_from_slice(&x.to_le_bytes())
        }
        if text.is_empty()
            && viewport.is_none()
            && prepared.constraints.is_empty()
            && !prepared.layout.as_ref().is_some_and(|l| l.transforms)
        {
            return Ok(&prepared.bytes);
        }
        let layout = prepared.layout.as_mut().ok_or("scene has no text inputs")?;
        // Overwrite every animated constraint even on seeks or after a failed request.
        // Preserve full precision until final boxes are encoded.
        for (path, field, motion) in &prepared.constraints {
            let value = evaluate(motion).map_err(|e| format!("{e} at {path:?}.{field}"))?;
            *layout
                .root
                .as_mut()
                .and_then(|root| root.constraint(path, field))
                .expect("validated layout binding") = value;
        }
        layout.rewrite(&prepared.bytes, text, &mut prepared.output, viewport)?;
        Ok(&prepared.output)
    }
}
