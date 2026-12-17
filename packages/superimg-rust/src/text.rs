// Re-intern in wire order. Changing one line can renumber every later string,
// including references that grow from one byte to two at index 128.
use crate::{fit::Fit, font::Metrics, layout, round, Result, Viewport};
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

#[derive(Deserialize)]
pub(crate) struct Layout {
    fit: Option<Fit>,
    #[serde(default)]
    pub(super) transforms: bool,
    pub(super) root: Option<layout::Node>,
    #[serde(default)]
    boxes: Vec<OpBox>,
    body: usize,
    refs: Vec<Reference>,
    fields: Vec<Field>,
    #[serde(skip)]
    cache: Option<RewriteCache>,
}
// A fixed canvas can reuse its most recent rewritten frame while motion
// continues. Source and destination offsets differ after layout inserts
// matrices, wraps lines or changes string-table indices.
struct RewriteCache {
    key: Option<(Option<Viewport>, BTreeMap<String, String>)>,
    patches: Vec<(usize, usize)>,
}

#[derive(Deserialize)]
pub(crate) struct OpBox {
    pub id: String,
    pub offset: usize,
    pub flags: Option<usize>,
    #[serde(default)]
    pub clips: Vec<Clip>,
}
#[derive(Deserialize)]
pub(crate) struct Clip {
    pub offset: usize,
    pub radius: bool,
}
#[derive(Deserialize)]
struct Reference {
    at: usize,
    value: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Field {
    id: String,
    initial: Option<String>,
    font: Option<usize>,
    #[serde(skip)]
    metrics: Option<Arc<Metrics>>,
    key: String,
    #[serde(default)]
    shifts: Vec<usize>,
    bounds: usize,
    lines: usize,
    end: usize,
    max_width: f64,
    size: f64,
    spacing: f64,
    line_height: f64,
    baseline: f64,
    align: Align,
}
#[derive(Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Align {
    Left,
    Center,
    Right,
}

fn varint(out: &mut Vec<u8>, mut n: usize) {
    while n >= 128 {
        out.push((n as u8) | 128);
        n >>= 7
    }
    out.push(n as u8)
}
// Matrix insertion uses source offsets throughout. Earlier line-count changes
// and string indices crossing a varint boundary can shift all later writes.
fn write_matrix(body: &mut Vec<u8>, matrix: &[f64; 6]) {
    for n in matrix {
        body.extend(n.to_le_bytes());
    }
}
fn number(out: &mut Vec<u8>, n: f64) {
    let x = round(n * 10000.) / 10000.;
    out.extend(if x == 0. { 0f64 } else { x }.to_le_bytes());
}
struct Table<'a> {
    indices: HashMap<&'a str, usize>,
    bytes: Vec<u8>,
}
impl<'a> Table<'a> {
    fn put(&mut self, out: &mut Vec<u8>, s: &'a str) {
        let idx = if let Some(&idx) = self.indices.get(s) {
            idx
        } else {
            let idx = self.indices.len();
            self.indices.insert(s, idx);
            varint(&mut self.bytes, s.len());
            self.bytes.extend(s.as_bytes());
            idx
        };
        varint(out, idx)
    }
}

struct TextContent<'a> {
    lines: &'a [(String, f64)],
    placement: Option<&'a layout::Box2>,
    matrix: Option<&'a [f64; 6]>,
}

