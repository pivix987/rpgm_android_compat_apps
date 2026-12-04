# RPGM Android Tools — FastPlay & Shrinker

Two standalone, lightweight Android apps for shrinking and playing PC **RPG Maker MV & MZ** games directly on Android — no PC and no Termux required.

---

## Apps Included

### 1. [RPGM FastPlay](rpgm_launcher_app/) (`local.rpgm.launcher`)
A fast, hardware-accelerated WebView launcher for RPG Maker **MV & MZ** games (~73 KB APK, pure Java + JS, zero external dependencies).

- **Multi-Game Library & Per-Game Settings:** Auto-detects game title & icon, supports portable `<gameRoot>/save/` folders (compatible with PC & JoiPlay).
- **Direct High-Speed Asset Serving:** Streams files directly from storage with `Cache-Control`, HTTP `206` Range video seeking, O(1) lazy case-insensitive path resolution, and non-destructive runtime injection (never modifies game files).
- **Mobile Performance & Compatibility:** Built-in Node.js / NW.js shim (`fs`, `fs/promises`, `path`, `process`, `util`, `os`, `events`, `nw.gui`), 60 Hz render cap, half-res lighting + 10s texture GC, 4,096 px oversized-texture fix, Opus loop-point reader, and `.ogg`/`.webm` mobile overrides.
- **Customizable JoiPlay-Style Overlay:** Collapsible top pull-down bar (adjustable opacity down to 0%), slide D-Pad, drag-and-drop **Edit Keys** mode, **Auto-Dialog** speed cycler (cancelled by `X`), JoiPlay `gamepad.json` auto-import, and 1-tap layout copy between games.
- **Universal MV/MZ Cheat & QoL Menu:** God Mode, No Clip, No Encounters, `1×`–`5×` Speed, Textbox opacity/position/scale/hide/instant-text, 150-line Dialog History with copy, Current Map Interactions Radar (Warp/Trigger), Unstick Cutscene, Party/Gold/Items/Switches/Variables/Teleport, and an on-device **Error & 404 Log** viewer.

### 2. [RPGM Shrinker](rpgm_shrinker_app/) (`local.rpgm.shrinker`)
An on-device compressor that shrinks multi-gigabyte PC RPG Maker MV & MZ games by **~70–78%** directly on your phone (supports extracted folders, `.zip`, `.7z`, and `.rar`/RAR5).

- **Smart Content-Aware WebP Compression:** Keeps UI, pixel art, characters, tilesets, and small sprites (`≤ 256 px`) lossless; sharp high-quality WebP for CGs/portraits; compact WebP for backgrounds/FX.
- **Per-Path Quality Overrides:** Pick specific image folders (or custom keywords) to force Original PNG, Lossless WebP, or custom quality tiers.
- **Opus Audio & 540p Video:** Converts Ogg Vorbis → Opus (preserving & rescaling `LOOPSTART`/`LOOPLENGTH` tags) and fast-downscales large `.webm`/`.mp4` videos to 540p.
- **Fast Internal Staging:** Extracts `.7z`/`.rar` in internal `cacheDir` (bypassing `/sdcard` FUSE overhead) and deletes each file right after compressing.
- **Optional JoiPlay Patches:** Registers `js/plugins/joiplay_patches.js` in `js/plugins.js` for JoiPlay users (automatically skipped when running in RPGM FastPlay).

---

## Quick Start

1. Download the latest APKs from **Releases** (`RPGMFastPlay` and/or `RPGMShrinker`) and install on Android 8.0+ (`arm64-v8a` required for RPGM Shrinker).
2. *(Optional)* Use **RPGM Shrinker** to compress a large PC MV/MZ game folder or `.zip`/`.7z`/`.rar` archive on your phone.
3. Open **RPGM FastPlay**, tap **`＋ Add`**, pick the game folder (or `index.html`), and play!

---

## Building from Source

Both apps build with **Python 3 + JDK 11+ + Android SDK** (no Gradle required):

```bash
# RPGM FastPlay
python rpgm_launcher_app/build_app.py /path/to/android_sdk /path/to/jdk

# RPGM Shrinker
python rpgm_shrinker_app/fetch_libs.py
python rpgm_shrinker_app/build_app.py /path/to/android_sdk /path/to/jdk
```

Set `KEYSTORE_PATH`, `KEYSTORE_PASS`, and `KEY_PASS` environment variables to sign release APKs.

---

## Architecture & Contributing

Each app includes a concise developer / coding-agent guide covering its file map, invariants, and live debugging workflow:
- [rpgm_launcher_app/ARCHITECTURE.md](rpgm_launcher_app/ARCHITECTURE.md)
- [rpgm_shrinker_app/ARCHITECTURE.md](rpgm_shrinker_app/ARCHITECTURE.md)

## Disclaimer & Licenses

- **No games are included.** These tools only run or compress RPG Maker MV/MZ games that you legally own.
- **Why All Files Access (`MANAGE_EXTERNAL_STORAGE`)?** Allows loading and compressing multi-gigabyte game folders directly in `/Download` or `/Games` without duplicating gigabytes into private app storage.
- Source code is MIT-licensed ([FastPlay LICENSE](rpgm_launcher_app/LICENSE), [Shrinker LICENSE](rpgm_shrinker_app/LICENSE)). Prebuilt `RPGMShrinker` APKs bundle third-party binaries covered by [THIRD_PARTY_LICENSES.md](rpgm_shrinker_app/THIRD_PARTY_LICENSES.md).
