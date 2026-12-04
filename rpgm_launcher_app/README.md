# RPGM FastPlay

A lightweight, hardware-accelerated Android launcher for **RPG Maker MV & MZ** games — built as a faster, direct-WebView alternative to JoiPlay for HTML5 RPG Maker titles.

## Features

- **Multi-Game Library & Per-Game Settings:** Add any extracted MV/MZ game folder (or `index.html`), auto-detects title & icon, search/filter, and configure global or per-game settings.
- **Fast Direct-Storage WebView Runtime:**
  - Serves game files directly from `/sdcard` with lazy O(1) case-insensitive path resolution, `Cache-Control` caching, and HTTP `206` Range video seeking.
  - Non-destructive runtime injection (never modifies game files on disk).
  - Portable `save/` folder support (reads/writes `<gameRoot>/save/` directly so saves stay compatible with PC and JoiPlay).
  - Built-in Node.js / NW.js compatibility shim (`fs`, `fs/promises`, `path`, `process`, `util`, `os`, `events`, `assert`, `url`, `stream`, `buffer`, `crypto`, `nw.gui`).
- **Performance & Mobile Fixes:** 60 Hz render cap, half-res lighting + 10s Pixi texture GC, 4,096 px oversized texture frame-copy fix, Opus `LOOPSTART`/`LOOPLENGTH` reader, `.ogg`/`.webm` mobile overrides, Blob-URL video preloader, and touch-to-mouse sync.
- **JoiPlay-Style Custom Keys & Gamepad Overlay:**
  - Collapsible top pull-down bar (`🎮 Pad`, `⚡ Speed`, `💬 Auto`, `📜 Log`, `🧭 Map`, `🛠 Cheats`, `💾 Save`, `🎛 Edit Keys`, `↻ Reload`, `✕ Exit`).
  - Smooth thumb-slide multi-touch D-Pad + customizable action/custom keys with frame-latched taps.
  - Visual drag-and-drop **Edit Keys** mode: add/delete/resize/rename/rebind any keyboard key or macro, sticky toggle mode, live opacity & scale.
  - **Auto-Dialog key:** Cycles speeds (`Slow`, `Med`, `Fast`, `Turbo`) and cancels immediately on `X` / Back.
  - **JoiPlay `gamepad.json` auto-import** + **Copy Key Layout to…** / **Set as Default Key Layout** in each game's `⋮` menu.
- **Universal MV/MZ Cheat Menu:**
  - **⚡ Quick:** God Mode, No Clip (`isDebugThrough`), No Encounters, `1×`–`5×` Speed, Full Recover, Instant Battle Win/Escape, Save Menu, Unstick Cutscene.
  - **💬 Textbox:** Background & text opacity, X/Y offset, scale, Hide Textbox, Instant Text (persisted per game).
  - **📜 History:** Searchable 150-line dialog & choice backlog with 1-tap copy.
  - **🧭 Map:** Current map interactive event radar (`🚪 Transfer`, `🛒 Shop`, `⚔ Battle`, `💬 Dialog`) with 1-tap Warp & Trigger.
  - **👤 Party & Gold**, **🎒 Items/Weapons/Armors**, **🔧 Switches & Variables**, and **🗺 Map Teleport**.

## Scope & Permissions

- **Supported engines:** RPG Maker **MV** and **MZ** (HTML5/JS) only — not XP/VX/VX Ace or Ren'Py.
- **No games included:** You must supply your own legally owned PC game folders.
- **Why All Files Access (`MANAGE_EXTERNAL_STORAGE`)?** Allows RPGM FastPlay to load multi-gigabyte game folders directly from `/Download` or `/Games` and read/write portable `save/` files without duplicating gigabytes into private app storage.

## Build & Contributing

```powershell
python build_app.py <path_to_android_sdk> <path_to_jdk>
```

Outputs `RPGMFastPlay-debug.apk` (or set `KEYSTORE_PATH`, `KEYSTORE_PASS`, and `KEY_PASS` env vars to sign `RPGMFastPlay-release.apk`).

See [ARCHITECTURE.md](ARCHITECTURE.md) for the codebase map, script load order, known RPG Maker/Android gotchas, and live debugging workflow.
