package local.rpgm.launcher;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Persists the game library, global settings, per-game overrides,
 * and per-game custom on-screen key layouts in app-private JSON files.
 */
public class GameConfig {

    public static class Settings {
        public boolean cap60Hz = true;
        public boolean halfResLighting = true;
        public boolean fixOversizedTextures = true;
        public boolean opusLoops = true;
        public boolean easierNpcInteract = true;
        public boolean enableCheats = true;
        public boolean translateJpCheats = false;
        public boolean showGamepad = true;
        public int gamepadOpacity = 65;   // 20..100
        public int gamepadScale = 100;    // 70..140
        public int pullTabOpacity = 85;   // 0..100 (0 = invisible, still tappable)
        public String orientation = "landscape"; // "landscape", "portrait", "auto"
        public boolean saveInGameFolder = true;  // true = <gameRoot>/save/ (portable with PC/JoiPlay)
        public boolean debugWebView = false;     // opt-in chrome://inspect for troubleshooting

        public Settings copy() {
            Settings s = new Settings();
            s.cap60Hz = cap60Hz;
            s.halfResLighting = halfResLighting;
            s.fixOversizedTextures = fixOversizedTextures;
            s.opusLoops = opusLoops;
            s.easierNpcInteract = easierNpcInteract;
            s.enableCheats = enableCheats;
            s.translateJpCheats = translateJpCheats;
            s.showGamepad = showGamepad;
            s.gamepadOpacity = gamepadOpacity;
            s.gamepadScale = gamepadScale;
            s.pullTabOpacity = pullTabOpacity;
            s.orientation = orientation;
            s.saveInGameFolder = saveInGameFolder;
            s.debugWebView = debugWebView;
            return s;
        }

