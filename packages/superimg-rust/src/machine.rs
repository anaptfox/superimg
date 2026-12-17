use super::{Inputs, Result};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Event {
    pub frame: u32,
    pub trigger: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Machine {
    initial: String,
    states: BTreeMap<String, Inputs>,
    transitions: Vec<Transition>,
    #[serde(skip)]
    pose: Inputs,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Transition {
    from: String,
    to: String,
    trigger: String,
    duration: f64,
    easing: Easing,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Easing {
    Linear,
    EaseOutCubic,
}
impl Machine {
    pub fn validate(&mut self) -> Result<()> {
        let initial = self
            .states
            .get(&self.initial)
            .ok_or("unknown initial state")?;
        for (name, state) in &self.states {
            if name.is_empty() || state.keys().ne(initial.keys()) {
                return Err(format!("invalid state shape: {name}"));
            }
        }
        let mut seen = BTreeSet::new();
        for t in &self.transitions {
            if t.duration < 0.
                || !self.states.contains_key(&t.from)
                || !self.states.contains_key(&t.to)
                || t.trigger.is_empty()
                || !seen.insert((&t.from, &t.trigger))
            {
                return Err(format!("invalid or ambiguous transition: {}", t.trigger));
            }
        }
        self.pose = initial.clone();
        Ok(())
    }
    pub fn validate_variants(&self, variants: &BTreeMap<String, super::Prepared>) -> Result<()> {
        let mut counts = BTreeMap::new();
        for name in variants.keys() {
            let (preset, state) = name.split_once('@').ok_or("missing variant state")?;
            if preset.is_empty() || !self.states.contains_key(state) {
                return Err(format!("invalid state variant: {name}"));
            }
            *counts.entry(preset).or_insert(0usize) += 1;
        }
        if counts.values().any(|&count| count != self.states.len()) {
            return Err("missing state variants".into());
        }
        Ok(())
    }
    pub fn has_field(&self, key: &str) -> bool {
        self.pose.contains_key(key)
    }
    pub fn evaluate(
        &mut self,
        events: &[Event],
        frame: u32,
        frames: u32,
        fps: f64,
    ) -> Result<(&str, &Inputs)> {
        let mut active = &self.initial;
        let mut start = 0.;
        let mut transition: Option<&Transition> = None;
        let initial = &self.states[active];
        for (k, value) in &mut self.pose {
            *value = initial[k]
        }
        let mut previous = 0;
        for event in events {
            if event.frame < previous
                || event.frame >= frames
                || !self.transitions.iter().any(|t| t.trigger == event.trigger)
            {
                return Err(format!(
                    "invalid event {} at {}",
                    event.trigger, event.frame
                ));
            }
            previous = event.frame;
            if event.frame > frame {
                continue;
            }
            let Some(next) = self
                .transitions
                .iter()
                .find(|t| &t.from == active && t.to != *active && t.trigger == event.trigger)
            else {
                continue;
            };
            let now = event.frame as f64 / fps;
            if let Some(t) = transition {
                blend(&mut self.pose, &self.states[active], t, now, start)?
            }
            start = now;
            active = &next.to;
            transition = Some(next);
        }
        if let Some(t) = transition {
            blend(
                &mut self.pose,
                &self.states[active],
                t,
                frame as f64 / fps,
                start,
            )?
        }
        Ok((active, &self.pose))
    }
}
fn blend(pose: &mut Inputs, target: &Inputs, t: &Transition, now: f64, start: f64) -> Result<()> {
    let p = if now >= start + t.duration {
        1.
    } else {
        ((now - start) / t.duration).clamp(0., 1.)
    };
    let w = match t.easing {
        Easing::Linear => p,
        Easing::EaseOutCubic => 1. - (1. - p).powi(3),
    };
    for (k, x) in pose {
        *x = if p == 1. {
            target[k]
        } else {
            *x + (target[k] - *x) * w
        };
        if !x.is_finite() {
            return Err(format!("nonfinite transition value: {k}"));
        }
    }
    Ok(())
}
