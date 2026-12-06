package local.rpgm.launcher;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Ultra-fast hardware-accelerated WebView runner for RPG Maker MV / MZ games.
 * Serves files directly from /sdcard with lazy O(1) case-insensitive resolution,
 * Range (206) video seeking, Cache-Control headers, and non-destructive runtime injection.
 */
public class GameActivity extends Activity {

    public static final String EXTRA_GAME_ID = "game_id";

    private static final String HOST = "appassets.androidplatform.net";
    private static final String GAME_PREFIX = "/game/";
    private static final String LAUNCHER_PREFIX = "/__launcher/";

    private static final String JS_SUSPEND_AUDIO =
            "if (window.__fpAudioSuspend) { window.__fpAudioSuspend(); } else if (window.WebAudio && WebAudio._context && WebAudio._context.suspend) { WebAudio._context.suspend(); }";
    private static final String JS_RESUME_AUDIO =
            "if (window.__fpAudioResume) { window.__fpAudioResume(); } else if (window.WebAudio && WebAudio._context && WebAudio._context.resume && (!window.SceneManager || !SceneManager._stopped)) { WebAudio._context.resume(); }";

    private WebView web;
    private GameConfig.LibraryData library;
    private GameConfig.GameEntry game;
    private GameConfig.Settings settings;
    private File gameRoot;
    private File saveDir;

    // Lazy directory listing cache for case-insensitive lookups (Windows-authored games)
    private final ConcurrentHashMap<String, Map<String, String>> dirCache = new ConcurrentHashMap<>();

    // Per-session error & 404 ring buffer (also written to <filesDir>/logs/<gameId>.log)
    private final java.util.List<String> errorLog = java.util.Collections.synchronizedList(new java.util.ArrayList<>());
    private File errorLogFile;
    private volatile int errorCount = 0;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        String gameId = getIntent().getStringExtra(EXTRA_GAME_ID);
        library = GameConfig.load(this);
        game = GameConfig.findById(library, gameId);
        if (game == null) {
            Toast.makeText(this, "Game not found.", Toast.LENGTH_SHORT).show();
            finish();
            return;
        }
        settings = GameConfig.effectiveSettings(library, game);
        gameRoot = new File(game.gameRootPath);
        if (!new File(gameRoot, "index.html").isFile()) {
            Toast.makeText(this, "index.html missing in " + game.gameRootPath, Toast.LENGTH_LONG).show();
            finish();
            return;
        }

