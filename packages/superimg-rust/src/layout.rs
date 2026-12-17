//! Frame/Stack layout in canvas coordinates, following stdlib/tree/layout.ts.
//! Stack dimensions include implied fill from the authoring primitive. Keep
//! calculations unrounded until display-list encoding, including text wraps.
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};

#[derive(Deserialize, PartialEq)]
enum Kind {
    Frame,
    Stack,
    Text,
    Spacer,
}

#[derive(Deserialize, Clone, Copy)]
enum Fill {
    #[serde(rename = "fill")]
    Fill,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(untagged)]
enum Length {
    Fixed(f64),
    Fill(Fill),
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Edges {
    x: Option<f64>,
    y: Option<f64>,
    top: Option<f64>,
    right: Option<f64>,
    bottom: Option<f64>,
    left: Option<f64>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Padding {
    All(f64),
    Sides(Edges),
}

#[derive(Deserialize, Default, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Direction {
    Row,
    #[default]
    Column,
}

#[derive(Deserialize, Default, PartialEq)]
#[serde(rename_all = "kebab-case")]
enum Justify {
    #[default]
    Start,
    End,
    Center,
    SpaceBetween,
}

#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Align {
    Start,
    Left,
    Center,
    Right,
    End,
    Stretch,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Node {
    #[serde(rename = "type")]
    kind: Kind,
    pub(crate) id: Option<String>,
    pub(crate) motion: Option<crate::transform::Motion>,
    pub(crate) clip_radius: Option<f64>,
    #[serde(default)]
    pub(crate) children: Vec<Node>,
    width: Option<Length>,
    height: Option<Length>,
    x: Option<f64>,
    y: Option<f64>,
    pad: Option<Padding>,
    gap: Option<f64>,
    #[serde(default)]
    direction: Direction,
    align: Option<Align>,
    #[serde(default)]
    justify: Justify,
    columns: Option<f64>,
    max_width: Option<f64>,
    aspect_ratio: Option<f64>,
}

#[derive(Debug, Default, Copy, Clone, PartialEq)]
pub(crate) struct Box2 {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub wrap: f64,
}

type Size = [f64; 2];

impl Box2 {
    fn size(self) -> Size {
        [self.width, self.height]
    }
    fn inset(self, [top, right, bottom, left]: [f64; 4]) -> Self {
        Self {
            x: self.x + left,
            y: self.y + top,
            width: (self.width - left - right).max(0.),
            height: (self.height - top - bottom).max(0.),
            wrap: 0.,
        }
    }
}

impl Node {
    /// Bind only numeric constraints explicitly present in the authored tree.
    /// A fixed length cannot change to "fill" while sampling a variant.
    pub(crate) fn constraint(&mut self, path: &[usize], field: &str) -> Option<&mut f64> {
        let mut node = self;
        for &index in path {
            node = node.children.get_mut(index)?;
        }
        let container = matches!(node.kind, Kind::Frame | Kind::Stack);
        match field {
            "width" | "height" if node.kind != Kind::Text => {
                let dim = if field == "width" {
                    &mut node.width
                } else {
                    &mut node.height
                };
                match dim.as_mut()? {
                    Length::Fixed(n) => Some(n),
                    Length::Fill(_) => None,
                }
            }
            "x" if node.kind == Kind::Frame => node.x.as_mut(),
            "y" if node.kind == Kind::Frame => node.y.as_mut(),
            "motion.x" => Some(&mut node.motion.as_mut()?.x),
            "motion.y" => Some(&mut node.motion.as_mut()?.y),
            "motion.scale" => Some(&mut node.motion.as_mut()?.scale),
            "motion.rotate" => Some(&mut node.motion.as_mut()?.rotate),
            "gap" if node.kind == Kind::Stack => node.gap.as_mut(),
            "aspectRatio" if container => node.aspect_ratio.as_mut(),
            "maxWidth" if node.kind == Kind::Text => node.max_width.as_mut(),
            _ if container => match (field, node.pad.as_mut()?) {
                ("pad", Padding::All(n)) => Some(n),
                ("pad.x", Padding::Sides(p)) => p.x.as_mut(),
                ("pad.y", Padding::Sides(p)) => p.y.as_mut(),
                ("pad.top", Padding::Sides(p)) => p.top.as_mut(),
                ("pad.right", Padding::Sides(p)) => p.right.as_mut(),
                ("pad.bottom", Padding::Sides(p)) => p.bottom.as_mut(),
                ("pad.left", Padding::Sides(p)) => p.left.as_mut(),
                _ => None,
            },
            _ => None,
        }
    }
    fn gap(&self) -> f64 {
        self.gap.unwrap_or_default()
    }

