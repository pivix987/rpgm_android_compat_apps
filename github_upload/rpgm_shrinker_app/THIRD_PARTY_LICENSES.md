# Third-Party Licenses & Attributions

Prebuilt `RPGMShrinker` APKs bundle the following native `arm64-v8a` binaries in `libs/arm64-v8a/` (invoked as external subprocesses via `ProcessBuilder`):

## 1. FFmpeg (`libffmpeg.so`)
- **Upstream project:** [FFmpeg](https://ffmpeg.org/)
- **Android build source:** [Tyrrrz/FFmpegBin](https://github.com/Tyrrrz/FFmpegBin) (Android `arm64-v8a` build, v9.1)
- **License:** **GPLv2+ / GPLv3** (compiled with `libx264` [GPLv2+], `libvpx` [BSD-3-Clause], and `libopus` [BSD-3-Clause]).
- **Source correspondence:** Full FFmpeg source code and build configuration are available at https://ffmpeg.org/download.html and https://github.com/Tyrrrz/FFmpegBin.

## 2. 7-Zip (`lib7zz.so`)
- **Upstream project:** [7-Zip](https://www.7-zip.org/) (`7zz` 26.06)
- **Android-Bionic build source:** [Termux Packages (`7zip`)](https://github.com/termux/termux-packages/tree/master/packages/7zip)
- **License:** **GNU LGPL v2.1+** with **unRAR restriction** (RAR decompression code is subject to the unRAR license; you may not use it to recreate the RAR compression algorithm).

## 3. LLVM C++ Shared Runtime (`libc++_shared.so`)
- **Upstream project:** Android NDK / LLVM `libc++`
- **Source:** Extracted from Maven `com.facebook.fbjni:fbjni:0.6.0` (`jni/arm64-v8a/libc++_shared.so`)
- **License:** **Apache License 2.0 with LLVM Exception**.
