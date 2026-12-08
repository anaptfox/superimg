# One key for equivalent emails

[The lesson module](lesson.mts) supplies the code, terminal output, prose links,
checkpoint prompts, shot lengths, and narration cues. The example passes that data
to the library’s existing interactive, film, and collection APIs.

- The live essay uses step data to pick a fence. In the lifetime step, drag
  the numeric value to update the code from 30 to 300 seconds.
- The film pairs the same fences with two synthesized voice clips.
- The still collection exports one image per code or terminal fence.

From the repository root, build the render stack and start the interactive host:

```sh
just build-render
pnpm exec vite examples/developer/cache-key-essay
```

Export the film and stills:

```sh
just cli-now export examples/developer/cache-key-essay/cache-key-film.media.ts --for 1280x720.mp4
just cli-now export examples/developer/cache-key-essay/cache-key-stills.media.ts --for 1280x720.png
```
