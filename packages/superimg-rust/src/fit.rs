//! Compose a centered viewport transform with an authored SIDL canvas. Bounds,
//! text, masks and paths stay local. Clips are already in world coordinates.
use crate::{text::OpBox, Result, Viewport};
use serde::Deserialize;
use std::collections::BTreeMap;

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Fit {
    Contain,
    Cover,
}

const MATRIX: u8 = 1;
const OPACITY: u8 = 2;
const BLEND: u8 = 4;
const CLIPS: u8 = 8;

fn varint(src: &[u8], pos: &mut usize) -> Result<usize> {
    let mut value = 0;
    for shift in (0..35).step_by(7) {
        let b = *src.get(*pos).ok_or("truncated fit index")?;
        *pos += 1;
        value |= usize::from(b & 127) << shift;
        if b < 128 {
            return Ok(value);
        }
    }
    Err("invalid fit index".into())
}

// Verify each compiler-supplied location against its fixed SIDL base prefix.
// Payloads beyond the prefix are opaque and stay in their original paint order.
pub(crate) fn validate(boxes: &[OpBox], src: &[u8], stripped: bool) -> Result<()> {
    let mut pos = 0;
    if varint(src, &mut pos)? != boxes.len() {
        return Err("incomplete fit index".into());
    }
    for b in boxes {
        let at = b.flags.ok_or("missing fit flags")?;
        if at <= pos || at >= src.len() {
            return Err("invalid fit flags".into());
        }
        let flags = src[at];
        if stripped && flags & MATRIX != 0 {
            return Err("expected a matrix-free layout base".into());
        }
        pos = at + 2;
        varint(src, &mut pos)?;
        if pos != b.offset {
            return Err("invalid fit bounds".into());
        }
        pos += 32
            + 48 * usize::from(flags & MATRIX != 0)
            + 8 * usize::from(flags & OPACITY != 0)
            + usize::from(flags & BLEND != 0);
        let count = if flags & CLIPS != 0 {
            varint(src, &mut pos)?
        } else {
            0
        };
        if b.clips.len() != count {
            return Err("invalid fit clip count".into());
        }
        for clip in &b.clips {
            if clip.offset != pos || src.get(pos + 32) != Some(&u8::from(clip.radius)) {
                return Err("invalid fit clip".into());
            }
            pos += 33 + 8 * usize::from(clip.radius);
        }
        if pos > src.len() {
            return Err("truncated fit prefix".into());
        }
    }
    Ok(())
}

impl OpBox {
    // The offsets in this index are validated when the scene loads. A
    // binding inside transformed data must be recomposed on every sample.
    pub fn fit_changes(&self, src: &[u8], offset: usize) -> bool {
        let overlaps = |at: usize, width: usize| offset < at + width && offset + 8 > at;
        (src[self.flags.expect("validated fit flags")] & MATRIX != 0
            && overlaps(self.offset + 32, 48))
            || self
                .clips
                .iter()
                .any(|clip| overlaps(clip.offset, if clip.radius { 41 } else { 33 }))
    }
}

impl Fit {
    pub fn apply(
        self,
        canvas: Viewport,
        target: Viewport,
        boxes: &[OpBox],
        src: &mut [u8],
    ) -> Result<BTreeMap<usize, [f64; 6]>> {
        if [target.width, target.height, canvas.width, canvas.height]
            .iter()
            .any(|n| !n.is_finite() || *n <= 0.)
        {
            return Err("invalid fit viewport".into());
        }
        let sx = target.width / canvas.width;
        let sy = target.height / canvas.height;
        let scale = match self {
            Self::Contain => sx.min(sy),
            Self::Cover => sx.max(sy),
        };
        let dx = (target.width - canvas.width * scale) / 2.;
        let dy = (target.height - canvas.height * scale) / 2.;
        if scale <= 0. || !dx.is_finite() || !dy.is_finite() {
            return Err("invalid fit transform".into());
        }
        let mut inserts = BTreeMap::new();
        if scale == 1. && dx == 0. && dy == 0. {
            return Ok(inserts);
        }
        for b in boxes {
            let flags = b.flags.expect("validated fit flags");
            let at = b.offset + 32;
            let matrix = src[flags] & MATRIX != 0;
            src[flags] |= MATRIX;
            let mut transform = |offset: usize, delta: f64| -> Result<()> {
                let bytes = src
                    .get_mut(offset..offset + 8)
                    .ok_or("truncated fit value")?;
                let scaled = f64::from_le_bytes(bytes[..].try_into().unwrap()) * scale;
                let result = if delta == 0. { scaled } else { scaled + delta };
                if !result.is_finite() {
                    return Err("nonfinite fit value".into());
                }
                bytes.copy_from_slice(&result.to_le_bytes());
                Ok(())
            };
            if matrix {
                for (i, delta) in [0., 0., 0., 0., dx, dy].into_iter().enumerate() {
                    transform(at + 8 * i, delta)?;
                }
            } else {
                inserts.insert(at, [scale, 0., 0., scale, dx, dy]);
            }
            for clip in &b.clips {
                for (i, delta) in [dx, dy, 0., 0.].into_iter().enumerate() {
                    transform(clip.offset + 8 * i, delta)?;
                }
                if clip.radius {
                    transform(clip.offset + 33, 0.)?;
                }
            }
        }
        Ok(inserts)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Inputs, Scene};
    use serde_json::json;

