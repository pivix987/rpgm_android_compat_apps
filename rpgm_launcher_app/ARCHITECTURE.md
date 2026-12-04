# RPGM FastPlay — Architecture & Contributor / Agent Guide

This document is written so any developer or coding agent can immediately navigate the codebase, diagnose game-specific issues, and safely ship fixes without re-learning hard-won Android/WebView/RPG Maker quirks.

---

## 1. Repository Map (Zero Gradle, Zero External Libraries)

| File | Responsibility |
| --- | --- |
| `AndroidManifest.xml` | Package `local.rpgm.launcher`, `minSdk 26`, `targetSdk 36`, `MANAGE_EXTERNAL_STORAGE`, `MainActivity` + landscape `GameActivity`. |
| `build_app.py` | Pure-Python APK builder (`aapt2` → `javac --release 11` → `d8` → `zipalign` → `apksigner`). Set `KEYSTORE_PATH`/`KEYSTORE_PASS`/`KEY_PASS` env vars for release signing. |
| `src/.../GameConfig.java` | JSON persistence (`<filesDir>/rpgm_fastplay_db.json`), global & per-game `Settings`, MV/MZ auto-detection (`detectGame`), and JoiPlay `gamepad.json` importer (`importJoiPlayGamepad`). |
| `src/.../MainActivity.java` | Programmatic dark-mode UI: game library list, search/filter, built-in folder picker, Global/Per-Game settings dialog, key-layout transfer, and per-game Error Log viewer. |
| `src/.../GameActivity.java` | Fullscreen hardware-accelerated `WebView` runner, `FastGameClient` (`shouldInterceptRequest`), `LauncherBridge` (`@JavascriptInterface`), and per-session error/404 logger (`<filesDir>/logs/<gameId>.log`). |
| `assets/compat.js` | Node.js / NW.js runtime shim (`fs`, `fs/promises`, `path`, `process`, `util`, `os`, `events`, `assert`, `url`, `stream`, `buffer`, `crypto`, `nw.gui`) wired to `LauncherBridge` + global `error`/`unhandledrejection` capture. |
| `assets/patches.js` | Non-destructive mobile fixes: UI touch shield, `.ogg`/`.webm` mobile overrides, Blob-URL video preloader, 60 Hz render cap, 4,096 px oversized texture frame-copy + VRAM cleanup, half-res lighting + 10s texture GC, Opus loop reader. |
| `assets/cheats.js` | Universal MV/MZ Cheat Menu (`FastPlayCheats`), Auto-Dialog loop, Textbox styling/positioning (`Window_Message`), 150-line Dialog History (`Game_Message.add`), Map Interactions Radar, Unstick Cutscene. |
| `assets/overlay.js` | JoiPlay-style top pull-down bar (`#fp-pull`/`#fp-bar`), multi-touch slide D-Pad, customizable buttons, drag-and-drop **Edit Keys** mode, key tap-latch + failsafe release timer, and live `⚠ Errors` modal. |

---

## 2. Script Injection & Load Order

When `GameActivity` intercepts `https://appassets.androidplatform.net/game/index.html`, it injects runtime scripts **in memory** without modifying any file on disk:

1. **Before the first `<script>` tag:**
   - `window.__launcherConfig = { ... }` (effective settings + `gameId`, `gameTitle`, `engine`)
   - `<script src="/__launcher/compat.js"></script>` (must run *before* `rpg_core.js` / `rmmz_core.js` and modloaders so `window.require`, `Buffer`, `process`, and `nw` exist at parse time)
2. **Right before `</body>`:**
   - `<script src="/__launcher/patches.js"></script>`
   - `<script src="/__launcher/cheats.js"></script>`
   - `<script src="/__launcher/overlay.js"></script>`

All assets under `https://appassets.androidplatform.net/game/...` are served directly from `gameRoot` on `/sdcard` with:
- O(1) exact-case fast path + lazy per-directory lowercase cache (`dirCache`) for Windows-authored games.
- Canonical path containment (`isInsideDir`) so requests and `LauncherBridge` writes cannot escape `gameRoot` or `saveDir`.
- `Cache-Control: public, max-age=3600` and HTTP `206 Partial Content` `Range` streaming for video seeking.
- Automatic `.m4a`↔`.ogg`, `.rpgmvm`→`.rpgmvo`, `.mp4`↔`.webm` fallback if a requested media extension is absent.