impl Field {
    fn width(&self, s: &str) -> f64 {
        if let Some(m) = &self.metrics {
            return m.width(s, self.size, self.spacing);
        }
        let n = s.chars().count();
        n as f64 * self.size * 0.55 + n.saturating_sub(1) as f64 * self.spacing
    }
    fn wrap(&self, text: &str, limit: f64) -> Vec<(String, f64)> {
        let mut lines: Vec<(String, f64)> = Vec::new();
        let gap = self.width(" ") + 2. * self.spacing;
        for word in text
            .split(|c: char| {
                (c.is_whitespace() && !matches!(c, '\u{a0}' | '\u{202f}' | '\u{85}'))
                    || c == '\u{feff}'
            })
            .filter(|s| !s.is_empty())
        {
            let w = self.width(word);
            if let Some((line, width)) = lines.last_mut() {
                let next = *width + gap + w;
                if next <= limit {
                    line.push(' ');
                    line.push_str(word);
                    *width = next;
                    continue;
                }
            }
            lines.push((word.into(), w));
        }
        if lines.is_empty() {
            lines.push((String::new(), 0.))
        }
        lines
    }
    fn raw_width(&self, text: &str, lines: &[(String, f64)]) -> f64 {
        if lines.len() > 1 {
            lines.iter().fold(0.0_f64, |w, l| w.max(l.1))
        } else {
            lines.iter().fold(
                self.width(if text.is_empty() { " " } else { text }),
                |w, l| w.max(l.1),
            )
        }
    }
    fn intrinsic(&self, text: &str, limit: f64) -> (f64, f64) {
        let lines = self.wrap(text, limit);
        (
            self.raw_width(text, &lines).min(limit),
            lines.len() as f64 * self.line_height,
        )
    }
    fn layout<'a>(
        &self,
        refs: &'a [Reference],
        src: &[u8],
        content: TextContent<'a>,
        text: &str,
        table: &mut Table<'a>,
        body: &mut Vec<u8>,
    ) -> Result<()> {
        let TextContent {
            lines,
            placement,
            matrix,
        } = content;
        let dim = |i: usize| {
            f64::from_le_bytes(
                src[self.bounds + i..self.bounds + i + 8]
                    .try_into()
                    .unwrap(),
            )
        };
        let w = if let Some(b) = placement {
            b.width
        } else if self.align == Align::Center {
            self.max_width
        } else {
            self.raw_width(text, lines).min(self.max_width)
        };
        let x = if let Some(b) = placement {
            b.x
        } else if self.align == Align::Right {
            dim(0) + dim(16) - w
        } else {
            dim(0)
        };
        let y = placement.map_or_else(|| dim(8), |b| b.y);
        for n in [x, y, w, self.line_height * lines.len() as f64] {
            number(body, n)
        }
        if let Some(matrix) = matrix {
            write_matrix(body, matrix);
        }
        let pos_start = self.bounds + 32;
        let mut pos = pos_start;
        for r in refs
            .iter()
            .filter(|r| r.at >= pos_start && r.at < self.lines)
        {
            body.extend_from_slice(src.get(pos..r.at).ok_or("invalid text reference")?);
            table.put(body, &r.value);
            pos = r.at;
            while src.get(pos).ok_or("truncated text reference")? & 128 != 0 {
                pos += 1
            }
            pos += 1;
        }
        body.extend_from_slice(src.get(pos..self.lines).ok_or("invalid line offset")?);
        varint(body, lines.len());
        for (i, (line, width)) in lines.iter().enumerate() {
            table.put(body, line);
            let left = x + match self.align {
                Align::Left => 0.,
                Align::Center => (w - width) / 2.,
                Align::Right => w - width,
            };
            let top = y + i as f64 * self.line_height;
            for n in [left, top, top + self.baseline, *width] {
                number(body, n)
            }
        }
        Ok(())
    }
}

