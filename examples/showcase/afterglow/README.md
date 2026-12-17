# Afterglow II

A 42-second, 24 fps pixel film about a whale and a hidden calf. The ocean is a 320 × 180 indexed image, enlarged four times to 1280 × 720. A second transparent grid carries the captions.

## Watch and inspect

From the repository root with dependencies installed, run the following commands.

```sh
just cli doctor --json
cd examples/showcase/afterglow
node check.mjs
```

Open `output/Afterglow-II.html` locally. Watch the film, then drag the light slider. Click the whale’s eye or choose **Find the glint**. Changing that color also changes the lantern and reflections. The MP4 stays intact. Set `SUPERIMG_PIXEL_OUTPUT` to put all generated artifacts in another directory.

The offline playback test uses the repository’s [external WebKit driver](../../../tooling/benchmarks/README.md). With `SUPERIMG_WEBKIT_DRIVER` set, run `node player-check.mjs` from this folder. It starts playback muted, selects the eye, changes its color, checks the mast and returns to the film.

## How the reveal works

- [The film](afterglow.media.ts) pauses the scene clock during the freeze. Its palette and captions keep running.
- [The drawing](ocean.ts) stores four banks of 32 colors. At noon all four banks look identical. The artist can give a cell a different index without changing its visible color. At eclipse the extra banks become the calf’s body, outline and stars.
- [The check](check.mjs) loads the authored file and its audio, verifies the protected ocean on 217 frames, and confirms that deliberately locking the palette or extending the freeze into the dive fails. It exports the plan and compares 15 decoded frames against both authored layers. The output report includes mean absolute RGB error at cell centers and audio peaks. The hold checks are exact before compression. The decoded comparisons use a tolerance.
- [The player](player.js) uses a snapshot of the first frozen frame and the same palette track as the movie. It needs no server. [The original score](score.py) can be regenerated with NumPy and SciPy. The WAV is included.

See [Indexed pixels](../../../docs/pixels.md) and [Verify a palette animation](../../../docs/pixel-review.md) for the public API.