---

## 3. Critical Invariants & Hard-Won Gotchas (Do Not Break!)

1. **NEVER call `URLDecoder.decode()` on `Uri.getPath()`:**
   - Android's `Uri.getPath()` is *already* percent-decoded. Calling `URLDecoder.decode()` a second time converts literal `+` characters in filenames (e.g. `img/animations/+Strike01.rpgmvp`) into spaces, causing 404 hangs.
2. **Preserve trailing slashes in `compat.js` `path.normalize()` / `path.join()`:**
   - Real Node.js keeps trailing `/` (`path.join('img', 'system', '') === 'img/system/'`). Stripping it causes plugins doing `folder + filename` to request `img/systemWave_A.png` and hang `Scene_Boot`.
3. **Throw `MODULE_NOT_FOUND` for unknown `require()` modules:**
   - Plugins like `OrangeGreenworks.js` (Steamworks) or Discord RPC wrap `require('./greenworks')` in `try { ... } catch` expecting Node's `MODULE_NOT_FOUND`. Returning `{}` breaks their `try/catch` and crashes on `.initAPI()`.
4. **Never call hooked `console.warn` inside `window.require()`:**
   - Plugins like `DhoomConsoleSaver.js` hook `console.warn` and call `require(...)` inside their logger, causing infinite recursion (`RangeError: Maximum call stack size exceeded`). Always use the captured `nativeWarn`.
5. **Shield overlay DOM from RPG Maker's `document` `touchstart`:**
   - RPG Maker MV calls `event.preventDefault()` on `document` `touchstart`, which suppresses `click` events on mobile WebView. `patches.js` stops propagation at `document.body` for `#fp-*` / `.fp-modal-bg` / `#cheat-modal` elements, and `#fp-pull` listens on both `touchend` and `click`.
6. **Prevent double-patching with `joiplay_patches.js`:**
   - Games shrunk by RPGM Shrinker may have `js/plugins/joiplay_patches.js` registered. `patches.js` sets `window.__rpgmShrinkerPatches = true` so `joiplay_patches.js` automatically skips itself inside FastPlay.
7. **Hook `Game_Player.prototype.isDebugThrough` (NOT `isThrough`) for No Clip:**
   - Cutscenes/plugins/saves read `isThrough()` and write it back into `$gamePlayer._through`, permanently baking wall-walk into save files. `isDebugThrough` is RPG Maker's native wall-walk hook and never mutates `_through`.
8. **Always keep a `setTimeout` failsafe on virtual key release:**
   - Game plugins frequently overwrite `Input.update`. Relying solely on an `Input.update` frame counter to clear a tap latch will leave keys stuck down (e.g., auto-skipping dialog).

---

## 4. Fast Build, Verify & Debug Workflow

### Syntax-check & Build
```powershell
node --check assets\compat.js; node --check assets\patches.js; node --check assets\cheats.js; node --check assets\overlay.js
python build_app.py <android_sdk> <jdk_home>
adb install -r RPGMFastPlay-debug.apk
```

### Live Debugging a Game on Phone
1. **Without a PC:** Open the top `▾` bar → **`⚠ Errors`** (or in the Library: `⋮` → **`⚠ View Last Error Log`**) to see uncaught JS stack traces, missing `require()` modules, and 404 file paths.
2. **With USB ADB (`logcat`):**
   ```powershell
   adb logcat -d -s FastPlayJS:I AndroidRuntime:E
   ```
3. **With Chrome DevTools (CDP):**
   - Enable **WebView DevTools debugging** in Settings, launch the game, find the PID (`adb shell ps -A | grep local.rpgm.launcher`), then:
   ```powershell
   adb forward tcp:9229 localabstract:webview_devtools_remote_<PID>
   ```
   Open `chrome://inspect` or query `http://127.0.0.1:9229/json` to inspect `SceneManager._scene`, `ImageManager.cache._loadingBitmaps`, `$gameMap._interpreter`, etc.