    fn fixture(fit: &str) -> serde_json::Value {
        // Two rectangles. The second carries an authored transform, an opacity,
        // blend mode and rounded world clip. The first needs a matrix inserted.
        let mut base = b"SIDL\x01\x00\x00\x00".to_vec();
        base.extend(100f64.to_le_bytes());
        base.extend(50f64.to_le_bytes());
        base.extend(b"\x02\x01a\x01b");
        let body = base.len();
        base.extend([2, 0, 0, 0, 0]);
        for n in [0f64, 0., 20., 20.] {
            base.extend(n.to_le_bytes());
        }
        base.extend([0, 0, 15, 0, 1]);
        for n in [0f64, 0., 20., 20., 0., 1., -1., 0., 10., 20., 0.5] {
            base.extend(n.to_le_bytes());
        }
        base.extend([1, 1]);
        for n in [1f64, 2., 3., 4.] {
            base.extend(n.to_le_bytes());
        }
        base.push(1);
        base.extend(1f64.to_le_bytes());
        base.extend([0, 0, 0]);
        json!({"version":1,"frames":1,"fps":1,"inputs":{},"variants":[{"name":"main",
            "base":base,"bindings":[],"layout":{"body":body,"fit":fit,"fields":[],
            "refs":[{"at":4,"value":"a"},{"at":41,"value":"b"}],
            "boxes":[{"id":"a","flags":2,"offset":5},{"id":"b","flags":39,"offset":42,
                "clips":[{"offset":132,"radius":true}]}]}}]})
    }

    #[test]
    fn fits_without_drifting_and_composes_world_clips() {
        for (mode, scale, dx, dy) in [("contain", 2., 0., 50.), ("cover", 4., -100., 0.)] {
            let p = fixture(mode);
            let mut scene = Scene::from_json(&serde_json::to_vec(&p).unwrap()).unwrap();
            let base = scene.sample("main", 0, &Inputs::new()).unwrap().to_vec();
            let resized = scene
                .sample_in(
                    "main",
                    0,
                    &Inputs::new(),
                    &[],
                    &Default::default(),
                    Some(Viewport {
                        width: 200.,
                        height: 200.,
                    }),
                )
                .unwrap();
            assert_eq!(resized.len(), base.len() + 48);
            let body = &resized[29..];
            assert_eq!(body[2], 1);
            let value = |at: usize| f64::from_le_bytes(body[at..at + 8].try_into().unwrap());
            let matrix = |at: usize| [0, 8, 16, 24, 32, 40].map(|i| value(at + i));
            assert_eq!(matrix(37), [scale, 0., 0., scale, dx, dy]);
            assert_eq!(
                matrix(74 + 48),
                [0., scale, -scale, 0., 10. * scale + dx, 20. * scale + dy]
            );
            assert_eq!(
                [0, 8, 16, 24, 33].map(|i| value(132 + 48 + i)),
                [scale + dx, 2. * scale + dy, 3. * scale, 4. * scale, scale]
            );
            assert_eq!(
                scene
                    .sample_in(
                        "main",
                        0,
                        &Inputs::new(),
                        &[],
                        &Default::default(),
                        Some(Viewport {
                            width: 100.,
                            height: 50.
                        })
                    )
                    .unwrap(),
                base
            );
            assert_eq!(scene.sample("main", 0, &Inputs::new()).unwrap(), base);
        }
    }

    #[test]
    fn fitted_playback_matches_cold_samples_on_seeks_and_resizes() {
        // x after an insertion is copied to a new offset. The second case
        // binds a matrix translation and a clip, both requiring recomposition.
        for offsets in [vec![5, 42], vec![106, 132]] {
            let mut p = fixture("contain");
            p["frames"] = json!(8);
            p["variants"][0]["bindings"] = json!(offsets
                .iter()
                .map(|at| json!({"offset":29+at,"expr":["frame"]}))
                .collect::<Vec<_>>());
            let program = serde_json::to_vec(&p).unwrap();
            let mut scene = Scene::from_json(&program).unwrap();
            for (frame, width) in [
                (0, 200),
                (5, 200),
                (2, 200),
                (3, 100),
                (1, 100),
                (7, 0),
                (4, 200),
                (1, 200),
            ] {
                // Also exercise the escaped variant fallback of the JSON reader.
                let request = format!(
                    r#"{{"variant":"ma\u0069n","frame":{frame},"viewport":{{"width":{width},"height":100}}}}"#
                );
                let mut fresh = Scene::from_json(&program).unwrap();
                let actual = scene.sample_json(request.as_bytes());
                assert_eq!(actual.is_ok(), width != 0);
                assert_eq!(actual, fresh.sample_json(request.as_bytes()));
            }
        }
    }

    #[test]
    fn rejects_malformed_fit_offsets_and_invalid_viewports() {
        let mut p = fixture("contain");
        let mut scene = Scene::from_json(&serde_json::to_vec(&p).unwrap()).unwrap();
        for width in [0., -1., f64::INFINITY, f64::NAN] {
            assert!(scene
                .sample_in(
                    "main",
                    0,
                    &Inputs::new(),
                    &[],
                    &Default::default(),
                    Some(Viewport { width, height: 50. })
                )
                .is_err());
        }
        for key in ["flags", "offset"] {
            let mut bad = p.clone();
            bad["variants"][0]["layout"]["boxes"][1][key] = json!(usize::MAX);
            assert!(Scene::from_json(&serde_json::to_vec(&bad).unwrap()).is_err());
        }
        p["variants"][0]["layout"]["boxes"][1]["clips"][0]["offset"] = json!(130);
        assert!(Scene::from_json(&serde_json::to_vec(&p).unwrap()).is_err());
    }
}