    fn padding(&self) -> [f64; 4] {
        match &self.pad {
            Some(Padding::All(p)) => [*p; 4],
            Some(Padding::Sides(p)) => [
                p.top.or(p.y).unwrap_or_default(),
                p.right.or(p.x).unwrap_or_default(),
                p.bottom.or(p.y).unwrap_or_default(),
                p.left.or(p.x).unwrap_or_default(),
            ],
            None => [0.; 4],
        }
    }
    fn fixed(&self, axis: usize) -> Option<f64> {
        match [self.width, self.height][axis] {
            Some(Length::Fixed(n)) => Some(n),
            _ => None,
        }
    }
    fn fills(&self, axis: usize) -> bool {
        self.kind != Kind::Text
            && (matches!([self.width, self.height][axis], Some(Length::Fill(_)))
                || (self.kind == Kind::Spacer && self.width.is_none() && self.height.is_none()))
    }
    fn grid(&self, width: f64) -> Option<(usize, f64)> {
        if self.kind != Kind::Stack || self.children.is_empty() {
            return None;
        }
        let n = self.columns?.floor();
        (n >= 2.).then(|| (n as usize, ((width - self.gap() * (n - 1.)) / n).max(0.)))
    }
    fn main_axis(&self) -> usize {
        usize::from(self.direction == Direction::Column)
    }
    fn aspect(&self) -> Option<f64> {
        self.aspect_ratio.filter(|r| *r > 0.)
    }
}

struct Pass<F> {
    measure: F,
    // Each key lives for this one evaluation. A second viewport or string
    // always starts a fresh pass even when the authored nodes are reused.
    sizes: HashMap<(*const Node, u64, u64), Size>,
    boxes: BTreeMap<String, Box2>,
}

impl<F: Fn(&str, f64) -> (f64, f64)> Pass<F> {
    fn intrinsic(&mut self, node: &Node, parent: Size) -> Size {
        let [w, h] = if node.kind == Kind::Text {
            [node.max_width.unwrap_or(parent[0]), 0.]
        } else {
            parent
        };
        let key = (std::ptr::from_ref(node), w.to_bits(), h.to_bits());
        if let Some(size) = self.sizes.get(&key) {
            return *size;
        }
        let size = match node.kind {
            Kind::Text => (self.measure)(node.id.as_deref().unwrap_or_default(), w).into(),
            Kind::Spacer => [node.fixed(0).unwrap_or(0.), node.fixed(1).unwrap_or(0.)],
            _ => match (node.fixed(0), node.fixed(1), node.aspect()) {
                (Some(w), Some(h), _) => [w, h],
                (Some(w), None, Some(r)) => [w, w / r],
                (None, Some(h), Some(r)) => [h * r, h],
                _ => {
                    let content = self.content(node, parent);
                    [0, 1].map(|a| {
                        node.fixed(a)
                            .unwrap_or(if node.fills(a) { 0. } else { content[a] })
                    })
                }
            },
        };
        self.sizes.insert(key, size);
        size
    }

    fn content(&mut self, node: &Node, parent: Size) -> Size {
        let pad = node.padding();
        let [top, right, bottom, left] = pad;
        let inner = Box2 {
            width: node.fixed(0).unwrap_or(parent[0]),
            height: node.fixed(1).unwrap_or(parent[1]),
            ..Box2::default()
        }
        .inset(pad);
        let mut content = [0f64; 2];
        if let Some((cols, width)) = node.grid(inner.width) {
            content[0] = inner.width;
            for (i, row) in node.children.chunks(cols).enumerate() {
                let h = self.row_height(row, [width, inner.height]);
                content[1] += h + if i == 0 { 0. } else { node.gap() };
            }
        } else {
            let main = node.main_axis();
            for child in &node.children {
                let size = self.intrinsic(child, inner.size());
                for a in 0..2 {
                    if node.kind == Kind::Stack && a == main {
                        content[a] += size[a]
                    } else {
                        content[a] = content[a].max(size[a])
                    }
                }
            }
            if node.kind == Kind::Stack {
                content[main] += node.gap() * node.children.len().saturating_sub(1) as f64;
            }
        }
        [content[0] + left + right, content[1] + top + bottom]
    }

    fn row_height(&mut self, row: &[Node], parent: Size) -> f64 {
        row.iter()
            .map(|child| self.intrinsic(child, parent)[1])
            .fold(0., f64::max)
    }

