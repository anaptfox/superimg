use serde_json::value::RawValue;
use std::{env, fs};
use superimg_rust::Scene;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    let [program, requests, path] = args.as_slice() else {
        return Err("usage: sample program.json requests.json output.bin".into());
    };
    let mut scene = Scene::from_json(&fs::read(program)?)?;
    let batch = fs::read(requests)?;
    let requests: Vec<&RawValue> = serde_json::from_slice(&batch)?;
    let mut output = Vec::new();
    for (i, r) in requests.iter().enumerate() {
        let bytes = scene
            .sample_json(r.get().as_bytes())
            .map_err(|e| format!("request {i}: {e}"))?;
        output.extend_from_slice(&u32::try_from(bytes.len())?.to_le_bytes());
        output.extend_from_slice(bytes);
    }
    fs::write(path, output)?;
    Ok(())
}
