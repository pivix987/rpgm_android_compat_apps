# RPGM Shrinker (Android App)

A standalone Android app that shrinks PC **RPG Maker MV & MZ** games directly on your phone (no PC and no Termux required) and prepares them to run smoothly in **JoiPlay**.

Supports **extracted game folders** as well as **`.zip`, `.7z`, and `.rar` (including RAR5) archives**, handles **encrypted (`.rpgmvp`/`.rpgmvo`, `.png_`/`.ogg_`) and unencrypted** games automatically, and leaves the original files untouched.

---

## 1. Install the APK

Transfer `RPGMShrinker-debug.apk` to your phone and tap it to install (allow "Install unknown apps" if prompted), or install over USB:

```bash
adb install -r RPGMShrinker-debug.apk
```

*Requires an `arm64-v8a` Android device running Android 8.0+ (Android 11+ recommended for native lossless WebP).*

---

## 2. How to shrink a game on your phone

1. **Open RPGM Shrinker** and tap **Grant Storage Access** (allows reading game folders/ZIPs in `/Download` or `/Games` and writing the shrunk output).
2. **Pick your game:**
   - Tap **Browse Folder / ZIP**.
   - Navigate to either an **extracted PC game folder** (tap **Use This Folder**) or a **`.zip` archive** (tap the `.zip` file directly).
   - The output folder auto-fills as `<GameName>_shrunk` next to the input (you can change it if you prefer).
3. **Adjust settings (optional):**
   - **CGs & Portraits Quality** (`75–100`, default `95`): keeps CGs and character portraits sharp.
   - **Backgrounds / FX / Maps Quality** (`65–95`, default `85`): higher savings on parallaxes, animations, battlebacks, and lighting layers.
   - *UI, pixel art, characters, tilesets, enemies, and small sprites (`≤ 256 px`) are automatically kept lossless.*
   - **Path Quality Overrides…**: pick specific image folders (or custom path/filename keywords) to force **Original PNG**, **Lossless WebP**, or any custom WebP quality (`Q98`/`Q95`/`Q90`/`Q85`/`Q75`). Longest matching path wins and updates the **Preview Size** table immediately.
   - **Compress Ogg audio to Opus** (default ON): converts Ogg Vorbis to Opus (`96k` music, `80k` ambience, `64k` SFX, `48k` voice) while preserving and rescaling `LOOPSTART` / `LOOPLENGTH` tags to 48 kHz.
   - **Downscale WebM / MP4 videos to 540p** (default ON): fast-encodes large videos to 540p VP9 (CRF 42, realtime) + Opus 64k (`.webm`) or H.264 (CRF 32) + AAC 64k (`.mp4`).
   - **Inject JoiPlay patches** (default ON): installs `js/plugins/joiplay_patches.js` and registers it in `js/plugins.js` (Opus loop-point reader, 60 Hz render cap, 4,096 px oversized-texture fix, half-res `DhoomParticleLightingSystem` + 10 s texture GC, touch-to-mouse sync, focus recovery) and lowers `DhoomCacheManager` from `750` to `150` MP if present. Does **not** alter JoiPlay's saves, `fs`, or gamepad.
4. **Preview Size (recommended, ~2–3 seconds):**
   - Tap **Preview Size** to scan the game, sample a few images per folder, and see an estimated before → after breakdown before committing.
5. **Compress:**
   - Tap **Compress** and leave the app open (it keeps the screen awake while running; tap **Cancel** anytime to stop).
   - Typical large 5–6 GB MV games take ~15–30 minutes on a modern phone and shrink by **~70–78%**.

---

## 3. Play in JoiPlay (or RPGM FastPlay)

1. Open **JoiPlay** and tap **`+` (Add Game)**.
2. Navigate into your `<GameName>_shrunk` output folder:
   - For **RPG Maker MV** games, select `www/index.html`.
   - For **RPG Maker MZ** games, select `index.html`.
3. Once you confirm the game launches cleanly, you can safely delete the original large PC folder or `.zip` to reclaim storage.

---

## Notes & Troubleshooting

- **Windows runtime files:** PC-only files (`*.exe`, `*.dll`, `*.pak`, `locales/`, `swiftshader/`, archives) are automatically skipped.
- **Keep Opus loop patches ON if audio compression is ON:** RPG Maker MV only reads `LOOPSTART` / `LOOPLENGTH` from Vorbis headers natively; the injected `joiplay_patches.js` adds Opus tag support so BGM loops seamlessly.
- **Free space:** Make sure you have enough temporary free space for the shrunk output (~25–30% of the original game size) before starting.
- **`.7z` / `.rar` archives:** Supported directly via the bundled Android-Bionic `7zz` binary (handles solid `.7z` and RAR4/RAR5). Archives are staged in internal app `cacheDir` (native ext4/f2fs, bypassing `/sdcard` FUSE overhead for 5–10× faster extraction), and each extracted file is deleted immediately after compression.

---

## Rebuilding the APK from source (PC)

Requires Python 3, JDK 11+, and Android SDK (`build-tools` + `platforms`):

```bash
python fetch_libs.py   # downloads arm64-v8a FFmpeg, 7zz, and libc++_shared.so into libs/
python build_app.py /path/to/android_sdk /path/to/jdk
```

Outputs `RPGMShrinker-debug.apk` (or set `KEYSTORE_PATH` / `KEYSTORE_PASS` / `KEY_PASS` for `RPGMShrinker-release.apk`). See [ARCHITECTURE.md](ARCHITECTURE.md) for developer notes.
