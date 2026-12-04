# RPGM Shrinker — Architecture & Contributor / Agent Guide

This document explains how `rpgm_shrinker_app/` works so any developer or coding agent can safely modify compression rules, archive handling, or UI options.

---

## 1. Repository Map (Zero Gradle, Zero External Java Dependencies)

| File | Responsibility |
| --- | --- |
| `AndroidManifest.xml` | Package `local.rpgm.shrinker`, `minSdk 26`, `targetSdk 36`, `MANAGE_EXTERNAL_STORAGE`, `extractNativeLibs="true"` (required so Android unpacks `lib*.so` executables into `nativeLibraryDir`). |
| `build_app.py` | Pure-Python APK builder (`aapt2` → `javac --release 11` → `d8` → package `classes.dex` + `assets/` + `lib/arm64-v8a/*.so` → `zipalign` → `apksigner`). Supports `KEYSTORE_PATH`/`KEYSTORE_PASS`/`KEY_PASS` env vars for release signing. |
| `src/.../ShrinkEngine.java` | Archive/folder scanner, MV/MZ & `RPGMV` encryption detector, sampled previewer, multi-threaded WebP/Opus/VP9/H.264 compressor, `PathRule` override matcher, and `js/plugins.js` patcher. |
| `src/.../MainActivity.java` | Programmatic dark-mode UI: built-in folder/archive browser (`.zip`/`.7z`/`.rar`), quality sliders, interactive **Path Quality Overrides** dialog, Preview Size, Compress, Cancel, live progress & log. |
| `assets/joiplay_patches.js` | Standalone RPG Maker plugin installed into `<out>/js/plugins/joiplay_patches.js` and registered in `js/plugins.js`. Safe no-op when running inside RPGM FastPlay (`window.__rpgmShrinkerPatches`). |
| `libs/arm64-v8a/` | Bundled Android-Bionic `arm64-v8a` binaries: `libffmpeg.so` (FFmpeg 9.1 with `libopus`, `libvpx-vp9`, `libx264`), `lib7zz.so` (7-Zip 26.06), and `libc++_shared.so`. |

---

## 2. Compression Pipeline & Rules

1. **Input Scanning (`scanInput`):**
   - Supports extracted folders, `.zip` (`ZipFile`), and `.7z`/`.rar` (`lib7zz.so l -slt -ba`).
   - Searches up to depth 6 for `data/System.json`, detects MV (`www/`) vs MZ (root), and reads `encryptionKey` if encrypted.
   - Skips PC-only files (`*.exe`, `*.dll`, `*.pak`, `*.rar`, `*.7z`, `*.aseprite`, `save/`, `locales/`, `swiftshader/`).
2. **Archive Staging (`.7z` / `.rar`):**
   - Extracts once into internal `opts.tempDir` (`Context.getCacheDir()` — native ext4/f2fs, **5–10× faster** than `/sdcard` FUSE for games with 50k+ small files) with live `%` + file-count progress parsed from `7zz -bsp1`.
   - Deletes each staged file immediately after compressing it to keep peak storage low.
3. **Content-Aware Image Compression (`tryCompressImage`):**
   - Decrypts 16-byte XOR `RPGMV` header if encrypted, decodes PNG via Android `BitmapFactory`, encodes WebP via Android's native `Bitmap.compress(WEBP_LOSSLESS / WEBP_LOSSY)`, keeps whichever is smaller than the original PNG, and re-encrypts with the original 16-byte header.
   - **Priority order:**
     1. `opts.pathRules` (`PathRule` — case-insensitive match, **longest matching pattern wins**; supports `MODE_KEEP_ORIGINAL`, `MODE_LOSSLESS`, or explicit quality `50..100`).
     2. Default heuristics: `LOSSLESS_KEYWORDS` or small sprites (`max(w,h) <= 256` or `w*h <= 65536`) → Lossless; `HERO_ART_KEYWORDS` → `opts.heroQuality`; everything else → `opts.bgQuality`.
4. **Audio & Video (`libffmpeg.so`):**
   - **Audio:** Ogg Vorbis → Opus 48 kHz (`96k`/`80k`/`64k`/`48k` by folder), parsing & rescaling Vorbis `LOOPSTART`/`LOOPLENGTH` tags to 48 kHz. Skips files already containing `OpusHead`.
   - **Video:** Downscales >512 KB videos to 540p (`960×540`), fast VP9 (`-crf 42 -deadline realtime -cpu-used 7 -row-mt 1 -threads 4` + Opus 64k) for `.webm` or H.264 (`-crf 32 -preset veryfast` + AAC 64k) for `.mp4`.
5. **JoiPlay Patching (`applyJoiPlayPatches`):**
   - Installs `js/plugins/joiplay_patches.js` as a real RPG Maker plugin in `js/plugins.js` (JoiPlay can ignore custom `<script>` tags in `index.html`), and lowers `DhoomCacheManager` `Cache Limit` to `150` MP if present.

---

## 3. Critical Android Constraints (Do Not Break!)

1. **Android 12+ seccomp (`SIGSYS`, exit code 159):**
   - Never replace `lib7zz.so` or `libffmpeg.so` with desktop Linux `glibc` static binaries — they work in `adb shell` but are killed with exit code **159** (`128 + 31 = SIGSYS`) inside an Android app sandbox. Always use Android NDK/Bionic builds (e.g. Termux `aarch64` packages).
2. **`LD_LIBRARY_PATH`:**
   - Every `ProcessBuilder` invoking `libffmpeg.so` or `lib7zz.so` MUST set `LD_LIBRARY_PATH` to `nativeLibraryDir` (`bin.getParent()`) so the dynamic linker finds `libc++_shared.so`.
3. **7-Zip `.7z` directory detection:**
   - `7zz l -slt -ba` reports `Attributes = D...` (not `Folder = +`) for `.7z` directories; always check both.

---

## 4. Build & Verify

```powershell
python fetch_libs.py   # fetches libs/arm64-v8a/*.so (excluded from git)
node --check assets\joiplay_patches.js
python build_app.py <android_sdk> <jdk_home>
adb install -r RPGMShrinker-debug.apk
```