    fn place(
        &mut self,
        node: &Node,
        parent: Box2,
        grid_cell: bool,
        center_text: bool,
    ) -> Result<(), String> {
        if node.kind == Kind::Stack && (node.x.is_some() || node.y.is_some()) {
            return Err("Stack cannot take x/y".into());
        }
        if node.kind == Kind::Text && node.id.as_deref().unwrap_or_default().is_empty() {
            return Err("Missing text layout ID".into());
        }
        let [w, h] = self.intrinsic(node, parent.size());
        let outer = match node.kind {
            Kind::Text => {
                let center =
                    node.align == Some(Align::Center) || (center_text && node.align.is_none());
                Box2 {
                    x: if node.align == Some(Align::Right) {
                        parent.x + parent.width - w
                    } else {
                        parent.x
                    },
                    y: parent.y,
                    width: if center { parent.width } else { w },
                    height: h,
                    wrap: node.max_width.unwrap_or(parent.width),
                }
            }
            Kind::Spacer => Box2 {
                width: node.fixed(0).unwrap_or(parent.width),
                height: node.fixed(1).unwrap_or(parent.height),
                ..parent
            },
            _ => {
                let mut width = if node.fills(0) || (grid_cell && node.width.is_none()) {
                    parent.width
                } else {
                    node.fixed(0).unwrap_or(w.max(0.))
                };
                let mut height = if node.fills(1) {
                    parent.height
                } else {
                    node.fixed(1).unwrap_or(h.max(0.))
                };
                if let Some(r) = node.aspect() {
                    match (grid_cell || node.width.is_some(), node.height.is_some()) {
                        (true, false) => height = width / r,
                        (false, true) => width = height * r,
                        _ => {}
                    }
                }
                Box2 {
                    x: parent.x + node.x.unwrap_or(0.),
                    y: parent.y + node.y.unwrap_or(0.),
                    width,
                    height,
                    wrap: 0.,
                }
            }
        };
        if ![outer.x, outer.y, outer.width, outer.height, outer.wrap]
            .iter()
            .all(|x| x.is_finite())
        {
            return Err("Nonfinite layout geometry".into());
        }
        if let Some(id) = &node.id {
            if self.boxes.insert(id.clone(), outer).is_some() {
                return Err(format!("Duplicate layout ID: {id}"));
            }
        }
        let inner = outer.inset(node.padding());
        match node.kind {
            Kind::Frame => {
                for child in &node.children {
                    self.place(child, inner, false, false)?
                }
            }
            Kind::Stack => self.stack(node, inner)?,
            Kind::Text | Kind::Spacer => {
                if !node.children.is_empty() {
                    return Err("Unexpected layout children on a leaf".into());
                }
            }
        }
        Ok(())
    }