        if ("portrait".equals(settings.orientation)) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
        } else if ("auto".equals(settings.orientation)) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        }

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        if (settings.saveInGameFolder) {
            // Standard RPG Maker MV/MZ save folder: <gameRoot>/save/ (portable with PC & JoiPlay!)
            saveDir = new File(gameRoot, "save");
        } else {
            saveDir = new File(new File(getFilesDir(), "saves"), game.id);
        }
        //noinspection ResultOfMethodCallIgnored
        saveDir.mkdirs();

        File logDir = new File(getFilesDir(), "logs");
        //noinspection ResultOfMethodCallIgnored
        logDir.mkdirs();
        errorLogFile = new File(logDir, game.id + ".log");
        // Start fresh log header for this session
        writeErrorLogHeader();

        if (settings.debugWebView) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        web = new WebView(this);
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setAllowFileAccess(false);
        ws.setAllowContentAccess(false);
        ws.setCacheMode(WebSettings.LOAD_DEFAULT);
        web.setBackgroundColor(0xFF000000);
        web.addJavascriptInterface(new LauncherBridge(), "LauncherBridge");
        web.setWebViewClient(new FastGameClient());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage cm) {
                String line = cm.messageLevel() + ": " + cm.message()
                        + " (" + cm.sourceId() + ":" + cm.lineNumber() + ")";
                android.util.Log.i("FastPlayJS", line);
                if (cm.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    recordError("JS_ERROR", line);
                } else if (cm.messageLevel() == ConsoleMessage.MessageLevel.WARNING
                        && cm.message() != null && cm.message().contains("[FastPlay]")) {
                    recordError("WARN", line);
                }
                return true;
            }
        });
        setContentView(web);
        hideSystemBars();

        web.loadUrl("https://" + HOST + GAME_PREFIX + "index.html");
    }

    //---------------------------------------------------------- Fast File Resolution

    private boolean isInsideDir(File base, File target) {
        if (base == null || target == null) return false;
        try {
            String basePath = base.getCanonicalPath();
            String targetPath = target.getCanonicalPath();
            return targetPath.equals(basePath) || targetPath.startsWith(basePath + File.separator);
        } catch (IOException e) {
            return false;
        }
    }

    /**
     * Resolves a relative game path case-insensitively with O(1) fast path when exact case matches,
     * falling back to lazy per-directory listing cache only on case mismatch.
     */
    private File resolveGameFile(String relPath) {
        if (relPath == null || relPath.isEmpty()) return null;
        String clean = relPath.replace('\\', '/');
        while (clean.startsWith("/")) clean = clean.substring(1);
        if (clean.contains("..")) return null;

        // 1. Fast O(1) exact path check
        File direct = new File(gameRoot, clean);
        if (direct.exists()) return isInsideDir(gameRoot, direct) ? direct : null;

        // 2. Lazy segment-by-segment case-insensitive resolution
        File cur = gameRoot;
        String[] parts = clean.split("/");
        for (String seg : parts) {
            if (seg.isEmpty() || ".".equals(seg)) continue;
            File exact = new File(cur, seg);
            if (exact.exists()) {
                cur = exact;
                continue;
            }
            Map<String, String> map = getDirMap(cur);
            String realName = map.get(seg.toLowerCase(Locale.ROOT));
            if (realName == null) return null;
            cur = new File(cur, realName);
        }
        return (cur.exists() && isInsideDir(gameRoot, cur)) ? cur : null;
    }

    private Map<String, String> getDirMap(File dir) {
        String key = dir.getAbsolutePath();
        Map<String, String> cached = dirCache.get(key);
        if (cached != null) return cached;
        Map<String, String> fresh = new HashMap<>();
        String[] names = dir.list();
        if (names != null) {
            for (String n : names) {
                fresh.put(n.toLowerCase(Locale.ROOT), n);
            }
        }
        dirCache.put(key, fresh);
        return fresh;
    }

    private File resolveForWrite(String relPath) {
        if (relPath == null) return null;
        String clean = relPath.replace('\\', '/');
        while (clean.startsWith("/")) clean = clean.substring(1);
        if (clean.startsWith("game/")) clean = clean.substring(5);
        if (clean.contains("..")) return null;
        if (clean.equalsIgnoreCase("save") || clean.toLowerCase(Locale.ROOT).startsWith("save/")) {
            String sub = clean.length() > 5 ? clean.substring(5) : "";
            File target = sub.isEmpty() ? saveDir : new File(saveDir, sub);
            return isInsideDir(saveDir, target) ? target : null;
        }
        File target = new File(gameRoot, clean);
        return isInsideDir(gameRoot, target) ? target : null;
    }

    //---------------------------------------------------------- WebViewClient

    private class FastGameClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri url = req.getUrl();
            if (!HOST.equals(url.getHost())) return null;
            String rawPath = url.getPath();
            if (rawPath == null) return notFound();

            // 1. Serve launcher runtime scripts (/ __launcher/compat.js, patches.js, cheats.js, overlay.js)
            if (rawPath.startsWith(LAUNCHER_PREFIX)) {
                String assetName = rawPath.substring(LAUNCHER_PREFIX.length());
                try {
                    InputStream in = getAssets().open(assetName);
                    Map<String, String> h = new HashMap<>();
                    h.put("Cache-Control", "no-cache");
                    return new WebResourceResponse(mime(assetName), "utf-8", 200, "OK", h, in);
                } catch (IOException e) {
                    return notFound();
                }
            }

            if (!rawPath.startsWith(GAME_PREFIX)) return notFound();
            // Uri.getPath() is already percent-decoded without turning '+' into space
            // (unlike URLDecoder.decode, which breaks filenames like "+Strike01.rpgmvp").
            String rel = rawPath.substring(GAME_PREFIX.length());

            File f = resolveGameFile(rel);
            if (f == null || !f.isFile()) {
                // Automatic audio/video extension fallback (e.g. MV mobile requesting .m4a/.mp4 when game ships .ogg/.webm)
                String low = rel.toLowerCase(Locale.ROOT);
                String alt = null;
                if (low.endsWith(".m4a")) alt = rel.substring(0, rel.length() - 4) + ".ogg";
                else if (low.endsWith(".ogg")) alt = rel.substring(0, rel.length() - 4) + ".m4a";
                else if (low.endsWith(".rpgmvm")) alt = rel.substring(0, rel.length() - 7) + ".rpgmvo";
                else if (low.endsWith(".m4a_")) alt = rel.substring(0, rel.length() - 5) + ".ogg_";
                else if (low.endsWith(".mp4")) alt = rel.substring(0, rel.length() - 4) + ".webm";
                else if (low.endsWith(".webm")) alt = rel.substring(0, rel.length() - 5) + ".mp4";
                if (alt != null) f = resolveGameFile(alt);
            }
            if (f == null || !f.isFile()) {
                recordError("404", "Missing file: " + rel);
                return notFound();
            }

            // 2. Inject runtime scripts cleanly into index.html (without touching disk!)
            if (rel.equalsIgnoreCase("index.html")) {
                return servePatchedIndexHtml(f);
            }

            // 3. Stream game assets directly with Cache-Control + HTTP Range (206) support
            try {
                long size = f.length();
                Map<String, String> h = new HashMap<>();
                h.put("Accept-Ranges", "bytes");
                h.put("Cache-Control", "public, max-age=3600");

                String range = null;
                for (Map.Entry<String, String> e : req.getRequestHeaders().entrySet()) {
                    if ("range".equalsIgnoreCase(e.getKey())) range = e.getValue();
                }
                if (range != null && range.startsWith("bytes=") && size > 0) {
                    String[] parts = range.substring(6).split("-", -1);
                    long start;
                    long end;
                    if (parts[0].isEmpty()) {
                        start = Math.max(0, size - Long.parseLong(parts[1]));
                        end = size - 1;
                    } else {
                        start = Long.parseLong(parts[0]);
                        end = (parts.length > 1 && !parts[1].isEmpty())
                                ? Math.min(Long.parseLong(parts[1]), size - 1)
                                : size - 1;
                    }
                    FileInputStream fis = new FileInputStream(f);
                    long skipped = 0;
                    while (skipped < start) {
                        long n = fis.skip(start - skipped);
                        if (n <= 0) break;
                        skipped += n;
                    }
                    h.put("Content-Range", "bytes " + start + "-" + end + "/" + size);
                    h.put("Content-Length", String.valueOf(end - start + 1));
                    return new WebResourceResponse(mime(f.getName()), null, 206, "Partial Content", h,
                            new LimitedStream(new BufferedInputStream(fis, 32768), end - start + 1));
                }

                h.put("Content-Length", String.valueOf(size));
                InputStream in = new BufferedInputStream(new FileInputStream(f), 32768);
                return new WebResourceResponse(mime(f.getName()), null, 200, "OK", h, in);
            } catch (IOException | NumberFormatException e) {
                return notFound();
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            return !HOST.equals(req.getUrl().getHost());
        }
    }

    private WebResourceResponse servePatchedIndexHtml(File indexFile) {
        try {
            byte[] raw = readAllBytes(indexFile);
            String html = new String(raw, StandardCharsets.UTF_8);

            JSONObject cfg = settings.toJson();
            cfg.put("gameId", game.id);
            cfg.put("gameTitle", game.title);
            cfg.put("engine", game.engine);

            String headInject = "<script>window.__launcherConfig=" + cfg.toString() + ";</script>\n"
                    + "<script src=\"/__launcher/compat.js\"></script>\n";
            String bodyInject = "\n<script src=\"/__launcher/patches.js\"></script>\n"
                    + "<script src=\"/__launcher/cheats.js\"></script>\n"
                    + "<script src=\"/__launcher/overlay.js\"></script>\n";

            // Inject compat.js before the first <script tag (or before </head>)
            int firstScript = html.toLowerCase(Locale.ROOT).indexOf("<script");
            if (firstScript >= 0) {
                html = html.substring(0, firstScript) + headInject + html.substring(firstScript);
            } else {
                int headEnd = html.toLowerCase(Locale.ROOT).indexOf("</head>");
                if (headEnd >= 0) html = html.substring(0, headEnd) + headInject + html.substring(headEnd);
                else html = headInject + html;
            }

            // Inject patches + cheats + overlay right before </body>
            int bodyEnd = html.toLowerCase(Locale.ROOT).lastIndexOf("</body>");
            if (bodyEnd >= 0) {
                html = html.substring(0, bodyEnd) + bodyInject + html.substring(bodyEnd);
            } else {
                html = html + bodyInject;
            }

            byte[] out = html.getBytes(StandardCharsets.UTF_8);
            Map<String, String> h = new HashMap<>();
            h.put("Cache-Control", "no-cache");
            h.put("Content-Length", String.valueOf(out.length));
            return new WebResourceResponse("text/html", "utf-8", 200, "OK", h, new ByteArrayInputStream(out));
        } catch (Exception e) {
            return notFound();
        }
    }

    //---------------------------------------------------------- JS Bridge

    private class LauncherBridge {

        @JavascriptInterface
        public boolean exists(String relPath) {
            File w = resolveForWrite(relPath);
            if (w != null && w.exists()) return true;
            File r = resolveGameFile(relPath);
            return r != null && r.exists();
        }

        @JavascriptInterface
        public boolean isDir(String relPath) {
            File w = resolveForWrite(relPath);
            if (w != null && w.isDirectory()) return true;
            File r = resolveGameFile(relPath);
            return r != null && r.isDirectory();
        }

        @JavascriptInterface
        public long fileSize(String relPath) {
            File w = resolveForWrite(relPath);
            if (w != null && w.isFile()) return w.length();
            File r = resolveGameFile(relPath);
            return (r != null && r.isFile()) ? r.length() : 0;
        }

        @JavascriptInterface
        public String readdir(String relPath) {
            File target = resolveForWrite(relPath);
            if (target == null || !target.isDirectory()) {
                target = resolveGameFile(relPath);
            }
            if (target == null || !target.isDirectory()) return null;
            String[] names = target.list();
            JSONArray arr = new JSONArray();
            if (names != null) {
                java.util.Arrays.sort(names);
                for (String n : names) arr.put(n);
            }
            return arr.toString();
        }

        @JavascriptInterface
        public String readText(String relPath) {
            File f = resolveForWrite(relPath);
            if (f == null || !f.isFile()) f = resolveGameFile(relPath);
            if (f == null || !f.isFile()) return null;
            try {
                return new String(readAllBytes(f), StandardCharsets.UTF_8);
            } catch (IOException e) {
                return null;
            }
        }

        @JavascriptInterface
        public String readBase64(String relPath) {
            File f = resolveForWrite(relPath);
            if (f == null || !f.isFile()) f = resolveGameFile(relPath);
            if (f == null || !f.isFile()) return null;
            try {
                return Base64.encodeToString(readAllBytes(f), Base64.NO_WRAP);
            } catch (IOException e) {
                return null;
            }
        }

        @JavascriptInterface
        public boolean writeText(String relPath, String content) {
            File target = resolveForWrite(relPath);
            if (target == null) return false;
            return atomicWrite(target, content.getBytes(StandardCharsets.UTF_8));
        }

        @JavascriptInterface
        public boolean writeBase64(String relPath, String b64) {
            File target = resolveForWrite(relPath);
            if (target == null) return false;
            try {
                byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                return atomicWrite(target, bytes);
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean mkdir(String relPath) {
            File target = resolveForWrite(relPath);
            if (target == null) return false;
            return target.exists() || target.mkdirs();
        }

        @JavascriptInterface
        public boolean unlink(String relPath) {
            File target = resolveForWrite(relPath);
            if (target == null || !target.exists()) return false;
            return target.delete();
        }

        @JavascriptInterface
        public String getOverlayLayout() {
            if (game.overlayLayoutJson != null && !game.overlayLayoutJson.isEmpty()) {
                return game.overlayLayoutJson;
            }
            // Auto-import JoiPlay's gamepad.json if present in the game folder
            String imported = GameConfig.importJoiPlayGamepad(gameRoot);
            if (imported != null && !imported.isEmpty()) {
                return imported;
            }
            // Otherwise fall back to global default layout if the user set one
            if (library.defaultOverlayLayoutJson != null && !library.defaultOverlayLayoutJson.isEmpty()) {
                return library.defaultOverlayLayoutJson;
            }
            return "";
        }

        @JavascriptInterface
        public void saveOverlayLayout(String json) {
            game.overlayLayoutJson = json != null ? json : "";
            GameConfig.save(GameActivity.this, library);
        }

        @JavascriptInterface
        public void logError(String tag, String message) {
            recordError(tag != null ? tag : "JS", message != null ? message : "");
        }

        @JavascriptInterface
        public String getErrorLog() {
            StringBuilder sb = new StringBuilder();
            synchronized (errorLog) {
                for (String s : errorLog) sb.append(s).append('\n');
            }
            return sb.toString();
        }

        @JavascriptInterface
        public int getErrorCount() {
            return errorCount;
        }

        @JavascriptInterface
        public void clearErrorLog() {
            errorLog.clear();
            errorCount = 0;
            writeErrorLogHeader();
        }

        @JavascriptInterface
        public String translateJp(String text) {
            if (text == null || text.isEmpty()) return "";
            return JpTranslator.getInstance(getAssets()).translate(text);
        }

        @JavascriptInterface
        public String translateJpBatch(String jsonArrayStr) {
            if (jsonArrayStr == null || jsonArrayStr.isEmpty()) return "{}";
            try {
                JpTranslator tr = JpTranslator.getInstance(getAssets());
                JSONArray arr = new JSONArray(jsonArrayStr);
                JSONObject out = new JSONObject();
                for (int i = 0; i < arr.length(); i++) {
                    String s = arr.optString(i, "");
                    if (!s.isEmpty() && !out.has(s)) {
                        out.put(s, tr.translate(s));
                    }
                }
                return out.toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public void reloadGame() {
            runOnUiThread(() -> {
                if (web != null) web.reload();
            });
        }

        @JavascriptInterface
        public void exitGame() {
            runOnUiThread(GameActivity.this::finish);
        }

        @JavascriptInterface
        public void openUrl(final String url) {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return;
            runOnUiThread(() -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) {}
            });
        }

        private boolean atomicWrite(File target, byte[] data) {
            File parent = target.getParentFile();
            if (parent != null && !parent.exists()) {
                //noinspection ResultOfMethodCallIgnored
                parent.mkdirs();
            }
            File tmp = new File(target.getPath() + ".tmp");
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(data);
                out.getFD().sync();
            } catch (IOException e) {
                return false;
            }
            if (parent != null) dirCache.remove(parent.getAbsolutePath());
            return tmp.renameTo(target);
        }
    }

    private void writeErrorLogHeader() {
        if (errorLogFile == null) return;
        try (FileOutputStream out = new FileOutputStream(errorLogFile, false)) {
            String hdr = "=== RPGM FastPlay Error Log ===\n"
                    + "Game: " + game.title + " (" + game.engine + ")\n"
                    + "Path: " + game.gameRootPath + "\n"
                    + "Started: " + new java.text.SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new java.util.Date()) + "\n"
                    + "================================\n";
            out.write(hdr.getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) {
        }
    }

    private void recordError(String tag, String msg) {
        String ts = new java.text.SimpleDateFormat("HH:mm:ss", Locale.US).format(new java.util.Date());
        String entry = "[" + ts + "] [" + tag + "] " + msg;
        synchronized (errorLog) {
            if (errorLog.size() >= 250) errorLog.remove(0);
            errorLog.add(entry);
        }
        if ("JS_ERROR".equals(tag) || "UNCAUGHT".equals(tag) || "PROMISE".equals(tag)) {
            errorCount++;
        }
        if (errorLogFile != null) {
            try (FileOutputStream out = new FileOutputStream(errorLogFile, true)) {
                out.write((entry + "\n").getBytes(StandardCharsets.UTF_8));
            } catch (IOException ignored) {
            }
        }
    }

    //---------------------------------------------------------- Lifecycle & Helpers

    @SuppressWarnings("deprecation")
    private void hideSystemBars() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemBars();
            if (web != null) {
                web.evaluateJavascript(JS_RESUME_AUDIO, null);
            }
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) {
            web.evaluateJavascript(JS_SUSPEND_AUDIO, null);
            web.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) {
            web.onResume();
            web.evaluateJavascript(JS_RESUME_AUDIO, null);
            web.postDelayed(() -> {
                if (web != null) web.evaluateJavascript(JS_RESUME_AUDIO, null);
            }, 250);
        }
        hideSystemBars();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.loadUrl("about:blank");
            web.destroy();
        }
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web != null) {
            web.evaluateJavascript(
                    "window.__launcherBack ? window.__launcherBack() : false;",
                    val -> {
                        if (!"true".equals(val)) {
                            finish();
                        }
                    });
        } else {
            super.onBackPressed();
        }
    }

    private static byte[] readAllBytes(File file) throws IOException {
        try (InputStream in = new BufferedInputStream(new FileInputStream(file), 32768)) {
            int len = (int) Math.min(file.length(), 64 * 1024 * 1024);
            byte[] buf = new byte[len];
            int off = 0, n;
            while (off < len && (n = in.read(buf, off, len - off)) > 0) off += n;
            if (off == len) return buf;
            byte[] trimmed = new byte[off];
            System.arraycopy(buf, 0, trimmed, 0, off);
            return trimmed;
        }
    }

    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    private static String mime(String path) {
        String p = path.toLowerCase(Locale.ROOT);
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".webp")) return "image/webp";
        if (p.endsWith(".webm")) return "video/webm";
        if (p.endsWith(".mp4")) return "video/mp4";
        if (p.endsWith(".ogg") || p.endsWith(".rpgmvo")) return "audio/ogg";
        if (p.endsWith(".m4a")) return "audio/mp4";
        if (p.endsWith(".mp3")) return "audio/mpeg";
        if (p.endsWith(".woff2")) return "font/woff2";
        if (p.endsWith(".woff")) return "font/woff";
        if (p.endsWith(".otf")) return "font/otf";
        if (p.endsWith(".ttf")) return "font/ttf";
        if (p.endsWith(".wasm")) return "application/wasm";
        return "application/octet-stream";
    }

    private static class LimitedStream extends FilterInputStream {
        private long left;
        LimitedStream(InputStream in, long length) { super(in); this.left = length; }
        @Override public int read() throws IOException {
            if (left <= 0) return -1;
            int b = super.read();
            if (b >= 0) left--;
            return b;
        }
        @Override public int read(byte[] b, int off, int len) throws IOException {
            if (left <= 0) return -1;
            int n = super.read(b, off, (int) Math.min(len, left));
            if (n > 0) left -= n;
            return n;
        }
    }
}
