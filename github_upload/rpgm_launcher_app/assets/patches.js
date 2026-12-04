//=============================================================================
// RPGM FastPlay — Mobile Performance & Compatibility Patches (MV & MZ)
// Driven by window.__launcherConfig settings.
//=============================================================================
(function () {
    'use strict';
    if (window.__fastPlayPatches) return;
    window.__fastPlayPatches = true;
    // Prevent joiplay_patches.js (installed by RPGM Shrinker) from double-wrapping hooks
    window.__rpgmShrinkerPatches = true;
    var cfg = window.__launcherConfig || {};

    // 0. Shield launcher overlay & cheat modals from RPG Maker's document-level touchstart preventDefault()
    var isLauncherUi = function (ev) {
        var t = ev && ev.target;
        return !!(t && t.closest && t.closest('#fp-pull, #fp-bar, #fp-pad, #fp-editbar, #fp-cheat-bg, .fp-modal-bg, #cheat-modal, #app, .v-menu__content, .v-overlay, .v-dialog__content'));
    };
    var installUiShield = function () {
        if (!document.body) { setTimeout(installUiShield, 50); return; }
        ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mousemove', 'mouseup', 'wheel', 'contextmenu'].forEach(function (type) {
            document.body.addEventListener(type, function (ev) {
                if (isLauncherUi(ev)) ev.stopPropagation();
            }, { passive: true });
        });
    };
    installUiShield();

    // 0b. Audio/Video format fixes + Blob-URL video preloader for Android WebView
    var hookMediaTimer = setInterval(function () {
        if (typeof AudioManager !== 'undefined' && !AudioManager.__fpMediaPatched) {
            AudioManager.__fpMediaPatched = true;
            if (typeof WebAudio !== 'undefined' && WebAudio.canPlayOgg && WebAudio.canPlayOgg()) {
                AudioManager.audioFileExt = function () { return '.ogg'; };
            }
        }
        if (typeof Game_Interpreter !== 'undefined' && Game_Interpreter.prototype
                && Game_Interpreter.prototype.videoFileExt && !Game_Interpreter.__fpVidPatched) {
            Game_Interpreter.__fpVidPatched = true;
            if (typeof Graphics !== 'undefined' && Graphics.canPlayVideoType && Graphics.canPlayVideoType('video/webm')) {
                Game_Interpreter.prototype.videoFileExt = function () { return '.webm'; };
            }
        }
        if (typeof Graphics !== 'undefined' && Graphics.playVideo && !Graphics.__fpBlobVidPatched) {
            Graphics.__fpBlobVidPatched = true;
            var origPlayVideo = Graphics.playVideo;
            var vidBlobUrl = null;
            Graphics.playVideo = function (src) {
                var self = this;
                if (!src || src.indexOf('blob:') === 0) return origPlayVideo.call(self, src);
                this._videoLoading = true;
                fetch(src).then(function (r) {
                    if (!r.ok) throw new Error(r.status + ' ' + src);
                    return r.blob();
                }).then(function (blob) {
                    if (vidBlobUrl) URL.revokeObjectURL(vidBlobUrl);
                    var mime = src.toLowerCase().indexOf('.mp4') >= 0 ? 'video/mp4' : 'video/webm';
                    vidBlobUrl = URL.createObjectURL(new Blob([blob], { type: mime }));
                    origPlayVideo.call(self, vidBlobUrl);
                }).catch(function () {
                    origPlayVideo.call(self, src);
                });
            };
        }
        if (typeof AudioManager !== 'undefined' && AudioManager.__fpMediaPatched
                && typeof Graphics !== 'undefined' && Graphics.__fpBlobVidPatched) {
            clearInterval(hookMediaTimer);
        }
    }, 100);

    // 1. Touch -> mouse position sync (MV & MZ menus that read TouchInput._mouseX/_mouseY)
    var syncMouse = function (event) {
        if (isLauncherUi(event)) return;
        var touch = event.changedTouches && event.changedTouches[0];
        if (!touch || typeof Graphics === 'undefined' || !Graphics.pageToCanvasX || typeof TouchInput === 'undefined') return;
        TouchInput._mouseX = Graphics.pageToCanvasX(touch.pageX);
        TouchInput._mouseY = Graphics.pageToCanvasY(touch.pageY);
    };
    ['touchstart', 'touchmove', 'touchend'].forEach(function (type) {
        window.addEventListener(type, syncMouse, { capture: true, passive: true });
    });

    // 2. Oversized textures (> MAX_TEXTURE_SIZE, often 4096 px on mobile WebView)
    if (cfg.fixOversizedTextures !== false) {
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
            var w = Math.min(Math.floor(frame.width) || bitmap.width, bitmap.width - x);
            var h = Math.min(Math.floor(frame.height) || bitmap.height, bitmap.height - y);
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
    }

    // 3. Post-plugin patches applied once Scene_Boot starts (MV & MZ compatible)
    var hookBootTimer = setInterval(function () {
        if (typeof Scene_Boot === 'undefined' || !Scene_Boot.prototype || !Scene_Boot.prototype.start) return;
        clearInterval(hookBootTimer);

        var bootStart = Scene_Boot.prototype.start;
        Scene_Boot.prototype.start = function () {
            if (!window.__fastPlayBootPatched) {
                window.__fastPlayBootPatched = true;

                // 60 Hz render cap (prevents 90/120 Hz phones rendering duplicate frames)
                if (cfg.cap60Hz !== false && typeof SceneManager !== 'undefined'
                        && SceneManager.updateScene && SceneManager.renderScene) {
                    if (SceneManager.requestUpdate) {
                        SceneManager.requestUpdate = function () {
                            if (!this._stopped) requestAnimationFrame(this.update.bind(this));
                        };
                    }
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

                // Half-resolution lightmap + 10s Pixi texture GC
                if (cfg.halfResLighting !== false) {
                    if (typeof Graphics !== 'undefined' && Graphics._renderer && Graphics._renderer.textureGC) {
                        Graphics._renderer.textureGC.maxIdle = 600;
                    }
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
                }

                // Choice box text fade-in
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
    }, 100);

    // 4. Opus loop points (for compressed Ogg/Opus audio)
    if (cfg.opusLoops !== false) {
        var hookAudioTimer = setInterval(function () {
            if (typeof WebAudio === 'undefined' || !WebAudio.prototype || !WebAudio.prototype._readOgg) return;
            clearInterval(hookAudioTimer);
            var origReadOgg = WebAudio.prototype._readOgg;
            WebAudio.prototype._readOgg = function (array) {
                origReadOgg.call(this, array);
                var limit = Math.min(array.length - 8, 65536);
                for (var i = 0; i < limit; i++) {
                    if (array[i] === 0x4F && this._readFourCharacters(array, i) === 'Opus'
                            && this._readFourCharacters(array, i + 4) === 'Tags') {
                        this._sampleRate = 48000;
                        var at = i + 8;
                        at += 4 + this._readLittleEndian(array, at);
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
        }, 150);
    }

    // 5. Focus/unpause backup on Android WebView
    setInterval(function () {
        if (typeof SceneManager === 'undefined' || !SceneManager._stopped) return;
        if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
        if (typeof Input !== 'undefined' && Input._onFocus) Input._onFocus(); else SceneManager.resume();
        if (typeof WebAudio !== 'undefined' && WebAudio._context && WebAudio._context.state !== 'running') {
            WebAudio._context.resume();
        }
    }, 500);
}());
