// Mirrors the reference measurer's scalar advances and legacy kern pairs.
use serde::{Deserialize, Deserializer};
use std::collections::HashMap;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Metrics {
    pub units_per_em: f64,
    pub ascent: f64,
    pub descent: f64,
    missing: f64,
    advances: HashMap<u32, f64>,
    #[serde(deserialize_with = "pairs")]
    kerning: HashMap<(u32, u32), f64>,
}

fn pairs<'de, D: Deserializer<'de>>(d: D) -> Result<HashMap<(u32, u32), f64>, D::Error> {
    use serde::de::Error;
    HashMap::<String, f64>::deserialize(d)?
        .into_iter()
        .map(|(key, v)| {
            let (a, b) = key
                .split_once(',')
                .ok_or_else(|| D::Error::custom("invalid kern pair"))?;
            Ok((
                (
                    a.parse().map_err(D::Error::custom)?,
                    b.parse().map_err(D::Error::custom)?,
                ),
                v,
            ))
        })
        .collect()
}

impl Metrics {
    pub fn width(&self, text: &str, size: f64, spacing: f64) -> f64 {
        let mut units = 0.;
        let mut last = None;
        let mut gaps = 0;
        for cp in text.chars().map(u32::from) {
            if let Some(prev) = last {
                units += self.kerning.get(&(prev, cp)).copied().unwrap_or_default();
                gaps += 1;
            }
            units += self.advances.get(&cp).unwrap_or(&self.missing);
            last = Some(cp);
        }
        units * (size / self.units_per_em) + gaps as f64 * spacing
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scales_advance_pairs_before_adding_spacing() {
        let metrics: Metrics = serde_json::from_str(
            r#"{
          "unitsPerEm":1000,"ascent":800,"descent":200,"missing":400,
          "advances":{"65":600,"86":600,"128512":700},"kerning":{"65,86":-80}
        }"#,
        )
        .unwrap();
        assert_eq!(metrics.width("AV😀?", 50., 2.), 117.);
    }
}
