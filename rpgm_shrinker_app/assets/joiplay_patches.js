//=============================================================================
// JoiPlay / Mobile performance & compatibility patches for RPG Maker MV/MZ.
// Injected by RPGM Shrinker. Does NOT touch require(), fs, saves, or gamepads.
// All plugin-specific hooks are feature-checked so they safely no-op if absent.
//=============================================================================
(function () {
    'use strict';
    if (window.__rpgmShrinkerPatches) return;
    window.__rpgmShrinkerPatches = true;

    // 1. Touch -> mouse position sync: many custom MV menus pick the hovered item
    // from TouchInput._mouseX / _mouseY, which touchscreens do not update.
    var syncMouse = function (event) {
        var touch = event.changedTouches && event.changedTouches[0];
        if (!touch || typeof Graphics === 'undefined' || typeof TouchInput === 'undefined') return;
        TouchInput._mouseX = Graphics.pageToCanvasX(touch.pageX);
        TouchInput._mouseY = Graphics.pageToCanvasY(touch.pageY);
    };
    ['touchstart', 'touchmove', 'touchend'].forEach(function (type) {
        window.addEventListener(type, syncMouse, { capture: true, passive: true });
    });

    // 2. Oversized textures (> MAX_TEXTURE_SIZE, often 4096 px on mobile WebView):
    // copy only the active frame into a small canvas texture so sprites do not draw black.
    var maxTexture = 0;
    var textureLimit = function () {
        var gl = typeof Graphics !== 'undefined' && Graphics._renderer && Graphics._renderer.gl;
        if (!maxTexture && gl) maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
        return maxTexture || 4096;
    };
    var showFrameCopy = function (sprite) {
        var bitmap = sprite._bitmap;
        if (!bitmap || !bitmap.isReady || !bitmap.isReady()) return;
        var limit = textureLimit();
        if (bitmap.width <= limit && bitmap.height <= limit) return;
        if (sprite._needsTint && sprite._needsTint()) return;
        var source = bitmap._canvas || bitmap._image;
        var frame = sprite._realFrame || sprite._frame;
        var x = Math.floor(frame.x), y = Math.floor(frame.y);
        var w = Math.min(Math.floor(frame.width), bitmap.width - x);
        var h = Math.min(Math.floor(frame.height), bitmap.height - y);
        if (!source || w <= 0 || h <= 0) return;
        var scale = Math.min(1, limit / w, limit / h);
        var cw = Math.max(1, Math.floor(w * scale)), ch = Math.max(1, Math.floor(h * scale));
        var copy = sprite._frameCopy;
        if (!copy || copy.canvas.width !== cw || copy.canvas.height !== ch || copy.scale !== scale) {
            if (copy && copy.base) copy.base.destroy();
            var canvas = document.createElement('canvas');
            canvas.width = cw;
            canvas.height = ch;
            var base = new PIXI.BaseTexture(canvas, bitmap.smooth ? PIXI.SCALE_MODES.LINEAR : PIXI.SCALE_MODES.NEAREST, scale);
            copy = sprite._frameCopy = { canvas: canvas, base: base, scale: scale, src: null, x: -1, y: -1, w: -1, h: -1 };
        }
        if (copy.src !== source || copy.x !== x || copy.y !== y || copy.w !== w || copy.h !== h) {
            var ctx = copy.canvas.getContext('2d');
            ctx.clearRect(0, 0, cw, ch);
            ctx.drawImage(source, x, y, w, h, 0, 0, cw, ch);
            copy.base.update();
            copy.src = source; copy.x = x; copy.y = y; copy.w = w; copy.h = h;
        }
        sprite.texture.frame = Rectangle.emptyRectangle;
        sprite.texture.baseTexture = copy.base;
        sprite.texture.frame = new Rectangle(0, 0, Math.min(w, copy.base.width), Math.min(h, copy.base.height));
    };
    if (typeof Sprite !== 'undefined' && typeof TilingSprite !== 'undefined' && typeof PIXI !== 'undefined') {
        [Sprite, TilingSprite].forEach(function (type) {
            if (!type || !type.prototype || !type.prototype._refresh) return;
            var refresh = type.prototype._refresh;
            type.prototype._refresh = function () {
                if (this._frameCopy && this.texture && this.texture.baseTexture === this._frameCopy.base && this._bitmap) {
                    this.texture.frame = Rectangle.emptyRectangle;
                    this.texture.baseTexture = this._bitmap.baseTexture;
                }
                refresh.apply(this, arguments);
                showFrameCopy(this);
            };
            var destroy = type.prototype.destroy;
            type.prototype.destroy = function () {
                if (this._frameCopy) {
                    if (this._frameCopy.base) this._frameCopy.base.destroy();
                    this._frameCopy = null;
                }
                if (destroy) return destroy.apply(this, arguments);
            };
        });
    }

    // 3. Post-plugin patches applied once Scene_Boot starts.
    if (typeof Scene_Boot !== 'undefined') {
        var bootStart = Scene_Boot.prototype.start;
        Scene_Boot.prototype.start = function () {
            if (!window.__rpgmShrinkerBootPatched) {
                window.__rpgmShrinkerBootPatched = true;

                // 60 Hz render cap: prevents 90/120 Hz phones from rendering duplicate WebGL
                // frames between 60 Hz logic ticks (also fixes broken FPS Limit.js).
                if (typeof SceneManager !== 'undefined' && SceneManager.updateScene && SceneManager.renderScene) {
                    SceneManager.requestUpdate = function () {
                        if (!this._stopped) requestAnimationFrame(this.update.bind(this));
                    };
                    var renderNeeded = true;
                    var origUpdateScene = SceneManager.updateScene;
                    SceneManager.updateScene = function () {
                        renderNeeded = true;
                        return origUpdateScene.apply(this, arguments);
                    };
                    var origRenderScene = SceneManager.renderScene;
                    SceneManager.renderScene = function () {
                        if (!renderNeeded) return;
                        renderNeeded = false;
                        return origRenderScene.apply(this, arguments);
                    };
                }

                // Half-resolution lightmap + 10s texture GC for DhoomParticleLightingSystem.
                if (typeof Spriteset_Lightings !== 'undefined') {
                    var LIGHT_SCALE = 0.5;
                    var origLightInit = Spriteset_Lightings.prototype.initialize;
                    Spriteset_Lightings.prototype.initialize = function () {
                        origLightInit.apply(this, arguments);
                        if (Graphics._renderer && Graphics._renderer.textureGC) {
                            Graphics._renderer.textureGC.maxIdle = 600;
                        }
                        if (this._lightMap) {
                            this._lightMap.destroy({ destroyBase: true });
                            this._lightMap = PIXI.RenderTexture.create(
                                Math.ceil(Graphics.width * LIGHT_SCALE),
                                Math.ceil(Graphics.height * LIGHT_SCALE)
                            );
                        }
                    };
                    var origUpdateLightings = Spriteset_Lightings.prototype.updateLightings;
                    Spriteset_Lightings.prototype.updateLightings = function () {
                        var renderer = Graphics._renderer;
                        var origRender = renderer && renderer.render;
                        var lightMap = this._lightMap;
                        var container = this._container;
                        if (origRender) {
                            renderer.render = function (displayObject, renderTexture) {
                                if (displayObject === container && renderTexture === lightMap) {
                                    container.scale.x *= LIGHT_SCALE;
                                    container.scale.y *= LIGHT_SCALE;
                                    container.x *= LIGHT_SCALE;
                                    container.y *= LIGHT_SCALE;
                                }
                                return origRender.apply(this, arguments);
                            };
                        }
                        try {
                            origUpdateLightings.apply(this, arguments);
                        } finally {
                            if (origRender) renderer.render = origRender;
                        }
                    };
                }

                // Generic mobile RAM/VRAM protection: cap ImageCache.limit and unpin oldest stale
                // non-system, non-current-scene image reservations on map changes whenever total
                // decoded cache exceeds a safe mobile budget.
                var MOBILE_CACHE_LIMIT_PX = 100 * 1000 * 1000;
                var MOBILE_RESERVED_BUDGET_PX = 140 * 1000 * 1000;
                if (typeof ImageCache !== 'undefined' && typeof ImageCache.limit === 'number' && ImageCache.limit > MOBILE_CACHE_LIMIT_PX) {
                    ImageCache.limit = MOBILE_CACHE_LIMIT_PX;
                }
                function trimStaleImageCache(aggressive) {
                    try {
                        var cache = window.ImageManager && ImageManager._imageCache;
                        var items = cache && cache._items;
                        if (!items) return;
                        var sysId = ImageManager._systemReservationId;
                        var defId = ImageManager._defaultReservationId;
                        var scId = window.SceneManager && SceneManager._scene && SceneManager._scene._imageReservationId;
                        if (aggressive) {
                            var totalPx = 0;
                            var evictable = [];
                            var keys = Object.keys(items);
                            for (var i = 0; i < keys.length; i++) {
                                var k = keys[i];
                                var it = items[k];
                                if (!it || !it.bitmap || !it.bitmap.width || !it.bitmap.height) continue;
                                var px = it.bitmap.width * it.bitmap.height;
                                totalPx += px;
                                var rid = it.reservationId;
                                var url = String(it.bitmap._url || k);
                                if (rid !== undefined && rid !== null && rid !== sysId && rid !== defId && rid !== scId
                                        && url.indexOf('img/system/') < 0) {
                                    evictable.push({ item: it, px: px, touch: it.touch || 0 });
                                }
                            }
                            if (totalPx > MOBILE_RESERVED_BUDGET_PX && evictable.length) {
                                evictable.sort(function (a, b) { return a.touch - b.touch; });
                                for (var j = 0; j < evictable.length && totalPx > MOBILE_RESERVED_BUDGET_PX; j++) {
                                    delete evictable[j].item.reservationId;
                                    totalPx -= evictable[j].px;
                                }
                            }
                        }
                        if (cache._truncateCache) cache._truncateCache();
                        if (aggressive && window.Graphics && Graphics._renderer && Graphics._renderer.textureGC && Graphics._renderer.textureGC.run) {
                            Graphics._renderer.textureGC.run();
                        }
                    } catch (e) {}
                }
                if (typeof Game_Map !== 'undefined' && Game_Map.prototype && Game_Map.prototype.setup) {
                    var origMapSetup = Game_Map.prototype.setup;
                    Game_Map.prototype.setup = function () {
                        trimStaleImageCache(true);
                        return origMapSetup.apply(this, arguments);
                    };
                }
                if (typeof SceneManager !== 'undefined' && SceneManager.changeScene) {
                    var origChangeScene = SceneManager.changeScene;
                    SceneManager.changeScene = function () {
                        var wasChanging = this.isSceneChanging && this.isSceneChanging() && (!this.isCurrentSceneBusy || !this.isCurrentSceneBusy());
                        var res = origChangeScene.apply(this, arguments);
                        if (wasChanging) trimStaleImageCache(false);
                        return res;
                    };
                }

                // Choice box text fade-in during box intro animation.
                if (typeof Window_ChoiceOption !== 'undefined') {
                    var choiceUpdate = Window_ChoiceOption.prototype.update;
                    Window_ChoiceOption.prototype.update = function () {
                        choiceUpdate.apply(this, arguments);
                        var sprite = this._backgroundSprite, setting = sprite && sprite._setting;
                        if (this._state === 'intro' && setting && this.visible && !this._delay) {
                            this.contentsOpacity = Math.min(255, Math.round(255 * (sprite._index + 1) / Number(setting.frame) * 1.5));
                        }
                    };
                }
            }
            bootStart.apply(this, arguments);
        };
    }

    // 4. Opus loop points: RPG Maker MV reads LOOPSTART / LOOPLENGTH from Vorbis
    // headers only; compressed audio uses Opus at 48,000 Hz.
    if (typeof WebAudio !== 'undefined' && WebAudio.prototype && WebAudio.prototype._readOgg) {
        var origReadOgg = WebAudio.prototype._readOgg;
        WebAudio.prototype._readOgg = function (array) {
            origReadOgg.call(this, array);
            var limit = Math.min(array.length - 8, 65536);
            for (var i = 0; i < limit; i++) {
                if (array[i] === 0x4F && this._readFourCharacters(array, i) === 'Opus' && this._readFourCharacters(array, i + 4) === 'Tags') {
                    this._sampleRate = 48000;
                    var at = i + 8;
                    at += 4 + this._readLittleEndian(array, at); // vendor string
                    var count = this._readLittleEndian(array, at);
                    at += 4;
                    for (var c = 0; c < count && at + 4 <= array.length; c++) {
                        var length = this._readLittleEndian(array, at);
                        at += 4;
                        var text = '';
                        for (var k = 0; k < length && k < 64; k++) text += String.fromCharCode(array[at + k]);
                        at += length;
                        var m = /^(LOOPSTART|LOOPLENGTH)=(\d+)/i.exec(text);
                        if (m) this[m[1].toUpperCase() === 'LOOPSTART' ? '_loopStart' : '_loopLength'] = parseInt(m[2], 10);
                    }
                    return;
                }
            }
        };
    }

    // 5. Focus/unpause backup for plugins like DhoomPausUnfocus on Android WebView.
    setInterval(function () {
        if (typeof SceneManager === 'undefined' || !SceneManager._stopped) return;
        if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
        if (typeof Input !== 'undefined' && Input._onFocus) Input._onFocus(); else SceneManager.resume();
        if (typeof WebAudio !== 'undefined' && WebAudio._context && WebAudio._context.state !== 'running') {
            WebAudio._context.resume();
        }
    }, 500);
}());
