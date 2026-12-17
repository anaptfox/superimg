#ifndef SUPERIMG_SCENE_H
#define SUPERIMG_SCENE_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/* JSON arguments are UTF-8 buffers with byte lengths, no trailing NUL needed.
 * Only load trusted compiler output. Serialize calls for a given scene.
 * Returns NULL on failure. */
void *si_scene_new(const uint8_t *json, size_t len);

/* Request fields: variant, frame and optional inputs, events, text, viewport.
 * Success (0) returns borrowed SIDL bytes valid until the next sample or
 * free of this scene. Copy before releasing the lock if sharing a scene.
 * Failure (-1) resets the output to NULL and zero. Output pointers are
 * required, writable and must not overlap each other or the input. */
int32_t si_scene_sample(void *scene, const uint8_t *json, size_t len,
                        const uint8_t **out, size_t *out_len);

/* Update cached state (variant, inputs, events, text, viewport) used by
 * subsequent si_scene_sample_frame() calls. Avoids per-frame JSON encoding
 * and parsing when only the frame index advances. Returns 0 on success, -1
 * on failure (inspect si_scene_error()). */
int32_t si_scene_set_state(void *scene, const uint8_t *json, size_t len);

/* Evaluate frame using the cached state set by si_scene_set_state() (or the
 * default state after si_scene_new()). Zero JSON parsing per frame. Borrowed
 * SIDL bytes remain valid until the next sample or free of this scene. */
int32_t si_scene_sample_frame(void *scene, uint32_t frame,
                              const uint8_t **out, size_t *out_len);

/* Borrowed UTF-8 error string on the calling thread. Read immediately after
 * failure, before calling another scene function or switching threads. */
const char *si_scene_error(void);

/* Release each successful new exactly once. NULL is accepted. */
void si_scene_free(void *scene);

#ifdef __cplusplus
}
#endif
#endif
