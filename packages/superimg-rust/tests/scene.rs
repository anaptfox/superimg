use serde_json::{json, Value};
use superimg_rust::{Event, Inputs, Scene};

fn program(expr: Value) -> Value {
    // SIDL 1x1 scene with a single anchor whose x starts at byte 41.
    let mut base = b"SIDL\x01\x00\x00\x00".to_vec();
    base.extend(1f64.to_le_bytes().repeat(2));
    base.extend(b"\x02\x04item\x06center\x00\x01\x00\x01");
    assert_eq!(base.len(), 41);
    base.extend([0; 17]);
    json!({"version":1,"frames":21,"fps":10,"inputs":{"speed":{"min":0,"max":3,"default":2}},
        "variants":[{"name":"main","base":base,"bindings":[{"offset":41,"expr":expr}]}]})
}
fn load(p: &Value) -> Result<Scene, String> {
    Scene::from_json(&serde_json::to_vec(p).unwrap())
}
fn x(b: &[u8]) -> f64 {
    f64::from_le_bytes(b[41..49].try_into().unwrap())
}

#[test]
fn seeks_defaults_live_inputs_and_singleton_clock() {
    let mut p = program(json!([
        "seconds",
        "input:speed",
        "mul",
        "frame",
        "add",
        "round4"
    ]));
    let mut scene = load(&p).unwrap();
    assert_eq!(x(scene.sample("main", 20, &Inputs::new()).unwrap()), 24.2);
    assert_eq!(
        x(scene
            .sample("main", 10, &Inputs::from([("speed".into(), 1.)]))
            .unwrap()),
        11.05
    );
    assert_eq!(x(scene.sample("main", 0, &Inputs::new()).unwrap()), 0.);
    p["frames"] = json!(1);
    assert_eq!(
        x(load(&p).unwrap().sample("main", 0, &Inputs::new()).unwrap()),
        0.2
    );
}

#[test]
fn rejects_unsupported_programs_and_bad_requests() {
    for expr in [
        json!([]),
        json!([1, 2]),
        json!(["input:missing"]),
        json!(["state:foo"]),
        json!(["bad"]),
        json!([1, "mul"]),
    ] {
        assert!(load(&program(expr)).is_err())
    }
    for offset in [0, 51, usize::MAX] {
        let mut p = program(json!([0]));
        p["variants"][0]["bindings"][0]["offset"] = json!(offset);
        assert!(load(&p).is_err())
    }
    let mut scene = load(&program(json!([1, "input:speed", "div"]))).unwrap();
    assert!(scene.sample("main", 21, &Inputs::new()).is_err());
    assert!(scene.sample("missing", 0, &Inputs::new()).is_err());
    for (name, value) in [
        ("bad", 1.),
        ("speed", 4.),
        ("speed", f64::NAN),
        ("speed", 0.),
    ] {
        assert!(scene
            .sample("main", 0, &Inputs::from([(name.into(), value)]))
            .is_err())
    }
    assert_eq!(x(scene.sample("main", 0, &Inputs::new()).unwrap()), 0.5)
}

#[test]
fn interrupted_transition_uses_blended_pose_and_new_target_immediately() {
    let mut p = program(json!(["state:x"]));
    p["machine"] = json!({"initial":"off","states":{"off":{"x":0},"on":{"x":8}},
        "transitions":[{"from":"off","to":"on","trigger":"toggle","easing":"easeOutCubic","duration":1},
            {"from":"on","to":"off","trigger":"toggle","easing":"linear","duration":1}]});
    p["variants"][0]["name"] = json!("main@off");
    let mut on = p["variants"][0].clone();
    on["name"] = json!("main@on");
    on["bindings"][0]["expr"] = json!(["state:x", 100, "add"]);
    p["variants"].as_array_mut().unwrap().push(on);
    let mut scene = load(&p).unwrap();
    let mut events = [2, 7].map(|frame| Event {
        frame,
        trigger: "toggle".into(),
    });
    for (frame, want) in [(7, 7.), (2, 100.), (12, 3.5), (1, 0.), (17, 0.)] {
        assert_eq!(
            x(scene
                .sample_with_events("main", frame, &Inputs::new(), &events)
                .unwrap()),
            want
        )
    }
    events.reverse();
    assert!(scene
        .sample_with_events("main", 20, &Inputs::new(), &events)
        .is_err());
}