    fn stack(&mut self, node: &Node, inner: Box2) -> Result<(), String> {
        if let Some((cols, width)) = node.grid(inner.width) {
            let mut y = inner.y;
            for row in node.children.chunks(cols) {
                let height = self.row_height(row, [width, inner.height]);
                for (i, child) in row.iter().enumerate() {
                    let cell = Box2 {
                        x: inner.x + i as f64 * (width + node.gap()),
                        y,
                        width,
                        height,
                        wrap: 0.,
                    };
                    self.place(child, cell, true, false)?;
                }
                y += height + node.gap();
            }
            return Ok(());
        }
        let main = node.main_axis();
        let cross = 1 - main;
        let available = inner.size();
        let mut sizes = Vec::with_capacity(node.children.len());
        let mut fixed = 0.;
        let mut fills = 0;
        for child in &node.children {
            let size = self.intrinsic(child, available);
            if child.fills(main) {
                fills += 1
            } else {
                fixed += size[main]
            }
            sizes.push(size);
        }
        let gaps = sizes.len().saturating_sub(1);
        let gap_total = node.gap() * gaps as f64;
        let extra = (available[main] - fixed - gap_total).max(0.);
        let share = extra / fills.max(1) as f64;
        let mut used = 0.;
        for (child, size) in node.children.iter().zip(&mut sizes) {
            if child.fills(main) {
                size[main] = share
            }
            used += size[main];
        }
        let free = available[main] - (used + gap_total);
        let mut cursor = match node.justify {
            Justify::Center => free / 2.,
            Justify::End => free,
            _ => 0.,
        };
        let align = node.align.as_ref().unwrap_or(&Align::Stretch);
        for (child, mut size) in node.children.iter().zip(sizes) {
            let centered = main == 1 && *align == Align::Center && child.kind == Kind::Text;
            let mut position = [inner.x, inner.y];
            position[main] += cursor;
            if centered || child.fills(cross) || *align == Align::Stretch {
                size[cross] = available[cross];
            } else {
                let slack = available[cross] - size[cross];
                position[cross] += match align {
                    Align::Center => slack / 2.,
                    Align::End => slack,
                    _ => 0.,
                };
            }
            let slot = Box2 {
                x: position[0],
                y: position[1],
                width: size[0],
                height: size[1],
                wrap: 0.,
            };
            self.place(child, slot, false, centered)?;
            cursor += size[main] + node.gap();
            if node.justify == Justify::SpaceBetween && fills == 0 && gaps > 0 {
                cursor += extra / gaps as f64
            }
        }
        Ok(())
    }
}

pub(crate) fn resolve(
    root: &Node,
    width: f64,
    height: f64,
    measure: impl Fn(&str, f64) -> (f64, f64),
) -> Result<BTreeMap<String, Box2>, String> {
    if !(width.is_finite() && width > 0. && height.is_finite() && height > 0.) {
        return Err("Invalid layout viewport".into());
    }
    let parent = Box2 {
        width: root.fixed(0).unwrap_or(width),
        height: root.fixed(1).unwrap_or(height),
        ..Box2::default()
    };
    let mut pass = Pass {
        measure,
        sizes: HashMap::new(),
        boxes: BTreeMap::new(),
    };
    pass.place(root, parent, false, false)?;
    Ok(pass.boxes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn node(v: serde_json::Value) -> Node {
        serde_json::from_value(v).unwrap()
    }

    #[test]
    fn nested_padding_rewraps_and_moves_followers_on_resize() {
        let root = node(
            json!({"type":"Frame","width":"fill","height":"fill","pad":{"x":5,"top":7},"children":[
                {"type":"Stack","width":"fill","gap":3,"children":[
                    {"type":"Frame","width":"fill","pad":10,"children":[{"type":"Text","id":"text"}]},
                    {"type":"Frame","width":"fill","height":2,"id":"rule"}
                ]}
            ]}),
        );
        let measure = |_: &str, w: f64| (w.min(150.), if w < 150. { 48. } else { 24. });
        let small = resolve(&root, 130., 240., measure).unwrap();
        let large = resolve(&root, 230., 240., measure).unwrap();
        assert_eq!(
            small["text"],
            Box2 {
                x: 15.,
                y: 17.,
                width: 100.,
                height: 48.,
                wrap: 100.
            }
        );
        assert_eq!((small["rule"].y, large["rule"].y), (78., 54.));
        assert_eq!(large["text"].wrap, 200.);
    }

    #[test]
    fn row_divides_remaining_width_and_centers_cross_axis() {
        let root = node(
            json!({"type":"Stack","direction":"row","width":"fill","height":60,"align":"center","gap":8,"children":[
                {"type":"Frame","id":"fixed","height":40,"aspectRatio":2},
                {"type":"Spacer","id":"space"},
                {"type":"Frame","id":"grow","width":"fill","height":30}
            ]}),
        );
        let b = resolve(&root, 300., 60., |_, _| unreachable!()).unwrap();
        assert_eq!(b["fixed"].width, 80.);
        assert_eq!(b["space"].width, 102.);
        assert_eq!(
            (b["grow"].x, b["grow"].y, b["grow"].width),
            (198., 15., 102.)
        );
    }

    #[test]
    fn grid_uses_max_row_height_and_implicit_cell_fill() {
        let root = node(
            json!({"type":"Stack","columns":2,"width":220,"gap":10,"pad":5,"children":[
                {"type":"Frame","height":20},
                {"type":"Text","id":"cell","align":"right","maxWidth":80},
                {"type":"Frame","height":10,"id":"last"}
            ]}),
        );
        let b = resolve(&root, 220., 100., |_, w| {
            assert_eq!(w, 80.);
            (60., 30.)
        })
        .unwrap();
        assert_eq!(b["cell"].x, 155.);
        assert_eq!((b["last"].y, b["last"].width), (45., 100.));
    }

    #[test]
    fn centered_text_and_space_between_share_parent_width() {
        let root = node(
            json!({"type":"Stack","width":"fill","height":"fill","align":"center","justify":"space-between","children":[
                {"type":"Text","id":"header"},
                {"type":"Frame","height":10,"width":30,"id":"footer"}
            ]}),
        );
        let b = resolve(&root, 220., 100., |_, _| (20., 30.)).unwrap();
        assert_eq!(b["header"].width, 220.);
        assert_eq!((b["footer"].x, b["footer"].y), (95., 90.));
    }

    #[test]
    fn invalid_geometry_and_ids_are_rejected() {
        for input in [
            json!({"type":"Stack","x":0}),
            json!({"type":"Text"}),
            json!({"type":"Frame","id":"a","children":[{"type":"Frame","id":"a"}]}),
            json!({"type":"Text","id":"bad"}),
        ] {
            assert!(resolve(&node(input), 200., 100., |_, _| (f64::NAN, 10.)).is_err());
        }
    }
}
