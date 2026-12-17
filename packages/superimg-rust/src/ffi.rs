//! See include/superimg.h for the public C contract.
use crate::{ActiveState, Event, Inputs, Result, Scene};
use serde::Deserialize;
use std::{
    cell::{Cell, RefCell},
    collections::BTreeMap,
    ffi::{c_char, c_void, CString},
    panic::{catch_unwind, AssertUnwindSafe},
    ptr, slice,
};

fn default_variant() -> String {
    "default".to_owned()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StateRequest {
    #[serde(default = "default_variant")]
    variant: String,
    #[serde(default)]
    inputs: Inputs,
    #[serde(default)]
    events: Vec<Event>,
    #[serde(default)]
    text: BTreeMap<String, String>,
    viewport: Option<crate::Viewport>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request<'a> {
    viewport: Option<crate::Viewport>,
    #[serde(borrow)]
    variant: std::borrow::Cow<'a, str>,
    frame: u32,
    #[serde(default)]
    inputs: Inputs,
    #[serde(default)]
    events: Vec<Event>,
    #[serde(default)]
    text: BTreeMap<String, String>,
}

impl Scene {
    /// Parse one UTF-8 JSON request using the same schema as the native hosts.
    pub fn sample_json(&mut self, json: &[u8]) -> Result<&[u8]> {
        let r: Request = serde_json::from_slice(json).map_err(|e| e.to_string())?;
        self.sample_in(
            &r.variant, r.frame, &r.inputs, &r.events, &r.text, r.viewport,
        )
    }

    /// Parse UTF-8 JSON state overrides once; reuse on every `sample_frame(frame)` call.
    pub fn set_state_json(&mut self, json: &[u8]) -> Result<()> {
        let r: StateRequest = serde_json::from_slice(json).map_err(|e| e.to_string())?;
        self.set_state(ActiveState {
            variant: r.variant,
            inputs: r.inputs,
            events: r.events,
            text: r.text,
            viewport: r.viewport,
        })
    }
}

thread_local! {
    static ERROR: RefCell<CString> = RefCell::new(CString::default());
    static LAST_OUT_PTR: Cell<*const u8> = const { Cell::new(ptr::null()) };
    static LAST_OUT_LEN: Cell<usize> = const { Cell::new(0) };
}

fn boundary<T>(failure: T, operation: impl FnOnce() -> Result<T>) -> T {
    let error = match catch_unwind(AssertUnwindSafe(operation)) {
        Ok(Ok(value)) => return value,
        Ok(Err(error)) => error,
        Err(_) => "unexpected Rust sampler panic".to_owned(),
    };
    // Input names can contain a JSON-escaped NUL. Never truncate a diagnostic.
    let message = CString::new(error.replace('\0', "\\0")).unwrap_or_default();
    ERROR.with(|cell| cell.replace(message));
    failure
}

// SAFETY: the host must keep the buffer valid and immutable during this call.
unsafe fn input<'a>(json: *const u8, len: usize) -> Result<&'a [u8]> {
    if json.is_null() || len > isize::MAX as usize {
        return Err("invalid JSON buffer".into());
    }
    Ok(unsafe { slice::from_raw_parts(json, len) })
}

#[no_mangle]
unsafe extern "C" fn si_scene_new(json: *const u8, len: usize) -> *mut c_void {
    boundary(ptr::null_mut(), || {
        let scene = Scene::from_json(unsafe { input(json, len)? })?;
        Ok(Box::into_raw(Box::new(scene)).cast())
    })
}

#[no_mangle]
unsafe extern "C" fn si_scene_sample(
    scene: *mut c_void,
    json: *const u8,
    len: usize,
    out: *mut *const u8,
    out_len: *mut usize,
) -> i32 {
    boundary(-1, || {
        // SAFETY: the host supplies distinct writable slots and serializes
        // calls to a live handle returned by si_scene_new.
        let (Some(data), Some(size)) = (unsafe { out.as_mut() }, unsafe { out_len.as_mut() })
        else {
            return Err("missing frame output".into());
        };
        *data = ptr::null();
        *size = 0;
        let scene = unsafe { scene.cast::<Scene>().as_mut() }.ok_or("missing scene")?;
        let bytes = scene.sample_json(unsafe { input(json, len)? })?;
        *data = bytes.as_ptr();
        *size = bytes.len();
        Ok(0)
    })
}

#[no_mangle]
unsafe extern "C" fn si_scene_set_state(scene: *mut c_void, json: *const u8, len: usize) -> i32 {
    boundary(-1, || {
        let scene = unsafe { scene.cast::<Scene>().as_mut() }.ok_or("missing scene")?;
        scene.set_state_json(unsafe { input(json, len)? })?;
        Ok(0)
    })
}

#[no_mangle]
unsafe extern "C" fn si_scene_sample_frame(
    scene: *mut c_void,
    frame: u32,
    out: *mut *const u8,
    out_len: *mut usize,
) -> i32 {
    boundary(-1, || {
        let (Some(data), Some(size)) = (unsafe { out.as_mut() }, unsafe { out_len.as_mut() })
        else {
            return Err("missing frame output".into());
        };
        *data = ptr::null();
        *size = 0;
        let scene = unsafe { scene.cast::<Scene>().as_mut() }.ok_or("missing scene")?;
        let bytes = scene.sample_frame(frame)?;
        *data = bytes.as_ptr();
        *size = bytes.len();
        Ok(0)
    })
}

#[no_mangle]
extern "C" fn si_scene_error() -> *const c_char {
    ERROR.with(|cell| cell.borrow().as_ptr())
}

#[no_mangle]
unsafe extern "C" fn si_scene_free(scene: *mut c_void) {
    if !scene.is_null() {
        // SAFETY: the caller consumes the only live owning handle exactly once.
        unsafe { drop(Box::from_raw(scene.cast::<Scene>())) };
    }
}

// Linear-memory Wasm helpers (also callable on native targets for unit testing).
#[no_mangle]
extern "C" fn si_wasm_alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

#[no_mangle]
unsafe extern "C" fn si_wasm_dealloc(ptr: *mut u8, len: usize) {
    if !ptr.is_null() {
        unsafe { drop(Vec::from_raw_parts(ptr, 0, len)) };
    }
}

#[no_mangle]
extern "C" fn si_wasm_out_ptr() -> *const u8 {
    LAST_OUT_PTR.with(Cell::get)
}

#[no_mangle]
extern "C" fn si_wasm_out_len() -> usize {
    LAST_OUT_LEN.with(Cell::get)
}

#[no_mangle]
extern "C" fn si_wasm_error_ptr() -> *const u8 {
    ERROR.with(|cell| cell.borrow().as_bytes().as_ptr())
}

#[no_mangle]
extern "C" fn si_wasm_error_len() -> usize {
    ERROR.with(|cell| cell.borrow().as_bytes().len())
}

#[no_mangle]
unsafe extern "C" fn si_wasm_sample(scene: *mut c_void, json: *const u8, len: usize) -> i32 {
    let mut out = ptr::null();
    let mut out_len = 0;
    let rc = unsafe { si_scene_sample(scene, json, len, &mut out, &mut out_len) };
    LAST_OUT_PTR.with(|c| c.set(out));
    LAST_OUT_LEN.with(|c| c.set(out_len));
    rc
}

#[no_mangle]
unsafe extern "C" fn si_wasm_sample_frame(scene: *mut c_void, frame: u32) -> i32 {
    let mut out = ptr::null();
    let mut out_len = 0;
    let rc = unsafe { si_scene_sample_frame(scene, frame, &mut out, &mut out_len) };
    LAST_OUT_PTR.with(|c| c.set(out));
    LAST_OUT_LEN.with(|c| c.set(out_len));
    rc
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::CStr;

    fn error() -> String {
        unsafe { CStr::from_ptr(si_scene_error()) }
            .to_str()
            .unwrap()
            .to_owned()
    }

    #[test]
    fn failed_load_is_recoverable_and_errors_are_thread_local() {
        unsafe {
            si_scene_free(ptr::null_mut());
            assert!(si_scene_new(ptr::null(), 1).is_null());
        }
        let saved = error();
        assert!(saved.contains("buffer"));
        std::thread::spawn(move || {
            let bytes = b"{}";
            assert!(unsafe { si_scene_new(bytes.as_ptr(), bytes.len()) }.is_null());
            assert!(error().contains("missing field"));
        })
        .join()
        .unwrap();
        assert_eq!(error(), saved);
    }

    #[test]
    fn borrowed_frame_and_invalid_request_recovery() {
        let mut base = b"SIDL\x01\x00\x00\x00".to_vec();
        base.extend(1f64.to_le_bytes().repeat(2));
        base.extend(b"\x02\x04item\x06center\x00\x01\x00\x01");
        base.extend([0; 17]);
        let json = serde_json::json!({
            "version":1, "frames":2, "fps":10, "inputs":{},
            "variants":[{"name":"main","base":base,"bindings":[{"offset":41,"expr":["frame"]}]}]
        })
        .to_string();
        let scene = unsafe { si_scene_new(json.as_ptr(), json.len()) };
        assert!(!scene.is_null(), "{}", error());
        let mut out = ptr::null();
        let mut len = 0;
        for frame in [1, 2, 0] {
            let request = format!(r#"{{"variant":"main","frame":{frame}}}"#);
            let rc = unsafe {
                si_scene_sample(scene, request.as_ptr(), request.len(), &mut out, &mut len)
            };
            if frame == 2 {
                assert_eq!(rc, -1);
                assert!(out.is_null() && len == 0);
                assert!(error().contains("frame out of range"));
            } else {
                assert_eq!(rc, 0, "{}", error());
                assert_eq!(len, base.len());
                let bytes = unsafe { slice::from_raw_parts(out, len) };
                assert_eq!(bytes[41..49], f64::from(frame).to_le_bytes());
            }
        }
        unsafe { si_scene_free(scene) }
    }

    #[test]
    fn stateful_zero_json_frame_sampling_and_wasm_helpers() {
        let mut base = b"SIDL\x01\x00\x00\x00".to_vec();
        base.extend(1f64.to_le_bytes().repeat(2));
        base.extend(b"\x02\x04item\x06center\x00\x01\x00\x01");
        base.extend([0; 17]);
        let json = serde_json::json!({
            "version": 1, "frames": 3, "fps": 10,
            "inputs": { "gain": { "min": 0.0, "max": 10.0, "default": 1.0 } },
            "variants": [{
                "name": "main",
                "base": base,
                "bindings": [{"offset": 41, "expr": ["frame", "input:gain", "mul"]}]
            }]
        })
        .to_string();
        let scene = unsafe { si_scene_new(json.as_ptr(), json.len()) };
        assert!(!scene.is_null(), "{}", error());

        // Invalid input rejected immediately on set_state; previous state remains usable.
        let bad = br#"{"variant":"main","inputs":{"gain":99.0}}"#;
        assert_eq!(unsafe { si_scene_set_state(scene, bad.as_ptr(), bad.len()) }, -1);
        assert!(error().contains("out-of-range"));

        let good = br#"{"variant":"main","inputs":{"gain":2.5}}"#;
        assert_eq!(unsafe { si_scene_set_state(scene, good.as_ptr(), good.len()) }, 0, "{}", error());

        for frame in 0..3u32 {
            let mut out = ptr::null();
            let mut len = 0;
            assert_eq!(unsafe { si_scene_sample_frame(scene, frame, &mut out, &mut len) }, 0, "{}", error());
            let bytes = unsafe { slice::from_raw_parts(out, len) }.to_vec();
            assert_eq!(bytes[41..49], (f64::from(frame) * 2.5).to_le_bytes());

            // Wasm helper path returns identical borrowed bytes.
            assert_eq!(unsafe { si_wasm_sample_frame(scene, frame) }, 0);
            let wbytes = unsafe { slice::from_raw_parts(si_wasm_out_ptr(), si_wasm_out_len()) };
            assert_eq!(wbytes, bytes.as_slice());
        }
        unsafe { si_scene_free(scene) }
    }
}
