# Bounce study

Two clips use the same ball, trajectory, and duration with different numbers of inbetweens. The viewer rates the apparent weight of each bounce. The participant ID and authored seed determine playback order. Condition labels appear on the reveal screen after each response.

After `just install` and `just build-render`, start the example from the repository root.

```sh
pnpm exec vite examples/basics/bounce-study --host 127.0.0.1 --port 4189
```

Enter a participant ID, play each bounce, choose a rating, and continue through the reveal. The final screen downloads JSON or CSV locally.

[The media definition](bounce-study.media.ts) calls `study()` from `@foxworth/superimg/interactive`. [The browser host](main.ts) creates one session per participant. It presents `session.data` with the interactive controller's existing `setData()` method. The host calls `showQuestion()` when playback ends, then calls `startResponseTimer()` once the question and answer controls are presented. The same data works with React's `InteractivePlayer`.

`session.results()` gives a structured snapshot. `session.exportResults("json")` includes the scheduled trial order and recorded responses. CSV contains one row per scheduled trial in playback order, with blank answer and time cells for unanswered trials. Response times are milliseconds from question presentation to answer. Results live in the session until the host saves them.

Use `choices` for a list of labels or `scale: { min, max }` for inclusive integer ratings. For blind playback, pass the renderer the stimulus values it needs and keep descriptive condition labels on the trial metadata. Viewers can inspect a downloaded browser application, so blinding here controls participant-facing presentation.
