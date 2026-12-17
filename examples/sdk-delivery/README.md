# Open studio

[One ticket](./show.mts) drives a time picker, an eight-second film in landscape
and portrait, an authored square poster and a scalable arch. The four-second
replay uses `recordPath` to switch to the evening show at two seconds. The
interactive page lets the viewer choose either time.

From the repository root, after building the SDK, start the embed with
`pnpm exec vite examples/sdk-delivery --host 127.0.0.1`. To produce and test the
delivery files, run these commands with the external WebKit driver configured.

```sh
just cli doctor --json
node examples/sdk-delivery/export.mts
node examples/sdk-delivery/check.mts
```

The exporter plans and verifies every target before writing to `output/`.
The check rejects an unauthored square film, switches the live embed, decodes
the PNG and SVG, and plays all three MP4s in headless WebKit. It checks
dimensions, duration and a changing pixel in each movie.