        public JSONObject toJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("cap60Hz", cap60Hz);
                o.put("halfResLighting", halfResLighting);
                o.put("fixOversizedTextures", fixOversizedTextures);
                o.put("opusLoops", opusLoops);
                o.put("easierNpcInteract", easierNpcInteract);
                o.put("enableCheats", enableCheats);
                o.put("translateJpCheats", translateJpCheats);
                o.put("showGamepad", showGamepad);
                o.put("gamepadOpacity", gamepadOpacity);
                o.put("gamepadScale", gamepadScale);
                o.put("pullTabOpacity", pullTabOpacity);
                o.put("orientation", orientation);
                o.put("saveInGameFolder", saveInGameFolder);
                o.put("debugWebView", debugWebView);
            } catch (Exception ignored) {
            }
            return o;
        }

        public static Settings fromJson(JSONObject o, Settings fallback) {
            Settings s = fallback != null ? fallback.copy() : new Settings();
            if (o == null) return s;
            s.cap60Hz = o.optBoolean("cap60Hz", s.cap60Hz);
            s.halfResLighting = o.optBoolean("halfResLighting", s.halfResLighting);
            s.fixOversizedTextures = o.optBoolean("fixOversizedTextures", s.fixOversizedTextures);
            s.opusLoops = o.optBoolean("opusLoops", s.opusLoops);
            s.easierNpcInteract = o.optBoolean("easierNpcInteract", s.easierNpcInteract);
            s.enableCheats = o.optBoolean("enableCheats", s.enableCheats);
            s.translateJpCheats = o.optBoolean("translateJpCheats", s.translateJpCheats);
            s.showGamepad = o.optBoolean("showGamepad", s.showGamepad);
            s.gamepadOpacity = Math.max(20, Math.min(100, o.optInt("gamepadOpacity", s.gamepadOpacity)));
            s.gamepadScale = Math.max(70, Math.min(140, o.optInt("gamepadScale", s.gamepadScale)));
            s.pullTabOpacity = Math.max(0, Math.min(100, o.optInt("pullTabOpacity", s.pullTabOpacity)));
            s.orientation = o.optString("orientation", s.orientation);
            s.saveInGameFolder = o.optBoolean("saveInGameFolder", s.saveInGameFolder);
            s.debugWebView = o.optBoolean("debugWebView", s.debugWebView);
            return s;
        }
    }

    public static class GameEntry {
        public String id;
        public String title;
        public String engine;        // "MV" or "MZ"
        public String gameRootPath;  // directory containing index.html and data/System.json
        public String iconPath;      // optional icon file path
        public long lastPlayedMs;
        public boolean useCustomSettings;
        public Settings customSettings;
        public String overlayLayoutJson; // per-game custom keys JSON

        public GameEntry() {
            this.id = UUID.randomUUID().toString();
            this.title = "Untitled Game";
            this.engine = "MV";
            this.gameRootPath = "";
            this.iconPath = "";
            this.lastPlayedMs = 0;
            this.useCustomSettings = false;
            this.customSettings = null;
            this.overlayLayoutJson = "";
        }

        public JSONObject toJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("id", id);
                o.put("title", title);
                o.put("engine", engine);
                o.put("gameRootPath", gameRootPath);
                o.put("iconPath", iconPath != null ? iconPath : "");
                o.put("lastPlayedMs", lastPlayedMs);
                o.put("useCustomSettings", useCustomSettings);
                if (customSettings != null) o.put("customSettings", customSettings.toJson());
                if (overlayLayoutJson != null && !overlayLayoutJson.isEmpty()) {
                    o.put("overlayLayoutJson", overlayLayoutJson);
                }
            } catch (Exception ignored) {
            }
            return o;
        }

        public static GameEntry fromJson(JSONObject o) {
            GameEntry g = new GameEntry();
            if (o == null) return g;
            g.id = o.optString("id", g.id);
            g.title = o.optString("title", g.title);
            g.engine = o.optString("engine", g.engine);
            g.gameRootPath = o.optString("gameRootPath", "");
            g.iconPath = o.optString("iconPath", "");
            g.lastPlayedMs = o.optLong("lastPlayedMs", 0);
            g.useCustomSettings = o.optBoolean("useCustomSettings", false);
            JSONObject cs = o.optJSONObject("customSettings");
            if (cs != null) g.customSettings = Settings.fromJson(cs, new Settings());
            g.overlayLayoutJson = o.optString("overlayLayoutJson", "");
            return g;
        }
    }

    public static class LibraryData {
        public Settings globalSettings = new Settings();
        public String defaultOverlayLayoutJson = "";
        public List<GameEntry> games = new ArrayList<>();
    }

    private static File dbFile(Context ctx) {
        return new File(ctx.getFilesDir(), "rpgm_fastplay_db.json");
    }

    public static synchronized LibraryData load(Context ctx) {
        LibraryData data = new LibraryData();
        File f = dbFile(ctx);
        if (!f.isFile()) return data;
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[(int) f.length()];
            int off = 0, n;
            while (off < buf.length && (n = in.read(buf, off, buf.length - off)) > 0) off += n;
            JSONObject root = new JSONObject(new String(buf, 0, off, StandardCharsets.UTF_8));
            data.globalSettings = Settings.fromJson(root.optJSONObject("globalSettings"), new Settings());
            data.defaultOverlayLayoutJson = root.optString("defaultOverlayLayoutJson", "");
            JSONArray arr = root.optJSONArray("games");
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject item = arr.optJSONObject(i);
                    if (item != null) data.games.add(GameEntry.fromJson(item));
                }
            }
        } catch (Exception ignored) {
        }
        return data;
    }

    public static synchronized void save(Context ctx, LibraryData data) {
        try {
            JSONObject root = new JSONObject();
            root.put("globalSettings", data.globalSettings.toJson());
            if (data.defaultOverlayLayoutJson != null && !data.defaultOverlayLayoutJson.isEmpty()) {
                root.put("defaultOverlayLayoutJson", data.defaultOverlayLayoutJson);
            }
            JSONArray arr = new JSONArray();
            for (GameEntry g : data.games) arr.put(g.toJson());
            root.put("games", arr);
            File target = dbFile(ctx);
            File tmp = new File(target.getPath() + ".tmp");
            try (FileOutputStream out = new FileOutputStream(tmp)) {
                out.write(root.toString(2).getBytes(StandardCharsets.UTF_8));
                out.getFD().sync();
            }
            //noinspection ResultOfMethodCallIgnored
            tmp.renameTo(target);
        } catch (Exception ignored) {
        }
    }

    public static GameEntry findById(LibraryData data, String id) {
        if (id == null) return null;
        for (GameEntry g : data.games) {
            if (id.equals(g.id)) return g;
        }
        return null;
    }

    public static Settings effectiveSettings(LibraryData data, GameEntry game) {
        if (game != null && game.useCustomSettings && game.customSettings != null) {
            return game.customSettings;
        }
        return data.globalSettings;
    }

    /**
     * Auto-detects an RPG Maker MV or MZ game root inside the given folder (or index.html).
     * Returns null if no valid game root is found.
     */
    public static GameEntry detectGame(File picked) {
        if (picked == null || !picked.exists()) return null;
        File startDir = picked.isFile() ? picked.getParentFile() : picked;
        File gameRoot = findGameRoot(startDir, 0);
        if (gameRoot == null) return null;

        GameEntry entry = new GameEntry();
        entry.gameRootPath = gameRoot.getAbsolutePath();
        boolean isMv = gameRoot.getName().equalsIgnoreCase("www")
                || new File(gameRoot, "js/rpg_core.js").isFile();
        entry.engine = isMv ? "MV" : "MZ";

        // Read title from data/System.json
        File sys = new File(gameRoot, "data/System.json");
        String fallbackTitle = gameRoot.getName().equalsIgnoreCase("www") && gameRoot.getParentFile() != null
                ? gameRoot.getParentFile().getName()
                : gameRoot.getName();
        entry.title = fallbackTitle;
        if (sys.isFile()) {
            try (FileInputStream in = new FileInputStream(sys)) {
                byte[] buf = new byte[(int) Math.min(sys.length(), 1024 * 1024)];
                int n = in.read(buf);
                if (n > 0) {
                    String s = new String(buf, 0, n, StandardCharsets.UTF_8);
                    if (s.startsWith("\uFEFF")) s = s.substring(1);
                    JSONObject obj = new JSONObject(s);
                    String t = obj.optString("gameTitle", "").trim();
                    if (!t.isEmpty()) entry.title = t;
                }
            } catch (Exception ignored) {
            }
        }

        // Auto-detect game icon
        File icon = new File(gameRoot, "icon/icon.png");
        if (icon.isFile()) entry.iconPath = icon.getAbsolutePath();
        return entry;
    }

    private static File findGameRoot(File dir, int depth) {
        if (depth > 4 || dir == null || !dir.isDirectory()) return null;
        if (new File(dir, "index.html").isFile() && new File(dir, "data/System.json").isFile()) {
            return dir;
        }
        File www = new File(dir, "www");
        if (www.isDirectory() && new File(www, "index.html").isFile() && new File(www, "data/System.json").isFile()) {
            return www;
        }
        File[] children = dir.listFiles();
        if (children != null) {
            for (File c : children) {
                if (c.isDirectory() && !c.getName().startsWith(".")) {
                    File found = findGameRoot(c, depth + 1);
                    if (found != null) return found;
                }
            }
        }
        return null;
    }

    /** Locate JoiPlay's gamepad.json inside gameRoot or its parent folder. */
    public static File findJoiPlayGamepadFile(File gameRoot) {
        if (gameRoot == null) return null;
        File direct = new File(gameRoot, "gamepad.json");
        if (direct.isFile()) return direct;
        File parent = gameRoot.getParentFile();
        if (parent != null) {
            File up = new File(parent, "gamepad.json");
            if (up.isFile()) return up;
        }
        return null;
    }

    /**
     * Converts a JoiPlay gamepad.json file into RPGM FastPlay's overlay layout JSON.
     * Returns null if not found or invalid.
     */
    public static String importJoiPlayGamepad(File gameRoot) {
        File gp = findJoiPlayGamepadFile(gameRoot);
        if (gp == null || !gp.isFile()) return null;
        try (FileInputStream in = new FileInputStream(gp)) {
            byte[] buf = new byte[(int) Math.min(gp.length(), 512 * 1024)];
            int n = in.read(buf);
            if (n <= 0) return null;
            JSONObject src = new JSONObject(new String(buf, 0, n, StandardCharsets.UTF_8));

            int opacity = 70;
            JSONObject joy = src.optJSONObject("joystick");
            JSONObject dpad = new JSONObject();
            if (joy != null) {
                dpad.put("x", Math.max(4, Math.min(96, Math.round(joy.optDouble("centerX", 0.1) * 1000.0) / 10.0)));
                dpad.put("y", Math.max(6, Math.min(94, Math.round(joy.optDouble("centerY", 0.78) * 1000.0) / 10.0)));
                dpad.put("visible", true);
                int a = joy.optInt("alpha", 180);
                opacity = Math.max(20, Math.min(100, (int) Math.round(a * 100.0 / 255.0)));
            } else {
                dpad.put("x", 11);
                dpad.put("y", 74);
                dpad.put("visible", true);
            }

            JSONArray outBtns = new JSONArray();
            JSONArray srcBtns = src.optJSONArray("buttons");
            if (srcBtns != null) {
                for (int i = 0; i < srcBtns.length(); i++) {
                    JSONObject b = srcBtns.optJSONObject(i);
                    if (b == null) continue;
                    int androidKc = b.optInt("keyCode", 66);
                    String action = mapAndroidKeyCodeToAction(androidKc);
                    String label = b.optString("label", "").trim();
                    if (label.isEmpty()) label = defaultLabelForAction(action);
                    if (label.equalsIgnoreCase("ENTER")) label = "Z";
                    else if (label.equalsIgnoreCase("ESCAPE")) label = "X";
                    double cx = Math.max(4, Math.min(96, Math.round(b.optDouble("centerX", 0.9) * 1000.0) / 10.0));
                    double cy = Math.max(6, Math.min(94, Math.round(b.optDouble("centerY", 0.7) * 1000.0) / 10.0));
                    int sz = (int) Math.max(38, Math.min(80, Math.round(b.optDouble("height", 0.12) * 430.0)));
                    JSONObject ob = new JSONObject();
                    ob.put("uid", "jp_" + i);
                    ob.put("action", action);
                    ob.put("label", label);
                    ob.put("x", cx);
                    ob.put("y", cy);
                    ob.put("size", sz);
                    ob.put("toggle", false);
                    outBtns.put(ob);
                }
            }

            JSONObject out = new JSONObject();
            out.put("visible", true);
            out.put("opacity", opacity);
            out.put("scale", 100);
            out.put("dpad", dpad);
            out.put("buttons", outBtns);
            return out.toString();
        } catch (Exception e) {
            return null;
        }
    }

    private static String mapAndroidKeyCodeToAction(int kc) {
        switch (kc) {
            case 66:  // KEYCODE_ENTER
            case 54:  // KEYCODE_Z
                return "ok";
            case 111: // KEYCODE_ESCAPE
            case 52:  // KEYCODE_X
                return "escape";
            case 59:  // KEYCODE_SHIFT_LEFT
            case 60:  // KEYCODE_SHIFT_RIGHT
                return "shift";
            case 113: // KEYCODE_CTRL_LEFT
            case 114: // KEYCODE_CTRL_RIGHT
                return "control";
            case 45:  // KEYCODE_Q
            case 92:  // KEYCODE_PAGE_UP
                return "pageup";
            case 51:  // KEYCODE_W
            case 93:  // KEYCODE_PAGE_DOWN
                return "pagedown";
            case 61: return "tab";
            case 62: return "space";
            case 57: case 58: return "alt";
            case 29: return "k_a";
            case 47: return "k_s";
            case 32: return "k_d";
            case 33: return "k_e";
            case 34: return "k_f";
            case 31: return "k_c";
            case 50: return "k_v";
            case 46: return "k_r";
            case 48: return "k_t";
            case 36: return "k_h";
            case 41: return "k_m";
            case 8:  return "k_1";
            case 9:  return "k_2";
            case 10: return "k_3";
            case 11: return "k_4";
            case 131: return "f1";
            case 132: return "f2";
            case 135: return "f5";
            case 138: return "f8";
            case 139: return "f9";
            default: return "ok";
        }
    }

    private static String defaultLabelForAction(String a) {
        if ("ok".equals(a)) return "Z";
        if ("escape".equals(a)) return "X";
        if ("shift".equals(a)) return "Shift";
        if ("control".equals(a)) return "Ctrl";
        if ("pageup".equals(a)) return "Q";
        if ("pagedown".equals(a)) return "W";
        return a.toUpperCase(java.util.Locale.ROOT);
    }
}
