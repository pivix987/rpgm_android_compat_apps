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
    var isTextInput = function (ev) {
        var t = ev && ev.target;
        if (!t) return false;
        var tag = t.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!t.isContentEditable;
    };
    var installUiShield = function () {
        if (!document.body) { setTimeout(installUiShield, 50); return; }
        ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mousemove', 'mouseup', 'wheel', 'contextmenu'].forEach(function (type) {
            document.body.addEventListener(type, function (ev) {
                if (isLauncherUi(ev)) ev.stopPropagation();
            }, { passive: true });
        });
        // Prevent RPG Maker's document keydown listener from calling preventDefault() on Backspace/Space/Arrows
        // while typing inside any text box (Cheat Menu search, Edit Keys label, variable editor, etc.).
        ['keydown', 'keyup', 'keypress'].forEach(function (type) {
            document.body.addEventListener(type, function (ev) {
                if (isTextInput(ev) || isLauncherUi(ev)) ev.stopPropagation();
            });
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
    }

    // 3. Post-plugin patches applied once Scene_Boot starts (MV & MZ compatible)
    var hookBootTimer = setInterval(function () {
        if (typeof Scene_Boot === 'undefined' || !Scene_Boot.prototype || !Scene_Boot.prototype.start) return;
        clearInterval(hookBootTimer);

        var bootStart = Scene_Boot.prototype.start;
        Scene_Boot.prototype.start = function () {
            if (!window.__fastPlayBootPatched) {
                window.__fastPlayBootPatched = true;

                // True 60 Hz cap (locks logic + rendering + animations to the 60 FPS RPG Maker
                // expects even on 90/120/144 Hz phones, regardless of in-game Sync FPS settings).
                if (cfg.cap60Hz !== false && typeof SceneManager !== 'undefined') {
                    // RPG Maker MZ ticker cap
                    if (typeof Graphics !== 'undefined' && Graphics.app && Graphics.app.ticker) {
                        Graphics.app.ticker.maxFPS = 60;
                    }
                    // RPG Maker MV rAF throttle
                    if (SceneManager.update && SceneManager.requestUpdate) {
                        SceneManager.requestUpdate = function () {
                            if (!this._stopped) requestAnimationFrame(this.update.bind(this));
                        };
                        var lastFrameMs = 0;
                        var origSmUpdate = SceneManager.update;
                        SceneManager.update = function () {
                            var now = performance.now();
                            if (lastFrameMs && (now - lastFrameMs) < 15.0) {
                                this.requestUpdate();
                                return;
                            }
                            lastFrameMs = now;
                            return origSmUpdate.apply(this, arguments);
                        };
                    }
                    if (SceneManager.updateScene && SceneManager.renderScene) {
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

                // Generic mobile RAM/VRAM protection: cap ImageCache.limit and unpin oldest stale
                // non-system, non-current-scene image reservations on map changes whenever total
                // decoded cache exceeds a safe mobile budget (prevents multi-GB leaks from any
                // preloader/cache plugin that forgets to release old map reservations).
                var MOBILE_CACHE_LIMIT_PX = 100 * 1000 * 1000;  // ~380 MB RGBA unreserved cap
                var MOBILE_RESERVED_BUDGET_PX = 140 * 1000 * 1000; // ~530 MB RGBA reserved cap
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

                // True BFS shortest-path tap-to-walk (installed in Scene_Boot.start after all plugins load):
                // 1) Overrides Game_Player.prototype.findDirectionTo for all standard grid MV/MZ games.
                // 2) Hooks SAN_AnalogMove's PlayerMover.prototype.updateTargetPosition when present,
                //    keeping smooth 360-degree direct movement when clear and routing cleanly around
                //    obstacles via BFS waypoints with corner-safe line-of-sight lookahead.
                if (cfg.easierNpcInteract !== false) {
                    var computeBfsPath = function (player, sx, sy, gx, gy) {
                        if (sx === gx && sy === gy) return [];
                        var mapW = $gameMap.width();
                        var startKey = sy * mapW + sx;
                        var goalKey = gy * mapW + gx;
                        var visited = Object.create(null);
                        visited[startKey] = true;

                        // Flat node array: [x, y, parentIdx, firstDir, steps]
                        var nodes = [[sx, sy, -1, 0, 0]];
                        var head = 0;
                        var bestIdx = 0;
                        var bestGoalDist = $gameMap.distance(sx, sy, gx, gy);
                        var foundIdx = -1;
                        var MAX_NODES = 400;
                        var dirs = [2, 4, 6, 8];

                        while (head < nodes.length && head < MAX_NODES) {
                            var curIdx = head++;
                            var cur = nodes[curIdx];
                            var cx = cur[0], cy = cur[1], firstDir = cur[3], steps = cur[4];
                            if (steps >= 48) continue;

                            for (var i = 0; i < 4; i++) {
                                var d = dirs[i];
                                if (!player.canPass(cx, cy, d)) continue;
                                var nx = $gameMap.roundXWithDirection(cx, d);
                                var ny = $gameMap.roundYWithDirection(cy, d);
                                var nKey = ny * mapW + nx;
                                if (visited[nKey]) continue;
                                visited[nKey] = true;

                                var fd = firstDir || d;
                                var newIdx = nodes.length;
                                nodes.push([nx, ny, curIdx, fd, steps + 1]);

                                if (nKey === goalKey) {
                                    foundIdx = newIdx;
                                    break;
                                }
                                var gDist = $gameMap.distance(nx, ny, gx, gy);
                                if (gDist < bestGoalDist) {
                                    bestGoalDist = gDist;
                                    bestIdx = newIdx;
                                }
                            }
                            if (foundIdx !== -1) break;
                        }

                        var targetIdx = foundIdx !== -1 ? foundIdx : bestIdx;
                        if (targetIdx === 0) return [];
                        var path = [];
                        var idx = targetIdx;
                        while (idx > 0) {
                            path.push([nodes[idx][0], nodes[idx][1]]);
                            idx = nodes[idx][2];
                        }
                        path.reverse();
                        return path;
                    };

                    var hasClearRay = function (player, x0, y0, x1, y1) {
                        var dx = x1 - x0, dy = y1 - y0;
                        var dist = Math.sqrt(dx * dx + dy * dy);
                        if (dist < 0.05) return true;
                        var steps = Math.max(2, Math.ceil(dist * 4));
                        var px = Math.floor(x0), py = Math.floor(y0);
                        for (var s = 1; s <= steps; s++) {
                            var nx = Math.floor(x0 + (dx * s) / steps);
                            var ny = Math.floor(y0 + (dy * s) / steps);
                            if (nx === px && ny === py) continue;
                            var stepX = nx - px, stepY = ny - py;
                            if (Math.abs(stepX) > 1 || Math.abs(stepY) > 1) return false;
                            if (stepX !== 0 && stepY !== 0) {
                                var horz = stepX > 0 ? 6 : 4;
                                var vert = stepY > 0 ? 2 : 8;
                                if (!player.canPass(px, py, horz) || !player.canPass(px + stepX, py, vert) ||
                                    !player.canPass(px, py, vert) || !player.canPass(px, py + stepY, horz)) {
                                    return false;
                                }
                            } else {
                                var dir = stepX > 0 ? 6 : (stepX < 0 ? 4 : (stepY > 0 ? 2 : 8));
                                if (!player.canPass(px, py, dir)) return false;
                            }
                            px = nx;
                            py = ny;
                        }
                        return true;
                    };

                    var hasClearLine = function (player, vx, vy, tx, ty) {
                        var gx = tx + 0.5, gy = ty + 0.5;
                        var dx = gx - vx, dy = gy - vy;
                        var len = Math.sqrt(dx * dx + dy * dy);
                        if (len < 0.05) return true;
                        // Test center ray plus left/right shoulder rays (radius 0.32 tiles)
                        // so SAN_AnalogMove's circular hitbox never clips a chair/wall corner.
                        var perpX = (-dy / len) * 0.32;
                        var perpY = (dx / len) * 0.32;
                        return hasClearRay(player, vx, vy, gx, gy) &&
                            hasClearRay(player, vx + perpX, vy + perpY, gx + perpX, gy + perpY) &&
                            hasClearRay(player, vx - perpX, vy - perpY, gx - perpX, gy - perpY);
                    };

                    if (typeof Game_Player !== 'undefined' && Game_Player.prototype && Game_Player.prototype.findDirectionTo) {
                        Game_Player.prototype.findDirectionTo = function (goalX, goalY) {
                            if (this.x === goalX && this.y === goalY) return 0;
                            var path = computeBfsPath(this, this.x, this.y, goalX, goalY);
                            if (!path.length) return 0;
                            var nx = path[0][0], ny = path[0][1];
                            var dx = $gameMap.deltaX(nx, this.x);
                            var dy = $gameMap.deltaY(ny, this.y);
                            if (dx > 0) return 6;
                            if (dx < 0) return 4;
                            if (dy > 0) return 2;
                            if (dy < 0) return 8;
                            return 0;
                        };
                    }

                    if (typeof PlayerMover !== 'undefined' && PlayerMover.prototype &&
                            PlayerMover.prototype.updateTargetPosition && typeof Vector !== 'undefined') {
                        var origClearTarget = PlayerMover.prototype.clearTargetPosition;
                        PlayerMover.prototype.clearTargetPosition = function () {
                            this._fpPath = null;
                            this._fpPathIdx = 0;
                            this._fpDestKey = '';
                            this._fpStuckFrames = 0;
                            this._fpRecomputeCount = 0;
                            this._fpPrevX = null;
                            this._fpPrevY = null;
                            if (origClearTarget) origClearTarget.call(this);
                        };

                        PlayerMover.prototype.updateTargetPosition = function () {
                            if (!$gameTemp.isDestinationValid()) {
                                this._fpPath = null;
                                this._fpDestKey = '';
                                this._fpPrevX = null;
                                this._fpPrevY = null;
                                return;
                            }
                            var gx = $gameTemp.destinationX();
                            var gy = $gameTemp.destinationY();
                            var vx = typeof this._posVec.x === 'function' ? this._posVec.x() : this._posVec._x;
                            var vy = typeof this._posVec.y === 'function' ? this._posVec.y() : this._posVec._y;
                            var px = Math.floor(vx);
                            var py = Math.floor(vy);

                            // Measure REAL frame-to-frame movement (CharacterMover.update calls
                            // updateLastPosition BEFORE updateTargetPosition, so distanceMoved() is always 0 here!)
                            var realMoved = 1;
                            if (this._fpPrevX !== null && this._fpPrevY !== null) {
                                var mdx = vx - this._fpPrevX;
                                var mdy = vy - this._fpPrevY;
                                realMoved = Math.sqrt(mdx * mdx + mdy * mdy);
                            }
                            this._fpPrevX = vx;
                            this._fpPrevY = vy;

                            // Already on destination tile: finish smoothly to tile center
                            if (px === gx && py === gy) {
                                this._fpPath = null;
                                this._fpDestKey = '';
                                this._tarPosVec = Vector.rect(gx + 0.5, gy + 0.5);
                                if (this._tarPosVec.sub2(this._posVec).len() < 1.0 / 96.0) {
                                    this.clearTargetPosition();
                                    $gameTemp.clearDestination();
                                }
                                return;
                            }

                            var destKey = gx + ',' + gy + ',' + ($gameMap.mapId ? $gameMap.mapId() : 0);

                            // Real stuck failsafe (e.g. moving NPC stepped into cached path)
                            if (this._fpPath && this._fpDestKey === destKey && this._tarPosVec) {
                                if (realMoved < 0.002) {
                                    this._fpStuckFrames = (this._fpStuckFrames || 0) + 1;
                                    if (this._fpStuckFrames >= 12) {
                                        this._fpStuckFrames = 0;
                                        this._fpRecomputeCount = (this._fpRecomputeCount || 0) + 1;
                                        if (this._fpRecomputeCount > 3) {
                                            this.clearTargetPosition();
                                            $gameTemp.clearDestination();
                                            return;
                                        }
                                        this._fpPath = null;
                                    }
                                } else {
                                    this._fpStuckFrames = 0;
                                    this._fpRecomputeCount = 0;
                                }
                            }

                            if (!this._fpPath || this._fpDestKey !== destKey) {
                                this._fpPath = computeBfsPath($gamePlayer, px, py, gx, gy);
                                this._fpPathIdx = 0;
                                this._fpDestKey = destKey;
                                this._fpStuckFrames = 0;
                            }

                            if (!this._fpPath || this._fpPath.length === 0) {
                                // Already at closest reachable tile to an impassable target
                                this._tarPosVec = Vector.rect(px + 0.5, py + 0.5);
                                if (this._tarPosVec.sub2(this._posVec).len() < 0.12) {
                                    this.clearTargetPosition();
                                    $gameTemp.clearDestination();
                                }
                                return;
                            }

                            // Advance past reached waypoints smoothly
                            while (this._fpPathIdx < this._fpPath.length - 1) {
                                var curWp = this._fpPath[this._fpPathIdx];
                                var ddx = (curWp[0] + 0.5) - vx;
                                var ddy = (curWp[1] + 0.5) - vy;
                                if (ddx * ddx + ddy * ddy < 0.25 * 0.25) {
                                    this._fpPathIdx++;
                                } else {
                                    break;
                                }
                            }

                            // Shoulder-checked line-of-sight lookahead for smooth 360-degree gliding
                            // without clipping corners (disabled momentarily if recovering from a snag)
                            if (!this._fpRecomputeCount) {
                                var maxLook = Math.min(this._fpPath.length - 1, this._fpPathIdx + 8);
                                for (var k = maxLook; k > this._fpPathIdx; k--) {
                                    if (hasClearLine($gamePlayer, vx, vy, this._fpPath[k][0], this._fpPath[k][1])) {
                                        this._fpPathIdx = k;
                                        break;
                                    }
                                }
                            }

                            var wp = this._fpPath[this._fpPathIdx];
                            this._tarPosVec = Vector.rect(wp[0] + 0.5, wp[1] + 0.5);

                            if (this._fpPathIdx === this._fpPath.length - 1 &&
                                    this._tarPosVec.sub2(this._posVec).len() < 1.0 / 96.0) {
                                this.clearTargetPosition();
                                $gameTemp.clearDestination();
                            }
                        };
                    }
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

    // 5. Easier NPC Interact: redirect taps on an NPC's head (y-1) to their feet tile (y),
    //    and auto-face & trigger the tapped NPC once the player arrives adjacent from any angle.
    if (cfg.easierNpcInteract !== false) {
        var hookNpcTimer = setInterval(function () {
            if (typeof Scene_Map === 'undefined' || !Scene_Map.prototype || !Scene_Map.prototype.processMapTouch) return;
            clearInterval(hookNpcTimer);

            var pendingNpc = null;
            var pendingSince = 0;

            function findInteractiveEventAt(tx, ty, requireSprite) {
                if (!window.$gameMap || !$gameMap.eventsXy) return null;
                var list = $gameMap.eventsXy(tx, ty);
                for (var i = 0; i < list.length; i++) {
                    var ev = list[i];
                    if (!ev || ev._erased || !ev.page || !ev.page()) continue;
                    var cmds = ev.list ? ev.list() : [];
                    if (cmds.length <= 1) continue;
                    // Only target action-button (0) or player-touch (1) events
                    var trig = ev._trigger;
                    if (trig !== 0 && trig !== 1) continue;
                    if (requireSprite && !(ev.characterName && ev.characterName())) continue;
                    return ev;
                }
                return null;
            }

            var origMapTouch = Scene_Map.prototype.processMapTouch;
            Scene_Map.prototype.processMapTouch = function () {
                if (typeof TouchInput !== 'undefined' && TouchInput.isTriggered && TouchInput.isTriggered()
                        && window.$gameMap && window.$gameTemp && window.$gamePlayer && !$gameMap.isEventRunning()) {
                    var tx = $gameMap.canvasToMapX(TouchInput.x);
                    var ty = $gameMap.canvasToMapY(TouchInput.y);
                    var ev = findInteractiveEventAt(tx, ty, false);
                    var redirected = false;
                    if (!ev) {
                        // Head-click -> feet-click: check for a visible sprite event 1 tile below
                        var below = findInteractiveEventAt(tx, ty + 1, true);
                        if (below) {
                            ev = below;
                            tx = below.x;
                            ty = below.y;
                            redirected = true;
                        }
                    }
                    if (ev) {
                        var dist = Math.abs($gamePlayer.x - ev.x) + Math.abs($gamePlayer.y - ev.y);
                        if (dist === 1) {
                            // Already standing next to NPC: turn toward them and interact immediately
                            pendingNpc = null;
                            if ($gamePlayer.turnTowardCharacter) $gamePlayer.turnTowardCharacter(ev);
                            if ($gameTemp.clearDestination) $gameTemp.clearDestination();
                            if (ev.start) ev.start();
                            return;
                        }
                        pendingNpc = ev;
                        pendingSince = Date.now();
                        if (redirected) {
                            $gameTemp.setDestination(tx, ty);
                            this._touchCount = 1;
                            return;
                        }
                    } else {
                        pendingNpc = null;
                    }
                }
                return origMapTouch.apply(this, arguments);
            };

            var origMapUpdate = Scene_Map.prototype.update;
            Scene_Map.prototype.update = function () {
                origMapUpdate.apply(this, arguments);
                if (!pendingNpc) return;
                if (!window.$gameMap || !window.$gamePlayer || $gameMap.isEventRunning()
                        || pendingNpc._erased || (Date.now() - pendingSince) > 6000) {
                    pendingNpc = null;
                    return;
                }
                // Cancel if player uses D-Pad manually
                if (window.Input && Input.dir4 && Input.dir4() > 0) {
                    pendingNpc = null;
                    return;
                }
                if (!$gamePlayer.isMoving()) {
                    var dist = Math.abs($gamePlayer.x - pendingNpc.x) + Math.abs($gamePlayer.y - pendingNpc.y);
                    if (dist === 1) {
                        var ev = pendingNpc;
                        pendingNpc = null;
                        if ($gameTemp && $gameTemp.clearDestination) $gameTemp.clearDestination();
                        if ($gamePlayer.turnTowardCharacter) $gamePlayer.turnTowardCharacter(ev);
                        if (ev.start) ev.start();
                    } else if (!($gameTemp && $gameTemp.isDestinationValid && $gameTemp.isDestinationValid())) {
                        pendingNpc = null;
                    }
                }
            };
        }, 200);
    }

    // 6. Clean audio suspend & resume across Android screen lock / app minimize
    var fpAudioSuspended = false;

    // Safely swallow harmless Chromium AbortError when pause() interrupts a pending media play()
    if (typeof HTMLMediaElement !== 'undefined' && HTMLMediaElement.prototype && HTMLMediaElement.prototype.play) {
        var origMediaPlay = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
            var res = origMediaPlay.apply(this, arguments);
            if (res && typeof res.catch === 'function') {
                return res.catch(function (err) {
                    if (err && (err.name === 'AbortError' || String(err.message || err).indexOf('play() request was interrupted') >= 0)) {
                        return;
                    }
                    throw err;
                });
            }
            return res;
        };
    }

    window.__fpAudioSuspend = function () {
        fpAudioSuspended = true;
        try {
            if (typeof WebAudio !== 'undefined' && WebAudio._context && WebAudio._context.state === 'running' && WebAudio._context.suspend) {
                WebAudio._context.suspend().catch(function () {});
            }
        } catch (e) {}
        try {
            var media = document.querySelectorAll('audio, video');
            for (var i = 0; i < media.length; i++) {
                if (!media[i].paused && media[i].readyState >= 2) {
                    media[i].__fpWasPlaying = true;
                    media[i].pause();
                }
            }
        } catch (e) {}
    };

    window.__fpAudioResume = function () {
        if (document.visibilityState === 'hidden') return;
        try {
            if (typeof SceneManager !== 'undefined' && SceneManager._stopped) {
                if (typeof Input !== 'undefined' && Input._onFocus) Input._onFocus();
                else if (SceneManager.resume) SceneManager.resume();
            }
        } catch (e) {}
        try {
            if (typeof WebAudio !== 'undefined') {
                var ctx = WebAudio._context;
                if (ctx && ctx.state !== 'running' && ctx.resume) {
                    ctx.resume().then(function () {
                        restoreWebAudioNodes();
                    }).catch(function () {});
                }
                restoreWebAudioNodes();
            }
        } catch (e) {}
        try {
            var media = document.querySelectorAll('audio, video');
            for (var i = 0; i < media.length; i++) {
                if (media[i].__fpWasPlaying) {
                    media[i].__fpWasPlaying = false;
                    var p = media[i].play();
                    if (p && p.catch) p.catch(function () {});
                }
            }
        } catch (e) {}
        fpAudioSuspended = false;
    };

    function restoreWebAudioNodes() {
        try {
            if (typeof WebAudio !== 'undefined') {
                // ALWAYS cancel any frozen _fadeOut(1) ramp scheduled by WebAudio._onHide() right before
                // AudioContext.suspend() froze currentTime (otherwise resuming plays out the ramp to 0!)
                if (WebAudio._masterGainNode && WebAudio._masterGainNode.gain) {
                    var targetVol = (typeof WebAudio._masterVolume === 'number') ? WebAudio._masterVolume : 1;
                    var now = WebAudio._context ? WebAudio._context.currentTime : 0;
                    if (WebAudio._masterGainNode.gain.cancelScheduledValues) {
                        WebAudio._masterGainNode.gain.cancelScheduledValues(now);
                    }
                    WebAudio._masterGainNode.gain.setValueAtTime(targetVol, now);
                }
            }
            // If Android WebView killed active BGM/BGS source nodes while locked, restart seamlessly at saved seek
            if (typeof AudioManager !== 'undefined') {
                if (AudioManager._bgmBuffer && AudioManager._currentBgm && AudioManager._currentBgm.name
                        && AudioManager._bgmBuffer.isPlaying && !AudioManager._bgmBuffer.isPlaying()
                        && AudioManager._bgmBuffer.isReady && AudioManager._bgmBuffer.isReady()) {
                    var bgmPos = AudioManager._bgmBuffer.seek ? AudioManager._bgmBuffer.seek() : 0;
                    AudioManager._bgmBuffer.play(true, bgmPos);
                }
                if (AudioManager._bgsBuffer && AudioManager._currentBgs && AudioManager._currentBgs.name
                        && AudioManager._bgsBuffer.isPlaying && !AudioManager._bgsBuffer.isPlaying()
                        && AudioManager._bgsBuffer.isReady && AudioManager._bgsBuffer.isReady()) {
                    var bgsPos = AudioManager._bgsBuffer.seek ? AudioManager._bgsBuffer.seek() : 0;
                    AudioManager._bgsBuffer.play(true, bgsPos);
                }
            }
        } catch (e) {}
    }

    document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') {
            window.__fpAudioResume();
            setTimeout(window.__fpAudioResume, 250);
            setTimeout(window.__fpAudioResume, 800);
        }
    });
    window.addEventListener('focus', function () {
        window.__fpAudioResume();
    });
    window.addEventListener('pageshow', function () {
        window.__fpAudioResume();
    });
    // Guarantee unlock on first touch/pointer after returning from lock screen if OS delayed audio focus
    function onUserGestureResume() {
        var mutedMaster = (typeof WebAudio !== 'undefined' && WebAudio._masterGainNode && WebAudio._masterGainNode.gain
                && (typeof WebAudio._masterVolume !== 'number' || WebAudio._masterVolume > 0)
                && WebAudio._masterGainNode.gain.value < 0.01);
        if (fpAudioSuspended || mutedMaster || (typeof WebAudio !== 'undefined' && WebAudio._context && WebAudio._context.state !== 'running')) {
            window.__fpAudioResume();
        }
    }
    window.addEventListener('touchstart', onUserGestureResume, true);
    window.addEventListener('pointerdown', onUserGestureResume, true);

    // Watchdog for Android WebView focus/audio recovery
    setInterval(function () {
        if (document.visibilityState !== 'visible') return;
        if (typeof SceneManager !== 'undefined' && SceneManager._stopped && document.hasFocus()) {
            if (typeof Input !== 'undefined' && Input._onFocus) Input._onFocus(); else SceneManager.resume();
        }
        if (typeof WebAudio !== 'undefined') {
            var needsCtx = WebAudio._context && WebAudio._context.state !== 'running';
            var targetVol = (typeof WebAudio._masterVolume === 'number') ? WebAudio._masterVolume : 1;
            var needsGain = WebAudio._masterGainNode && WebAudio._masterGainNode.gain
                    && targetVol > 0 && WebAudio._masterGainNode.gain.value < targetVol * 0.5;
            if (needsCtx || needsGain) {
                window.__fpAudioResume();
            }
        }
    }, 500);
}());
