#include <jni.h>
#include <string.h>
#include "superimg.h"

// Byte arrays retain standard UTF-8, including supplementary characters.
// Never use JNI's modified UTF-8 functions for JSON or Rust error messages.
static jbyteArray copy_bytes(JNIEnv *env, const uint8_t *bytes, size_t length) {
    if (length > INT32_MAX) {
        jclass type = (*env)->FindClass(env, "java/lang/IllegalStateException");
        if (type) (*env)->ThrowNew(env, type, "Native result exceeds JVM array bounds");
        return NULL;
    }
    jbyteArray result = (*env)->NewByteArray(env, (jsize)length);
    if (result && length)
        (*env)->SetByteArrayRegion(env, result, 0, (jsize)length, (const jbyte *)bytes);
    return result;
}

JNIEXPORT jlong JNICALL Java_dev_superimg_PreparedNative_open(JNIEnv *env, jobject self, jbyteArray input) {
    (void)self;
    jsize length = (*env)->GetArrayLength(env, input);
    jbyte *json = (*env)->GetByteArrayElements(env, input, NULL);
    if (!json) return 0;
    void *scene = si_scene_new((const uint8_t *)json, (size_t)length);
    (*env)->ReleaseByteArrayElements(env, input, json, JNI_ABORT);
    return (jlong)(intptr_t)scene;
}

JNIEXPORT jbyteArray JNICALL Java_dev_superimg_PreparedNative_sample(
    JNIEnv *env, jobject self, jlong handle, jbyteArray input
) {
    (void)self;
    jsize length = (*env)->GetArrayLength(env, input);
    jbyte *json = (*env)->GetByteArrayElements(env, input, NULL);
    if (!json) return NULL;
    const uint8_t *bytes = NULL;
    size_t size = 0;
    int32_t status = si_scene_sample((void *)(intptr_t)handle, (const uint8_t *)json, (size_t)length, &bytes, &size);
    (*env)->ReleaseByteArrayElements(env, input, json, JNI_ABORT);
    return status == 0 ? copy_bytes(env, bytes, size) : NULL;
}

JNIEXPORT jboolean JNICALL Java_dev_superimg_PreparedNative_setState(
    JNIEnv *env, jobject self, jlong handle, jbyteArray input
) {
    (void)self;
    jsize length = (*env)->GetArrayLength(env, input);
    jbyte *json = (*env)->GetByteArrayElements(env, input, NULL);
    if (!json) return JNI_FALSE;
    int32_t status = si_scene_set_state((void *)(intptr_t)handle, (const uint8_t *)json, (size_t)length);
    (*env)->ReleaseByteArrayElements(env, input, json, JNI_ABORT);
    return status == 0 ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jbyteArray JNICALL Java_dev_superimg_PreparedNative_sampleFrame(
    JNIEnv *env, jobject self, jlong handle, jint frame
) {
    (void)self;
    if (frame < 0) return NULL;
    const uint8_t *bytes = NULL;
    size_t size = 0;
    int32_t status = si_scene_sample_frame((void *)(intptr_t)handle, (uint32_t)frame, &bytes, &size);
    return status == 0 ? copy_bytes(env, bytes, size) : NULL;
}

/*
 * Zero-JSON, zero-ByteArray-allocation frame sampling into a caller-owned DirectByteBuffer.
 * Return value:
 *   >= 0 : bytes written into directBuffer[0..returnValue)
 *   -1   : Rust error (read PreparedNative.error()) or invalid buffer
 *   < -1 : directBuffer capacity too small; required size is -(returnValue + 2)
 */
JNIEXPORT jint JNICALL Java_dev_superimg_PreparedNative_sampleFrameInto(
    JNIEnv *env, jobject self, jlong handle, jint frame, jobject directBuffer
) {
    (void)self;
    if (frame < 0 || !directBuffer) return -1;
    void *dst = (*env)->GetDirectBufferAddress(env, directBuffer);
    jlong capacity = (*env)->GetDirectBufferCapacity(env, directBuffer);
    if (!dst || capacity < 0) {
        jclass type = (*env)->FindClass(env, "java/lang/IllegalArgumentException");
        if (type) (*env)->ThrowNew(env, type, "sampleFrameInto requires a direct ByteBuffer");
        return -1;
    }
    const uint8_t *bytes = NULL;
    size_t size = 0;
    int32_t status = si_scene_sample_frame((void *)(intptr_t)handle, (uint32_t)frame, &bytes, &size);
    if (status != 0) return -1;
    if (size > (size_t)(INT32_MAX - 2)) {
        jclass type = (*env)->FindClass(env, "java/lang/IllegalStateException");
        if (type) (*env)->ThrowNew(env, type, "Native result exceeds JVM buffer bounds");
        return -1;
    }
    if ((size_t)capacity < size) {
        return -(jint)size - 2;
    }
    if (size > 0) {
        memcpy(dst, bytes, size);
    }
    return (jint)size;
}

JNIEXPORT jbyteArray JNICALL Java_dev_superimg_PreparedNative_error(JNIEnv *env, jobject self) {
    (void)self;
    const char *error = si_scene_error();
    return copy_bytes(env, (const uint8_t *)error, strlen(error));
}

JNIEXPORT void JNICALL Java_dev_superimg_PreparedNative_dispose(JNIEnv *env, jobject self, jlong handle) {
    (void)env;
    (void)self;
    si_scene_free((void *)(intptr_t)handle);
}
