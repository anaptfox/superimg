//! Warm LaunchCard sampler benchmark. Run in release mode with a prepared LaunchCard.
use serde_json::json;
use std::{
    alloc::{GlobalAlloc, Layout, System},
    collections::BTreeMap,
    hint::black_box,
    sync::atomic::{AtomicUsize, Ordering::Relaxed},
    time::Instant,
};
use superimg_rust::{Event, Inputs, Scene, Viewport};

struct Count;
static ALLOCS: AtomicUsize = AtomicUsize::new(0);

// SAFETY: every operation delegates unchanged to the system allocator. Only
// the counter is shared, and incrementing it does not allocate or panic.
unsafe impl GlobalAlloc for Count {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        ALLOCS.fetch_add(1, Relaxed);
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) }
    }
    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        ALLOCS.fetch_add(1, Relaxed);
        unsafe { System.realloc(ptr, layout, new_size) }
    }
}

#[global_allocator]
static ALLOCATOR: Count = Count;

const FRAMES: u32 = 180;
const LOOPS: usize = 100;

fn measure(name: &str, api: &str, mut sample: impl FnMut(u32)) {
    for frame in 0..FRAMES {
        sample(frame);
    }
    let mut samples = Vec::with_capacity(FRAMES as usize * LOOPS);
    let before = ALLOCS.load(Relaxed);
    for _ in 0..LOOPS {
        for frame in 0..FRAMES {
            let now = Instant::now();
            sample(frame);
            samples.push(now.elapsed().as_nanos());
        }
    }
    let calls = ALLOCS.load(Relaxed) - before;
    samples.sort_unstable();
    let n = samples.len();
    println!(
        "{name:<16} {api:<5} {n} samples  p50 {:>6} ns  p95 {:>6} ns  {:>6.2} allocs/frame",
        samples[n / 2],
        samples[n * 95 / 100],
        calls as f64 / n as f64
    );
}

fn main() {
    let program = std::fs::read(
        std::env::args_os()
            .nth(1)
            .expect("pass the prepared LaunchCard JSON"),
    )
    .unwrap();
    let events = [
        Event {
            frame: 30,
            trigger: "tap:cta".into(),
        },
        Event {
            frame: 108,
            trigger: "celebrate".into(),
        },
    ];
    let inputs = Inputs::new();
    for (name, history, resize, override_title) in [
        ("original", &events[..0], false, false),
        ("triggers", &events[..], false, false),
        ("fit", &events[..], true, false),
        ("fit+title", &events[..], true, true),
    ] {
        let mut scene = Scene::from_json(&program).unwrap();
        let viewport = resize.then_some(Viewport {
            width: 640.,
            height: 480.,
        });
        let mut text = BTreeMap::new();
        if override_title {
            text.insert("headline".into(), "New launch".into());
        }
        let triggers: Vec<_> = history
            .iter()
            .map(|e| json!({"frame": e.frame, "trigger": e.trigger}))
            .collect();
        let requests: Vec<_> = (0..FRAMES)
            .map(|frame| {
                let mut request = json!({
                    "variant":"default", "frame":frame,
                    "inputs":inputs,"text":text,"events":triggers,
                });
                if let Some(v) = viewport {
                    request["viewport"] = json!({"width":v.width,"height":v.height});
                }
                serde_json::to_vec(&request).unwrap()
            })
            .collect();
        // A fresh sampler has no retained output to reuse.
        for (i, r) in requests.iter().enumerate() {
            let mut cold = Scene::from_json(&program).unwrap();
            let reference = cold.sample_json(r).unwrap();
            assert_eq!(
                reference,
                scene
                    .sample_in("default", i as u32, &inputs, history, &text, viewport)
                    .unwrap()
            );
        }
        measure(name, "typed", |i| {
            black_box(
                scene
                    .sample_in("default", i, &inputs, history, &text, viewport)
                    .unwrap(),
            );
        });
        measure(name, "json", |i| {
            black_box(scene.sample_json(&requests[i as usize]).unwrap());
        });
    }
}