impl Layout {
    pub fn validate(&mut self, base: &[u8], fonts: &[Arc<Metrics>]) -> Result<()> {
        let len = base.len();
        if self.body < 25 || self.body >= len {
            return Err("invalid text body".into());
        }
        let size = len - self.body;
        if self
            .boxes
            .iter()
            .any(|b| b.offset.saturating_add(32) > size)
        {
            return Err("invalid op bounds".into());
        }
        if self.transforms && self.root.is_none() {
            return Err("missing transform tree".into());
        }
        if self.fit.is_some() && self.root.is_some() {
            return Err("fit and reflow are mutually exclusive".into());
        }
        if self.fit.is_some() || self.transforms {
            crate::fit::validate(&self.boxes, &base[self.body..], self.transforms)?;
        }
        let mut end = 0;
        for field in &mut self.fields {
            if let Some(idx) = field.font {
                let font = fonts.get(idx).ok_or("unknown font")?;
                if font.units_per_em <= 0. {
                    return Err("invalid font scale".into());
                }
                let scale = field.size / font.units_per_em;
                let ascent = font.ascent * scale;
                field.baseline =
                    (field.line_height - (ascent + font.descent * scale)) / 2. + ascent;
                field.metrics = Some(font.clone());
            }
            if field.shifts.iter().any(|&off| off.saturating_add(8) > size)
                || (field.key.is_empty() && field.initial.is_none())
                || field.bounds < end
                || field.bounds.saturating_add(32) > field.lines
                || field.lines >= field.end
                || field.end > size
                || field.max_width <= 0.
                || field.size <= 0.
                || field.line_height <= 0.
            {
                return Err("invalid text field".into());
            }
            end = field.end;
        }
        if self.refs.iter().any(|r| r.at >= size)
            || self.refs.windows(2).any(|r| r[0].at >= r[1].at)
        {
            return Err("invalid text references".into());
        }
        if self.root.is_some() {
            let mut check = Vec::new();
            self.rewrite_inner(base, &BTreeMap::new(), &mut check, None, true)?;
            if check != base {
                return Err("reflow differs from authored base frame".into());
            }
        }
        Ok(())
    }
    pub fn prepare_cache(&mut self, base: &[u8], offsets: impl Iterator<Item = usize>) {
        // Reflow and transformed trees have dependent geometry. Fit also
        // rewrites world clips and existing matrices. Only copy bindings
        // whose encoded values always pass through layout unchanged.
        if self.root.is_some() {
            return;
        }
        let mut patches = Vec::new();
        for offset in offsets {
            let Some(pos) = offset.checked_sub(self.body) else {
                return;
            };
            let overlaps = |start: usize, end: usize| pos < end && pos + 8 > start;
            if self
                .fields
                .iter()
                .any(|f| overlaps(f.bounds, f.end) || f.shifts.iter().any(|&s| overlaps(s, s + 8)))
            {
                return;
            }
            if self.fit.is_some()
                && self
                    .boxes
                    .iter()
                    .any(|op| op.fit_changes(&base[self.body..], pos))
            {
                return;
            }
            patches.push((pos, 0));
        }
        self.cache = Some(RewriteCache { key: None, patches });
    }
    pub fn rewrite(
        &mut self,
        base: &[u8],
        text: &BTreeMap<String, String>,
        out: &mut Vec<u8>,
        viewport: Option<Viewport>,
    ) -> Result<()> {
        if let Some(cache) = &mut self.cache {
            if cache
                .key
                .as_ref()
                .is_some_and(|(v, t)| *v == viewport && t == text)
            {
                for &(from, to) in &cache.patches {
                    let at = self.body + from;
                    out[to..to + 8].copy_from_slice(&base[at..at + 8]);
                }
                return Ok(());
            }
            // Never reuse offsets from an interrupted or failed rewrite.
            cache.key = None;
        }
        self.rewrite_inner(base, text, out, viewport, false)
    }
    fn rewrite_inner(
        &mut self,
        base: &[u8],
        text: &BTreeMap<String, String>,
        out: &mut Vec<u8>,
        viewport: Option<Viewport>,
        validating: bool,
    ) -> Result<()> {
        for key in text.keys() {
            if key.is_empty() || !self.fields.iter().any(|f| &f.key == key) {
                return Err(format!("unknown text input: {key}"));
            }
        }
        let dim = |i: usize| f64::from_le_bytes(base[i..i + 8].try_into().unwrap());
        let canvas = Viewport {
            width: dim(8),
            height: dim(16),
        };
        let Viewport { width, height } = viewport.unwrap_or(canvas);
        let mut src = std::borrow::Cow::Borrowed(&base[self.body..]);
        let values: BTreeMap<_, _> = self
            .fields
            .iter()
            .filter_map(|f| {
                text.get(&f.key)
                    .or(f.initial.as_ref())
                    .map(|v| (f.id.as_str(), (f, v)))
            })
            .collect();
        let mut positions = BTreeMap::new();
        let matrices = if let Some(root) = &self.root {
            positions = layout::resolve(root, width, height, |id, w| {
                values
                    .get(id)
                    .map_or((f64::NAN, f64::NAN), |(f, v)| f.intrinsic(v, w))
            })?;
            for op in &self.boxes {
                let b = positions.get(&op.id).ok_or("missing layout box")?;
                for (i, n) in [b.x, b.y, b.width, b.height].into_iter().enumerate() {
                    let offset = op.offset + 8 * i;
                    let x = round(n * 10000.) / 10000.;
                    src.to_mut()[offset..offset + 8]
                        .copy_from_slice(&(if x == 0. { 0. } else { x }).to_le_bytes());
                }
            }
            if self.transforms {
                let inserts = crate::transform::apply(root, &positions, &self.boxes, src.to_mut())?;
                if validating {
                    // The compiler strips matrices from the base to support moving
                    // through identity. Compare all other bytes, including clips.
                    for op in &self.boxes {
                        src.to_mut()[op.flags.expect("validated transform flags")] &= !1;
                    }
                    BTreeMap::new()
                } else {
                    inserts
                }
            } else {
                BTreeMap::new()
            }
        } else if let Some(target) = viewport {
            self.fit.ok_or("scene does not support reflow")?.apply(
                canvas,
                target,
                &self.boxes,
                src.to_mut(),
            )?
        } else {
            BTreeMap::new()
        };
        let wrapped: BTreeMap<_, _> = values
            .iter()
            .map(|(&id, (field, value))| {
                (
                    id,
                    field.wrap(value, positions.get(id).map_or(field.max_width, |b| b.wrap)),
                )
            })
            .collect();
        for field in &self.fields {
            if let Some(lines) = wrapped
                .get(field.id.as_str())
                .filter(|_| !field.shifts.is_empty())
            {
                let height = field.bounds + 24;
                let delta = lines.len() as f64 * field.line_height
                    - f64::from_le_bytes(src[height..height + 8].try_into().unwrap());
                for &off in &field.shifts {
                    let y = f64::from_le_bytes(src[off..off + 8].try_into().unwrap());
                    src.to_mut()[off..off + 8]
                        .copy_from_slice(&(round((y + delta) * 10000.) / 10000.).to_le_bytes());
                }
            }
        }
        let src = src.as_ref();
        let mut table = Table {
            indices: HashMap::with_capacity(self.refs.len()),
            bytes: Vec::with_capacity(self.body - 24),
        };
        let mut body = Vec::with_capacity(src.len());
        let mut pos = 0;
        let mut refs = self.refs.iter().peekable();
        let mut fields = self
            .fields
            .iter()
            .filter(|f| values.contains_key(f.id.as_str()))
            .peekable();
        let mut inserts = matrices.iter().peekable();
        let mut patches = self
            .cache
            .as_mut()
            .map_or(&mut [][..], |c| c.patches.as_mut_slice())
            .iter_mut()
            .peekable();
        while pos < src.len() {
            if let Some((_, matrix)) = inserts.next_if(|(at, _)| **at == pos) {
                write_matrix(&mut body, matrix);
            }
            if let Some(field) = fields.peek().filter(|f| f.bounds == pos) {
                field.layout(
                    &self.refs,
                    src,
                    TextContent {
                        lines: &wrapped[field.id.as_str()],
                        placement: positions.get(&field.id),
                        matrix: inserts
                            .next_if(|(at, _)| **at == field.bounds + 32)
                            .map(|(_, m)| m),
                    },
                    values[field.id.as_str()].1,
                    &mut table,
                    &mut body,
                )?;
                pos = field.end;
                while refs.peek().is_some_and(|r| r.at < pos) {
                    refs.next();
                }
                fields.next();
            } else if let Some(r) = refs.peek().filter(|r| r.at == pos) {
                table.put(&mut body, &r.value);
                refs.next();
                while src.get(pos).ok_or("truncated string reference")? & 128 != 0 {
                    pos += 1
                }
                pos += 1;
            } else {
                // Copy a whole literal span up to the next structural edit.
                let end = src
                    .len()
                    .min(refs.peek().map_or(src.len(), |r| r.at))
                    .min(fields.peek().map_or(src.len(), |f| f.bounds))
                    .min(inserts.peek().map_or(src.len(), |(at, _)| **at));
                if end <= pos {
                    return Err("overlapping display-list edits".into());
                }
                while let Some((from, to)) =
                    patches.next_if(|(from, _)| *from >= pos && *from + 8 <= end)
                {
                    *to = body.len() + (*from - pos);
                }
                body.extend_from_slice(&src[pos..end]);
                pos = end
            }
        }
        if inserts.next().is_some() {
            return Err("misplaced matrix insertion".into());
        }
        out.clear();
        out.extend_from_slice(&base[..8]);
        out.extend(width.to_le_bytes());
        out.extend(height.to_le_bytes());
        varint(out, table.indices.len());
        out.extend(table.bytes);
        if patches.next().is_none() {
            if let Some(cache) = &mut self.cache {
                for (_, to) in &mut cache.patches {
                    *to += out.len();
                }
                cache.key = Some((viewport, text.clone()));
            }
        }
        out.extend(body);
        Ok(())
    }
}