#[test]
fn rounds_negative_half_ties_like_javascript() {
    let mut scene = load(&program(json!([-1.5, "round"]))).unwrap();
    assert_eq!(x(scene.sample("main", 0, &Inputs::new()).unwrap()), -1.)
}

fn animated_layout() -> Value {
    // One SIDL rect with an opacity binding. Its parent padding and its own
    // x coordinate both vary, so rounding before adding them changes the box.
    let mut base = b"SIDL\x01\x00\x00\x00".to_vec();
    base.extend(100f64.to_le_bytes().repeat(2));
    base.extend(b"\x02\x03bar\x04#fff");
    let body = base.len();
    base.extend([1, 0, 2, 0, 0]);
    for n in [0f64, 0., 100., 8., 0.2] {
        base.extend(n.to_le_bytes());
    }
    base.extend([1, 1, 1, 0, 0]);
    json!({"version":1,"frames":3,"fps":10,"inputs":{"speed":{"min":0,"max":3,"default":2}},
        "variants":[{"name":"main","base":base,"bindings":[{"offset":body+37,"track":[0.2,0.5,0.8]}],
        "layout":{"body":body,"fields":[],"refs":[{"at":4,"value":"bar"},{"at":47,"value":"#fff"}],
          "boxes":[{"id":"bar","offset":5}],
          "root":{"type":"Frame","width":"fill","height":"fill","pad":{"x":0},
          "children":[{"type":"Frame","id":"bar","width":"fill","height":8,"x":0}]}},
        "layoutBindings":[{"path":[],"field":"pad.x","track":[0,1.00004,5]},
                          {"path":[0],"field":"x","expr":["frame","input:speed","mul",0.00002,"mul"]}]}]})
}

#[test]
fn animates_constraints_before_reflow_and_preserves_paint_when_seeking() {
    let p = animated_layout();
    let mut scene = load(&p).unwrap();
    let offset = p["variants"][0]["layout"]["body"].as_u64().unwrap() as usize + 5;
    let dims = |data: &[u8]| {
        [0, 16, 32]
            .map(|i| f64::from_le_bytes(data[offset + i..offset + i + 8].try_into().unwrap()))
    };
    let resized = scene
        .sample_in(
            "main",
            2,
            &Inputs::from([("speed".into(), 3.)]),
            &[],
            &Default::default(),
            Some(superimg_rust::Viewport {
                width: 320.,
                height: 200.,
            }),
        )
        .unwrap();
    assert_eq!(dims(resized), [5.0001, 310., 0.8]);
    assert_eq!(
        dims(scene.sample("main", 1, &Inputs::new()).unwrap()),
        [1.0001, 97.9999, 0.5]
    );
    assert_eq!(
        dims(scene.sample("main", 0, &Inputs::new()).unwrap()),
        [0., 100., 0.2]
    );
}

#[test]
fn rejects_invalid_constraints_tracks_and_expressions() {
    for bad in [
        json!({"path":[],"field":"width","expr":[0]}),
        json!({"path":[],"field":"pad.y","expr":[0]}),
        json!({"path":[1],"field":"x","expr":[0]}),
        json!({"path":[0],"field":"x","expr":[0]}), // duplicate
        json!({"path":[],"field":"pad.x","expr":["input:unknown"]}),
        json!({"path":[],"field":"pad.x","track":[1,2]}),
        json!({"path":[],"field":"pad.x","track":[1,2,3],"expr":[0]}),
    ] {
        let mut p = animated_layout();
        p["variants"][0]["layoutBindings"][0] = bad;
        assert!(load(&p).is_err());
    }
    let mut p = animated_layout();
    p["variants"][0]["bindings"][0]["track"] = json!([0]);
    assert!(load(&p).is_err());
    let mut p = animated_layout();
    p["variants"][0]["layoutBindings"][1]["expr"] = json!([1, "frame", "div"]);
    let mut scene = load(&p).unwrap();
    assert!(scene.sample("main", 0, &Inputs::new()).is_err());
    assert!(scene.sample("main", 1, &Inputs::new()).is_ok());
}
