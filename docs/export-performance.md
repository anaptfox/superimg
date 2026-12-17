# Export performance

Use an installed CLI and unchanged media to compare exports. Keep dimensions, frame rate, encoding quality, audio, runtime and resource bytes fixed. Time the full command, including startup and bundle publication; renderer and encoder spans overlap and must not be added together.

```sh
superimg export brand/reel.media.ts --for 1080x1920.mp4 --capture-cache
```

`--capture-cache` opts into session-local reuse of unchanged static captures through `encoding.capture.cache`. It does not skip authored frame evaluation, animation sampling, asset readiness, cancellation checks or encoder timestamps. One captured buffer is retained per renderer, and callers receive owned bytes. Capture dimensions, intermediate format, alpha, quality and density remain part of the reuse decision.

Node evaluates each requested frame, lowers the supported scene to SVG, and rasterizes with resvg. Record the capture DPR, loaded fonts, and any optional HTML surface provider with timing results.

For a performance change, compare all decoded video frames and audio with the baseline, repeat in fresh processes, and retain exact package identities. A faster export of one reel is not a general renderer benchmark.
