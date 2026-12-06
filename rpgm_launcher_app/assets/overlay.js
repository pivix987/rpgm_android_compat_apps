//=============================================================================
// RPGM FastPlay — JoiPlay-style Top Pull-Down Bar + Customizable Touch Gamepad
// Supports:
//   - Collapsible top bar (Gamepad, Speed, Cheats, Save, Edit Keys, Reload, Exit)
//   - Multi-touch slide D-Pad + customizable action/custom keys
//   - Drag-and-drop Edit Layout mode: move any key, resize, rename, rebind to
//     any keyboard key OR macro, toggle sticky hold mode, add/delete keys
//   - Per-game layout persistence via LauncherBridge
//=============================================================================
(function () {
    'use strict';
    if (window.__fastPlayOverlay) return;
    window.__fastPlayOverlay = true;

    var cfg = window.__launcherConfig || {};
    var bridge = window.LauncherBridge || null;

    //---------------------------------------------------------- Key Catalog
    var KEY_CATALOG = [
        // RPG Maker standard keys
        { id: 'ok',       label: 'Z',     name: 'Z / Enter (Confirm)',     keyCode: 90,  key: 'z',         rpgm: 'ok' },
        { id: 'escape',   label: 'X',     name: 'X / Esc (Cancel / Menu)', keyCode: 88,  key: 'x',         rpgm: 'escape' },
        { id: 'shift',    label: 'Shift', name: 'Shift (Dash / Run)',      keyCode: 16,  key: 'Shift',     rpgm: 'shift' },
        { id: 'control',  label: 'Ctrl',  name: 'Ctrl (Skip / Pass)',      keyCode: 17,  key: 'Control',   rpgm: 'control' },
        { id: 'pageup',   label: 'Q',     name: 'Q / PageUp',              keyCode: 81,  key: 'q',         rpgm: 'pageup' },
        { id: 'pagedown', label: 'W',     name: 'W / PageDown',            keyCode: 87,  key: 'w',         rpgm: 'pagedown' },
        { id: 'tab',      label: 'Tab',   name: 'Tab',                     keyCode: 9,   key: 'Tab',       rpgm: 'tab' },
        { id: 'space',    label: 'Spc',   name: 'Space',                   keyCode: 32,  key: ' ',         rpgm: 'ok' },
        { id: 'alt',      label: 'Alt',   name: 'Alt',                     keyCode: 18,  key: 'Alt',       rpgm: null },
        // Letters & numbers commonly used by plugins
        { id: 'k_a', label: 'A', name: 'Key A', keyCode: 65, key: 'a', rpgm: null },
        { id: 'k_s', label: 'S', name: 'Key S', keyCode: 83, key: 's', rpgm: null },
        { id: 'k_d', label: 'D', name: 'Key D', keyCode: 68, key: 'd', rpgm: null },
        { id: 'k_e', label: 'E', name: 'Key E', keyCode: 69, key: 'e', rpgm: null },
        { id: 'k_f', label: 'F', name: 'Key F', keyCode: 70, key: 'f', rpgm: null },
        { id: 'k_c', label: 'C', name: 'Key C', keyCode: 67, key: 'c', rpgm: null },
        { id: 'k_v', label: 'V', name: 'Key V', keyCode: 86, key: 'v', rpgm: null },
        { id: 'k_r', label: 'R', name: 'Key R', keyCode: 82, key: 'r', rpgm: null },
        { id: 'k_t', label: 'T', name: 'Key T', keyCode: 84, key: 't', rpgm: null },
        { id: 'k_h', label: 'H', name: 'Key H', keyCode: 72, key: 'h', rpgm: null },
        { id: 'k_m', label: 'M', name: 'Key M', keyCode: 77, key: 'm', rpgm: null },
        { id: 'k_1', label: '1', name: 'Key 1', keyCode: 49, key: '1', rpgm: null },
        { id: 'k_2', label: '2', name: 'Key 2', keyCode: 50, key: '2', rpgm: null },
        { id: 'k_3', label: '3', name: 'Key 3', keyCode: 51, key: '3', rpgm: null },
        { id: 'k_4', label: '4', name: 'Key 4', keyCode: 52, key: '4', rpgm: null },
        { id: 'f1',  label: 'F1', name: 'F1',   keyCode: 112, key: 'F1', rpgm: null },
        { id: 'f2',  label: 'F2', name: 'F2 (FPS)', keyCode: 113, key: 'F2', rpgm: null },
        { id: 'f5',  label: 'F5', name: 'F5',   keyCode: 116, key: 'F5', rpgm: null },
        { id: 'f8',  label: 'F8', name: 'F8',   keyCode: 119, key: 'F8', rpgm: null },
        { id: 'f9',  label: 'F9', name: 'F9 (Debug)', keyCode: 120, key: 'F9', rpgm: 'debug' },
        // Special macros
        { id: 'macro_auto',    label: 'Auto',   name: '★ Auto Dialog (Cycle Speed)', macro: 'auto' },
        { id: 'macro_history', label: 'Log',    name: '★ Dialog History (Backlog)',  macro: 'history' },
        { id: 'macro_map',     label: 'Map',    name: '★ Map Interactions Radar',    macro: 'map' },
        { id: 'macro_hidebox', label: 'Hide',   name: '★ Hide / Show Textbox',       macro: 'hidebox' },
        { id: 'macro_unstick', label: 'Fix',    name: '★ Unstick Cutscene / Route',  macro: 'unstick' },
        { id: 'macro_cheats',  label: 'Cheats', name: '★ Open Cheat Menu',           macro: 'cheats' },
        { id: 'macro_move',    label: 'Move',   name: '★ Cycle Move Speed',          macro: 'move' },
        { id: 'macro_speed',   label: '2x',     name: '★ Cycle Game Speed',          macro: 'speed' },
        { id: 'macro_save',    label: 'Save',   name: '★ Open Save Menu',            macro: 'save' },
        { id: 'macro_qsave',   label: 'QSave',  name: '★ 1-Tap Quick Save',          macro: 'qsave' },
        { id: 'macro_qload',   label: 'QLoad',  name: '★ 1-Tap Quick Load',          macro: 'qload' },
        { id: 'macro_rewind',  label: '⏪',     name: '★ Rewind (Before Dialog/Choice)', macro: 'rewind' },
        { id: 'macro_snap',    label: 'Snap',   name: '★ Snapshot Vars/Switches',    macro: 'snap' },
        { id: 'macro_heal',    label: 'Heal',   name: '★ Full Party Recover',        macro: 'heal' },
        { id: 'macro_endturn', label: 'End',    name: '★ End Turn (Battle)',         macro: 'endturn' },
        { id: 'macro_win',     label: 'Win',    name: '★ Instant Battle Win',        macro: 'win' }
    ];

    function findCatalog(id) {
        for (var i = 0; i < KEY_CATALOG.length; i++) {
            if (KEY_CATALOG[i].id === id) return KEY_CATALOG[i];
        }
        return KEY_CATALOG[0];
    }

    //---------------------------------------------------------- Default Layout
    // Coordinates are percentages of viewport width (x: 0..100) and height (y: 0..100)
    function defaultLayout() {
        return {
            visible: cfg.showGamepad !== false,
            opacity: cfg.gamepadOpacity || 65,
            scale: cfg.gamepadScale || 100,
            dpad: { x: 11, y: 74, visible: true },
            buttons: [
                { uid: 'b_ok',    action: 'ok',       label: 'Z',     x: 91, y: 79, size: 58, toggle: false },
                { uid: 'b_esc',   action: 'escape',   label: 'X',     x: 82, y: 84, size: 54, toggle: false },
                { uid: 'b_shift', action: 'shift',    label: 'Shift', x: 89, y: 63, size: 48, toggle: false },
                { uid: 'b_ctrl',  action: 'control',    label: 'Ctrl',  x: 79, y: 68, size: 46, toggle: false },
                { uid: 'b_auto',  action: 'macro_auto', label: 'Auto',  x: 70, y: 84, size: 46, toggle: false },
                { uid: 'b_q',     action: 'pageup',     label: 'Q',     x: 7,  y: 44, size: 44, toggle: false },
                { uid: 'b_w',     action: 'pagedown', label: 'W',     x: 93, y: 44, size: 44, toggle: false }
            ]
        };
    }

    var layout = defaultLayout();
    (function loadSavedLayout() {
        try {
            var raw = bridge && bridge.getOverlayLayout ? bridge.getOverlayLayout() : '';
            if (raw) {
                var parsed = JSON.parse(raw);
                if (parsed && parsed.dpad && Array.isArray(parsed.buttons)) {
                    layout = parsed;
                }
            }
        } catch (e) {}
    })();

    function persistLayout() {
        try {
            if (bridge && bridge.saveOverlayLayout) {
                bridge.saveOverlayLayout(JSON.stringify(layout));
            }
        } catch (e) {}
    }

    //---------------------------------------------------------- Input Engine + Tap Latch
    var heldKeys = {};
    var latchedUntilUpdate = {};
    var toggledButtons = {};

    function sendKeyEvent(type, entry) {
        try {
            var ev = new KeyboardEvent(type, {
                key: entry.key || '',
                keyCode: entry.keyCode || 0,
                which: entry.keyCode || 0,
                bubbles: true,
                cancelable: true
            });
            try {
                Object.defineProperty(ev, 'keyCode', { get: function () { return entry.keyCode || 0; } });
                Object.defineProperty(ev, 'which', { get: function () { return entry.keyCode || 0; } });
            } catch (e2) {}
            document.dispatchEvent(ev);
        } catch (e) {}
    }

    function pressVirtualKey(entry) {
        if (!entry) return;
        // Pressing X / Escape collapses the top dropdown bar if it's open, and cancels Auto-Dialog
        if (entry.id === 'escape' || entry.rpgm === 'escape') {
            if (barOpen) {
                setBarOpen(false);
                return;
            }
            if (window.FastPlayCheats && FastPlayCheats.cancelAuto && FastPlayCheats.cancelAuto()) {
                toast('Auto-Dialog: OFF');
            }
        }
        if (entry.macro) {
            runMacro(entry.macro);
            return;
        }
        var name = entry.rpgm || (window.Input && Input.keyMapper && Input.keyMapper[entry.keyCode]);
        // Clear stale touch/mouse hover coordinates when using D-Pad so mouse-hover menu plugins
        // don't snap the cursor back to the previously hovered dialog choice!
        if (name === 'up' || name === 'down' || name === 'left' || name === 'right') {
            if (window.TouchInput) {
                TouchInput._mouseX = -9999;
                TouchInput._mouseY = -9999;
            }
        }
        if (name && window.Input && Input._currentState) {
            Input._currentState[name] = true;
            heldKeys[name] = (heldKeys[name] || 0) + 1;
            latchedUntilUpdate[name] = 1; // survive at least 1 Input.update frame
        }
        sendKeyEvent('keydown', entry);
    }

    function releaseVirtualKey(entry) {
        if (!entry || entry.macro) return;
        var name = entry.rpgm || (window.Input && Input.keyMapper && Input.keyMapper[entry.keyCode]);
        if (name && window.Input && Input._currentState) {
            heldKeys[name] = Math.max(0, (heldKeys[name] || 1) - 1);
            if (heldKeys[name] === 0) {
                if (!(latchedUntilUpdate[name] > 0)) {
                    Input._currentState[name] = false;
                    sendKeyEvent('keyup', entry);
                } else {
                    // Wait one tick so the tap registers cleanly, then release once
                    setTimeout(function () {
                        if (!(heldKeys[name] > 0) && window.Input && Input._currentState) {
                            latchedUntilUpdate[name] = 0;
                            Input._currentState[name] = false;
                            sendKeyEvent('keyup', entry);
                        }
                    }, 35);
                }
            }
        } else {
            sendKeyEvent('keyup', entry);
        }
    }

    function setDirState(dir, down) {
        var codes = { up: [38, 'ArrowUp'], down: [40, 'ArrowDown'], left: [37, 'ArrowLeft'], right: [39, 'ArrowRight'] };
        var c = codes[dir];
        if (!c) return;
        var entry = { keyCode: c[0], key: c[1], rpgm: dir };
        if (down) pressVirtualKey(entry);
        else releaseVirtualKey(entry);
    }

    // Hook Input.update so quick taps never get missed between frames
    var hookInputTimer = setInterval(function () {
        if (window.Input && Input.update && !Input.__fpLatchHooked) {
            Input.__fpLatchHooked = true;
            var origUpdate = Input.update;
            Input.update = function () {
                origUpdate.apply(this, arguments);
                for (var k in latchedUntilUpdate) {
                    if (latchedUntilUpdate[k] > 0) {
                        latchedUntilUpdate[k]--;
                        if (latchedUntilUpdate[k] === 0 && !(heldKeys[k] > 0)) {
                            Input._currentState[k] = false;
                        }
                    }
                }
            };
            clearInterval(hookInputTimer);
        }
    }, 300);

    function runMacro(macro) {
        if (macro === 'auto') {
            if (window.FastPlayCheats && FastPlayCheats.cycleAuto) {
                var m = FastPlayCheats.cycleAuto();
                toast('Auto-Dialog: ' + m.label + (m.ms ? (' (' + (m.ms / 1000) + 's)') : ''));
            }
        } else if (macro === 'history') {
            if (window.FastPlayCheats && FastPlayCheats.openTab) FastPlayCheats.openTab('history');
        } else if (macro === 'map') {
            if (window.FastPlayCheats && FastPlayCheats.openTab) FastPlayCheats.openTab('map');
        } else if (macro === 'unstick') {
            if (window.FastPlayCheats && FastPlayCheats.unstickCutscene) FastPlayCheats.unstickCutscene();
        } else if (macro === 'hidebox') {
            if (window.FastPlayCheats && FastPlayCheats.toggleHideBox) {
                var hidden = FastPlayCheats.toggleHideBox();
                toast(hidden ? 'Textbox hidden' : 'Textbox shown');
            }
        } else if (macro === 'cheats') {
            if (window.FastPlayCheats) window.FastPlayCheats.toggle();
            else toast('Cheat menu disabled in settings');
        } else if (macro === 'move') {
            if (window.FastPlayCheats && FastPlayCheats.cycleMoveSpeed) {
                var mm = FastPlayCheats.cycleMoveSpeed();
                toast('Move Speed: ' + mm.label);
            }
        } else if (macro === 'speed') {
            cycleSpeed();
        } else if (macro === 'save') {
            if (window.SceneManager && window.Scene_Save) {
                SceneManager.push(Scene_Save);
                toast('Opened Save Menu');
            }
        } else if (macro === 'qsave') {
            if (window.FastPlayCheats && FastPlayCheats.quickSave) FastPlayCheats.quickSave();
        } else if (macro === 'qload') {
            if (window.FastPlayCheats && FastPlayCheats.quickLoad) FastPlayCheats.quickLoad();
        } else if (macro === 'rewind') {
            if (window.FastPlayCheats && FastPlayCheats.rewind) FastPlayCheats.rewind();
        } else if (macro === 'snap') {
            if (window.FastPlayCheats && FastPlayCheats.takeVarSnapshot) FastPlayCheats.takeVarSnapshot();
        } else if (macro === 'heal') {
            if (window.FastPlayCheats) window.FastPlayCheats.recoverParty();
        } else if (macro === 'endturn') {
            if (window.FastPlayCheats && FastPlayCheats.endTurn) FastPlayCheats.endTurn();
        } else if (macro === 'win') {
            if (window.FastPlayCheats) window.FastPlayCheats.battleVictory();
        }
    }

    //---------------------------------------------------------- Speed Control
    var SPEEDS = [1, 1.5, 2, 3, 5];
    var speedIdx = 0;
    var speedBtnEl = null;
    var autoBarBtnEl = null;
    window.FastPlayOverlay = { toast: toast };

    function cycleSpeed() {
        speedIdx = (speedIdx + 1) % SPEEDS.length;
        var mult = SPEEDS[speedIdx];
        if (window.FastPlayCheats && window.FastPlayCheats.setSpeed) {
            window.FastPlayCheats.setSpeed(mult);
        }
        if (speedBtnEl) speedBtnEl.textContent = '⚡ ' + mult + '×';
        toast('Speed: ' + mult + '×');
    }

    //---------------------------------------------------------- Toast Helper
    var toastEl = null;
    var toastTimer = null;
    function toast(msg) {
        if (!toastEl) {
            toastEl = document.createElement('div');
            toastEl.style.cssText = 'position:fixed;bottom:16px;left:50%;transform:translateX(-50%);'
                + 'background:rgba(15,18,28,0.92);color:#eceff4;border:1px solid #4f9be8;'
                + 'padding:7px 14px;border-radius:16px;font:600 13px sans-serif;z-index:2147483646;'
                + 'pointer-events:none;transition:opacity .2s;';
            document.body.appendChild(toastEl);
        }
        toastEl.textContent = msg;
        toastEl.style.opacity = '1';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { toastEl.style.opacity = '0'; }, 1600);
    }

    //---------------------------------------------------------- DOM Overlay
    var editMode = false;
    var barOpen = false;
    var padLayer = null;
    var topBar = null;
    var pullTab = null;
    var editBanner = null;

    function buildOverlay() {
        if (!document.body) {
            setTimeout(buildOverlay, 100);
            return;
        }

        // Styles
        var st = document.createElement('style');
        st.textContent =
            '#fp-pull{position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:2147483640;'
            + 'background:rgba(16,21,34,0.84);backdrop-filter:blur(8px);color:#e2ebff;border:1px solid rgba(110,145,210,0.65);'
            + 'border-top:none;border-radius:0 0 14px 14px;padding:6px 26px;font:700 16px sans-serif;'
            + 'touch-action:manipulation;user-select:none;cursor:pointer;pointer-events:auto;box-shadow:0 4px 14px rgba(0,0,0,0.45);}'
            + '#fp-bar{position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:2147483641;'
            + 'display:none;flex-wrap:nowrap;gap:5px;align-items:center;padding:6px 10px;'
            + 'background:rgba(14,18,30,0.92);backdrop-filter:blur(10px);border:1px solid #354669;border-top:none;'
            + 'border-radius:0 0 14px 14px;box-shadow:0 8px 24px rgba(0,0,0,0.65);max-width:98vw;overflow-x:auto;}'
            + '#fp-bar button{background:#25314b;color:#eef2fa;border:1px solid #3d5178;border-radius:8px;'
            + 'padding:6px 10px;font:600 12px sans-serif;white-space:nowrap;touch-action:manipulation;}'
            + '#fp-bar button.danger{background:#7d2633;border-color:#b23b4b;}'
            + '#fp-bar button.accent{background:#2a609e;border-color:#4f9be8;}'
            + '#fp-pad{position:fixed;inset:0;z-index:2147483630;pointer-events:none;user-select:none;touch-action:none;}'
            + '.fp-btn{position:fixed;transform:translate(-50%,-50%);border-radius:50%;pointer-events:auto;'
            + 'display:flex;align-items:center;justify-content:center;color:#fff;font:700 13px sans-serif;'
            + 'background:radial-gradient(circle at 35% 30%,rgba(65,86,128,0.88),rgba(22,28,44,0.88));'
            + 'border:2px solid rgba(130,165,225,0.65);box-shadow:0 3px 10px rgba(0,0,0,0.45);'
            + 'touch-action:none;user-select:none;}'
            + '.fp-btn.active{background:rgba(79,155,232,0.92);border-color:#fff;transform:translate(-50%,-50%) scale(0.93);}'
            + '.fp-btn.toggled{background:rgba(46,155,95,0.92);border-color:#a8f5c7;}'
            + '.fp-btn.editing{border:2px dashed #ffd166 !important;box-shadow:0 0 0 3px rgba(255,209,102,0.3);}'
            + '#fp-dpad{position:fixed;transform:translate(-50%,-50%);pointer-events:auto;touch-action:none;'
            + 'border-radius:50%;background:radial-gradient(circle,rgba(79,155,232,0.16) 0%,rgba(20,26,40,0.62) 48%,rgba(14,18,30,0.72) 100%);'
            + 'border:2px solid rgba(130,165,225,0.55);box-shadow:0 4px 14px rgba(0,0,0,0.45);}'
            + '#fp-dpad.editing{border:2px dashed #ffd166 !important;}'
            + '.fp-darrow{position:absolute;display:flex;align-items:center;justify-content:center;'
            + 'color:rgba(230,240,255,0.85);font:700 16px sans-serif;pointer-events:none;}'
            + '.fp-darrow.on{color:#4f9be8;text-shadow:0 0 8px #4f9be8;}'
            + '#fp-editbar{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483645;'
            + 'display:none;flex-wrap:wrap;gap:6px;align-items:center;justify-content:center;padding:8px 12px;'
            + 'background:rgba(15,19,30,0.96);border:2px solid #ffd166;border-radius:12px;color:#fff;'
            + 'font:600 12px sans-serif;max-width:96vw;}'
            + '#fp-editbar button{background:#2d3d5e;color:#fff;border:1px solid #536fa3;border-radius:7px;padding:5px 10px;font:600 12px sans-serif;}'
            + '#fp-editbar button.ok{background:#2e8b57;border-color:#4fd18b;}'
            + '.fp-modal-bg{position:fixed;inset:0;background:rgba(0,0,0,0.72);z-index:2147483647;'
            + 'display:flex;align-items:center;justify-content:center;}'
            + '.fp-modal{background:#171d2c;color:#eceff4;border:1px solid #3a4c73;border-radius:14px;'
            + 'padding:14px;width:min(360px,92vw);max-height:86vh;overflow-y:auto;font:13px sans-serif;}'
            + '.fp-modal label{display:block;color:#9ab0d6;margin:8px 0 3px;font-weight:600;font-size:12px;}'
            + '.fp-modal input,.fp-modal select{width:100%;box-sizing:border-box;background:#0e121c;color:#fff;'
            + 'border:1px solid #35476b;border-radius:7px;padding:7px 9px;font-size:13px;}'
            + '.fp-modal .row{display:flex;gap:8px;margin-top:12px;}'
            + '.fp-modal .row button{flex:1;padding:9px;border-radius:8px;border:none;color:#fff;font-weight:700;}';
        document.head.appendChild(st);

        // Pull tab (handle both touchend and click so RPG Maker's touch handler can never swallow it)
        var pullBaseOpacity = (cfg.pullTabOpacity !== undefined) ? Math.max(0, Math.min(1, cfg.pullTabOpacity / 100)) : 0.85;
        pullTab = document.createElement('div');
        pullTab.id = 'fp-pull';
        pullTab.textContent = '▾';
        pullTab.style.opacity = String(pullBaseOpacity);
        var lastPullMs = 0;
        var openBarNow = function (e) {
            if (e.cancelable) e.preventDefault();
            e.stopPropagation();
            var now = Date.now();
            if (now - lastPullMs < 250) return;
            lastPullMs = now;
            setBarOpen(true);
        };
        pullTab.addEventListener('touchstart', function (e) { e.stopPropagation(); }, { passive: true });
        pullTab.addEventListener('touchend', openBarNow, { passive: false });
        pullTab.addEventListener('click', openBarNow);
        document.body.appendChild(pullTab);

        // Top quick bar
        topBar = document.createElement('div');
        topBar.id = 'fp-bar';
        addBarBtn('▲', '', function () { setBarOpen(false); });
        addBarBtn('🎮 Pad', '', function () {
            layout.visible = !layout.visible;
            persistLayout();
            renderPad();
            toast(layout.visible ? 'Gamepad shown' : 'Gamepad hidden');
        });
        var moveBarBtn = addBarBtn('👟 Move: 1×', '', function () { runMacro('move'); });
        autoBarBtnEl = addBarBtn('💬 Auto: OFF', '', function () { runMacro('auto'); });
        if (cfg.enableCheats !== false) {
            addBarBtn('📜 Log', '', function () { setBarOpen(false); runMacro('history'); });
            addBarBtn('🧭 Map', '', function () { setBarOpen(false); runMacro('map'); });
            addBarBtn('🛠 Cheats', 'accent', function () {
                setBarOpen(false);
                if (window.FastPlayCheats) window.FastPlayCheats.toggle();
            });
        }
        addBarBtn('💾 QSave', '', function () { setBarOpen(false); runMacro('qsave'); });
        addBarBtn('📂 QLoad', '', function () { setBarOpen(false); runMacro('qload'); });
        addBarBtn('⏪ Back', '', function () { setBarOpen(false); runMacro('rewind'); });
        addBarBtn('🎛 Edit Keys', '', function () { setBarOpen(false); enterEditMode(); });
        var errBarBtn = addBarBtn('⚠ Errors', '', function () { setBarOpen(false); openErrorLogModal(); });
        addBarBtn('⏻ Reload/Quit', 'danger', function () {
            setBarOpen(false);
            openReloadQuitModal();
        });
        document.body.appendChild(topBar);

        // Live error count badge only inside the expanded top dropdown bar (keeps collapsed ▾ clean)
        setInterval(function () {
            if (!errBarBtn || !bridge || !bridge.getErrorCount) return;
            var cnt = bridge.getErrorCount();
            if (cnt > 0) {
                errBarBtn.textContent = '⚠ Errors (' + cnt + ')';
                errBarBtn.className = 'danger';
            } else {
                errBarBtn.textContent = '⚠ Errors';
                errBarBtn.className = '';
            }
        }, 1500);

        // Edit Mode Banner
        editBanner = document.createElement('div');
        editBanner.id = 'fp-editbar';
        editBanner.innerHTML = '<span>Drag to move • Tap key to edit</span>';
        var addKeyBtn = document.createElement('button');
        addKeyBtn.textContent = '＋ Add Key';
        addKeyBtn.onclick = function () { openKeyEditor(null); };
        var dpadToggleBtn = document.createElement('button');
        dpadToggleBtn.textContent = 'D-Pad On/Off';
        dpadToggleBtn.onclick = function () { layout.dpad.visible = !layout.dpad.visible; renderPad(); };
        var opRange = document.createElement('input');
        opRange.type = 'range'; opRange.min = 20; opRange.max = 100; opRange.value = layout.opacity;
        opRange.style.width = '72px';
        opRange.title = 'Opacity';
        opRange.oninput = function () { layout.opacity = Number(opRange.value); applyPadStyle(); };
        var scRange = document.createElement('input');
        scRange.type = 'range'; scRange.min = 70; scRange.max = 140; scRange.value = layout.scale;
        scRange.style.width = '72px';
        scRange.title = 'Scale';
        scRange.oninput = function () { layout.scale = Number(scRange.value); renderPad(); };
        var resetBtn = document.createElement('button');
        resetBtn.textContent = 'Reset';
        resetBtn.onclick = function () { layout = defaultLayout(); opRange.value = layout.opacity; scRange.value = layout.scale; renderPad(); };
        var doneBtn = document.createElement('button');
        doneBtn.textContent = '✓ Done';
        doneBtn.className = 'ok';
        doneBtn.onclick = exitEditMode;
        editBanner.appendChild(addKeyBtn);
        editBanner.appendChild(dpadToggleBtn);
        editBanner.appendChild(document.createTextNode('Op:'));
        editBanner.appendChild(opRange);
        editBanner.appendChild(document.createTextNode('Sz:'));
        editBanner.appendChild(scRange);
        editBanner.appendChild(resetBtn);
        editBanner.appendChild(doneBtn);
        document.body.appendChild(editBanner);

        // Gamepad Layer
        padLayer = document.createElement('div');
        padLayer.id = 'fp-pad';
        document.body.appendChild(padLayer);

        if (window.FastPlayCheats && FastPlayCheats.onAutoChange) {
            FastPlayCheats.onAutoChange(function (idx, mode) {
                if (autoBarBtnEl) {
                    autoBarBtnEl.textContent = '💬 Auto: ' + mode.label;
                    autoBarBtnEl.className = idx > 0 ? 'accent' : '';
                }
                renderPad();
            });
        }
        if (window.FastPlayCheats && FastPlayCheats.onMoveChange) {
            FastPlayCheats.onMoveChange(function (idx, mode) {
                if (moveBarBtn) {
                    moveBarBtn.textContent = '👟 Move: ' + mode.label;
                    moveBarBtn.className = idx > 0 ? 'accent' : '';
                }
            });
        }

        renderPad();
    }

    function addBarBtn(label, cls, fn) {
        var b = document.createElement('button');
        b.textContent = label;
        if (cls) b.className = cls;
        b.addEventListener('click', function (e) { e.stopPropagation(); fn(); });
        topBar.appendChild(b);
        return b;
    }

    function setBarOpen(open) {
        barOpen = open;
        topBar.style.display = open ? 'flex' : 'none';
        pullTab.style.display = open ? 'none' : 'block';
    }

    function enterEditMode() {
        editMode = true;
        layout.visible = true;
        pullTab.style.display = 'none';
        topBar.style.display = 'none';
        editBanner.style.display = 'flex';
        renderPad();
    }

    function exitEditMode() {
        editMode = false;
        editBanner.style.display = 'none';
        pullTab.style.display = 'block';
        persistLayout();
        renderPad();
        toast('Key layout saved');
    }

    function applyPadStyle() {
        if (!padLayer) return;
        padLayer.style.display = (layout.visible || editMode) ? 'block' : 'none';
        padLayer.style.opacity = String(Math.max(0.2, Math.min(1, (layout.opacity || 65) / 100)));
    }

    function renderPad() {
        if (!padLayer) return;
        padLayer.innerHTML = '';
        applyPadStyle();
        var scale = (layout.scale || 100) / 100;

        // 1. D-Pad
        if (layout.dpad && layout.dpad.visible !== false) {
            var dSize = Math.round(134 * scale);
            var dp = document.createElement('div');
            dp.id = 'fp-dpad';
            if (editMode) dp.className = 'editing';
            dp.style.width = dSize + 'px';
            dp.style.height = dSize + 'px';
            dp.style.left = layout.dpad.x + '%';
            dp.style.top = layout.dpad.y + '%';

            var arrows = {
                up:    makeArrow('▲', 'top:6px;left:0;right:0;height:32%;'),
                down:  makeArrow('▼', 'bottom:6px;left:0;right:0;height:32%;'),
                left:  makeArrow('◀', 'left:6px;top:0;bottom:0;width:32%;'),
                right: makeArrow('▶', 'right:6px;top:0;bottom:0;width:32%;')
            };
            dp.appendChild(arrows.up);
            dp.appendChild(arrows.down);
            dp.appendChild(arrows.left);
            dp.appendChild(arrows.right);

            if (editMode) {
                attachDrag(dp, function (nx, ny) {
                    layout.dpad.x = nx;
                    layout.dpad.y = ny;
                }, null);
            } else {
                attachDpadTouch(dp, arrows);
            }
            padLayer.appendChild(dp);
        }

        // 2. Action & Custom Buttons
        var curAuto = (window.FastPlayCheats && FastPlayCheats.getAutoMode) ? FastPlayCheats.getAutoMode() : { label: 'OFF', ms: 0 };
        for (var i = 0; i < layout.buttons.length; i++) {
            (function (btnCfg) {
                var isAutoActive = (btnCfg.action === 'macro_auto' && curAuto.ms > 0);
                var el = document.createElement('div');
                el.className = 'fp-btn' + (editMode ? ' editing' : '')
                    + ((toggledButtons[btnCfg.uid] || isAutoActive) ? ' toggled' : '');
                var sz = Math.round((btnCfg.size || 50) * scale);
                el.style.width = sz + 'px';
                el.style.height = sz + 'px';
                el.style.left = btnCfg.x + '%';
                el.style.top = btnCfg.y + '%';
                el.style.fontSize = Math.max(10, Math.round(sz * 0.25)) + 'px';
                el.textContent = isAutoActive ? curAuto.label : (btnCfg.label || findCatalog(btnCfg.action).label);

                if (editMode) {
                    attachDrag(el, function (nx, ny) {
                        btnCfg.x = nx;
                        btnCfg.y = ny;
                    }, function () {
                        openKeyEditor(btnCfg);
                    });
                } else {
                    attachButtonTouch(el, btnCfg);
                }
                padLayer.appendChild(el);
            })(layout.buttons[i]);
        }
    }

    function makeArrow(ch, css) {
        var d = document.createElement('div');
        d.className = 'fp-darrow';
        d.style.cssText = css;
        d.textContent = ch;
        return d;
    }

    //---------------------------------------------------------- D-Pad Multi-touch Slide
    function attachDpadTouch(dp, arrows) {
        var activeDirs = { up: false, down: false, left: false, right: false };
        var touchId = null;

        function updateFromPoint(cx, cy) {
            var r = dp.getBoundingClientRect();
            var dx = cx - (r.left + r.width / 2);
            var dy = cy - (r.top + r.height / 2);
            var dead = r.width * 0.16;
            var next = { up: false, down: false, left: false, right: false };
            if (Math.hypot(dx, dy) > dead) {
                // Use strict 4-way cardinal directions so tapping Up/Down in menus or choice boxes
                // never accidentally fires Left/Right too.
                if (Math.abs(dx) > Math.abs(dy)) {
                    if (dx < 0) next.left = true; else next.right = true;
                } else {
                    if (dy < 0) next.up = true; else next.down = true;
                }
            }
            ['up', 'down', 'left', 'right'].forEach(function (dir) {
                if (next[dir] !== activeDirs[dir]) {
                    activeDirs[dir] = next[dir];
                    setDirState(dir, next[dir]);
                    arrows[dir].classList.toggle('on', next[dir]);
                }
            });
        }

        function clearAll() {
            touchId = null;
            ['up', 'down', 'left', 'right'].forEach(function (dir) {
                if (activeDirs[dir]) {
                    activeDirs[dir] = false;
                    setDirState(dir, false);
                    arrows[dir].classList.remove('on');
                }
            });
        }

        dp.addEventListener('touchstart', function (e) {
            e.preventDefault(); e.stopPropagation();
            if (touchId === null && e.changedTouches.length > 0) {
                var t = e.changedTouches[0];
                touchId = t.identifier;
                updateFromPoint(t.clientX, t.clientY);
            }
        }, { passive: false });

        dp.addEventListener('touchmove', function (e) {
            e.preventDefault(); e.stopPropagation();
            for (var i = 0; i < e.changedTouches.length; i++) {
                if (e.changedTouches[i].identifier === touchId) {
                    updateFromPoint(e.changedTouches[i].clientX, e.changedTouches[i].clientY);
                    break;
                }
            }
        }, { passive: false });

        dp.addEventListener('touchend', function (e) {
            e.preventDefault(); e.stopPropagation();
            for (var i = 0; i < e.changedTouches.length; i++) {
                if (e.changedTouches[i].identifier === touchId) { clearAll(); break; }
            }
        }, { passive: false });

        dp.addEventListener('touchcancel', function (e) { e.preventDefault(); clearAll(); }, { passive: false });
    }

    //---------------------------------------------------------- Button Touch (Hold or Toggle)
    function attachButtonTouch(el, btnCfg) {
        var entry = findCatalog(btnCfg.action);
        var activeTouch = null;

        el.addEventListener('touchstart', function (e) {
            e.preventDefault(); e.stopPropagation();
            if (btnCfg.toggle && !entry.macro) {
                var nowOn = !toggledButtons[btnCfg.uid];
                toggledButtons[btnCfg.uid] = nowOn;
                el.classList.toggle('toggled', nowOn);
                if (nowOn) pressVirtualKey(entry); else releaseVirtualKey(entry);
                return;
            }
            if (activeTouch === null && e.changedTouches.length > 0) {
                activeTouch = e.changedTouches[0].identifier;
                el.classList.add('active');
                pressVirtualKey(entry);
            }
        }, { passive: false });

        var endFn = function (e) {
            e.preventDefault(); e.stopPropagation();
            if (btnCfg.toggle && !entry.macro) return;
            for (var i = 0; i < e.changedTouches.length; i++) {
                if (e.changedTouches[i].identifier === activeTouch) {
                    activeTouch = null;
                    el.classList.remove('active');
                    releaseVirtualKey(entry);
                    break;
                }
            }
        };
        el.addEventListener('touchend', endFn, { passive: false });
        el.addEventListener('touchcancel', endFn, { passive: false });
    }

    //---------------------------------------------------------- Drag & Key Editor
    function attachDrag(el, onMove, onTap) {
        var startX = 0, startY = 0, moved = false;
        el.addEventListener('touchstart', function (e) {
            e.preventDefault(); e.stopPropagation();
            var t = e.touches[0];
            startX = t.clientX; startY = t.clientY; moved = false;
        }, { passive: false });
        el.addEventListener('touchmove', function (e) {
            e.preventDefault(); e.stopPropagation();
            var t = e.touches[0];
            if (Math.hypot(t.clientX - startX, t.clientY - startY) > 8) moved = true;
            var nx = Math.max(4, Math.min(96, Math.round(t.clientX / window.innerWidth * 1000) / 10));
            var ny = Math.max(6, Math.min(94, Math.round(t.clientY / window.innerHeight * 1000) / 10));
            el.style.left = nx + '%';
            el.style.top = ny + '%';
            onMove(nx, ny);
        }, { passive: false });
        el.addEventListener('touchend', function (e) {
            e.preventDefault(); e.stopPropagation();
            if (!moved && onTap) onTap();
        }, { passive: false });
    }

    function openKeyEditor(existing) {
        var isNew = !existing;
        var bg = document.createElement('div');
        bg.className = 'fp-modal-bg';
        var modal = document.createElement('div');
        modal.className = 'fp-modal';

        var title = document.createElement('div');
        title.style.cssText = 'font:700 15px sans-serif;margin-bottom:8px;';
        title.textContent = isNew ? 'Add Custom Key' : 'Edit Key';
        modal.appendChild(title);

        modal.appendChild(mkLbl('Key / Macro Action'));
        var sel = document.createElement('select');
        KEY_CATALOG.forEach(function (k) {
            var opt = document.createElement('option');
            opt.value = k.id;
            opt.textContent = k.name;
            if ((existing ? existing.action : 'k_e') === k.id) opt.selected = true;
            sel.appendChild(opt);
        });
        modal.appendChild(sel);

        modal.appendChild(mkLbl('Button Label'));
        var lblIn = document.createElement('input');
        lblIn.value = existing ? existing.label : findCatalog(sel.value).label;
        sel.onchange = function () { lblIn.value = findCatalog(sel.value).label; };
        modal.appendChild(lblIn);

        modal.appendChild(mkLbl('Button Size (px): ' + (existing ? existing.size : 50)));
        var szIn = document.createElement('input');
        szIn.type = 'range'; szIn.min = 36; szIn.max = 84; szIn.value = existing ? (existing.size || 50) : 50;
        modal.appendChild(szIn);

        var togWrap = document.createElement('label');
        togWrap.style.cssText = 'display:flex;align-items:center;gap:8px;margin-top:10px;color:#eceff4;';
        var togIn = document.createElement('input');
        togIn.type = 'checkbox'; togIn.style.width = 'auto';
        togIn.checked = existing ? !!existing.toggle : false;
        togWrap.appendChild(togIn);
        togWrap.appendChild(document.createTextNode('Sticky Toggle mode (tap to hold on/off)'));
        modal.appendChild(togWrap);

        var row = document.createElement('div');
        row.className = 'row';
        var saveBtn = document.createElement('button');
        saveBtn.style.background = '#2e8b57';
        saveBtn.textContent = isNew ? 'Add' : 'Save';
        saveBtn.onclick = function () {
            if (isNew) {
                layout.buttons.push({
                    uid: 'b_' + Date.now(),
                    action: sel.value,
                    label: lblIn.value.trim() || findCatalog(sel.value).label,
                    x: 50, y: 50,
                    size: Number(szIn.value),
                    toggle: togIn.checked
                });
            } else {
                existing.action = sel.value;
                existing.label = lblIn.value.trim() || findCatalog(sel.value).label;
                existing.size = Number(szIn.value);
                existing.toggle = togIn.checked;
            }
            bg.remove();
            renderPad();
        };
        row.appendChild(saveBtn);

        if (!isNew) {
            var delBtn = document.createElement('button');
            delBtn.style.background = '#a33240';
            delBtn.textContent = 'Delete';
            delBtn.onclick = function () {
                layout.buttons = layout.buttons.filter(function (b) { return b !== existing; });
                bg.remove();
                renderPad();
            };
            row.appendChild(delBtn);
        }

        var cancelBtn = document.createElement('button');
        cancelBtn.style.background = '#33415e';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.onclick = function () { bg.remove(); };
        row.appendChild(cancelBtn);

        modal.appendChild(row);
        bg.appendChild(modal);
        document.body.appendChild(bg);
    }

    function openReloadQuitModal() {
        var bg = document.createElement('div');
        bg.className = 'fp-modal-bg';
        var modal = document.createElement('div');
        modal.className = 'fp-modal';
        modal.style.width = 'min(340px, 90vw)';

        var title = document.createElement('div');
        title.style.cssText = 'font:700 15px sans-serif;margin-bottom:6px;color:#fff;';
        title.textContent = '⏻ Reload / Quit Game';
        modal.appendChild(title);

        var sub = document.createElement('div');
        sub.style.cssText = 'color:#9ab0d6;font-size:12px;margin-bottom:12px;';
        sub.textContent = 'Choose an action below (both will ask to confirm).';
        modal.appendChild(sub);

        function addActionBtn(label, color, onClick) {
            var b = document.createElement('button');
            b.style.cssText = 'display:block;width:100%;padding:10px;margin-bottom:8px;border:none;border-radius:8px;'
                + 'color:#fff;font:700 13px sans-serif;background:' + color + ';';
            b.textContent = label;
            b.onclick = function () { bg.remove(); onClick(); };
            modal.appendChild(b);
        }

        addActionBtn('↻ Reload Game', '#2b5c96', function () {
            openConfirmModal(
                'Reload Game?',
                'This restarts the game from the title screen. Any unsaved progress will be lost.',
                'Reload Game',
                function () { if (bridge && bridge.reloadGame) bridge.reloadGame(); else location.reload(); }
            );
        });

        addActionBtn('🚪 Quit to Library', '#a83240', function () {
            openConfirmModal(
                'Quit Game?',
                'Any unsaved progress will be lost. Return to the RPGM FastPlay library?',
                'Quit Game',
                function () { if (bridge && bridge.exitGame) bridge.exitGame(); }
            );
        });

        addActionBtn('Cancel', '#33415e', function () {});

        bg.appendChild(modal);
        bg.onclick = function (e) { if (e.target === bg) bg.remove(); };
        document.body.appendChild(bg);
    }

    function openConfirmModal(titleText, bodyText, confirmLabel, onConfirm) {
        var bg = document.createElement('div');
        bg.className = 'fp-modal-bg';
        var modal = document.createElement('div');
        modal.className = 'fp-modal';
        modal.style.width = 'min(340px, 90vw)';

        var title = document.createElement('div');
        title.style.cssText = 'font:700 15px sans-serif;margin-bottom:8px;color:#ffb3b8;';
        title.textContent = titleText;
        modal.appendChild(title);

        var msg = document.createElement('div');
        msg.style.cssText = 'color:#cfd9ee;font-size:13px;line-height:1.4;margin-bottom:14px;';
        msg.textContent = bodyText;
        modal.appendChild(msg);

        var row = document.createElement('div');
        row.className = 'row';
        var cancelBtn = document.createElement('button');
        cancelBtn.style.background = '#33415e';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.onclick = function () { bg.remove(); };
        var okBtn = document.createElement('button');
        okBtn.style.background = '#a83240';
        okBtn.textContent = confirmLabel;
        okBtn.onclick = function () { bg.remove(); if (onConfirm) onConfirm(); };
        row.appendChild(cancelBtn);
        row.appendChild(okBtn);
        modal.appendChild(row);

        bg.appendChild(modal);
        bg.onclick = function (e) { if (e.target === bg) bg.remove(); };
        document.body.appendChild(bg);
    }

    function openErrorLogModal() {
        var bg = document.createElement('div');
        bg.className = 'fp-modal-bg';
        var modal = document.createElement('div');
        modal.className = 'fp-modal';
        modal.style.width = 'min(540px, 95vw)';

        var title = document.createElement('div');
        title.style.cssText = 'font:700 15px sans-serif;margin-bottom:8px;color:#ffb3b8;';
        title.textContent = '⚠ Session Error & 404 Log';
        modal.appendChild(title);

        var logText = (bridge && bridge.getErrorLog) ? bridge.getErrorLog().trim() : '';
        var pre = document.createElement('pre');
        pre.style.cssText = 'background:#0c0f18;color:#dce5f7;border:1px solid #2e3e5e;border-radius:8px;'
            + 'padding:9px;max-height:54vh;overflow:auto;font:11px/1.35 monospace;white-space:pre-wrap;word-break:break-word;margin:0;';
        pre.textContent = logText || 'No errors or missing files recorded this session.';
        modal.appendChild(pre);

        var row = document.createElement('div');
        row.className = 'row';
        var copyBtn = document.createElement('button');
        copyBtn.style.background = '#2b5c96';
        copyBtn.textContent = '📋 Copy Log';
        copyBtn.onclick = function () {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(pre.textContent).catch(function () {});
            }
            toast('Copied error log');
        };
        var clrBtn = document.createElement('button');
        clrBtn.style.background = '#5b3240';
        clrBtn.textContent = 'Clear';
        clrBtn.onclick = function () {
            if (bridge && bridge.clearErrorLog) bridge.clearErrorLog();
            pre.textContent = 'Log cleared.';
        };
        var closeBtn = document.createElement('button');
        closeBtn.style.background = '#33415e';
        closeBtn.textContent = 'Close';
        closeBtn.onclick = function () { bg.remove(); };
        row.appendChild(copyBtn);
        row.appendChild(clrBtn);
        row.appendChild(closeBtn);
        modal.appendChild(row);

        bg.appendChild(modal);
        bg.onclick = function (e) { if (e.target === bg) bg.remove(); };
        document.body.appendChild(bg);
    }

    function mkLbl(t) {
        var l = document.createElement('label');
        l.textContent = t;
        return l;
    }

    //---------------------------------------------------------- Android Back Handler
    window.__launcherBack = function () {
        if (window.FastPlayCheats && window.FastPlayCheats.isOpen && window.FastPlayCheats.isOpen()) {
            window.FastPlayCheats.close();
            return true;
        }
        if (editMode) {
            exitEditMode();
            return true;
        }
        if (barOpen) {
            setBarOpen(false);
            return true;
        }
        // Otherwise send Escape/Cancel to the game
        pressVirtualKey(findCatalog('escape'));
        setTimeout(function () { releaseVirtualKey(findCatalog('escape')); }, 60);
        return true;
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', buildOverlay);
    } else {
        buildOverlay();
    }
}());
