//=============================================================================
// RPGM FastPlay — Universal RPG Maker MV & MZ Cheat Menu
// Works on any MV/MZ game: God Mode, No Clip, Speed, No Encounters, Gold,
// Party Stats/Levels, Items/Weapons/Armors, Switches/Variables, Map Teleport.
//=============================================================================
(function () {
    'use strict';
    var cfg = window.__launcherConfig || {};
    if (cfg.enableCheats === false || window.FastPlayCheats) return;

    var TB_KEY = 'fp_textbox_' + (cfg.gameId || 'default');
    var tbCfg = {
        bgOpacity: 100,    // 0..100
        textOpacity: 100,  // 25..100
        offsetX: 0,        // -300..300
        offsetY: 0,        // -300..300
        scale: 100,        // 60..130
        hideBox: false,
        hideQuickButtons: false,
        instantText: false
    };
    try {
        var savedTb = JSON.parse(localStorage.getItem(TB_KEY) || 'null');
        if (savedTb && typeof savedTb === 'object') {
            for (var k in tbCfg) if (savedTb[k] !== undefined) tbCfg[k] = savedTb[k];
        }
    } catch (e) {}
    function saveTb() {
        try { localStorage.setItem(TB_KEY, JSON.stringify(tbCfg)); } catch (e) {}
    }

    var AUTO_MODES = [
        { label: 'OFF',   ms: 0 },
        { label: 'Slow',  ms: 2500 },
        { label: 'Med',   ms: 1500 },
        { label: 'Fast',  ms: 800 },
        { label: 'Turbo', ms: 300 }
    ];

    var MOVE_MODES = [
        { label: '1×',    bonus: 0 },
        { label: 'Fast',  bonus: 1 },
        { label: 'Super', bonus: 2 },
        { label: 'Turbo', bonus: 3 }
    ];

    var state = {
        godMode: false,
        noClip: false,
        noEncounters: false,
        speed: 1,
        moveIdx: 0,
        autoIdx: 0,
        open: false,
        activeTab: 'quick',
        itemKind: 'items',
        varKind: 'switches'
    };

    var moveListeners = [];
    function cycleMoveSpeed() {
        state.moveIdx = (state.moveIdx + 1) % MOVE_MODES.length;
        var m = MOVE_MODES[state.moveIdx];
        moveListeners.forEach(function (fn) { try { fn(state.moveIdx, m); } catch (e) {} });
        return m;
    }

    var autoListeners = [];
    function notifyAuto() {
        var m = AUTO_MODES[state.autoIdx];
        autoListeners.forEach(function (fn) { try { fn(state.autoIdx, m); } catch (e) {} });
    }
    function setAutoIdx(idx) {
        state.autoIdx = ((idx % AUTO_MODES.length) + AUTO_MODES.length) % AUTO_MODES.length;
        notifyAuto();
    }
    function cycleAuto() {
        setAutoIdx(state.autoIdx + 1);
        return AUTO_MODES[state.autoIdx];
    }
    function cancelAuto() {
        if (state.autoIdx !== 0) {
            setAutoIdx(0);
            return true;
        }
        return false;
    }

    // Auto-dialog engine loop: advances only when Window_Message is open & paused waiting for input
    var pauseSince = 0;
    var lastAutoFire = 0;
    setInterval(function () {
        if (state.autoIdx === 0 || state.open) { pauseSince = 0; return; }
        if (window.Input && (Input.isTriggered('cancel') || Input.isPressed('escape'))) {
            cancelAuto();
            if (window.FastPlayOverlay && window.FastPlayOverlay.toast) {
                window.FastPlayOverlay.toast('Auto-Dialog: OFF');
            }
            return;
        }
        var scene = window.SceneManager && SceneManager._scene;
        var mw = scene && scene._messageWindow;
        if (!mw || !mw.isOpen || !mw.isOpen()) { pauseSince = 0; return; }
        // Don't auto-advance if a choice window or number input is active
        if ((mw._choiceWindow && mw._choiceWindow.active)
                || (mw._choiceListWindow && mw._choiceListWindow.active)
                || (mw._numberWindow && mw._numberWindow.active)
                || (mw._itemWindow && mw._itemWindow.active)) {
            pauseSince = 0;
            return;
        }
        if (mw.pause) {
            var now = Date.now();
            if (!pauseSince) pauseSince = now;
            var delay = AUTO_MODES[state.autoIdx].ms;
            if (now - pauseSince >= delay && now - lastAutoFire >= 180) {
                lastAutoFire = now;
                pauseSince = 0;
                if (window.Input && Input._currentState) {
                    Input._currentState.ok = true;
                    setTimeout(function () {
                        if (window.Input && Input._currentState) Input._currentState.ok = false;
                    }, 50);
                }
            }
        } else {
            pauseSince = 0;
        }
    }, 80);

    var dialogHistory = []; // { speaker, text, time }
    var MAX_HISTORY = 150;

    //---------------------------------------------------------- Rewind (In-Memory Auto Checkpoints)
    var rewindStack = []; // { json, label, ts }
    var MAX_REWIND = 15;
    var rewindDialogCount = 0;
    var lastDialogCmdMs = 0;
    var lastCheckpointMs = 0;
    var lastRewindMs = 0;

    function safeJsonExStringify(obj) {
        if (!window.JsonEx || !JsonEx.stringify) return null;
        // MV 1.6.x JsonEx._encode mutates live arrays in place into {"@c":id,"@a":[...]} and
        // only restores them after _encode finishes. If _encode throws (e.g. "Object too deep"
        // during a plugin cutscene), MV leaves live arrays like $gameScreen._flashColor corrupted!
        // Always restore circular/array wrappers and clean metadata in finally.
        if (typeof JsonEx._encode === 'function' && typeof JsonEx._cleanMetadata === 'function'
                && typeof JsonEx._restoreCircularReference === 'function') {
            var circular = [];
            JsonEx._id = 1;
            try {
                return JSON.stringify(JsonEx._encode(obj, circular, 0));
            } catch (e) {
                return null;
            } finally {
                try { JsonEx._restoreCircularReference(circular); } catch (e2) {}
                try { JsonEx._cleanMetadata(obj); } catch (e3) {}
            }
        }
        try {
            return JsonEx.stringify(obj);
        } catch (e) {
            return null;
        }
    }

    function captureRewindCheckpoint(label) {
        try {
            var now = Date.now();
            if (now - lastRewindMs < 1200) return;
            if (!window.SceneManager || !SceneManager._scene || !window.Scene_Map || !(SceneManager._scene instanceof Scene_Map)) return;
            if (!window.DataManager || !DataManager.makeSaveContents || !window.JsonEx || !JsonEx.stringify) return;
            if (!window.$gameSystem || !window.$gameMap || !window.$gamePlayer) return;
            if (now - lastCheckpointMs < 350 && rewindStack.length > 0 && rewindStack[rewindStack.length - 1].label === label) return;
            var json = safeJsonExStringify(DataManager.makeSaveContents());
            if (!json) return;
            rewindStack.push({ json: json, label: label || 'Dialog', ts: now });
            if (rewindStack.length > MAX_REWIND) rewindStack.shift();
            lastCheckpointMs = now;
        } catch (e) {}
    }

    function rewindStep() {
        if (!rewindStack.length) {
            if (window.FastPlayOverlay && FastPlayOverlay.toast) FastPlayOverlay.toast('No rewind checkpoints yet');
            if (window.SoundManager && SoundManager.playBuzzer) SoundManager.playBuzzer();
            return false;
        }
        if (!window.DataManager || !DataManager.extractSaveContents || !window.JsonEx || !JsonEx.parse) return false;
        var cp = rewindStack.pop();
        // If the top checkpoint was just taken (< 1.5s ago) and an earlier one exists, step back past it
        if (rewindStack.length > 0 && (Date.now() - cp.ts) < 1500) {
            cp = rewindStack.pop();
        }
        try {
            lastRewindMs = Date.now();
            rewindDialogCount = 0;
            var contents = JsonEx.parse(cp.json);
            DataManager.extractSaveContents(contents);
            if (window.$gameSystem && $gameSystem.onAfterLoad) $gameSystem.onAfterLoad();
            if (window.$gamePlayer && window.$gameMap) {
                $gamePlayer.reserveTransfer($gameMap.mapId(), $gamePlayer.x, $gamePlayer.y);
                if ($gamePlayer.requestMapReload) $gamePlayer.requestMapReload();
            }
            if (window.SceneManager && window.Scene_Map) SceneManager.goto(Scene_Map);
            if (window.SoundManager && SoundManager.playLoad) SoundManager.playLoad();
            if (window.FastPlayOverlay && FastPlayOverlay.toast) {
                FastPlayOverlay.toast('⏪ Rewound to ' + cp.label + ' (' + rewindStack.length + ' left)');
            }
            return true;
        } catch (e) {
            if (window.FastPlayOverlay && FastPlayOverlay.toast) FastPlayOverlay.toast('Rewind failed');
            return false;
        }
    }

    function localizeRpgmText(raw) {
        var s = String(raw || '');
        try {
            if (window.DKTools && DKTools.Localization && typeof DKTools.Localization.getText === 'function') {
                s = String(DKTools.Localization.getText(s));
            }
        } catch (e) {}
        try {
            if (window.Iavra && Iavra.Localization && typeof Iavra.Localization.localize === 'function') {
                s = String(Iavra.Localization.localize(s));
            }
        } catch (e) {}
        return s;
    }

    function cleanRpgmText(raw) {
        var s = localizeRpgmText(raw);
        // Resolve \V[n] and \N[n] if game data is available
        s = s.replace(/\\V\[(\d+)\]/gi, function (_, id) {
            try { return window.$gameVariables ? String($gameVariables.value(Number(id))) : ''; } catch (e) { return ''; }
        });
        s = s.replace(/\\N\[(\d+)\]/gi, function (_, id) {
            try {
                var a = window.$gameActors && $gameActors.actor(Number(id));
                return a ? localizeRpgmText(a.name()) : '';
            } catch (e) { return ''; }
        });
        // Strip Yanfly name box tags (\n<...>, \nc<...>, \nr<...>) and standard RPG Maker escape codes
        s = s.replace(/\\n[clr]?<[^>]*>/gi, '');
        s = s.replace(/\\[A-Za-z]+\[[^\]]*\]/g, '');
        s = s.replace(/\\[\.\|\!\^\>\<\{\}\$\\]/g, '');
        return s.replace(/\s+/g, ' ').trim();
    }

    function pushHistory(speaker, text) {
        var localized = localizeRpgmText(text);
        if (!speaker) {
            var nameMatch = /\\n[clr]?<([^>]*)>/i.exec(localized);
            if (nameMatch) speaker = nameMatch[1];
        }
        var clean = cleanRpgmText(localized);
        if (!clean) return;
        var sp = cleanRpgmText(speaker);
        var now = new Date();
        var ts = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
        var last = dialogHistory.length ? dialogHistory[dialogHistory.length - 1] : null;
        if (last && last.speaker === sp && (Date.now() - last._ms) < 400) {
            last.text += '\n' + clean;
            last._ms = Date.now();
            return;
        }
        dialogHistory.push({ speaker: sp, text: clean, time: ts, _ms: Date.now() });
        if (dialogHistory.length > MAX_HISTORY) dialogHistory.shift();
    }

    function unstickCutscene() {
        var fixed = 0;
        if (window.$gameMap && $gameMap.events) {
            $gameMap.events().forEach(function (ev) {
                if (ev && ev.isMoveRouteForcing && ev.isMoveRouteForcing()) {
                    ev._moveRouteForcing = false;
                    if (ev.restoreMoveRoute) ev.restoreMoveRoute();
                    fixed++;
                }
            });
        }
        if (window.$gamePlayer && $gamePlayer.isMoveRouteForcing && $gamePlayer.isMoveRouteForcing()) {
            $gamePlayer._moveRouteForcing = false;
            if ($gamePlayer.restoreMoveRoute) $gamePlayer.restoreMoveRoute();
            fixed++;
        }
        if (window.$gameMap && $gameMap._interpreter) {
            if ($gameMap._interpreter._waitMode === 'route') {
                $gameMap._interpreter._waitMode = '';
                fixed++;
            }
            if ($gameMap._interpreter._waitCount > 60) {
                $gameMap._interpreter._waitCount = 0;
                fixed++;
            }
        }
        if (window.FastPlayOverlay && FastPlayOverlay.toast) {
            FastPlayOverlay.toast(fixed > 0 ? ('Unstuck (' + fixed + ' cleared)') : 'No stuck routes found');
        }
        return fixed;
    }

    //---------------------------------------------------------- Engine Hooks
    var hooksInstalled = false;
    var bootHooked = false;
    function scheduleEngineHooks() {
        if (hooksInstalled) return;
        if (window.SceneManager && SceneManager._scene && !(window.Scene_Boot && SceneManager._scene instanceof Scene_Boot)) {
            installEngineHooks();
            return;
        }
        if (bootHooked) return;
        if (typeof Scene_Boot === 'undefined' || !Scene_Boot.prototype || !Scene_Boot.prototype.start) return;
        bootHooked = true;
        var origBootStart = Scene_Boot.prototype.start;
        Scene_Boot.prototype.start = function () {
            installEngineHooks();
            return origBootStart.apply(this, arguments);
        };
    }

    function installEngineHooks() {
        if (hooksInstalled) return;
        if (typeof SceneManager === 'undefined') return;
        hooksInstalled = true;

        // Context-aware speed multiplier hook:
        // Full speed during free map movement, half effectiveness (1 + (speed-1)*0.5)
        // during battles, cutscenes, menus, and animations so UI/sprites stay smooth.
        var speedAccum = 0;
        function effectiveSpeed() {
            if (state.speed <= 1 || state.open) return 1;
            var sc = window.SceneManager && SceneManager._scene;
            var isFreeMapWalk = !!(window.Scene_Map && (sc instanceof Scene_Map)
                && window.$gameMap && !$gameMap.isEventRunning()
                && !(sc._messageWindow && sc._messageWindow.isOpen && sc._messageWindow.isOpen()));
            return isFreeMapWalk ? state.speed : (1 + (state.speed - 1) * 0.5);
        }
        if (SceneManager.updateScene) {
            var origUpdateScene = SceneManager.updateScene;
            SceneManager.updateScene = function () {
                var eff = effectiveSpeed();
                if (eff <= 1) {
                    speedAccum = 0;
                    return origUpdateScene.apply(this, arguments);
                }
                speedAccum += eff;
                var steps = Math.min(6, Math.floor(speedAccum));
                speedAccum -= steps;
                for (var i = 0; i < Math.max(1, steps); i++) {
                    // Advance Input/TouchInput between extra speed ticks so Input.isTriggered()
                    // never fires multiple times for a single D-Pad/button press at 2x-5x speed!
                    if (i > 0 && SceneManager.updateInputData) {
                        SceneManager.updateInputData();
                    }
                    origUpdateScene.apply(this, arguments);
                }
            };
        }

        // God Mode: prevent party HP loss & death
        if (typeof Game_Actor !== 'undefined' && Game_Actor.prototype) {
            var origGainHp = Game_Actor.prototype.gainHp;
            if (origGainHp) {
                Game_Actor.prototype.gainHp = function (val) {
                    if (state.godMode && val < 0) return;
                    return origGainHp.call(this, val);
                };
            }
            var origDie = Game_Actor.prototype.die;
            if (origDie) {
                Game_Actor.prototype.die = function () {
                    if (state.godMode) return;
                    return origDie.call(this);
                };
            }
        }

        // No Clip & No Encounters
        // Use isDebugThrough (RPG Maker's native walk-through-walls hook) instead of isThrough
        // so cutscenes/plugins/saves never copy noClip=true permanently into $gamePlayer._through.
        if (typeof Game_Player !== 'undefined' && Game_Player.prototype) {
            var origDebugThrough = Game_Player.prototype.isDebugThrough;
            if (origDebugThrough) {
                Game_Player.prototype.isDebugThrough = function () {
                    return state.noClip || origDebugThrough.apply(this, arguments);
                };
            } else {
                var origCanPass = Game_Player.prototype.canPass;
                if (origCanPass) {
                    Game_Player.prototype.canPass = function (x, y, d) {
                        if (state.noClip) return $gameMap.isValid($gameMap.roundXWithDirection(x, d), $gameMap.roundYWithDirection(y, d));
                        return origCanPass.apply(this, arguments);
                    };
                }
            }
            var origCanEnc = Game_Player.prototype.canEncounter;
            if (origCanEnc) {
                Game_Player.prototype.canEncounter = function () {
                    if (state.noEncounters) return false;
                    return origCanEnc.apply(this, arguments);
                };
            }
            var origMoveSpeed = Game_Player.prototype.realMoveSpeed;
            if (origMoveSpeed) {
                Game_Player.prototype.realMoveSpeed = function () {
                    var base = origMoveSpeed.apply(this, arguments);
                    var bonus = MOVE_MODES[state.moveIdx] ? MOVE_MODES[state.moveIdx].bonus : 0;
                    return base + bonus;
                };
            }
        }

        // Textbox styling, positioning, scaling, hiding & instant text (MV & MZ)
        if (typeof Window_Message !== 'undefined' && Window_Message.prototype) {
            var origMsgUpdate = Window_Message.prototype.update;
            Window_Message.prototype.update = function () {
                if (tbCfg.instantText) this._showFast = true;
                origMsgUpdate.apply(this, arguments);
                applyTextboxStyle(this);
            };
            var origMsgPlacement = Window_Message.prototype.updatePlacement;
            if (origMsgPlacement) {
                Window_Message.prototype.updatePlacement = function () {
                    origMsgPlacement.apply(this, arguments);
                    this._fpBaseX = this.x;
                    this._fpBaseY = this.y;
                    applyTextboxStyle(this);
                };
            }
        }
        if (typeof Sprite_Button !== 'undefined' && Sprite_Button.prototype && Sprite_Button.prototype.processTouch) {
            var origBtnTouch = Sprite_Button.prototype.processTouch;
            Sprite_Button.prototype.processTouch = function () {
                if (tbCfg.hideQuickButtons && this.parent && window.Window_Message && this.parent instanceof Window_Message) {
                    this.visible = false;
                    this._touching = false;
                    return;
                }
                return origBtnTouch.apply(this, arguments);
            };
        }

        // Auto-rewind checkpoints: start of dialogue, every 10 dialogue boxes, and before every choice
        if (typeof Game_Interpreter !== 'undefined' && Game_Interpreter.prototype) {
            var origCmd101 = Game_Interpreter.prototype.command101;
            if (origCmd101) {
                Game_Interpreter.prototype.command101 = function () {
                    try {
                        if (window.$gameMap && this === $gameMap._interpreter) {
                            var now = Date.now();
                            if (now - lastDialogCmdMs > 8000) rewindDialogCount = 0;
                            if (rewindDialogCount === 0) {
                                captureRewindCheckpoint('Dialog Start');
                            } else if (rewindDialogCount % 10 === 0) {
                                captureRewindCheckpoint('Dialog #' + rewindDialogCount);
                            }
                            rewindDialogCount++;
                            lastDialogCmdMs = now;
                        }
                    } catch (e) {}
                    return origCmd101.apply(this, arguments);
                };
            }
            var origCmd102 = Game_Interpreter.prototype.command102;
            if (origCmd102) {
                Game_Interpreter.prototype.command102 = function () {
                    try {
                        if (window.$gameMap && this === $gameMap._interpreter) {
                            captureRewindCheckpoint('Before Choice');
                        }
                    } catch (e) {}
                    return origCmd102.apply(this, arguments);
                };
            }
        }

        // Dialog History (Backlog) capture — MV & MZ compatible
        if (typeof Game_Message !== 'undefined' && Game_Message.prototype) {
            var origMsgAdd = Game_Message.prototype.add;
            if (origMsgAdd) {
                Game_Message.prototype.add = function (text) {
                    try {
                        var sp = (this.speakerName && this.speakerName()) || this._speakerName || '';
                        pushHistory(sp, text);
                    } catch (e) {}
                    return origMsgAdd.apply(this, arguments);
                };
            }
            var origOnChoice = Game_Message.prototype.onChoice;
            if (origOnChoice) {
                Game_Message.prototype.onChoice = function (n) {
                    try {
                        var choices = this.choices ? this.choices() : this._choices;
                        if (choices && choices[n] !== undefined) {
                            pushHistory('Choice', '▶ ' + choices[n]);
                        }
                    } catch (e) {}
                    return origOnChoice.apply(this, arguments);
                };
            }
        }
    }

    function applyTextboxStyle(mw) {
        if (!mw) return;
        if (mw._fpBaseX === undefined) mw._fpBaseX = mw.x;
        if (mw._fpBaseY === undefined) mw._fpBaseY = mw.y;

        var customPos = (tbCfg.offsetX !== 0 || tbCfg.offsetY !== 0);
        if (customPos) {
            mw.x = mw._fpBaseX + tbCfg.offsetX;
            mw.y = mw._fpBaseY + tbCfg.offsetY;
        }
        var sc = (tbCfg.scale || 100) / 100;
        if (mw.scale && (mw.scale.x !== sc || mw.scale.y !== sc)) {
            mw.scale.x = sc;
            mw.scale.y = sc;
        }
        // Generically collect custom message background / frame sprites on Window_Message
        // and the active scene (works across custom VN/skin plugins without hardcoding names).
        var scObj = window.SceneManager && SceneManager._scene;
        var customBgSprites = [];
        function addBgSprite(s) {
            if (!s || typeof s !== 'object' || typeof s.opacity !== 'number') return;
            if (window.Window && s instanceof Window) return;
            if (customBgSprites.indexOf(s) < 0) customBgSprites.push(s);
        }
        addBgSprite(mw._dimmerSprite);
        var mwKeys = Object.keys(mw);
        for (var ki = 0; ki < mwKeys.length; ki++) {
            var mk = mwKeys[ki];
            if (/^_window/i.test(mk) || /face|content|arrow|pause|cursor/i.test(mk)) continue;
            if (/(background|backframe|name.*frame|msgbg|messagebg|backsprite|layout)$/i.test(mk)) {
                addBgSprite(mw[mk]);
            }
        }
        if (scObj) {
            var scKeys = Object.keys(scObj);
            for (var ski = 0; ski < scKeys.length; ski++) {
                var sk = scKeys[ski];
                if (/(messagebackground|msgbg|messagebg)/i.test(sk)) addBgSprite(scObj[sk]);
            }
        }

        // Collect speaker name box windows (YEP_MessageCore, VisuMZ, MZ default, DarkPlasma, MPP)
        var nameWins = [];
        [mw._nameBoxWindow, mw._nameWindow, scObj && scObj._nameBoxWindow].forEach(function (nw) {
            if (nw && nameWins.indexOf(nw) < 0) nameWins.push(nw);
        });

        if (tbCfg.hideBox) {
            mw.visible = false;
            mw._fpHiddenByHideBox = true;
            for (var ni = 0; ni < nameWins.length; ni++) nameWins[ni].visible = false;
            for (var hi = 0; hi < customBgSprites.length; hi++) {
                customBgSprites[hi].visible = false;
                customBgSprites[hi]._fpHiddenByHideBox = true;
            }
            return;
        }
        if (mw._fpHiddenByHideBox) {
            mw._fpHiddenByHideBox = false;
            if (mw.isOpen && mw.isOpen()) mw.visible = true;
            for (var hj = 0; hj < customBgSprites.length; hj++) {
                if (customBgSprites[hj]._fpHiddenByHideBox) {
                    customBgSprites[hj].visible = true;
                    customBgSprites[hj]._fpHiddenByHideBox = false;
                }
            }
        }
        if (mw.isOpen && mw.isOpen()) mw.visible = true;

        var bgAlpha = Math.round(255 * Math.max(0, Math.min(100, tbCfg.bgOpacity)) / 100);
        function applyWinBgOpacity(w) {
            if (tbCfg.bgOpacity < 100) {
                if (!w._fpHadCustomBg) {
                    w._fpOrigOpacity = w.opacity;
                    w._fpOrigBackOpacity = w.backOpacity;
                }
                var baseOp = (w._fpOrigOpacity !== undefined) ? w._fpOrigOpacity : 255;
                var baseBack = (w._fpOrigBackOpacity !== undefined) ? w._fpOrigBackOpacity : 192;
                w.opacity = Math.min(baseOp, bgAlpha);
                if (typeof w.backOpacity === 'number') w.backOpacity = Math.round(baseBack * tbCfg.bgOpacity / 100);
            } else if (w._fpHadCustomBg) {
                w.opacity = (w._fpOrigOpacity !== undefined) ? w._fpOrigOpacity : 255;
                if (typeof w.backOpacity === 'number') w.backOpacity = (w._fpOrigBackOpacity !== undefined) ? w._fpOrigBackOpacity : 192;
            }
            w._fpHadCustomBg = tbCfg.bgOpacity < 100;
        }
        var hadCustomBgBefore = !!mw._fpHadCustomBg;
        applyWinBgOpacity(mw);
        for (var nj = 0; nj < nameWins.length; nj++) applyWinBgOpacity(nameWins[nj]);

        if (tbCfg.bgOpacity < 100) {
            for (var si = 0; si < customBgSprites.length; si++) {
                customBgSprites[si].opacity = Math.min(customBgSprites[si].opacity, bgAlpha);
            }
        } else if (hadCustomBgBefore) {
            for (var sj = 0; sj < customBgSprites.length; sj++) {
                customBgSprites[sj].opacity = 255;
            }
        }

        var txtAlpha = Math.round(255 * Math.max(25, Math.min(100, tbCfg.textOpacity)) / 100);
        if (tbCfg.textOpacity < 100) {
            mw.contentsOpacity = txtAlpha;
        } else if (mw._fpHadCustomTxt) {
            mw.contentsOpacity = 255;
        }
        mw._fpHadCustomTxt = tbCfg.textOpacity < 100;

        // Generically hide/disable interactive quick-menu button sprites attached to Window_Message
        // or scene button containers (works across VN/message button plugins without hardcoding).
        function patchQuickBtn(btn) {
            if (!btn || typeof btn !== 'object') return;
            if (typeof btn.updateHover === 'function' && !btn._fpHoverPatched) {
                btn._fpHoverPatched = true;
                var origHover = btn.updateHover;
                btn.updateHover = function () {
                    if (tbCfg.hideQuickButtons) {
                        this.visible = false;
                        this._hovered = false;
                        return;
                    }
                    return origHover.apply(this, arguments);
                };
            }
            if (tbCfg.hideQuickButtons) {
                btn.visible = false;
                btn._touching = false;
                btn._hovered = false;
                btn._fpHiddenQuickBtn = true;
            } else if (btn._fpHiddenQuickBtn) {
                btn.visible = true;
                btn._fpHiddenQuickBtn = false;
            }
        }
        if (mw.children) {
            for (var ci = 0; ci < mw.children.length; ci++) {
                var ch = mw.children[ci];
                if (!ch) continue;
                var isQuickBtn = (typeof Sprite_Button !== 'undefined' && ch instanceof Sprite_Button)
                    || typeof ch.updateHover === 'function'
                    || typeof ch.callActivationMethod === 'function';
                if (isQuickBtn) patchQuickBtn(ch);
            }
        }
        var btnContainers = [
            mw._messageButtons, mw._msgButtons, mw._vnButtons, mw._buttonContainer,
            scObj && scObj._messageButtons, scObj && scObj._msgButtons, scObj && scObj._vnButtons
        ];
        for (var qi = 0; qi < btnContainers.length; qi++) {
            var bc = btnContainers[qi];
            if (!bc) continue;
            if (Array.isArray(bc)) {
                for (var qj = 0; qj < bc.length; qj++) patchQuickBtn(bc[qj]);
            } else if (typeof bc === 'object') {
                if (tbCfg.hideQuickButtons) {
                    bc.visible = false; bc._fpHiddenQuickBtn = true;
                } else if (bc._fpHiddenQuickBtn) {
                    bc.visible = true; bc._fpHiddenQuickBtn = false;
                }
            }
        }
    }
    setInterval(scheduleEngineHooks, 150);

    //---------------------------------------------------------- Cheat Actions
    function recoverParty() {
        if (!window.$gameParty || !$gameParty.members) return;
        $gameParty.members().forEach(function (a) {
            if (a && a.recoverAll) a.recoverAll();
            if (a && a.setTp && a.maxTp) a.setTp(a.maxTp());
        });
        if (window.SoundManager && SoundManager.playRecovery) SoundManager.playRecovery();
    }

    function battleVictory() {
        if (!window.SceneManager || !window.Scene_Battle || !(SceneManager._scene instanceof Scene_Battle)) return;
        if (!window.BattleManager || !window.$gameTroop) return;
        if (BattleManager._phase === 'battleEnd') return;
        $gameTroop.members().forEach(function (e) {
            if (e && e.addNewState && e.deathStateId) e.addNewState(e.deathStateId());
        });
        if (BattleManager.processVictory) BattleManager.processVictory();
    }

    function battleEscape() {
        if (!window.SceneManager || !window.Scene_Battle || !(SceneManager._scene instanceof Scene_Battle)) return;
        if (window.BattleManager && BattleManager.processAbort) BattleManager.processAbort();
    }

    //---------------------------------------------------------- Quick Save / Quick Load (MV & MZ)
    function quickSaveSlot() {
        try {
            if (window.DataManager && DataManager.maxSavefiles) {
                return Math.max(1, DataManager.maxSavefiles());
            }
        } catch (e) {}
        return 20;
    }

    function quickSave() {
        if (!window.DataManager || !window.$gameSystem || !window.$gameParty) {
            if (window.FastPlayOverlay && FastPlayOverlay.toast) FastPlayOverlay.toast('Load a game first');
            return false;
        }
        var slot = quickSaveSlot();
        try {
            if ($gameSystem.onBeforeSave) $gameSystem.onBeforeSave();
            var res = DataManager.saveGame(slot);
            var onOk = function () {
                if (window.SoundManager && SoundManager.playSave) SoundManager.playSave();
                if (window.FastPlayOverlay && FastPlayOverlay.toast) FastPlayOverlay.toast('Quick Saved (Slot ' + slot + ')');
            };
            var onFail = function () {
                if (window.SoundManager && SoundManager.playBuzzer) SoundManager.playBuzzer();
                if (window.FastPlayOverlay && FastPlayOverlay.toast) FastPlayOverlay.toast('Quick Save failed');
            };
            if (res && typeof res.then === 'function') {
                res.then(onOk, onFail);
            } else if (res) {
                if (window.StorageManager && StorageManager.cleanBackup) StorageManager.cleanBackup(slot);
                onOk();
            } else {
                onFail();
            }
            return true;
        } catch (e) {
            if (window.FastPlayOverlay && FastPlayOverlay.toast) FastPlayOverlay.toast('Quick Save error: ' + e.message);
            return false;
        }
    }

    function quickLoad() {
        if (!window.DataManager) return false;
        var slot = quickSaveSlot();
        var exists = false;
        try {
            if (DataManager.savefileExists) exists = !!DataManager.savefileExists(slot);
            else if (window.StorageManager && StorageManager.exists) exists = !!StorageManager.exists(slot);
        } catch (e) {}
        if (!exists) {
            if (window.FastPlayOverlay && FastPlayOverlay.toast) FastPlayOverlay.toast('No Quick Save in Slot ' + slot);
            return false;
        }
        try {
            var res = DataManager.loadGame(slot);
            var finishLoad = function () {
                if (window.SoundManager && SoundManager.playLoad) SoundManager.playLoad();
                if (window.$gameSystem && $gameSystem.onAfterLoad) $gameSystem.onAfterLoad();
                if (window.$gamePlayer && window.$gameMap) {
                    $gamePlayer.reserveTransfer($gameMap.mapId(), $gamePlayer.x, $gamePlayer.y);
                    if ($gamePlayer.requestMapReload) $gamePlayer.requestMapReload();
                }
                if (window.SceneManager && window.Scene_Map) SceneManager.goto(Scene_Map);
                if (window.FastPlayOverlay && FastPlayOverlay.toast) FastPlayOverlay.toast('Quick Loaded (Slot ' + slot + ')');
            };
            var failLoad = function () {
                if (window.SoundManager && SoundManager.playBuzzer) SoundManager.playBuzzer();
                if (window.FastPlayOverlay && FastPlayOverlay.toast) FastPlayOverlay.toast('Quick Load failed');
            };
            if (res && typeof res.then === 'function') {
                res.then(finishLoad, failLoad);
            } else if (res) {
                finishLoad();
            } else {
                failLoad();
            }
            return true;
        } catch (e) {
            if (window.FastPlayOverlay && FastPlayOverlay.toast) FastPlayOverlay.toast('Quick Load error: ' + e.message);
            return false;
        }
    }

    //---------------------------------------------------------- Pinning, Watch HUD & Snapshot Diff
    var PIN_KEY = 'fp_pins_' + (cfg.gameId || 'default');
    var pinCfg = { switches: [], variables: [], hudOn: false };
    try {
        var savedPins = JSON.parse(localStorage.getItem(PIN_KEY) || 'null');
        if (savedPins && typeof savedPins === 'object') {
            if (Array.isArray(savedPins.switches)) pinCfg.switches = savedPins.switches;
            if (Array.isArray(savedPins.variables)) pinCfg.variables = savedPins.variables;
            pinCfg.hudOn = !!savedPins.hudOn;
        }
    } catch (e) {}
    function savePins() {
        try { localStorage.setItem(PIN_KEY, JSON.stringify(pinCfg)); } catch (e) {}
        updateWatchHud();
    }
    function isPinned(kind, id) {
        return pinCfg[kind].indexOf(id) >= 0;
    }
    function togglePin(kind, id) {
        var arr = pinCfg[kind];
        var idx = arr.indexOf(id);
        if (idx >= 0) arr.splice(idx, 1);
        else arr.push(id);
        savePins();
    }

    var varSnapshot = null; // { switches: {}, variables: {}, time: '' }
    function takeVarSnapshot() {
        if (!window.$gameSwitches || !window.$gameVariables || !window.$dataSystem) return false;
        var sw = {}, va = {};
        var swLen = ($dataSystem.switches && $dataSystem.switches.length) || 0;
        var vaLen = ($dataSystem.variables && $dataSystem.variables.length) || 0;
        for (var i = 1; i < swLen; i++) sw[i] = !!$gameSwitches.value(i);
        for (var j = 1; j < vaLen; j++) va[j] = $gameVariables.value(j);
        var now = new Date();
        var ts = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0') + ':' + String(now.getSeconds()).padStart(2, '0');
        varSnapshot = { switches: sw, variables: va, time: ts };
        if (window.FastPlayOverlay && FastPlayOverlay.toast) FastPlayOverlay.toast('Snapshot saved (' + ts + ')');
        return true;
    }

    function computeVarDiff() {
        if (!varSnapshot || !window.$gameSwitches || !window.$gameVariables || !window.$dataSystem) return [];
        var diffs = [];
        var swNames = $dataSystem.switches || [];
        var vaNames = $dataSystem.variables || [];
        for (var i = 1; i < swNames.length; i++) {
            var cur = !!$gameSwitches.value(i);
            var prev = !!varSnapshot.switches[i];
            if (cur !== prev) {
                diffs.push({ kind: 'switches', id: i, label: swNames[i] || '', prev: prev ? 'ON' : 'OFF', cur: cur ? 'ON' : 'OFF' });
            }
        }
        for (var j = 1; j < vaNames.length; j++) {
            var vCur = $gameVariables.value(j);
            var vPrev = varSnapshot.variables[j];
            if (vCur !== vPrev) {
                diffs.push({ kind: 'variables', id: j, label: vaNames[j] || '', prev: String(vPrev), cur: String(vCur) });
            }
        }
        return diffs;
    }

    var watchHudEl = null;
    function updateWatchHud() {
        var totalPins = pinCfg.switches.length + pinCfg.variables.length;
        if (!pinCfg.hudOn || totalPins === 0 || !window.$gameSwitches || !window.$gameVariables) {
            if (watchHudEl) watchHudEl.style.display = 'none';
            return;
        }
        if (!watchHudEl && document.body) {
            watchHudEl = document.createElement('div');
            watchHudEl.id = 'fp-watch-hud';
            watchHudEl.style.cssText = 'position:fixed;top:8px;left:8px;z-index:2147483632;pointer-events:none;'
                + 'background:rgba(12,16,26,0.72);border:1px solid rgba(90,125,185,0.45);border-radius:8px;'
                + 'padding:5px 8px;color:#e6eefc;font:600 11px/1.4 sans-serif;max-width:44vw;';
            document.body.appendChild(watchHudEl);
        }
        if (!watchHudEl) return;
        var lines = [];
        var swNames = (window.$dataSystem && $dataSystem.switches) || [];
        var vaNames = (window.$dataSystem && $dataSystem.variables) || [];
        pinCfg.variables.forEach(function (id) {
            var raw = vaNames[id] || ('V#' + id);
            lines.push(trJp(raw) + ': ' + $gameVariables.value(id));
        });
        pinCfg.switches.forEach(function (id) {
            var raw = swNames[id] || ('S#' + id);
            lines.push(trJp(raw) + ': ' + ($gameSwitches.value(id) ? 'ON' : 'OFF'));
        });
        watchHudEl.textContent = lines.join('\n');
        watchHudEl.style.whiteSpace = 'pre-wrap';
        watchHudEl.style.display = 'block';
    }
    setInterval(updateWatchHud, 600);

    function endBattleTurn() {
        if (!window.SceneManager || !window.Scene_Battle || !(SceneManager._scene instanceof Scene_Battle)) return;
        if (!window.BattleManager || BattleManager._phase === 'battleEnd') return;
        var sc = SceneManager._scene;
        if (sc._actorCommandWindow) { sc._actorCommandWindow.deactivate(); sc._actorCommandWindow.close(); }
        if (sc._partyCommandWindow) { sc._partyCommandWindow.deactivate(); sc._partyCommandWindow.close(); }
        if (sc._skillWindow) sc._skillWindow.hide();
        if (sc._itemWindow) sc._itemWindow.hide();
        if (sc._enemyWindow) sc._enemyWindow.hide();
        if (sc._actorWindow) sc._actorWindow.hide();
        if (window.$gameParty && $gameParty.battleMembers) {
            $gameParty.battleMembers().forEach(function (a) {
                if (a && a.clearActions) a.clearActions();
            });
        }
        if (BattleManager.isInputting && BattleManager.isInputting() && BattleManager.startTurn) {
            BattleManager.startTurn();
        } else if (BattleManager.selectNextCommand) {
            BattleManager.selectNextCommand();
        }
        if (window.FastPlayOverlay && FastPlayOverlay.toast) FastPlayOverlay.toast('Turn ended');
    }

    //---------------------------------------------------------- Modal UI
    var modalBg = null;
    var bodyEl = null;
    var tabBtns = {};

    function ensureStyles() {
        if (document.getElementById('fp-cheat-css')) return;
        var st = document.createElement('style');
        st.id = 'fp-cheat-css';
        st.textContent =
            '#fp-cheat-bg{position:fixed;inset:0;background:rgba(6,9,16,0.78);z-index:2147483644;'
            + 'display:none;align-items:center;justify-content:center;font-family:sans-serif;}'
            + '#fp-cheat-box{background:#141926;color:#eceff4;border:1px solid #394d75;border-radius:14px;'
            + 'width:min(560px,95vw);height:min(480px,90vh);display:flex;flex-direction:column;overflow:hidden;'
            + 'box-shadow:0 10px 32px rgba(0,0,0,0.7);}'
            + '#fp-cheat-hdr{display:flex;align-items:center;justify-content:space-between;padding:10px 14px;'
            + 'background:#1b2336;border-bottom:1px solid #2e3e5e;}'
            + '#fp-cheat-hdr h3{margin:0;font-size:15px;color:#fff;}'
            + '#fp-cheat-close{background:#a83240;color:#fff;border:none;border-radius:8px;padding:5px 12px;font-weight:700;font-size:13px;}'
            + '#fp-cheat-tabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;padding:6px 8px;background:#111622;border-bottom:1px solid #26334d;}'
            + '#fp-cheat-tabs button{background:#1e273b;color:#9eb2d4;border:1px solid #2e3f61;border-radius:7px;'
            + 'padding:5px 4px;font:600 11px sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'
            + '#fp-cheat-tabs button.on{background:#3474bd;color:#fff;border-color:#5ba5f5;}'
            + '.fpc-card{background:#1a2235;border:1px solid #2b3a59;border-radius:9px;padding:8px 9px;margin-bottom:8px;}'
            + '.fpc-card-hdr{display:flex;justify-content:space-between;align-items:center;font-weight:700;font-size:12.5px;margin-bottom:5px;color:#fff;}'
            + '.fpc-stat-row{display:flex;align-items:center;gap:4px;margin-top:4px;flex-wrap:wrap;}'
            + '.fpc-stat-lbl{min-width:96px;font-size:11.5px;color:#b8c8e6;}'
            + '#fp-cheat-body{flex:1;overflow-y:auto;padding:12px;font-size:13px;}'
            + '.fpc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:8px;}'
            + '.fpc-btn{background:#222d45;color:#eef2fa;border:1px solid #3a4e75;border-radius:9px;'
            + 'padding:9px 10px;font:600 12px sans-serif;text-align:center;}'
            + '.fpc-btn.on{background:#247a4d;border-color:#4bd18c;color:#fff;}'
            + '.fpc-btn.accent{background:#2b5c96;border-color:#4f9be8;}'
            + '.fpc-row{display:flex;align-items:center;gap:6px;padding:6px 0;border-bottom:1px solid #212b40;}'
            + '.fpc-row .nm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
            + '.fpc-in{background:#0d111b;color:#fff;border:1px solid #35476b;border-radius:7px;padding:6px 9px;font-size:13px;}'
            + '.fpc-mini{background:#263452;color:#fff;border:1px solid #3e5585;border-radius:6px;padding:4px 8px;font:600 11px sans-serif;}';
        document.head.appendChild(st);
    }

    var JP_PREF_KEY = 'fp_jpen_' + (cfg.gameId || 'default');
    var jpEnabled = !!cfg.translateJpCheats;
    try {
        var savedJp = localStorage.getItem(JP_PREF_KEY);
        if (savedJp !== null) jpEnabled = (savedJp === '1');
    } catch (e) {}
    var jpCache = {};
    var JP_REGEX = /[\u3040-\u30ff\u4e00-\u9fff\u3400-\u4dbf]/;
    var jpToggleBtn = null;

    function hasJp(s) {
        return !!(s && JP_REGEX.test(s));
    }

    function warmJpBatch(list) {
        if (!jpEnabled || !window.LauncherBridge || !LauncherBridge.translateJpBatch) return;
        var missing = [];
        for (var i = 0; i < list.length; i++) {
            var s = list[i];
            if (s && hasJp(s) && jpCache[s] === undefined) {
                missing.push(s);
                jpCache[s] = s; // reserve to dedupe
            }
        }
        if (!missing.length) return;
        try {
            // Translate in chunks of 400 so huge variable lists stay snappy
            for (var c = 0; c < missing.length; c += 400) {
                var slice = missing.slice(c, c + 400);
                var raw = LauncherBridge.translateJpBatch(JSON.stringify(slice));
                var map = JSON.parse(raw || '{}');
                for (var k in map) jpCache[k] = map[k];
            }
        } catch (e) {}
    }

    function trJp(s) {
        if (!jpEnabled || !s || !hasJp(s)) return s || '';
        if (jpCache[s] !== undefined) return jpCache[s];
        if (window.LauncherBridge && LauncherBridge.translateJp) {
            try {
                var en = LauncherBridge.translateJp(s);
                jpCache[s] = en || s;
                return jpCache[s];
            } catch (e) {}
        }
        return s;
    }

    function setDualLabel(el, prefix, raw, suffix) {
        var en = trJp(raw);
        if (jpEnabled && hasJp(raw) && en && en !== raw) {
            el.innerHTML = '';
            var main = document.createElement('div');
            main.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
            main.textContent = (prefix || '') + en + (suffix || '');
            var sub = document.createElement('div');
            sub.style.cssText = 'font-size:10.5px;color:#7e93b8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
            sub.textContent = raw;
            el.appendChild(main);
            el.appendChild(sub);
        } else {
            el.textContent = (prefix || '') + (raw || '') + (suffix || '');
        }
    }

    function matchesSearch(filter, raw, extra) {
        if (!filter) return true;
        if (raw && raw.toLowerCase().indexOf(filter) >= 0) return true;
        if (extra && extra.toLowerCase().indexOf(filter) >= 0) return true;
        if (jpEnabled && raw && hasJp(raw)) {
            var en = trJp(raw);
            if (en && en.toLowerCase().indexOf(filter) >= 0) return true;
        }
        return false;
    }

    function buildModal() {
        if (modalBg) return;
        ensureStyles();
        modalBg = document.createElement('div');
        modalBg.id = 'fp-cheat-bg';

        var box = document.createElement('div');
        box.id = 'fp-cheat-box';
        box.onclick = function (e) { e.stopPropagation(); };

        var hdr = document.createElement('div');
        hdr.id = 'fp-cheat-hdr';
        var h3 = document.createElement('h3');
        h3.textContent = '🛠 FastPlay Cheat Menu';
        var hdrBtns = document.createElement('div');
        hdrBtns.style.cssText = 'display:flex;gap:6px;align-items:center;';
        jpToggleBtn = document.createElement('button');
        jpToggleBtn.style.cssText = 'border:1px solid #3e5585;border-radius:8px;padding:5px 9px;font:700 11px sans-serif;color:#fff;';
        function syncJpBtn() {
            jpToggleBtn.textContent = jpEnabled ? '🌐 JP→EN: ON' : '🌐 JP→EN';
            jpToggleBtn.style.background = jpEnabled ? '#247a4d' : '#25314b';
            jpToggleBtn.style.borderColor = jpEnabled ? '#4bd18c' : '#3e5585';
        }
        syncJpBtn();
        jpToggleBtn.onclick = function () {
            jpEnabled = !jpEnabled;
            try { localStorage.setItem(JP_PREF_KEY, jpEnabled ? '1' : '0'); } catch (e) {}
            syncJpBtn();
            renderTab();
        };
        var closeBtn = document.createElement('button');
        closeBtn.id = 'fp-cheat-close';
        closeBtn.textContent = '✕ Close';
        closeBtn.onclick = close;
        hdrBtns.appendChild(jpToggleBtn);
        hdrBtns.appendChild(closeBtn);
        hdr.appendChild(h3);
        hdr.appendChild(hdrBtns);
        box.appendChild(hdr);

        var tabs = document.createElement('div');
        tabs.id = 'fp-cheat-tabs';
        [
            ['quick',   '⚡ Quick'],
            ['battle',  '⚔ Battle'],
            ['tb',      '💬 Textbox'],
            ['history', '📜 History'],
            ['map',     '🧭 Map'],
            ['party',   '👤 Party'],
            ['items',   '🎒 Items'],
            ['vars',    '🔧 Vars'],
            ['tp',      '🗺 Warp']
        ].forEach(function (t) {
            var b = document.createElement('button');
            b.textContent = t[1];
            b.onclick = function () { state.activeTab = t[0]; renderTab(); };
            tabBtns[t[0]] = b;
            tabs.appendChild(b);
        });
        box.appendChild(tabs);

        bodyEl = document.createElement('div');
        bodyEl.id = 'fp-cheat-body';
        box.appendChild(bodyEl);

        modalBg.appendChild(box);
        modalBg.onclick = close;
        document.body.appendChild(modalBg);
    }

    function renderTab() {
        for (var k in tabBtns) tabBtns[k].classList.toggle('on', k === state.activeTab);
        bodyEl.innerHTML = '';

        if (state.activeTab === 'tb') { renderTextbox(); return; }
        if (state.activeTab === 'history') { renderHistory(); return; }
        if (!window.$gameParty) {
            bodyEl.innerHTML = '<div style="padding:18px;color:#9eb2d4;">Start or load a save file first so game data is active.</div>';
            return;
        }

        if (state.activeTab === 'quick') renderQuick();
        else if (state.activeTab === 'battle') renderBattle();
        else if (state.activeTab === 'map') renderMapEvents();
        else if (state.activeTab === 'party') renderParty();
        else if (state.activeTab === 'items') renderItems();
        else if (state.activeTab === 'vars') renderVars();
        else if (state.activeTab === 'tp') renderTeleport();
    }

    function refreshBattleUi() {
        try {
            var sc = window.SceneManager && SceneManager._scene;
            if (sc && sc._statusWindow && sc._statusWindow.refresh) sc._statusWindow.refresh();
            if (window.BattleManager && BattleManager.checkBattleEnd && window.Scene_Battle && (sc instanceof Scene_Battle)) {
                BattleManager.checkBattleEnd();
            }
        } catch (e) {}
    }

    function setBattlerHp(b, val) {
        if (!b) return;
        if (val > 0 && b.isDead && b.isDead() && b.revive) b.revive();
        if (b.setHp) b.setHp(val);
        if (val <= 0 && b.addNewState && b.deathStateId) b.addNewState(b.deathStateId());
        if (b.refresh) b.refresh();
    }

    function setBattlerMp(b, val) {
        if (!b) return;
        if (b.setMp) b.setMp(val);
        if (b.refresh) b.refresh();
    }

    function getBattlerMaxTp(b) {
        if (!b) return 100;
        try {
            if (typeof b.orgasmPoint === 'function') {
                var op = b.orgasmPoint();
                if (op > 0) return Math.round(op);
            }
            if (typeof b.maxTp === 'function') {
                var mt = b.maxTp();
                if (mt > 0) return Math.round(mt);
            }
        } catch (e) {}
        return 100;
    }

    function setBattlerTp(b, val) {
        if (!b) return;
        val = Math.max(0, Math.round(val));
        if (typeof b.setPleasure === 'function') b.setPleasure(val);
        else if (b.setTp) b.setTp(val);
        if (b.refresh) b.refresh();
    }

    function getTpLabel() {
        try {
            if (window.TextManager && TextManager.tpA) {
                var t = String(TextManager.tpA).trim();
                if (t && t.length <= 12) return t;
            }
        } catch (e) {}
        return 'TP';
    }

    function clearBattlerStates(b) {
        if (!b) return;
        if (b.clearStates) b.clearStates();
        if (b.clearBuffs) b.clearBuffs();
        if (b.refresh) b.refresh();
    }

    function buffAllParams(b, up) {
        if (!b) return;
        for (var p = 0; p < 8; p++) {
            if (up && b.addBuff) { b.addBuff(p, 5); b.addBuff(p, 5); }
            else if (!up && b.addDebuff) { b.addDebuff(p, 5); b.addDebuff(p, 5); }
        }
        if (b.refresh) b.refresh();
    }

    function renderBattle() {
        var inBattle = !!(window.SceneManager && window.Scene_Battle && (SceneManager._scene instanceof Scene_Battle));
        var enemies = (inBattle && window.$gameTroop && $gameTroop.members) ? $gameTroop.members() : [];
        var party = ($gameParty.battleMembers ? $gameParty.battleMembers() : ($gameParty.members ? $gameParty.members() : []));

        // Quick bulk controls
        var bulk = document.createElement('div');
        bulk.className = 'fpc-card';
        bulk.innerHTML = '<div class="fpc-card-hdr"><span>⚡ Bulk Battle Actions</span><span style="font-size:11px;color:#8fb4e8;">'
            + (inBattle ? 'In Battle' : 'Out of Battle (Party Only)') + '</span></div>';

        var tpName = getTpLabel();
        var pRow = document.createElement('div');
        pRow.className = 'fpc-stat-row';
        var pLbl = document.createElement('span'); pLbl.className = 'fpc-stat-lbl'; pLbl.textContent = 'All Party:';
        pRow.appendChild(pLbl);
        [
            ['Full All', '#247a4d', function () { party.forEach(function (a) { setBattlerHp(a, a.mhp); setBattlerMp(a, a.mmp); setBattlerTp(a, getBattlerMaxTp(a)); clearBattlerStates(a); }); }],
            ['HP 1', null, function () { party.forEach(function (a) { setBattlerHp(a, 1); }); }],
            ['MP Full', null, function () { party.forEach(function (a) { setBattlerMp(a, a.mmp); }); }],
            [tpName + ' 0', null, function () { party.forEach(function (a) { setBattlerTp(a, 0); }); }],
            [tpName + ' Full', null, function () { party.forEach(function (a) { setBattlerTp(a, getBattlerMaxTp(a)); }); }],
            ['+Buffs', null, function () { party.forEach(function (a) { buffAllParams(a, true); }); }]
        ].forEach(function (act) {
            var b = document.createElement('button');
            b.className = 'fpc-mini';
            if (act[1]) b.style.background = act[1];
            b.textContent = act[0];
            b.onclick = function () { act[2](); refreshBattleUi(); renderTab(); };
            pRow.appendChild(b);
        });
        bulk.appendChild(pRow);

        if (enemies.length > 0) {
            var eRow = document.createElement('div');
            eRow.className = 'fpc-stat-row';
            var eLbl = document.createElement('span'); eLbl.className = 'fpc-stat-lbl'; eLbl.textContent = 'All Enemies:';
            eRow.appendChild(eLbl);
            [
                ['HP 0', '#a33240', function () { enemies.forEach(function (e) { setBattlerHp(e, 0); }); }],
                ['HP 1', '#8a4f24', function () { enemies.forEach(function (e) { setBattlerHp(e, 1); }); }],
                ['HP Full', null, function () { enemies.forEach(function (e) { setBattlerHp(e, e.mhp); }); }],
                ['MP 0', null, function () { enemies.forEach(function (e) { setBattlerMp(e, 0); }); }],
                [tpName + ' 0', null, function () { enemies.forEach(function (e) { setBattlerTp(e, 0); }); }],
                [tpName + ' 99%', '#6e3a7a', function () { enemies.forEach(function (e) { var m = getBattlerMaxTp(e); setBattlerTp(e, Math.max(1, m - 1)); }); }],
                [tpName + ' Full', '#9e3276', function () { enemies.forEach(function (e) { setBattlerTp(e, getBattlerMaxTp(e)); }); }],
                ['-Debuff', null, function () { enemies.forEach(function (e) { buffAllParams(e, false); }); }],
                ['⏭ End Turn', '#394f78', function () { close(); endBattleTurn(); }],
                ['⚔ Win', '#2b5c96', function () { close(); battleVictory(); }]
            ].forEach(function (act) {
                var b = document.createElement('button');
                b.className = 'fpc-mini';
                if (act[1]) b.style.background = act[1];
                b.textContent = act[0];
                b.onclick = function () { act[2](); refreshBattleUi(); renderTab(); };
                eRow.appendChild(b);
            });
            bulk.appendChild(eRow);
        }
        bodyEl.appendChild(bulk);

        function addBattlerCard(b, isEnemy) {
            if (!b) return;
            var card = document.createElement('div');
            card.className = 'fpc-card';
            if (isEnemy) card.style.borderColor = '#5c3340';

            var statesArr = (b.states ? b.states() : []).map(function (s) { return s && s.name; }).filter(Boolean);
            var hdr = document.createElement('div');
            hdr.className = 'fpc-card-hdr';
            hdr.innerHTML = '<span>' + (isEnemy ? '👹 ' : '🛡 ') + (b.name ? b.name() : 'Battler') + '</span>'
                + '<span style="font-size:11px;color:' + (isEnemy ? '#f2a2ab' : '#9ad1b0') + ';">'
                + (statesArr.length ? statesArr.slice(0, 3).join(', ') : (b.isDead && b.isDead() ? 'KO' : 'OK')) + '</span>';
            card.appendChild(hdr);

            var maxTp = getBattlerMaxTp(b);
            var curTp = (typeof b.pleasure === 'number' && typeof b.orgasmPoint === 'function') ? Math.round(b.pleasure) : b.tp;
            function addStatControls(label, cur, max, onSet, presets) {
                var row = document.createElement('div');
                row.className = 'fpc-stat-row';
                var lbl = document.createElement('span');
                lbl.className = 'fpc-stat-lbl';
                lbl.textContent = label + ': ' + cur + '/' + max;
                row.appendChild(lbl);
                (presets || [['0', 0], ['1', 1], ['Full', max]]).forEach(function (p) {
                    var btn = document.createElement('button');
                    btn.className = 'fpc-mini';
                    btn.textContent = p[0];
                    btn.onclick = function () { onSet(p[1]); refreshBattleUi(); renderTab(); };
                    row.appendChild(btn);
                });
                var setBtn = document.createElement('button');
                setBtn.className = 'fpc-mini';
                setBtn.textContent = 'Set';
                setBtn.onclick = function () {
                    var v = window.prompt('Set ' + label + ' (0–' + max + '):', String(cur));
                    if (v === null) return;
                    var n = parseInt(v, 10);
                    if (!isNaN(n)) { onSet(n); refreshBattleUi(); renderTab(); }
                };
                row.appendChild(setBtn);
                card.appendChild(row);
            }

            addStatControls('HP', b.hp, b.mhp, function (v) { setBattlerHp(b, v); });
            addStatControls('MP', b.mp, b.mmp, function (v) { setBattlerMp(b, v); });
            addStatControls(tpName, curTp, maxTp, function (v) { setBattlerTp(b, v); }, [
                ['0', 0],
                ['50%', Math.round(maxTp * 0.5)],
                ['99%', Math.max(1, maxTp - 1)],
                ['Full', maxTp]
            ]);

            var extraRow = document.createElement('div');
            extraRow.className = 'fpc-stat-row';
            var exLbl = document.createElement('span'); exLbl.className = 'fpc-stat-lbl'; exLbl.textContent = 'Stats/States:';
            extraRow.appendChild(exLbl);
            [
                ['Clear States', function () { clearBattlerStates(b); }],
                ['+All Buffs', function () { buffAllParams(b, true); }],
                ['-All Debuffs', function () { buffAllParams(b, false); }]
            ].forEach(function (act) {
                var btn = document.createElement('button');
                btn.className = 'fpc-mini';
                btn.textContent = act[0];
                btn.onclick = function () { act[1](); refreshBattleUi(); renderTab(); };
                extraRow.appendChild(btn);
            });
            card.appendChild(extraRow);
            bodyEl.appendChild(card);
        }

        if (enemies.length > 0) {
            enemies.forEach(function (e) { addBattlerCard(e, true); });
        }
        party.forEach(function (a) { addBattlerCard(a, false); });
    }

    function renderHistory() {
        var top = document.createElement('div');
        top.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;';
        var q = document.createElement('input');
        q.className = 'fpc-in'; q.placeholder = 'Search dialog history…'; q.style.flex = '1';
        var clr = document.createElement('button');
        clr.className = 'fpc-mini'; clr.textContent = 'Clear';
        clr.onclick = function () { dialogHistory.length = 0; renderHistory(); };
        top.appendChild(q); top.appendChild(clr);
        bodyEl.appendChild(top);

        var list = document.createElement('div');
        bodyEl.appendChild(list);

        function draw() {
            list.innerHTML = '';
            var filter = q.value.trim().toLowerCase();
            var items = dialogHistory.slice().reverse();
            var shown = 0;
            items.forEach(function (entry) {
                if (filter && entry.text.toLowerCase().indexOf(filter) < 0
                        && entry.speaker.toLowerCase().indexOf(filter) < 0) return;
                shown++;
                var r = document.createElement('div');
                r.style.cssText = 'padding:7px 8px;margin-bottom:6px;background:#1a2235;border:1px solid #2b3a59;border-radius:8px;';
                var head = document.createElement('div');
                head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;font-size:11px;color:#8fb4e8;';
                head.innerHTML = '<b>' + (entry.speaker || 'Narration') + '</b><span>' + entry.time + '</span>';
                var cp = document.createElement('button');
                cp.className = 'fpc-mini'; cp.textContent = '📋';
                cp.style.marginLeft = '6px';
                cp.onclick = function () {
                    var full = (entry.speaker ? (entry.speaker + ': ') : '') + entry.text;
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        navigator.clipboard.writeText(full).catch(function () {});
                    }
                    if (window.FastPlayOverlay && FastPlayOverlay.toast) FastPlayOverlay.toast('Copied line');
                };
                head.appendChild(cp);
                var txt = document.createElement('div');
                txt.style.cssText = 'white-space:pre-wrap;color:#eef2fa;font-size:12.5px;line-height:1.35;';
                txt.textContent = entry.text;
                r.appendChild(head); r.appendChild(txt);
                list.appendChild(r);
            });
            if (shown === 0) {
                list.innerHTML = '<div style="padding:14px;color:#8fa3c7;">No dialog recorded yet. Lines appear here automatically as you play.</div>';
            }
        }
        q.oninput = draw;
        draw();
    }

    function classifyEvent(ev) {
        var list = ev.list ? ev.list() : [];
        var hasTransfer = false, hasShop = false, hasBattle = false, hasDialog = false;
        for (var i = 0; i < list.length; i++) {
            var code = list[i] && list[i].code;
            if (code === 201) hasTransfer = true;
            else if (code === 302) hasShop = true;
            else if (code === 301) hasBattle = true;
            else if (code === 101) hasDialog = true;
        }
        if (hasTransfer) return '🚪 Transfer';
        if (hasShop) return '🛒 Shop';
        if (hasBattle) return '⚔ Battle';
        if (hasDialog) return '💬 Dialog';
        return '✨ Event';
    }

    function renderMapEvents() {
        if (!window.$gameMap || !$gameMap.events) {
            bodyEl.innerHTML = '<div style="padding:14px;color:#8fa3c7;">Not on a map.</div>';
            return;
        }
        var top = document.createElement('div');
        top.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;align-items:center;';
        var q = document.createElement('input');
        q.className = 'fpc-in'; q.placeholder = 'Filter events on current map…'; q.style.flex = '1';
        top.appendChild(q);
        bodyEl.appendChild(top);

        var list = document.createElement('div');
        bodyEl.appendChild(list);

        var px = window.$gamePlayer ? $gamePlayer.x : 0;
        var py = window.$gamePlayer ? $gamePlayer.y : 0;

        function draw() {
            list.innerHTML = '';
            var filter = q.value.trim().toLowerCase();
            var events = $gameMap.events().filter(function (ev) {
                if (!ev || ev._erased || !ev.page || !ev.page()) return false;
                var cmds = ev.list ? ev.list() : [];
                return cmds.length > 1;
            });
            events.sort(function (a, b) {
                var da = Math.abs(a.x - px) + Math.abs(a.y - py);
                var db = Math.abs(b.x - px) + Math.abs(b.y - py);
                return da - db;
            });
            if (jpEnabled) {
                warmJpBatch(events.map(function (ev) {
                    var d = ev.event ? ev.event() : null;
                    return (d && d.name) ? d.name : '';
                }));
            }
            var shown = 0;
            events.forEach(function (ev) {
                var data = ev.event ? ev.event() : null;
                var name = (data && data.name) ? data.name : ('Event #' + ev.eventId());
                var kind = classifyEvent(ev);
                if (!matchesSearch(filter, name, kind)) return;
                shown++;
                var dist = Math.abs(ev.x - px) + Math.abs(ev.y - py);
                var r = document.createElement('div');
                r.className = 'fpc-row';
                var nm = document.createElement('span');
                nm.className = 'nm';
                setDualLabel(nm, kind + ' • ', name, ' (' + ev.x + ',' + ev.y + ' • ' + dist + 'm)');
                r.appendChild(nm);

                var warpBtn = document.createElement('button');
                warpBtn.className = 'fpc-mini';
                warpBtn.style.background = '#2b5c96';
                warpBtn.textContent = 'Warp';
                warpBtn.onclick = function () {
                    if (!window.$gamePlayer) return;
                    // Find an adjacent passable tile, else warp directly onto event tile
                    var dirs = [[0, 1], [0, -1], [-1, 0], [1, 0], [0, 0]];
                    var tx = ev.x, ty = ev.y;
                    for (var d = 0; d < dirs.length; d++) {
                        var nx = ev.x + dirs[d][0], ny = ev.y + dirs[d][1];
                        if ($gameMap.isValid(nx, ny) && ($gameMap.isPassable(nx, ny, 2) || d === 4)) {
                            tx = nx; ty = ny; break;
                        }
                    }
                    $gamePlayer.locate(tx, ty);
                    close();
                };
                var trigBtn = document.createElement('button');
                trigBtn.className = 'fpc-mini';
                trigBtn.style.background = '#247a4d';
                trigBtn.textContent = 'Trigger';
                trigBtn.onclick = function () {
                    close();
                    if (ev.start) ev.start();
                };
                r.appendChild(warpBtn);
                r.appendChild(trigBtn);
                list.appendChild(r);
            });
            if (shown === 0) {
                list.innerHTML = '<div style="padding:14px;color:#8fa3c7;">No active interactive events found on this map.</div>';
            }
        }
        q.oninput = draw;
        draw();
    }

    function renderTextbox() {
        function addSlider(label, min, max, step, val, unit, onChange) {
            var wrap = document.createElement('div');
            wrap.style.cssText = 'margin-bottom:10px;';
            var lbl = document.createElement('div');
            lbl.style.cssText = 'display:flex;justify-content:space-between;color:#cfd9ee;font-size:12px;margin-bottom:3px;';
            var vSpan = document.createElement('span');
            vSpan.textContent = val + unit;
            lbl.appendChild(document.createTextNode(label));
            lbl.appendChild(vSpan);
            var inp = document.createElement('input');
            inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = val;
            inp.style.width = '100%';
            inp.oninput = function () {
                var n = Number(inp.value);
                vSpan.textContent = n + unit;
                onChange(n);
                saveTb();
            };
            wrap.appendChild(lbl);
            wrap.appendChild(inp);
            bodyEl.appendChild(wrap);
        }

        addSlider('Textbox Background Opacity', 0, 100, 5, tbCfg.bgOpacity, '%', function (v) { tbCfg.bgOpacity = v; });
        addSlider('Text Opacity', 25, 100, 5, tbCfg.textOpacity, '%', function (v) { tbCfg.textOpacity = v; });
        addSlider('Textbox X Offset', -300, 300, 10, tbCfg.offsetX, ' px', function (v) { tbCfg.offsetX = v; });
        addSlider('Textbox Y Offset', -300, 300, 10, tbCfg.offsetY, ' px', function (v) { tbCfg.offsetY = v; });
        addSlider('Textbox Scale', 60, 130, 5, tbCfg.scale, '%', function (v) { tbCfg.scale = v; });

        var g = document.createElement('div');
        g.className = 'fpc-grid';
        g.style.marginTop = '8px';
        g.appendChild(mkBtn('Hide Textbox: ' + (tbCfg.hideBox ? 'ON' : 'OFF'), tbCfg.hideBox ? 'on' : '', function () {
            tbCfg.hideBox = !tbCfg.hideBox; saveTb(); renderTab();
        }));
        g.appendChild(mkBtn('Hide Quick Btns: ' + (tbCfg.hideQuickButtons ? 'ON' : 'OFF'), tbCfg.hideQuickButtons ? 'on' : '', function () {
            tbCfg.hideQuickButtons = !tbCfg.hideQuickButtons; saveTb(); renderTab();
        }));
        g.appendChild(mkBtn('Instant Text: ' + (tbCfg.instantText ? 'ON' : 'OFF'), tbCfg.instantText ? 'on' : '', function () {
            tbCfg.instantText = !tbCfg.instantText; saveTb(); renderTab();
        }));
        g.appendChild(mkBtn('Auto-Dialog: ' + AUTO_MODES[state.autoIdx].label, state.autoIdx > 0 ? 'on' : '', function () {
            cycleAuto(); renderTab();
        }));
        g.appendChild(mkBtn('↺ Reset Textbox', '', function () {
            tbCfg.bgOpacity = 100; tbCfg.textOpacity = 100;
            tbCfg.offsetX = 0; tbCfg.offsetY = 0; tbCfg.scale = 100;
            tbCfg.hideBox = false; tbCfg.hideQuickButtons = false; tbCfg.instantText = false;
            saveTb();
            var mw = window.SceneManager && SceneManager._scene && SceneManager._scene._messageWindow;
            if (mw && mw._fpBaseX !== undefined) { mw.x = mw._fpBaseX; mw.y = mw._fpBaseY; }
            renderTab();
        }));
        bodyEl.appendChild(g);
    }

    function mkBtn(text, cls, fn) {
        var b = document.createElement('button');
        b.className = 'fpc-btn' + (cls ? (' ' + cls) : '');
        b.textContent = text;
        b.onclick = fn;
        return b;
    }

    function renderQuick() {
        var g = document.createElement('div');
        g.className = 'fpc-grid';

        g.appendChild(mkBtn('God Mode: ' + (state.godMode ? 'ON' : 'OFF'), state.godMode ? 'on' : '', function () {
            state.godMode = !state.godMode; renderTab();
        }));
        g.appendChild(mkBtn('No Clip: ' + (state.noClip ? 'ON' : 'OFF'), state.noClip ? 'on' : '', function () {
            state.noClip = !state.noClip;
            // Also clear any stuck $gamePlayer._through (e.g. from an earlier save or cutscene)
            if (!state.noClip && window.$gamePlayer && $gamePlayer.setThrough) {
                $gamePlayer.setThrough(false);
            }
            renderTab();
        }));
        g.appendChild(mkBtn('No Encounters: ' + (state.noEncounters ? 'ON' : 'OFF'), state.noEncounters ? 'on' : '', function () {
            state.noEncounters = !state.noEncounters; renderTab();
        }));
        g.appendChild(mkBtn('Move Speed: ' + MOVE_MODES[state.moveIdx].label, state.moveIdx > 0 ? 'on' : '', function () {
            cycleMoveSpeed();
            renderTab();
        }));
        g.appendChild(mkBtn('Game Speed: ' + state.speed + '×', state.speed > 1 ? 'on' : '', function () {
            var sp = [1, 1.5, 2, 3, 5];
            state.speed = sp[(sp.indexOf(state.speed) + 1) % sp.length];
            renderTab();
        }));
        g.appendChild(mkBtn('💚 Full Party Recover', 'accent', function () { recoverParty(); }));
        g.appendChild(mkBtn('⚔ Instant Battle Win', 'accent', function () { close(); battleVictory(); }));
        g.appendChild(mkBtn('🏃 Escape Battle', '', function () { close(); battleEscape(); }));
        g.appendChild(mkBtn('💾 Open Save Menu', '', function () {
            close();
            if (window.SceneManager && window.Scene_Save) SceneManager.push(Scene_Save);
        }));
        g.appendChild(mkBtn('⚡ Quick Save (Slot ' + quickSaveSlot() + ')', 'accent', function () {
            close();
            quickSave();
        }));
        g.appendChild(mkBtn('📂 Quick Load (Slot ' + quickSaveSlot() + ')', '', function () {
            close();
            quickLoad();
        }));
        g.appendChild(mkBtn('⏪ Rewind (' + rewindStack.length + ' saved)', '', function () {
            close();
            rewindStep();
        }));
        g.appendChild(mkBtn('🔓 Unstick Cutscene', '', function () {
            close();
            unstickCutscene();
        }));
        if (window.GeneralCheat && (GeneralCheat.openCheatModal || GeneralCheat.toggleCheatModal)) {
            g.appendChild(mkBtn('★ Game Built-in Cheats', 'accent', function () {
                close();
                if (GeneralCheat.openCheatModal) GeneralCheat.openCheatModal();
                else GeneralCheat.toggleCheatModal();
            }));
        }
        bodyEl.appendChild(g);
    }

    function renderParty() {
        var goldRow = document.createElement('div');
        goldRow.className = 'fpc-row';
        goldRow.innerHTML = '<span class="nm"><b>Gold:</b> ' + $gameParty.gold() + '</span>';
        [1000, 10000, 100000].forEach(function (amt) {
            var b = document.createElement('button');
            b.className = 'fpc-mini';
            b.textContent = '+' + (amt >= 1000 ? (amt / 1000) + 'K' : amt);
            b.onclick = function () { $gameParty.gainGold(amt); renderTab(); };
            goldRow.appendChild(b);
        });
        bodyEl.appendChild(goldRow);

        var members = $gameParty.members ? $gameParty.members() : [];
        members.forEach(function (actor) {
            if (!actor) return;
            var r = document.createElement('div');
            r.className = 'fpc-row';
            var nm = document.createElement('span');
            nm.className = 'nm';
            setDualLabel(nm, '', actor.name(), '  Lv.' + actor.level + '  (HP ' + actor.hp + '/' + actor.mhp + ')');
            r.appendChild(nm);

            var lv1 = document.createElement('button');
            lv1.className = 'fpc-mini'; lv1.textContent = '+1 Lv';
            lv1.onclick = function () { if (actor.changeLevel) actor.changeLevel(actor.level + 1, false); renderTab(); };
            var lv10 = document.createElement('button');
            lv10.className = 'fpc-mini'; lv10.textContent = '+10 Lv';
            lv10.onclick = function () { if (actor.changeLevel) actor.changeLevel(actor.level + 10, false); renderTab(); };
            var stUp = document.createElement('button');
            stUp.className = 'fpc-mini'; stUp.textContent = '+25 Stats';
            stUp.onclick = function () {
                if (actor.addParam) {
                    actor.addParam(0, 250); actor.addParam(1, 100);
                    for (var p = 2; p < 8; p++) actor.addParam(p, 25);
                    actor.recoverAll();
                }
                renderTab();
            };
            r.appendChild(lv1); r.appendChild(lv10); r.appendChild(stUp);
            bodyEl.appendChild(r);
        });
    }

    function renderItems() {
        var top = document.createElement('div');
        top.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap;';
        [['items', 'Items'], ['weapons', 'Weapons'], ['armors', 'Armors']].forEach(function (k) {
            var b = document.createElement('button');
            b.className = 'fpc-mini';
            if (state.itemKind === k[0]) b.style.background = '#3474bd';
            b.textContent = k[1];
            b.onclick = function () { state.itemKind = k[0]; renderTab(); };
            top.appendChild(b);
        });
        var q = document.createElement('input');
        q.className = 'fpc-in';
        q.placeholder = 'Search…';
        q.style.flex = '1';
        top.appendChild(q);
        bodyEl.appendChild(top);

        var list = document.createElement('div');
        bodyEl.appendChild(list);

        function drawList() {
            list.innerHTML = '';
            var db = state.itemKind === 'weapons' ? window.$dataWeapons
                : (state.itemKind === 'armors' ? window.$dataArmors : window.$dataItems);
            if (!db) return;
            if (jpEnabled) {
                var allNames = [];
                for (var j = 1; j < db.length; j++) if (db[j] && db[j].name) allNames.push(db[j].name);
                warmJpBatch(allNames);
            }
            var filter = q.value.trim().toLowerCase();
            var shown = 0;
            for (var i = 1; i < db.length && shown < 80; i++) {
                var item = db[i];
                if (!item || !item.name) continue;
                if (!matchesSearch(filter, item.name, String(item.id))) continue;
                shown++;
                (function (it) {
                    var r = document.createElement('div');
                    r.className = 'fpc-row';
                    var cnt = $gameParty.numItems ? $gameParty.numItems(it) : 0;
                    var nm = document.createElement('span');
                    nm.className = 'nm';
                    setDualLabel(nm, '#' + it.id + ' ', it.name, ' (x' + cnt + ')');
                    r.appendChild(nm);
                    [1, 10, 99].forEach(function (n) {
                        var b = document.createElement('button');
                        b.className = 'fpc-mini'; b.textContent = '+' + n;
                        b.onclick = function () { $gameParty.gainItem(it, n); drawList(); };
                        r.appendChild(b);
                    });
                    list.appendChild(r);
                })(item);
            }
        }
        q.oninput = drawList;
        drawList();
    }

    function renderVars() {
        var pinTotal = pinCfg.switches.length + pinCfg.variables.length;
        var diffList = varSnapshot ? computeVarDiff() : [];

        var top = document.createElement('div');
        top.style.cssText = 'display:flex;gap:5px;margin-bottom:6px;flex-wrap:wrap;align-items:center;';
        [
            ['switches',  'Switches'],
            ['variables', 'Variables'],
            ['pinned',    '📌 Pinned' + (pinTotal ? (' (' + pinTotal + ')') : '')],
            ['diff',      'Δ Diff' + (varSnapshot ? (' (' + diffList.length + ')') : '')]
        ].forEach(function (k) {
            var b = document.createElement('button');
            b.className = 'fpc-mini';
            if (state.varKind === k[0]) b.style.background = '#3474bd';
            b.textContent = k[1];
            b.onclick = function () { state.varKind = k[0]; renderTab(); };
            top.appendChild(b);
        });

        var snapBtn = document.createElement('button');
        snapBtn.className = 'fpc-mini';
        snapBtn.style.background = varSnapshot ? '#247a4d' : '#2b5c96';
        snapBtn.textContent = varSnapshot ? ('📸 Re-Snap (' + varSnapshot.time + ')') : '📸 Snapshot';
        snapBtn.onclick = function () { takeVarSnapshot(); renderTab(); };
        top.appendChild(snapBtn);
        bodyEl.appendChild(top);

        var searchRow = document.createElement('div');
        searchRow.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;align-items:center;';
        var q = document.createElement('input');
        q.className = 'fpc-in'; q.placeholder = 'Search by name or #id…'; q.style.flex = '1';
        searchRow.appendChild(q);
        if (state.varKind === 'pinned') {
            var hudBtn = document.createElement('button');
            hudBtn.className = 'fpc-mini';
            hudBtn.style.background = pinCfg.hudOn ? '#247a4d' : '#33415e';
            hudBtn.textContent = '👁 Watch HUD: ' + (pinCfg.hudOn ? 'ON' : 'OFF');
            hudBtn.onclick = function () { pinCfg.hudOn = !pinCfg.hudOn; savePins(); renderTab(); };
            searchRow.appendChild(hudBtn);
        }
        bodyEl.appendChild(searchRow);

        var list = document.createElement('div');
        bodyEl.appendChild(list);

        function appendVarRow(kind, id, lbl, diffSuffix) {
            var r = document.createElement('div');
            r.className = 'fpc-row';

            var pinB = document.createElement('button');
            pinB.className = 'fpc-mini';
            var pinned = isPinned(kind, id);
            pinB.style.background = pinned ? '#9a6b18' : '#1e273b';
            pinB.style.padding = '3px 6px';
            pinB.textContent = '📌';
            pinB.onclick = function () { togglePin(kind, id); renderTab(); };
            r.appendChild(pinB);

            var nm = document.createElement('span');
            nm.className = 'nm';
            var prefix = (state.varKind === 'pinned' || state.varKind === 'diff')
                ? ((kind === 'switches' ? 'S#' : 'V#') + id + ' ')
                : ('#' + id + ' ');
            setDualLabel(nm, prefix, lbl || '(unnamed)', diffSuffix || '');
            r.appendChild(nm);

            if (kind === 'switches') {
                var on = $gameSwitches.value(id);
                var b = document.createElement('button');
                b.className = 'fpc-mini';
                b.style.background = on ? '#247a4d' : '#4a2832';
                b.textContent = on ? 'ON' : 'OFF';
                b.onclick = function () { $gameSwitches.setValue(id, !on); updateWatchHud(); drawList(); };
                r.appendChild(b);
            } else {
                var inp = document.createElement('input');
                inp.className = 'fpc-in';
                inp.style.width = '76px';
                inp.value = String($gameVariables.value(id));
                var setB = document.createElement('button');
                setB.className = 'fpc-mini'; setB.textContent = 'Set';
                setB.onclick = function () {
                    var v = Number(inp.value);
                    $gameVariables.setValue(id, isNaN(v) ? inp.value : v);
                    updateWatchHud();
                    drawList();
                };
                r.appendChild(inp); r.appendChild(setB);
            }
            list.appendChild(r);
        }

        function drawList() {
            list.innerHTML = '';
            var filter = q.value.trim().toLowerCase();
            var swNames = ($dataSystem && $dataSystem.switches) || [];
            var vaNames = ($dataSystem && $dataSystem.variables) || [];

            if (state.varKind === 'pinned') {
                if (jpEnabled) {
                    var pNames = [];
                    pinCfg.switches.forEach(function (id) { if (swNames[id]) pNames.push(swNames[id]); });
                    pinCfg.variables.forEach(function (id) { if (vaNames[id]) pNames.push(vaNames[id]); });
                    warmJpBatch(pNames);
                }
                var shownP = 0;
                pinCfg.variables.forEach(function (id) {
                    var lbl = vaNames[id] || '';
                    if (!matchesSearch(filter, lbl, String(id))) return;
                    shownP++;
                    appendVarRow('variables', id, lbl, '');
                });
                pinCfg.switches.forEach(function (id) {
                    var lbl = swNames[id] || '';
                    if (!matchesSearch(filter, lbl, String(id))) return;
                    shownP++;
                    appendVarRow('switches', id, lbl, '');
                });
                if (shownP === 0) {
                    list.innerHTML = '<div style="padding:14px;color:#8fa3c7;">No pinned variables or switches yet. Tap 📌 on any row in Switches, Variables, or Δ Diff to pin it here (and optionally show it in the Watch HUD).</div>';
                }
                return;
            }

            if (state.varKind === 'diff') {
                if (!varSnapshot) {
                    list.innerHTML = '<div style="padding:14px;color:#8fa3c7;">Tap <b>📸 Snapshot</b> before an event or choice, play a bit, then come back here to see every switch and variable that changed!</div>';
                    return;
                }
                var diffs = computeVarDiff();
                if (jpEnabled) warmJpBatch(diffs.map(function (d) { return d.label; }));
                var shownD = 0;
                diffs.forEach(function (d) {
                    if (!matchesSearch(filter, d.label, String(d.id))) return;
                    shownD++;
                    appendVarRow(d.kind, d.id, d.label, '  [' + d.prev + ' → ' + d.cur + ']');
                });
                if (shownD === 0) {
                    list.innerHTML = '<div style="padding:14px;color:#8fa3c7;">No switches or variables have changed since snapshot (' + varSnapshot.time + ').</div>';
                }
                return;
            }

            var names = state.varKind === 'switches' ? swNames : vaNames;
            if (!names.length) return;
            if (jpEnabled) {
                var allNames = [];
                for (var j = 1; j < names.length; j++) if (names[j]) allNames.push(names[j]);
                warmJpBatch(allNames);
            }
            var shown = 0;
            for (var i = 1; i < names.length && shown < 80; i++) {
                var label = names[i] || '';
                if (!matchesSearch(filter, label, String(i))) continue;
                if (!filter && !label) continue;
                shown++;
                appendVarRow(state.varKind, i, label, '');
            }
        }
        q.oninput = drawList;
        drawList();
    }

    function renderTeleport() {
        var coords = document.createElement('div');
        coords.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;align-items:center;';
        var q = document.createElement('input');
        q.className = 'fpc-in'; q.placeholder = 'Search map…'; q.style.flex = '1';
        var xIn = document.createElement('input');
        xIn.className = 'fpc-in'; xIn.style.width = '54px'; xIn.value = '5'; xIn.placeholder = 'X';
        var yIn = document.createElement('input');
        yIn.className = 'fpc-in'; yIn.style.width = '54px'; yIn.value = '5'; yIn.placeholder = 'Y';
        coords.appendChild(q);
        coords.appendChild(document.createTextNode('X:')); coords.appendChild(xIn);
        coords.appendChild(document.createTextNode('Y:')); coords.appendChild(yIn);
        bodyEl.appendChild(coords);

        var list = document.createElement('div');
        bodyEl.appendChild(list);

        function drawMaps() {
            list.innerHTML = '';
            if (!window.$dataMapInfos) return;
            if (jpEnabled) {
                var allMaps = [];
                for (var j = 1; j < $dataMapInfos.length; j++) if ($dataMapInfos[j] && $dataMapInfos[j].name) allMaps.push($dataMapInfos[j].name);
                warmJpBatch(allMaps);
            }
            var filter = q.value.trim().toLowerCase();
            var shown = 0;
            for (var i = 1; i < $dataMapInfos.length && shown < 80; i++) {
                var m = $dataMapInfos[i];
                if (!m || !m.name) continue;
                if (!matchesSearch(filter, m.name, String(m.id))) continue;
                shown++;
                (function (map) {
                    var r = document.createElement('div');
                    r.className = 'fpc-row';
                    var nm = document.createElement('span');
                    nm.className = 'nm';
                    setDualLabel(nm, '#' + map.id + ' ', map.name, '');
                    var go = document.createElement('button');
                    go.className = 'fpc-mini'; go.style.background = '#2b5c96'; go.textContent = 'Warp';
                    go.onclick = function () {
                        var tx = parseInt(xIn.value, 10) || 5;
                        var ty = parseInt(yIn.value, 10) || 5;
                        if (window.$gamePlayer) {
                            $gamePlayer.reserveTransfer(map.id, tx, ty, 0, 0);
                            close();
                        }
                    };
                    r.appendChild(nm); r.appendChild(go);
                    list.appendChild(r);
                })(m);
            }
        }
        q.oninput = drawMaps;
        drawMaps();
    }

    function open() {
        buildModal();
        state.open = true;
        modalBg.style.display = 'flex';
        renderTab();
    }

    function close() {
        state.open = false;
        if (modalBg) modalBg.style.display = 'none';
    }

    window.FastPlayCheats = {
        open: open,
        openTab: function (tab) { state.activeTab = tab || 'quick'; open(); },
        close: close,
        toggle: function () { if (state.open) close(); else open(); },
        isOpen: function () { return state.open; },
        setSpeed: function (m) { state.speed = m; },
        cycleMoveSpeed: cycleMoveSpeed,
        getMoveMode: function () { return MOVE_MODES[state.moveIdx]; },
        onMoveChange: function (fn) { moveListeners.push(fn); },
        cycleAuto: cycleAuto,
        cancelAuto: cancelAuto,
        getAutoMode: function () { return AUTO_MODES[state.autoIdx]; },
        onAutoChange: function (fn) { autoListeners.push(fn); },
        toggleHideBox: function () { tbCfg.hideBox = !tbCfg.hideBox; saveTb(); return tbCfg.hideBox; },
        quickSave: quickSave,
        quickLoad: quickLoad,
        rewind: rewindStep,
        rewindCount: function () { return rewindStack.length; },
        takeVarSnapshot: takeVarSnapshot,
        unstickCutscene: unstickCutscene,
        recoverParty: recoverParty,
        battleVictory: battleVictory,
        endTurn: endBattleTurn
    };
}());
