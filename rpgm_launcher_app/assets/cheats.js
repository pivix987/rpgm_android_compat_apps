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

    var state = {
        godMode: false,
        noClip: false,
        noEncounters: false,
        speed: 1,
        autoIdx: 0,
        open: false,
        activeTab: 'quick',
        itemKind: 'items',
        varKind: 'switches'
    };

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

    function cleanRpgmText(raw) {
        var s = String(raw || '');
        // Resolve \V[n] and \N[n] if game data is available
        s = s.replace(/\\V\[(\d+)\]/gi, function (_, id) {
            try { return window.$gameVariables ? String($gameVariables.value(Number(id))) : ''; } catch (e) { return ''; }
        });
        s = s.replace(/\\N\[(\d+)\]/gi, function (_, id) {
            try {
                var a = window.$gameActors && $gameActors.actor(Number(id));
                return a ? a.name() : '';
            } catch (e) { return ''; }
        });
        // Strip standard RPG Maker & Yanfly escape codes
        s = s.replace(/\\[A-Za-z]+\[[^\]]*\]/g, '');
        s = s.replace(/\\[\.\|\!\^\>\<\{\}\$\\]/g, '');
        return s.replace(/\s+/g, ' ').trim();
    }

    function pushHistory(speaker, text) {
        var clean = cleanRpgmText(text);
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
    function installEngineHooks() {
        if (hooksInstalled) return;
        if (typeof SceneManager === 'undefined') return;
        hooksInstalled = true;

        // Speed multiplier hook (runs extra SceneManager.updateScene ticks)
        var speedAccum = 0;
        if (SceneManager.updateScene) {
            var origUpdateScene = SceneManager.updateScene;
            SceneManager.updateScene = function () {
                if (state.speed <= 1 || state.open) {
                    return origUpdateScene.apply(this, arguments);
                }
                speedAccum += state.speed;
                var steps = Math.min(6, Math.floor(speedAccum));
                speedAccum -= steps;
                for (var i = 0; i < Math.max(1, steps); i++) {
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
        if (tbCfg.hideBox) {
            mw.visible = false;
            if (mw._nameBoxWindow) mw._nameBoxWindow.visible = false;
            if (mw._nameWindow) mw._nameWindow.visible = false;
            return;
        }
        if (mw.isOpen && mw.isOpen()) mw.visible = true;
        var bgAlpha = Math.round(255 * Math.max(0, Math.min(100, tbCfg.bgOpacity)) / 100);
        if (tbCfg.bgOpacity < 100) {
            mw.opacity = bgAlpha;
            mw.backOpacity = Math.round(192 * tbCfg.bgOpacity / 100);
            if (mw._dimmerSprite) mw._dimmerSprite.opacity = bgAlpha;
        } else if (mw._fpHadCustomBg) {
            mw.opacity = 255;
            mw.backOpacity = 192;
            if (mw._dimmerSprite) mw._dimmerSprite.opacity = 255;
        }
        mw._fpHadCustomBg = tbCfg.bgOpacity < 100;

        var txtAlpha = Math.round(255 * Math.max(25, Math.min(100, tbCfg.textOpacity)) / 100);
        if (tbCfg.textOpacity < 100) {
            mw.contentsOpacity = txtAlpha;
        } else if (mw._fpHadCustomTxt) {
            mw.contentsOpacity = 255;
        }
        mw._fpHadCustomTxt = tbCfg.textOpacity < 100;
    }
    setInterval(installEngineHooks, 400);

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
            + '#fp-cheat-tabs{display:flex;gap:4px;padding:6px 10px;background:#111622;border-bottom:1px solid #26334d;overflow-x:auto;}'
            + '#fp-cheat-tabs button{background:#1e273b;color:#9eb2d4;border:1px solid #2e3f61;border-radius:8px;'
            + 'padding:6px 11px;font:600 12px sans-serif;white-space:nowrap;}'
            + '#fp-cheat-tabs button.on{background:#3474bd;color:#fff;border-color:#5ba5f5;}'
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
        var closeBtn = document.createElement('button');
        closeBtn.id = 'fp-cheat-close';
        closeBtn.textContent = '✕ Close';
        closeBtn.onclick = close;
        hdr.appendChild(h3);
        hdr.appendChild(closeBtn);
        box.appendChild(hdr);

        var tabs = document.createElement('div');
        tabs.id = 'fp-cheat-tabs';
        [
            ['quick',   '⚡ Quick'],
            ['tb',      '💬 Textbox'],
            ['history', '📜 History'],
            ['map',     '🧭 Map'],
            ['party',   '👤 Party & Gold'],
            ['items',   '🎒 Items'],
            ['vars',    '🔧 Switches & Vars'],
            ['tp',      '🗺 Teleport']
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
        else if (state.activeTab === 'map') renderMapEvents();
        else if (state.activeTab === 'party') renderParty();
        else if (state.activeTab === 'items') renderItems();
        else if (state.activeTab === 'vars') renderVars();
        else if (state.activeTab === 'tp') renderTeleport();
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
            var shown = 0;
            events.forEach(function (ev) {
                var data = ev.event ? ev.event() : null;
                var name = (data && data.name) ? data.name : ('Event #' + ev.eventId());
                var kind = classifyEvent(ev);
                if (filter && name.toLowerCase().indexOf(filter) < 0 && kind.toLowerCase().indexOf(filter) < 0) return;
                shown++;
                var dist = Math.abs(ev.x - px) + Math.abs(ev.y - py);
                var r = document.createElement('div');
                r.className = 'fpc-row';
                var nm = document.createElement('span');
                nm.className = 'nm';
                nm.textContent = kind + ' • ' + name + ' (' + ev.x + ',' + ev.y + ' • ' + dist + 'm)';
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
        g.appendChild(mkBtn('Instant Text: ' + (tbCfg.instantText ? 'ON' : 'OFF'), tbCfg.instantText ? 'on' : '', function () {
            tbCfg.instantText = !tbCfg.instantText; saveTb(); renderTab();
        }));
        g.appendChild(mkBtn('Auto-Dialog: ' + AUTO_MODES[state.autoIdx].label, state.autoIdx > 0 ? 'on' : '', function () {
            cycleAuto(); renderTab();
        }));
        g.appendChild(mkBtn('↺ Reset Textbox', '', function () {
            tbCfg.bgOpacity = 100; tbCfg.textOpacity = 100;
            tbCfg.offsetX = 0; tbCfg.offsetY = 0; tbCfg.scale = 100;
            tbCfg.hideBox = false; tbCfg.instantText = false;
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
        g.appendChild(mkBtn('Speed: ' + state.speed + '×', state.speed > 1 ? 'on' : '', function () {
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
            nm.textContent = actor.name() + '  Lv.' + actor.level + '  (HP ' + actor.hp + '/' + actor.mhp + ')';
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
            var filter = q.value.trim().toLowerCase();
            var shown = 0;
            for (var i = 1; i < db.length && shown < 80; i++) {
                var item = db[i];
                if (!item || !item.name) continue;
                if (filter && item.name.toLowerCase().indexOf(filter) < 0) continue;
                shown++;
                (function (it) {
                    var r = document.createElement('div');
                    r.className = 'fpc-row';
                    var cnt = $gameParty.numItems ? $gameParty.numItems(it) : 0;
                    var nm = document.createElement('span');
                    nm.className = 'nm';
                    nm.textContent = '#' + it.id + ' ' + it.name + ' (x' + cnt + ')';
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
        var top = document.createElement('div');
        top.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;';
        [['switches', 'Switches'], ['variables', 'Variables']].forEach(function (k) {
            var b = document.createElement('button');
            b.className = 'fpc-mini';
            if (state.varKind === k[0]) b.style.background = '#3474bd';
            b.textContent = k[1];
            b.onclick = function () { state.varKind = k[0]; renderTab(); };
            top.appendChild(b);
        });
        var q = document.createElement('input');
        q.className = 'fpc-in'; q.placeholder = 'Search by name or #id…'; q.style.flex = '1';
        top.appendChild(q);
        bodyEl.appendChild(top);

        var list = document.createElement('div');
        bodyEl.appendChild(list);

        function drawList() {
            list.innerHTML = '';
            var names = state.varKind === 'switches' ? ($dataSystem && $dataSystem.switches) : ($dataSystem && $dataSystem.variables);
            if (!names) return;
            var filter = q.value.trim().toLowerCase();
            var shown = 0;
            for (var i = 1; i < names.length && shown < 80; i++) {
                var label = names[i] || '';
                if (filter && label.toLowerCase().indexOf(filter) < 0 && String(i) !== filter) continue;
                if (!filter && !label) continue;
                shown++;
                (function (id, lbl) {
                    var r = document.createElement('div');
                    r.className = 'fpc-row';
                    var nm = document.createElement('span');
                    nm.className = 'nm';
                    nm.textContent = '#' + id + ' ' + (lbl || '(unnamed)');
                    r.appendChild(nm);
                    if (state.varKind === 'switches') {
                        var on = $gameSwitches.value(id);
                        var b = document.createElement('button');
                        b.className = 'fpc-mini';
                        b.style.background = on ? '#247a4d' : '#4a2832';
                        b.textContent = on ? 'ON' : 'OFF';
                        b.onclick = function () { $gameSwitches.setValue(id, !on); drawList(); };
                        r.appendChild(b);
                    } else {
                        var inp = document.createElement('input');
                        inp.className = 'fpc-in';
                        inp.style.width = '84px';
                        inp.value = String($gameVariables.value(id));
                        var setB = document.createElement('button');
                        setB.className = 'fpc-mini'; setB.textContent = 'Set';
                        setB.onclick = function () {
                            var v = Number(inp.value);
                            $gameVariables.setValue(id, isNaN(v) ? inp.value : v);
                            drawList();
                        };
                        r.appendChild(inp); r.appendChild(setB);
                    }
                    list.appendChild(r);
                })(i, label);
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
            var filter = q.value.trim().toLowerCase();
            var shown = 0;
            for (var i = 1; i < $dataMapInfos.length && shown < 80; i++) {
                var m = $dataMapInfos[i];
                if (!m || !m.name) continue;
                if (filter && m.name.toLowerCase().indexOf(filter) < 0 && String(m.id) !== filter) continue;
                shown++;
                (function (map) {
                    var r = document.createElement('div');
                    r.className = 'fpc-row';
                    var nm = document.createElement('span');
                    nm.className = 'nm';
                    nm.textContent = '#' + map.id + ' ' + map.name;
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
        cycleAuto: cycleAuto,
        cancelAuto: cancelAuto,
        getAutoMode: function () { return AUTO_MODES[state.autoIdx]; },
        onAutoChange: function (fn) { autoListeners.push(fn); },
        toggleHideBox: function () { tbCfg.hideBox = !tbCfg.hideBox; saveTb(); return tbCfg.hideBox; },
        unstickCutscene: unstickCutscene,
        recoverParty: recoverParty,
        battleVictory: battleVictory
    };
}());
