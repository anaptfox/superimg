#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"
rust=../superimg-rust
args=(-I"$rust/include" -Wall -Wextra -Werror -fPIC src/jniMain/c/superimg_jni.c)
case "${1:-jvm}" in
  jvm)
    : "${JAVA_HOME:?Set JAVA_HOME to a JDK}"
    cargo build --locked --release --manifest-path "$rust/Cargo.toml"
    mkdir -p build/prepared/jvm
    args+=(-I"$JAVA_HOME/include" "$rust/target/release/libsuperimg_rust.a")
    case "$(uname -s)" in
      Darwin) cc -dynamiclib -I"$JAVA_HOME/include/darwin" "${args[@]}" -o build/prepared/jvm/libsuperimg_jni.dylib ;;
      Linux) cc -shared -I"$JAVA_HOME/include/linux" "${args[@]}" -ldl -lpthread -lm -o build/prepared/jvm/libsuperimg_jni.so ;;
      *) echo "JVM build supports Linux and macOS" >&2; exit 2 ;;
    esac ;;
  android)
    : "${ANDROID_NDK_HOME:?Set ANDROID_NDK_HOME}"
    case "$(uname -s)" in
      Darwin) host=darwin-x86_64 ;;
      Linux) host=linux-x86_64 ;;
      *) echo "Android build supports Linux and macOS hosts" >&2; exit 2 ;;
    esac
    cc="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/$host/bin/aarch64-linux-android26-clang"
    export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="$cc"
    cargo build --locked --release --manifest-path "$rust/Cargo.toml" --target aarch64-linux-android
    mkdir -p build/prepared/android/arm64-v8a
    "$cc" -shared "${args[@]}" "$rust/target/aarch64-linux-android/release/libsuperimg_rust.a" \
      -Wl,-z,defs -Wl,-z,max-page-size=16384 -ldl -lm -llog -o build/prepared/android/arm64-v8a/libsuperimg_jni.so ;;
  *) echo "Usage: $0 [jvm|android]" >&2; exit 2 ;;
esac
