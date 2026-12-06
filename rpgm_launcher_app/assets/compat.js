//=============================================================================
// RPGM FastPlay — Comprehensive Node.js / NW.js Compatibility Shim for Android WebView
// Provides full fs (+ fs/promises & Dirent), path, process, util, os, events,
// assert, url, stream, buffer, querystring, crypto, child_process, and nw.gui
// backed directly by window.LauncherBridge. Unknown native/relative modules
// (e.g. ./greenworks) throw real MODULE_NOT_FOUND so try/catch fallbacks work.
//=============================================================================
(function () {
    'use strict';
    if (typeof window.require === 'function') return;
    var bridge = window.LauncherBridge;
    if (!bridge) return;

    var BASE = '/game';
    var nativeWarn = console && console.warn ? console.warn.bind(console) : function () {};

    function normalize(p) {
        var out = [];
        String(p || '').replace(/\\/g, '/').split('/').forEach(function (part) {
            if (!part || part === '.') return;
            if (part === '..') out.pop(); else out.push(part);
        });
        if (out[0] === 'game') out.shift();
        return out.join('/');
    }

    function makeErr(code, msg) {
        var err = new Error(code + ': ' + msg);
        err.code = code;
        return err;
    }

    function base64ToUint8(b64) {
        var bin = atob(b64);
        var arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        return arr;
    }

    function uint8ToBase64(u8) {
        var chunks = [];
        for (var i = 0; i < u8.length; i += 8192) {
            chunks.push(String.fromCharCode.apply(null, u8.subarray(i, i + 8192)));
        }
        return btoa(chunks.join(''));
    }

    function decorateBuf(u8) {
        if (!u8._fpBuf) {
            u8._fpBuf = true;
            u8.toString = function (enc) {
                if (enc === 'base64') return uint8ToBase64(u8);
                if (enc === 'hex') {
                    var h = '';
                    for (var i = 0; i < u8.length; i++) h += (u8[i] < 16 ? '0' : '') + u8[i].toString(16);
                    return h;
                }
                return new TextDecoder().decode(u8);
            };
            u8.slice = function (s, e) { return decorateBuf(Uint8Array.prototype.slice.call(u8, s, e)); };
            u8.subarray = function (s, e) { return decorateBuf(Uint8Array.prototype.subarray.call(u8, s, e)); };
            u8.write = function (str, offset) {
                var enc = new TextEncoder().encode(String(str));
                var off = offset || 0;
                var n = Math.min(enc.length, u8.length - off);
                for (var i = 0; i < n; i++) u8[off + i] = enc[i];
                return n;
            };
        }
        return u8;
    }

    //---------------------------------------------------------- Buffer polyfill
    if (typeof window.Buffer === 'undefined') {
        var BufferPoly = function (arg, enc) {
            if (typeof arg === 'number') return BufferPoly.alloc(arg);
            return BufferPoly.from(arg, enc);
        };
        BufferPoly.from = function (data, enc) {
            if (typeof data === 'string') {
                if (enc === 'base64') return decorateBuf(base64ToUint8(data));
                if (enc === 'hex') {
                    var out = new Uint8Array(Math.floor(data.length / 2));
                    for (var i = 0; i < out.length; i++) out[i] = parseInt(data.substr(i * 2, 2), 16);
                    return decorateBuf(out);
                }
                return decorateBuf(new TextEncoder().encode(data));
            }
            if (data instanceof Uint8Array) return decorateBuf(new Uint8Array(data));
            if (data instanceof ArrayBuffer) return decorateBuf(new Uint8Array(data));
            if (Array.isArray(data)) return decorateBuf(new Uint8Array(data));
            return decorateBuf(new Uint8Array(0));
        };
        BufferPoly.alloc = function (size, fill) {
            var b = new Uint8Array(Math.max(0, size | 0));
            if (fill !== undefined) b.fill(typeof fill === 'number' ? fill : 0);
            return decorateBuf(b);
        };
        BufferPoly.allocUnsafe = function (size) { return decorateBuf(new Uint8Array(Math.max(0, size | 0))); };
        BufferPoly.allocUnsafeSlow = BufferPoly.allocUnsafe;
        BufferPoly.isBuffer = function (obj) { return !!(obj && (obj._fpBuf || obj instanceof Uint8Array)); };
        BufferPoly.isEncoding = function (enc) {
            return /^(utf-?8|ascii|latin1|binary|base64|hex|ucs-?2|utf16le)$/i.test(String(enc || ''));
        };
        BufferPoly.byteLength = function (str, enc) {
            if (str instanceof Uint8Array) return str.byteLength;
            return BufferPoly.from(String(str), enc).byteLength;
        };
        BufferPoly.concat = function (list, totalLength) {
            var len = totalLength;
            if (len === undefined) {
                len = 0;
                for (var i = 0; i < list.length; i++) len += list[i].length;
            }
            var out = new Uint8Array(len);
            var off = 0;
            for (var j = 0; j < list.length && off < len; j++) {
                var item = list[j];
                var take = Math.min(item.length, len - off);
                out.set(item.subarray(0, take), off);
                off += take;
            }
            return decorateBuf(out);
        };
        window.Buffer = BufferPoly;
    }

    //---------------------------------------------------------- EventEmitter
    function EventEmitter() { this._events = Object.create(null); }
    EventEmitter.prototype.on = function (ev, fn) {
        (this._events[ev] = this._events[ev] || []).push(fn);
        return this;
    };
    EventEmitter.prototype.addListener = EventEmitter.prototype.on;
    EventEmitter.prototype.once = function (ev, fn) {
        var self = this;
        var wrap = function () { self.off(ev, wrap); return fn.apply(self, arguments); };
        wrap._orig = fn;
        return this.on(ev, wrap);
    };
    EventEmitter.prototype.off = function (ev, fn) {
        var list = this._events[ev];
        if (!list) return this;
        this._events[ev] = list.filter(function (f) { return f !== fn && f._orig !== fn; });
        return this;
    };
    EventEmitter.prototype.removeListener = EventEmitter.prototype.off;
    EventEmitter.prototype.removeAllListeners = function (ev) {
        if (ev) delete this._events[ev]; else this._events = Object.create(null);
        return this;
    };
    EventEmitter.prototype.emit = function (ev) {
        var list = this._events[ev];
        if (!list || !list.length) return false;
        var args = Array.prototype.slice.call(arguments, 1);
        list.slice().forEach(function (fn) { fn.apply(this, args); }, this);
        return true;
    };
    EventEmitter.prototype.listeners = function (ev) { return (this._events[ev] || []).slice(); };
    EventEmitter.prototype.setMaxListeners = function () { return this; };
    EventEmitter.EventEmitter = EventEmitter;

    //---------------------------------------------------------- fs & fs.promises
    function makeDirent(parentRel, name) {
        var full = parentRel ? (parentRel + '/' + name) : name;
        var isD = !!bridge.isDir(full);
        return {
            name: name,
            isDirectory: function () { return isD; },
            isFile: function () { return !isD; },
            isSymbolicLink: function () { return false; },
            isBlockDevice: function () { return false; },
            isCharacterDevice: function () { return false; },
            isFIFO: function () { return false; },
            isSocket: function () { return false; }
        };
    }

    // Cache existsSync and small UTF-8 text reads (e.g. save files / global.rpgsave) so plugins
    // like BB_CustomSaveWindow / MNKR_MaxSave don't hit AndroidBridge + /sdcard FUSE 50+ times.
    var existsCache = Object.create(null);
    var textCache = Object.create(null);
    var TEXT_CACHE_MAX_LEN = 2 * 1024 * 1024;
    function invalidatePath(n) {
        delete existsCache[n];
        delete textCache[n];
    }

    var fs = {
        constants: { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1 },
        existsSync: function (p) {
            var n = normalize(p);
            if (n in existsCache) return existsCache[n];
            var ok = !!bridge.exists(n);
            existsCache[n] = ok;
            return ok;
        },
        accessSync: function (p) {
            if (!fs.existsSync(p)) throw makeErr('ENOENT', p);
        },
        readdirSync: function (p, opts) {
            var n = normalize(p);
            var raw = bridge.readdir(n);
            if (raw === null || raw === undefined) throw makeErr('ENOENT', n);
            var names = JSON.parse(raw);
            if (opts && opts.withFileTypes) {
                return names.map(function (name) { return makeDirent(n, name); });
            }
            return names;
        },
        statSync: function (p) {
            var n = normalize(p);
            if (!fs.existsSync(n)) throw makeErr('ENOENT', n);
            var isD = !!bridge.isDir(n);
            var sz = isD ? 0 : Number(bridge.fileSize(n) || 0);
            var now = new Date();
            return {
                size: sz,
                mtime: now, mtimeMs: now.getTime(),
                ctime: now, ctimeMs: now.getTime(),
                atime: now, atimeMs: now.getTime(),
                birthtime: now, birthtimeMs: now.getTime(),
                isDirectory: function () { return isD; },
                isFile: function () { return !isD; },
                isSymbolicLink: function () { return false; }
            };
        },
        mkdirSync: function (p) {
            var n = normalize(p);
            bridge.mkdir(n);
            existsCache[n] = true;
        },
        writeFileSync: function (p, data) {
            var n = normalize(p);
            if (data instanceof Uint8Array) {
                bridge.writeBase64(n, uint8ToBase64(data));
                delete textCache[n];
            } else {
                var s = String(data);
                bridge.writeText(n, s);
                if (s.length <= TEXT_CACHE_MAX_LEN) textCache[n] = s; else delete textCache[n];
            }
            existsCache[n] = true;
        },
        appendFileSync: function (p, data) {
            var n = normalize(p);
            var cur = (n in textCache) ? textCache[n] : bridge.readText(n);
            var next = (cur || '') + String(data);
            bridge.writeText(n, next);
            existsCache[n] = true;
            if (next.length <= TEXT_CACHE_MAX_LEN) textCache[n] = next; else delete textCache[n];
        },
        readFileSync: function (p, opts) {
            var n = normalize(p);
            var enc = typeof opts === 'string' ? opts : (opts && opts.encoding);
            if (enc && enc.toLowerCase().indexOf('utf') === 0) {
                if (n in textCache) return textCache[n];
                var txt = bridge.readText(n);
                if (txt === null || txt === undefined) throw makeErr('ENOENT', n);
                existsCache[n] = true;
                if (txt.length <= TEXT_CACHE_MAX_LEN) textCache[n] = txt;
                return txt;
            }
            var b64 = bridge.readBase64(n);
            if (b64 === null || b64 === undefined) throw makeErr('ENOENT', n);
            existsCache[n] = true;
            if (enc === 'base64') return b64;
            return decorateBuf(base64ToUint8(b64));
        },
        unlinkSync: function (p) { var n = normalize(p); bridge.unlink(n); invalidatePath(n); },
        rmSync: function (p) { var n = normalize(p); bridge.unlink(n); invalidatePath(n); },
        rmdirSync: function (p) { var n = normalize(p); bridge.unlink(n); invalidatePath(n); },
        copyFileSync: function (src, dst) {
            var data = fs.readFileSync(src);
            fs.writeFileSync(dst, data);
        },
        renameSync: function (src, dst) {
            fs.copyFileSync(src, dst);
            fs.unlinkSync(src);
        },
        createWriteStream: function (p) {
            var s = new EventEmitter();
            s.write = function (chunk, enc, cb) {
                try { fs.appendFileSync(p, chunk); } catch (e) {}
                if (typeof enc === 'function') enc();
                else if (typeof cb === 'function') cb();
                return true;
            };
            s.end = function (chunk) { if (chunk) s.write(chunk); s.emit('finish'); s.emit('close'); };
            s.destroy = function () { s.emit('close'); };
            return s;
        },
        createReadStream: function (p) {
            var s = new EventEmitter();
            setTimeout(function () {
                try { s.emit('data', fs.readFileSync(p)); s.emit('end'); s.emit('close'); }
                catch (e) { s.emit('error', e); }
            }, 0);
            s.pipe = function (dst) { s.on('data', function (d) { if (dst && dst.write) dst.write(d); }); return dst; };
            return s;
        }
    };
    fs.lstatSync = fs.statSync;
    fs.realpathSync = function (p) { return BASE + '/' + normalize(p); };

    // Async callback wrappers
    function wrapCb(syncFn) {
        return function () {
            var args = Array.prototype.slice.call(arguments);
            var cb = typeof args[args.length - 1] === 'function' ? args.pop() : null;
            setTimeout(function () {
                try {
                    var res = syncFn.apply(fs, args);
                    if (cb) cb(null, res);
                } catch (e) {
                    if (cb) cb(e);
                }
            }, 0);
        };
    }
    fs.exists = function (p, cb) { setTimeout(function () { if (cb) cb(fs.existsSync(p)); }, 0); };
    fs.access = wrapCb(fs.accessSync);
    fs.readdir = wrapCb(fs.readdirSync);
    fs.stat = wrapCb(fs.statSync);
    fs.lstat = wrapCb(fs.lstatSync);
    fs.mkdir = wrapCb(fs.mkdirSync);
    fs.readFile = wrapCb(fs.readFileSync);
    fs.writeFile = wrapCb(fs.writeFileSync);
    fs.appendFile = wrapCb(fs.appendFileSync);
    fs.unlink = wrapCb(fs.unlinkSync);
    fs.rm = wrapCb(fs.rmSync);
    fs.rmdir = wrapCb(fs.rmdirSync);
    fs.rename = wrapCb(fs.renameSync);
    fs.copyFile = wrapCb(fs.copyFileSync);

    function wrapPromise(syncFn) {
        return function () {
            var args = Array.prototype.slice.call(arguments);
            try { return Promise.resolve(syncFn.apply(fs, args)); }
            catch (e) { return Promise.reject(e); }
        };
    }
    fs.promises = {
        access: wrapPromise(fs.accessSync),
        readdir: wrapPromise(fs.readdirSync),
        stat: wrapPromise(fs.statSync),
        lstat: wrapPromise(fs.lstatSync),
        mkdir: wrapPromise(fs.mkdirSync),
        readFile: wrapPromise(fs.readFileSync),
        writeFile: wrapPromise(fs.writeFileSync),
        appendFile: wrapPromise(fs.appendFileSync),
        unlink: wrapPromise(fs.unlinkSync),
        rm: wrapPromise(fs.rmSync),
        rmdir: wrapPromise(fs.rmdirSync),
        rename: wrapPromise(fs.renameSync),
        copyFile: wrapPromise(fs.copyFileSync)
    };

    //---------------------------------------------------------- path
    var path = {
        sep: '/',
        delimiter: ':',
        normalize: function (p) {
            var s = String(p || '').replace(/\\/g, '/');
            var abs = s.charAt(0) === '/';
            var trailing = s.length > 1 && s.charAt(s.length - 1) === '/';
            var out = [];
            s.split('/').forEach(function (part) {
                if (!part || part === '.') return;
                if (part === '..') { if (out.length && out[out.length - 1] !== '..') out.pop(); else if (!abs) out.push('..'); }
                else out.push(part);
            });
            var res = (abs ? '/' : '') + out.join('/');
            if (!res) return abs ? '/' : '.';
            if (trailing && res !== '/' && !res.endsWith('/')) res += '/';
            return res;
        },
        join: function () {
            var parts = [];
            for (var i = 0; i < arguments.length; i++) {
                var a = arguments[i];
                if (a !== undefined && a !== null && String(a) !== '') {
                    parts.push(String(a).replace(/\\/g, '/'));
                }
            }
            if (!parts.length) return '.';
            return path.normalize(parts.join('/'));
        },
        resolve: function () {
            var resolved = '';
            for (var i = arguments.length - 1; i >= 0; i--) {
                var seg = String(arguments[i] || '').replace(/\\/g, '/');
                if (!seg) continue;
                resolved = resolved ? (seg + '/' + resolved) : seg;
                if (seg.charAt(0) === '/') break;
            }
            if (resolved.charAt(0) !== '/') resolved = BASE + '/' + resolved;
            return path.normalize(resolved);
        },
        isAbsolute: function (p) { return String(p || '').charAt(0) === '/'; },
        dirname: function (p) {
            var s = String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
            var idx = s.lastIndexOf('/');
            return idx < 0 ? '.' : (idx === 0 ? '/' : s.slice(0, idx));
        },
        basename: function (p, ext) {
            var s = String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
            var idx = s.lastIndexOf('/');
            var base = idx >= 0 ? s.slice(idx + 1) : s;
            if (ext && base.endsWith(ext)) base = base.slice(0, -ext.length);
            return base;
        },
        extname: function (p) {
            var b = path.basename(p);
            var idx = b.lastIndexOf('.');
            return idx > 0 ? b.slice(idx) : '';
        },
        relative: function (from, to) {
            var f = path.resolve(from).split('/').filter(Boolean);
            var t = path.resolve(to).split('/').filter(Boolean);
            var i = 0;
            while (i < f.length && i < t.length && f[i] === t[i]) i++;
            var up = [];
            for (var j = i; j < f.length; j++) up.push('..');
            return up.concat(t.slice(i)).join('/');
        },
        parse: function (p) {
            var dir = path.dirname(p);
            var base = path.basename(p);
            var ext = path.extname(p);
            return { root: p && p.charAt(0) === '/' ? '/' : '', dir: dir, base: base, ext: ext, name: base.slice(0, base.length - ext.length) };
        }
    };
    path.posix = path;
    path.win32 = path;

    //---------------------------------------------------------- util, assert, url, os, stream, crypto, process, nw
    var utilMod = {
        format: function () {
            var args = Array.prototype.slice.call(arguments);
            if (!args.length) return '';
            if (typeof args[0] !== 'string') return args.map(function (a) { return utilMod.inspect(a); }).join(' ');
            var i = 1;
            var str = args[0].replace(/%[sdifjoO%]/g, function (m) {
                if (m === '%%') return '%';
                if (i >= args.length) return m;
                var v = args[i++];
                if (m === '%s') return String(v);
                if (m === '%d' || m === '%i' || m === '%f') return String(Number(v));
                if (m === '%j') { try { return JSON.stringify(v); } catch (e) { return '[Circular]'; } }
                return utilMod.inspect(v);
            });
            while (i < args.length) str += ' ' + (typeof args[i] === 'string' ? args[i] : utilMod.inspect(args[i])), i++;
            return str;
        },
        inspect: function (obj) {
            if (typeof obj === 'string') return obj;
            try { return JSON.stringify(obj); } catch (e) { return String(obj); }
        },
        inherits: function (ctor, superCtor) {
            ctor.super_ = superCtor;
            ctor.prototype = Object.create(superCtor.prototype, {
                constructor: { value: ctor, enumerable: false, writable: true, configurable: true }
            });
        },
        promisify: function (fn) {
            return function () {
                var args = Array.prototype.slice.call(arguments);
                return new Promise(function (resolve, reject) {
                    args.push(function (err, val) { if (err) reject(err); else resolve(val); });
                    fn.apply(null, args);
                });
            };
        },
        deprecate: function (fn) { return fn; },
        types: {
            isDate: function (v) { return v instanceof Date; },
            isRegExp: function (v) { return v instanceof RegExp; },
            isUint8Array: function (v) { return v instanceof Uint8Array; },
            isPromise: function (v) { return !!(v && typeof v.then === 'function'); }
        }
    };

    var assertMod = function (val, msg) { if (!val) throw new Error(msg || 'Assertion failed'); };
    assertMod.ok = assertMod;
    assertMod.equal = function (a, b, msg) { if (a != b) throw new Error(msg || (a + ' == ' + b)); };
    assertMod.strictEqual = function (a, b, msg) { if (a !== b) throw new Error(msg || (a + ' === ' + b)); };
    assertMod.notEqual = function (a, b, msg) { if (a == b) throw new Error(msg || (a + ' != ' + b)); };
    assertMod.deepEqual = function (a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(msg || 'deepEqual failed'); };
    assertMod.fail = function (msg) { throw new Error(msg || 'Assertion failed'); };

    var urlMod = {
        URL: window.URL,
        URLSearchParams: window.URLSearchParams,
        fileURLToPath: function (u) { return String(u || '').replace(/^file:\/\/\/?/, '/'); },
        pathToFileURL: function (p) { return new URL('file://' + (String(p).charAt(0) === '/' ? '' : '/') + p); },
        parse: function (u) { try { return new URL(u); } catch (e) { return { href: u, pathname: u }; } },
        format: function (u) { return typeof u === 'string' ? u : (u && u.href ? u.href : ''); }
    };

    var qsMod = {
        parse: function (s) {
            var out = {};
            new URLSearchParams(String(s || '')).forEach(function (v, k) { out[k] = v; });
            return out;
        },
        stringify: function (obj) { return new URLSearchParams(obj || {}).toString(); }
    };

    function Stream() { EventEmitter.call(this); }
    utilMod.inherits(Stream, EventEmitter);
    Stream.Stream = Stream;
    Stream.Readable = Stream;
    Stream.Writable = Stream;
    Stream.Duplex = Stream;
    Stream.Transform = Stream;
    Stream.PassThrough = Stream;

    var cryptoMod = {
        randomBytes: function (n) {
            var b = new Uint8Array(n);
            if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(b);
            return decorateBuf(b);
        },
        randomUUID: function () {
            if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
            return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
                var r = Math.random() * 16 | 0;
                return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
            });
        }
    };

    var noopWin = {
        show: function () {}, hide: function () {}, focus: function () {},
        close: function () { if (bridge.exitGame) bridge.exitGame(); },
        enterFullscreen: function () {}, leaveFullscreen: function () {},
        resizeTo: function () {}, moveTo: function () {}, moveBy: function () {},
        setMaximumSize: function () {}, setMinimumSize: function () {},
        on: function () {}, once: function () {}, removeListener: function () {},
        showDevTools: function () {}, title: ''
    };

    var nwGui = {
        Window: { get: function () { return noopWin; } },
        App: { argv: [], fullArgv: [], dataPath: BASE, quit: function () { if (bridge.exitGame) bridge.exitGame(); } },
        Shell: { openExternal: function (u) { if (bridge.openUrl) bridge.openUrl(u); } },
        Screen: { Init: function () {}, screens: [{ bounds: { x: 0, y: 0, width: screen.width, height: screen.height } }] },
        Clipboard: { get: function () { return { get: function () { return ''; }, set: function () {} }; } },
        Menu: function () { this.append = function () {}; },
        MenuItem: function () {}
    };

    window.nw = nwGui;
    var proc = new EventEmitter();
    proc.platform = 'linux';
    proc.arch = 'arm64';
    proc.versions = { node: '18.0.0', nw: '0.68.0', v8: '10.0.0' };
    proc.env = {};
    proc.argv = [];
    proc.pid = 1000;
    proc.cwd = function () { return BASE; };
    proc.mainModule = { filename: BASE + '/index.html' };
    proc.nextTick = function (fn) { Promise.resolve().then(fn); };
    proc.hrtime = function () { var t = performance.now(); return [Math.floor(t / 1000), Math.floor((t % 1000) * 1e6)]; };
    proc.exit = function () { if (bridge.exitGame) bridge.exitGame(); };
    window.process = window.process || proc;

    var osMod = {
        platform: function () { return 'linux'; },
        arch: function () { return 'arm64'; },
        type: function () { return 'Linux'; },
        release: function () { return '5.10.0'; },
        hostname: function () { return 'android'; },
        homedir: function () { return BASE; },
        tmpdir: function () { return BASE + '/tmp'; },
        cpus: function () { return [{ model: 'ARM64', speed: 2000 }]; },
        EOL: '\n'
    };
    function makeDummyChild() {
        var ch = new EventEmitter();
        ch.pid = 1;
        ch.stdout = new EventEmitter();
        ch.stderr = new EventEmitter();
        ch.stdin = { write: function () {}, end: function () {} };
        ch.kill = function () {};
        ch.unref = function () {};
        return ch;
    }
    var cpMod = {
        exec: function () { return makeDummyChild(); },
        execFile: function () { return makeDummyChild(); },
        execSync: function () { return ''; },
        execFileSync: function () { return ''; },
        spawn: function () { return makeDummyChild(); },
        spawnSync: function () { return { status: 0, stdout: '', stderr: '', pid: 1 }; },
        fork: function () { return makeDummyChild(); }
    };

    var modules = {
        fs: fs, 'node:fs': fs,
        'fs/promises': fs.promises, 'node:fs/promises': fs.promises,
        path: path, 'node:path': path,
        util: utilMod, 'node:util': utilMod,
        os: osMod, 'node:os': osMod,
        process: window.process, 'node:process': window.process,
        events: EventEmitter, 'node:events': EventEmitter,
        assert: assertMod, 'node:assert': assertMod,
        url: urlMod, 'node:url': urlMod,
        querystring: qsMod, 'node:querystring': qsMod,
        stream: Stream, 'node:stream': Stream,
        buffer: { Buffer: window.Buffer }, 'node:buffer': { Buffer: window.Buffer },
        crypto: cryptoMod, 'node:crypto': cryptoMod,
        'nw.gui': nwGui,
        child_process: cpMod, 'node:child_process': cpMod
    };

    var warnedUnknown = {};
    window.require = function (name) {
        if (modules[name]) return modules[name];
        if (!warnedUnknown[name]) {
            warnedUnknown[name] = true;
            try { nativeWarn('[FastPlay] Module not found:', name); } catch (e) {}
        }
        throw makeErr('MODULE_NOT_FOUND', "Cannot find module '" + name + "'");
    };

    // Global error & unhandled rejection capture -> persisted via LauncherBridge
    window.addEventListener('error', function (ev) {
        try {
            var stack = (ev.error && ev.error.stack) ? ('\n' + ev.error.stack) : '';
            var loc = ev.filename ? (' (' + ev.filename + ':' + ev.lineno + ':' + ev.colno + ')') : '';
            if (bridge && bridge.logError) bridge.logError('UNCAUGHT', (ev.message || 'Error') + loc + stack);
        } catch (e) {}
    });
    window.addEventListener('unhandledrejection', function (ev) {
        try {
            var r = ev.reason;
            var msg = r ? (r.stack || r.message || String(r)) : 'Unhandled promise rejection';
            // Suppress harmless Chromium media AbortError when pause() interrupts a pending play()
            // (e.g. during Android screen lock/minimize) so game error screens don't pop up
            if (msg.indexOf('play() request was interrupted') >= 0
                    || (r && r.name === 'AbortError' && msg.indexOf('play()') >= 0)) {
                ev.preventDefault();
                ev.stopImmediatePropagation();
                return;
            }
            if (bridge && bridge.logError) bridge.logError('PROMISE', msg);
            // Prevent mod loaders from fatal-crashing if an APNG was previously compressed to WebP
            if (msg.indexOf('Unexpected end of stream') >= 0) {
                ev.preventDefault();
                ev.stopImmediatePropagation();
            }
        } catch (e) {}
    });
}());
