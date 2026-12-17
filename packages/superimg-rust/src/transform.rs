//! Rebuild world-space transforms and clips after responsive layout. Children
//! inherit unrounded matrices; only the SIDL fields are rounded for display.
use crate::{
    layout::{Box2, Node},
    round,
    text::OpBox,
    Result,
};
use serde::Deserialize;
use std::collections::BTreeMap;

#[derive(Deserialize)]
pub(crate) struct Motion {
    pub x: f64,
    pub y: f64,
    pub scale: f64,
    pub rotate: f64,
}

type Matrix = [f64; 6];
const IDENTITY: Matrix = [1., 0., 0., 1., 0., 0.];
const EPS: f64 = 1e-6;

fn identity(m: Matrix) -> bool {
    m.iter().zip(IDENTITY).all(|(x, n)| (x - n).abs() < EPS)
}
fn multiply([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix) -> Matrix {
    [
        a * g + c * h,
        b * g + d * h,
        a * i + c * j,
        b * i + d * j,
        a * k + c * l + e,
        b * k + d * l + f,
    ]
}
fn translate(x: f64, y: f64) -> Matrix {
    [1., 0., 0., 1., x, y]
}

impl Motion {
    fn matrix(&self, bounds: Box2) -> Matrix {
        let shift = translate(self.x, self.y);
        if self.rotate.abs() <= EPS && (self.scale - 1.).abs() <= EPS {
            return shift;
        }
        let cx = bounds.x + bounds.width / 2.;
        let cy = bounds.y + bounds.height / 2.;
        let angle = self.rotate * std::f64::consts::PI / 180.;
        let c = angle.cos() * self.scale;
        let s = angle.sin() * self.scale;
        let rs = [c, s, -s, c, 0., 0.];
        multiply(
            shift,
            multiply(translate(cx, cy), multiply(rs, translate(-cx, -cy))),
        )
    }
}

fn round4(x: f64) -> f64 {
    let n = round(x * 10000.) / 10000.;
    if n == 0. {
        0.
    } else {
        n
    }
}

fn clip_rect(m: Matrix, bounds: Box2, radius: f64) -> [f64; 5] {
    let Box2 {
        x,
        y,
        width,
        height,
        ..
    } = bounds;
    if identity(m) {
        return [x, y, width.max(0.), height.max(0.), radius].map(round4);
    }
    let [a, b, c, d, e, f] = m;
    let mut left = f64::INFINITY;
    let mut top = f64::INFINITY;
    let mut right = f64::NEG_INFINITY;
    let mut bottom = f64::NEG_INFINITY;
    for px in [x, x + width] {
        for py in [y, y + height] {
            let u = a * px + c * py + e;
            let v = b * px + d * py + f;
            left = left.min(u);
            right = right.max(u);
            top = top.min(v);
            bottom = bottom.max(v);
        }
    }
    let scale = (a.hypot(b) + c.hypot(d)) / 2.;
    [left, top, right - left, bottom - top, radius * scale].map(round4)
}

struct Pass<'a> {
    positions: &'a BTreeMap<String, Box2>,
    ops: BTreeMap<&'a str, &'a OpBox>,
    src: &'a mut [u8],
    clips: Vec<[f64; 5]>,
    matrices: BTreeMap<usize, Matrix>,
}

impl Pass<'_> {
    fn visit(&mut self, node: &Node, mut m: Matrix) -> Result<()> {
        if node.motion.is_some() || node.clip_radius.is_some() {
            let bounds = *node
                .id
                .as_ref()
                .and_then(|id| self.positions.get(id))
                .ok_or("missing transformed layout box")?;
            if let Some(motion) = &node.motion {
                m = multiply(m, motion.matrix(bounds));
                if !m.iter().all(|x| x.is_finite()) {
                    return Err("nonfinite transform".into());
                }
            }
            if let Some(radius) = node.clip_radius {
                let clip = clip_rect(m, bounds, radius);
                if radius < 0. || !clip.iter().all(|x| x.is_finite()) {
                    return Err("invalid transformed clip".into());
                }
                self.clips.push(clip);
            }
        }
        if let Some(op) = node.id.as_deref().and_then(|id| self.ops.remove(id)) {
            let flags = op
                .flags
                .and_then(|i| self.src.get_mut(i))
                .ok_or("missing transform flags")?;
            if *flags & 1 != 0 || op.clips.len() != self.clips.len() {
                return Err("unexpected reflow transform encoding".into());
            }
            if !identity(m) {
                *flags |= 1;
                let mut out = m.map(|x| if x == 0. { 0. } else { x });
                out[4] = round4(m[4]);
                out[5] = round4(m[5]);
                if !out.iter().all(|x| x.is_finite()) {
                    return Err("nonfinite transform offset".into());
                }
                self.matrices.insert(
                    op.offset.checked_add(32).ok_or("invalid matrix offset")?,
                    out,
                );
            }
            for (clip, values) in op.clips.iter().zip(&self.clips) {
                let dst = self
                    .src
                    .get_mut(clip.offset..)
                    .and_then(|s| s.get_mut(..if clip.radius { 41 } else { 33 }))
                    .ok_or("invalid clip offset")?;
                for (bytes, x) in dst[..32].chunks_exact_mut(8).zip(values) {
                    bytes.copy_from_slice(&x.to_le_bytes());
                }
                if clip.radius {
                    dst[33..].copy_from_slice(&values[4].to_le_bytes());
                }
            }
        }
        for child in &node.children {
            self.visit(child, m)?;
        }
        if node.clip_radius.is_some() {
            self.clips.pop();
        }
        Ok(())
    }
}

pub(crate) fn apply(
    root: &Node,
    positions: &BTreeMap<String, Box2>,
    boxes: &[OpBox],
    src: &mut [u8],
) -> Result<BTreeMap<usize, Matrix>> {
    let mut pass = Pass {
        positions,
        ops: boxes.iter().map(|op| (op.id.as_str(), op)).collect(),
        src,
        clips: Vec::new(),
        matrices: BTreeMap::new(),
    };
    if pass.ops.len() != boxes.len() {
        return Err("duplicate transform operation".into());
    }
    pass.visit(root, IDENTITY)?;
    if !pass.ops.is_empty() {
        return Err("missing transform node".into());
    }
    Ok(pass.matrices)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::layout::resolve;
    use serde_json::json;
    #[test]
    fn nested_motion_uses_resized_centers_and_ancestor_clips() {
        let mut root: Node = serde_json::from_value(json!({
            "type":"Frame","id":"parent","width":"fill","height":"fill","clipRadius":16,
            "motion":{"x":3,"y":4,"rotate":0,"scale":2},
            "children":[
                {"type":"Frame","id":"child","width":20,"height":10,"x":10,"y":10,
                 "clipRadius":0,"motion":{"x":0,"y":0,"rotate":90,"scale":1}},
                {"type":"Frame","id":"sibling","width":14,"height":2}
            ]
        }))
        .unwrap();
        let ops:Vec<OpBox>=serde_json::from_value(json!([
            {"id":"child","flags":1,"offset":4,"clips":[{"offset":40,"radius":true},{"offset":81,"radius":false}]},
            {"id":"sibling","flags":116,"offset":120,"clips":[{"offset":156,"radius":true}]}
        ])).unwrap();
        for width in [100., 200.] {
            let mut src = vec![0; 200];
            let boxes = resolve(&root, width, 60., |_, _| unreachable!()).unwrap();
            let matrices = apply(&root, &boxes, &ops, &mut src).unwrap();
            let offset = 3. - width / 2.;
            assert_eq!(matrices[&152], [2., 0., 0., 2., offset, -26.]);
            let [a, b, c, d, e, f] = matrices[&36];
            assert!(a.abs() < EPS && d.abs() < EPS);
            assert_eq!([b, c, e, f], [2., -2., 70. + offset, -36.]);
            assert_eq!((src[1], src[116]), (1, 1));
            let value = |i: usize| f64::from_le_bytes(src[i..i + 8].try_into().unwrap());
            assert_eq!([value(40), value(56), value(73)], [offset, width * 2., 32.]);
            assert_eq!(
                [value(81), value(89), value(97), value(105)],
                [offset + 30., -16., 20., 40.]
            );
            assert_eq!(src[40..81], src[156..197]);
        }
        for (path, field, value) in [
            (&[][..], "motion.scale", 1.),
            (&[], "motion.x", 0.),
            (&[], "motion.y", 0.),
            (&[0], "motion.rotate", 0.),
        ] {
            *root.constraint(path, field).unwrap() = value;
        }
        let boxes = resolve(&root, 100., 60., |_, _| unreachable!()).unwrap();
        let mut src = vec![0; 200];
        assert!(apply(&root, &boxes, &ops, &mut src).unwrap().is_empty());
        assert_eq!((src[1], src[116]), (0, 0));
        assert!(apply(&root, &boxes, &ops, &mut src[..40]).is_err());
    }

    #[test]
    fn scale_keeps_full_precision_and_rounds_only_translation() {
        let motion = Motion {
            x: 0.,
            y: 0.,
            rotate: 0.,
            scale: 2. / 3.,
        };
        let m = motion.matrix(Box2 {
            x: 280.,
            y: -180.,
            width: 720.,
            height: 1080.,
            wrap: 0.,
        });
        assert_eq!(m[0], 2. / 3.);
        assert_eq!(round4(m[4]), 213.3333);
        assert_eq!(round4(m[5]), 120.);
    }
}
