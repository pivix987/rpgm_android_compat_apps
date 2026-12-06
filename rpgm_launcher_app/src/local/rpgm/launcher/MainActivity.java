package local.rpgm.launcher;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import android.text.Editable;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * JoiPlay-style Multi-Game Library & Settings UI for RPGM FastPlay.
 */
public class MainActivity extends Activity {

    private static final int BG_DARK = 0xFF0F121B;
    private static final int TOP_BAR = 0xFF161B28;
    private static final int CARD_BG = 0xFF1B2233;
    private static final int CARD_STROKE = 0xFF2B3550;
    private static final int ACCENT = 0xFF4F9BE8;
    private static final int ACCENT_GREEN = 0xFF2E8B57;
    private static final int TEXT_MAIN = 0xFFECEFF4;
    private static final int TEXT_SUB = 0xFF93A3C2;

    private GameConfig.LibraryData library;
    private LinearLayout permCard;
    private LinearLayout listContainer;
    private TextView subtitleTv;
    private EditText searchBox;
    private String searchQuery = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        library = GameConfig.load(this);
        buildUi();
    }

    @Override
    protected void onResume() {
        super.onResume();
        library = GameConfig.load(this);
        updatePermissionUi();
        renderGameList();
    }

    //---------------------------------------------------------- UI construction

    private void buildUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(BG_DARK);

        // Top App Bar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(TOP_BAR);
        topBar.setPadding(dp(16), dp(28), dp(12), dp(12));

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        titleCol.addView(makeText("RPGM FastPlay", 20, TEXT_MAIN, true));
        subtitleTv = makeText("Fast MV/MZ WebView Launcher", 11, TEXT_SUB, false);
        titleCol.addView(subtitleTv);
        topBar.addView(titleCol, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        Button settingsBtn = makeSmallButton("⚙ Settings", 0xFF2C3752);
        settingsBtn.setOnClickListener(v -> showSettingsDialog(null));
        topBar.addView(settingsBtn);

        View gap = new View(this);
        gap.setLayoutParams(new LinearLayout.LayoutParams(dp(8), 1));
        topBar.addView(gap);

        Button addBtn = makeSmallButton("＋ Add", ACCENT);
        addBtn.setOnClickListener(v -> openAddGameBrowser());
        topBar.addView(addBtn);

        root.addView(topBar);

        // Search bar
        LinearLayout searchWrap = new LinearLayout(this);
        searchWrap.setPadding(dp(14), dp(10), dp(14), dp(4));
        searchBox = makeInput("");
        searchBox.setHint("Filter games…");
        searchBox.setHintTextColor(0xFF667594);
        searchBox.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
                searchQuery = s.toString().trim().toLowerCase(Locale.ROOT);
                renderGameList();
            }
            @Override public void afterTextChanged(Editable s) {}
        });
        searchWrap.addView(searchBox, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        root.addView(searchWrap);

        // Permission banner
        permCard = makeCard();
        LinearLayout.LayoutParams permLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        permLp.setMargins(dp(14), dp(8), dp(14), dp(4));
        permCard.addView(makeText("All Files Access is required to load RPG Maker MV/MZ games directly from storage.", 13, 0xFFFFD27D, false));
        permCard.addView(spacer(8));
        Button grantBtn = makeSmallButton("Grant Storage Access", 0xFFC47A1E);
        grantBtn.setOnClickListener(v -> requestStorageAccess());
        permCard.addView(grantBtn);
        root.addView(permCard, permLp);

        // Scrollable game list
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        listContainer = new LinearLayout(this);
        listContainer.setOrientation(LinearLayout.VERTICAL);
        listContainer.setPadding(dp(14), dp(8), dp(14), dp(24));
        scroll.addView(listContainer);
        root.addView(scroll, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        setContentView(root);
    }

    private void renderGameList() {
        listContainer.removeAllViews();
        if (subtitleTv != null) {
            int n = library.games.size();
            subtitleTv.setText("Fast MV/MZ WebView Launcher" + (n > 0 ? (" • " + n + (n == 1 ? " game" : " games")) : ""));
        }

        List<GameConfig.GameEntry> items = new ArrayList<>();
        for (GameConfig.GameEntry g : library.games) {
            if (searchQuery.isEmpty()
                    || g.title.toLowerCase(Locale.ROOT).contains(searchQuery)
                    || g.gameRootPath.toLowerCase(Locale.ROOT).contains(searchQuery)) {
                items.add(g);
            }
        }
        Collections.sort(items, (a, b) -> {
            int cmp = Long.compare(b.lastPlayedMs, a.lastPlayedMs);
            return cmp != 0 ? cmp : a.title.compareToIgnoreCase(b.title);
        });

        if (items.isEmpty()) {
            LinearLayout empty = makeCard();
            empty.setGravity(Gravity.CENTER_HORIZONTAL);
            empty.setPadding(dp(20), dp(28), dp(20), dp(28));
            empty.addView(makeText(library.games.isEmpty() ? "No Games Added Yet" : "No Matching Games", 16, TEXT_MAIN, true));
            empty.addView(spacer(6));
            TextView tip = makeText(
                    "Tap ＋ Add above to pick any RPG Maker MV or MZ game folder (or its index.html).\n\n"
                            + "Games launch directly from storage in hardware-accelerated WebView with built-in performance patches, universal cheat menu, and customizable touch keys.",
                    13, TEXT_SUB, false);
            tip.setGravity(Gravity.CENTER_HORIZONTAL);
            empty.addView(tip);
            empty.addView(spacer(14));
            Button addNow = makeSmallButton("＋ Add Your First Game", ACCENT_GREEN);
            addNow.setOnClickListener(v -> openAddGameBrowser());
            empty.addView(addNow);
            listContainer.addView(empty);
            return;
        }

        for (final GameConfig.GameEntry g : items) {
            listContainer.addView(buildGameCard(g));
            listContainer.addView(spacer(10));
        }
    }

    private View buildGameCard(final GameConfig.GameEntry g) {
        LinearLayout card = makeCard();
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setPadding(dp(12), dp(12), dp(10), dp(12));

        // Icon or monogram badge
        View iconView = buildGameIcon(g);
        LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams(dp(52), dp(52));
        iconLp.setMargins(0, 0, dp(12), 0);
        card.addView(iconView, iconLp);

        // Info column
        LinearLayout info = new LinearLayout(this);
        info.setOrientation(LinearLayout.VERTICAL);

        LinearLayout titleRow = new LinearLayout(this);
        titleRow.setOrientation(LinearLayout.HORIZONTAL);
        titleRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView titleTv = makeText(g.title, 15, TEXT_MAIN, true);
        titleTv.setSingleLine(true);
        titleTv.setEllipsize(TextUtils.TruncateAt.END);
        titleRow.addView(titleTv, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        boolean isMz = "MZ".equalsIgnoreCase(g.engine);
        TextView badge = makeText(g.engine + (g.useCustomSettings ? " • Custom" : ""), 10, isMz ? 0xFFD2A8FF : 0xFF9AC5F4, true);
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(isMz ? 0xFF352452 : 0xFF233252);
        badgeBg.setCornerRadius(dp(6));
        badge.setBackground(badgeBg);
        badge.setPadding(dp(6), dp(2), dp(6), dp(2));
        titleRow.addView(badge);

        info.addView(titleRow);
        info.addView(spacer(3));

        String metaLine = (g.lastPlayedMs > 0 ? (formatLastPlayed(g.lastPlayedMs) + " • ") : "") + shortenPath(g.gameRootPath);
        TextView pathTv = makeText(metaLine, 11, TEXT_SUB, false);
        pathTv.setSingleLine(true);
        pathTv.setEllipsize(TextUtils.TruncateAt.MIDDLE);
        info.addView(pathTv);

        card.addView(info, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        // Menu button (⋮)
        Button menuBtn = makeSmallButton("⋮", 0xFF242E45);
        menuBtn.setPadding(dp(12), dp(6), dp(12), dp(6));
        menuBtn.setOnClickListener(v -> showGameMenu(g));
        LinearLayout.LayoutParams mLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        mLp.setMargins(dp(8), 0, 0, 0);
        card.addView(menuBtn, mLp);

        card.setOnClickListener(v -> launchGame(g));
        card.setOnLongClickListener(v -> {
            showGameMenu(g);
            return true;
        });
        return card;
    }

    private View buildGameIcon(GameConfig.GameEntry g) {
        if (g.iconPath != null && !g.iconPath.isEmpty()) {
            File f = new File(g.iconPath);
            if (f.isFile()) {
                Bitmap bmp = BitmapFactory.decodeFile(f.getAbsolutePath());
                if (bmp != null) {
                    ImageView iv = new ImageView(this);
                    iv.setImageBitmap(bmp);
                    iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
                    GradientDrawable clip = new GradientDrawable();
                    clip.setCornerRadius(dp(10));
                    clip.setColor(0xFF202A42);
                    iv.setBackground(clip);
                    iv.setClipToOutline(true);
                    return iv;
                }
            }
        }
        TextView tv = new TextView(this);
        String letter = (g.title != null && !g.title.isEmpty())
                ? g.title.substring(0, 1).toUpperCase(Locale.ROOT) : "R";
        tv.setText(letter);
        tv.setTextColor(Color.WHITE);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        tv.setTypeface(Typeface.DEFAULT_BOLD);
        tv.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF2A4470);
        bg.setCornerRadius(dp(10));
        tv.setBackground(bg);
        return tv;
    }

    private void launchGame(GameConfig.GameEntry g) {
        if (!hasStorageAccess()) {
            requestStorageAccess();
            return;
        }
        File root = new File(g.gameRootPath);
        if (!new File(root, "index.html").isFile()) {
            Toast.makeText(this, "Game folder not found: " + g.gameRootPath, Toast.LENGTH_LONG).show();
            return;
        }
        g.lastPlayedMs = System.currentTimeMillis();
        GameConfig.save(this, library);

        Intent i = new Intent(this, GameActivity.class);
        i.putExtra(GameActivity.EXTRA_GAME_ID, g.id);
        startActivity(i);
    }

    private void showGameMenu(final GameConfig.GameEntry g) {
        final File jpFile = GameConfig.findJoiPlayGamepadFile(new File(g.gameRootPath));
        List<String> labels = new ArrayList<>();
        final List<Runnable> acts = new ArrayList<>();

        labels.add("▶  Play Game");
        acts.add(() -> launchGame(g));

        labels.add("⚙  Per-Game Settings" + (g.useCustomSettings ? " (Custom)" : " (Using Global)"));
        acts.add(() -> showSettingsDialog(g));

        labels.add("✏  Edit Title");
        acts.add(() -> showEditTitleDialog(g));

        labels.add("📋  Copy Key Layout to…");
        acts.add(() -> showCopyLayoutDialog(g));

        labels.add("💾  Transfer Saves From…");
        acts.add(() -> showTransferSavesDialog(g));

        labels.add("⭐  Set as Default Key Layout");
        acts.add(() -> {
            String layout = effectiveLayoutFor(g);
            if (layout.isEmpty()) {
                Toast.makeText(this, "No custom key layout saved on " + g.title + " yet.", Toast.LENGTH_SHORT).show();
                return;
            }
            library.defaultOverlayLayoutJson = layout;
            GameConfig.save(this, library);
            Toast.makeText(this, "Saved " + g.title + "'s keys as default layout!", Toast.LENGTH_SHORT).show();
        });

        if (jpFile != null) {
            labels.add("📥  Import JoiPlay gamepad.json");
            acts.add(() -> {
                String imported = GameConfig.importJoiPlayGamepad(new File(g.gameRootPath));
                if (imported != null) {
                    g.overlayLayoutJson = imported;
                    GameConfig.save(this, library);
                    Toast.makeText(this, "Imported JoiPlay gamepad.json for " + g.title, Toast.LENGTH_SHORT).show();
                } else {
                    Toast.makeText(this, "Could not parse gamepad.json", Toast.LENGTH_SHORT).show();
                }
            });
        }

        labels.add("🔄  Reset Custom Key Layout");
        acts.add(() -> {
            g.overlayLayoutJson = "";
            GameConfig.save(this, library);
            Toast.makeText(this, "Key layout reset for " + g.title, Toast.LENGTH_SHORT).show();
        });

        labels.add("⚠  View Last Error Log");
        acts.add(() -> showErrorLogDialog(g));

        labels.add("🗑  Remove from Library");
        acts.add(() -> {
            library.games.remove(g);
            GameConfig.save(this, library);
            renderGameList();
        });

        darkDialog()
                .setTitle(g.title)
                .setItems(labels.toArray(new String[0]), (d, which) -> acts.get(which).run())
                .show();
    }

    private File effectiveSaveDir(GameConfig.GameEntry g) {
        GameConfig.Settings s = GameConfig.effectiveSettings(library, g);
        if (s.saveInGameFolder) {
            return new File(new File(g.gameRootPath), "save");
        }
        return new File(new File(getFilesDir(), "saves"), g.id);
    }

    private int countSaveFiles(File dir) {
        if (dir == null || !dir.isDirectory()) return 0;
        File[] files = dir.listFiles();
        if (files == null) return 0;
        int n = 0;
        for (File f : files) if (f.isFile() && !f.getName().endsWith(".tmp")) n++;
        return n;
    }

    private void showTransferSavesDialog(final GameConfig.GameEntry targetGame) {
        if (!hasStorageAccess()) {
            requestStorageAccess();
            return;
        }
        final List<String> labels = new ArrayList<>();
        final List<Runnable> actions = new ArrayList<>();

        labels.add("📁  Browse Any Folder on Storage…");
        actions.add(() -> {
            File start = new File(targetGame.gameRootPath).getParentFile();
            if (start == null || !start.isDirectory()) start = new File(Environment.getExternalStorageDirectory(), "Download");
            if (!start.isDirectory()) start = Environment.getExternalStorageDirectory();
            showSaveSourceBrowser(start, targetGame);
        });

        for (final GameConfig.GameEntry other : library.games) {
            if (other == targetGame) continue;
            final File srcDir = effectiveSaveDir(other);
            int cnt = countSaveFiles(srcDir);
            labels.add("🎮  " + other.title + "  (" + cnt + (cnt == 1 ? " save file)" : " save files)"));
            actions.add(() -> confirmAndCopySaves(srcDir, other.title, targetGame));
        }

        darkDialog()
                .setTitle("Transfer Saves Into: " + targetGame.title)
                .setItems(labels.toArray(new String[0]), (d, which) -> actions.get(which).run())
                .setNegativeButton("Cancel", null)
                .show();
    }

    private void showSaveSourceBrowser(final File dir, final GameConfig.GameEntry targetGame) {
        File[] raw = dir.listFiles();
        List<File> dirs = new ArrayList<>();
        if (raw != null) {
            Arrays.sort(raw, (a, b) -> a.getName().compareToIgnoreCase(b.getName()));
            for (File f : raw) {
                if (f.isDirectory() && !f.getName().startsWith(".")) dirs.add(f);
            }
        }
        List<String> labels = new ArrayList<>();
        final boolean hasParent = dir.getParentFile() != null;
        if (hasParent) labels.add("⬆ .. (Up one folder)");
        for (File f : dirs) labels.add("📁 " + f.getName() + "/");

        darkDialog()
                .setTitle("Pick Old Game or save/ Folder\n" + shortenPath(dir.getAbsolutePath()))
                .setItems(labels.toArray(new String[0]), (d, which) -> {
                    int idx = which;
                    if (hasParent) {
                        if (idx == 0) {
                            showSaveSourceBrowser(dir.getParentFile(), targetGame);
                            return;
                        }
                        idx--;
                    }
                    showSaveSourceBrowser(dirs.get(idx), targetGame);
                })
                .setPositiveButton("Use This Folder", (d, w) -> {
                    File resolved = resolveSaveFolderFromPicked(dir);
                    confirmAndCopySaves(resolved, shortenPath(resolved.getAbsolutePath()), targetGame);
                })
                .setNeutralButton("Storage Root", (d, w) -> showSaveSourceBrowser(Environment.getExternalStorageDirectory(), targetGame))
                .setNegativeButton("Cancel", null)
                .show();
    }

    private File resolveSaveFolderFromPicked(File picked) {
        if (picked == null || !picked.isDirectory()) return picked;
        if (picked.getName().equalsIgnoreCase("save")) return picked;
        File directSave = new File(picked, "save");
        if (directSave.isDirectory() && countSaveFiles(directSave) > 0) return directSave;
        File wwwSave = new File(picked, "www/save");
        if (wwwSave.isDirectory() && countSaveFiles(wwwSave) > 0) return wwwSave;
        return picked;
    }

    private void confirmAndCopySaves(final File srcDir, final String srcLabel, final GameConfig.GameEntry targetGame) {
        int srcCount = countSaveFiles(srcDir);
        if (srcCount == 0) {
            Toast.makeText(this, "No save files found in " + srcLabel, Toast.LENGTH_LONG).show();
            return;
        }
        final File dstDir = effectiveSaveDir(targetGame);
        if (dstDir.getAbsolutePath().equals(srcDir.getAbsolutePath())) {
            Toast.makeText(this, "Source and destination save folders are the same.", Toast.LENGTH_SHORT).show();
            return;
        }
        int dstCount = countSaveFiles(dstDir);
        String msg = "Copy " + srcCount + " save file(s) from:\n" + srcLabel
                + "\n\nInto:\n" + targetGame.title + " (" + shortenPath(dstDir.getAbsolutePath()) + ")"
                + (dstCount > 0 ? ("\n\nWarning: Destination already has " + dstCount + " save file(s) — matching slots will be overwritten.") : "")
                + "\n\nOriginal saves will NOT be deleted.";

        darkDialog()
                .setTitle("Confirm Save Transfer")
                .setMessage(msg)
                .setPositiveButton("Transfer Saves", (d, w) -> {
                    int copied = copySaveDirectory(srcDir, dstDir);
                    Toast.makeText(this,
                            copied > 0 ? ("Transferred " + copied + " save file(s) to " + targetGame.title)
                                    : "Failed to copy save files.",
                            Toast.LENGTH_LONG).show();
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    private int copySaveDirectory(File srcDir, File dstDir) {
        if (!dstDir.exists() && !dstDir.mkdirs()) return 0;
        File[] files = srcDir.listFiles();
        if (files == null) return 0;
        int copied = 0;
        byte[] buf = new byte[32768];
        for (File f : files) {
            if (!f.isFile() || f.getName().endsWith(".tmp")) continue;
            File out = new File(dstDir, f.getName());
            try (java.io.FileInputStream in = new java.io.FileInputStream(f);
                 java.io.FileOutputStream os = new java.io.FileOutputStream(out)) {
                int n;
                while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
                copied++;
            } catch (Exception ignored) {
            }
        }
        return copied;
    }

    private void showErrorLogDialog(final GameConfig.GameEntry g) {
        File logFile = new File(new File(getFilesDir(), "logs"), g.id + ".log");
        String content = "No error log recorded yet for " + g.title + ".\nLaunch the game once to capture JS errors, missing modules, and 404 files.";
        if (logFile.isFile()) {
            try (java.io.FileInputStream in = new java.io.FileInputStream(logFile)) {
                byte[] buf = new byte[(int) Math.min(logFile.length(), 256 * 1024)];
                int n = in.read(buf);
                if (n > 0) content = new String(buf, 0, n, java.nio.charset.StandardCharsets.UTF_8);
            } catch (Exception e) {
                content = "Failed to read log: " + e.getMessage();
            }
        }
        final String finalText = content;
        ScrollView sv = new ScrollView(this);
        TextView tv = makeText(finalText, 11, 0xFFDCE5F7, false);
        tv.setTypeface(Typeface.MONOSPACE);
        tv.setTextIsSelectable(true);
        tv.setPadding(dp(16), dp(12), dp(16), dp(12));
        sv.addView(tv);

        darkDialog()
                .setTitle("Error Log: " + g.title)
                .setView(sv)
                .setPositiveButton("Copy Log", (d, w) -> {
                    android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    if (cm != null) {
                        cm.setPrimaryClip(android.content.ClipData.newPlainText("RPGM FastPlay Log", finalText));
                        Toast.makeText(this, "Copied error log to clipboard", Toast.LENGTH_SHORT).show();
                    }
                })
                .setNegativeButton("Close", null)
                .show();
    }

    private String effectiveLayoutFor(GameConfig.GameEntry g) {
        if (g.overlayLayoutJson != null && !g.overlayLayoutJson.isEmpty()) return g.overlayLayoutJson;
        String jp = GameConfig.importJoiPlayGamepad(new File(g.gameRootPath));
        return jp != null ? jp : "";
    }

    private void showCopyLayoutDialog(final GameConfig.GameEntry src) {
        final String layout = effectiveLayoutFor(src);
        if (layout.isEmpty()) {
            Toast.makeText(this, "No custom key layout on " + src.title + " to copy.", Toast.LENGTH_SHORT).show();
            return;
        }
        final List<GameConfig.GameEntry> targets = new ArrayList<>();
        List<String> labels = new ArrayList<>();
        labels.add("★ All Games (" + Math.max(0, library.games.size() - 1) + ")");
        for (GameConfig.GameEntry other : library.games) {
            if (other == src) continue;
            targets.add(other);
            labels.add(other.title);
        }
        if (targets.isEmpty()) {
            Toast.makeText(this, "Add another game first to copy layouts.", Toast.LENGTH_SHORT).show();
            return;
        }
        darkDialog()
                .setTitle("Copy Keys From: " + src.title)
                .setItems(labels.toArray(new String[0]), (d, which) -> {
                    if (which == 0) {
                        for (GameConfig.GameEntry t : targets) t.overlayLayoutJson = layout;
                        GameConfig.save(this, library);
                        Toast.makeText(this, "Copied key layout to all games!", Toast.LENGTH_SHORT).show();
                    } else {
                        GameConfig.GameEntry t = targets.get(which - 1);
                        t.overlayLayoutJson = layout;
                        GameConfig.save(this, library);
                        Toast.makeText(this, "Copied key layout to " + t.title, Toast.LENGTH_SHORT).show();
                    }
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    private void showEditTitleDialog(final GameConfig.GameEntry g) {
        final EditText et = makeInput(g.title);
        LinearLayout wrap = new LinearLayout(this);
        wrap.setOrientation(LinearLayout.VERTICAL);
        wrap.setPadding(dp(18), dp(12), dp(18), dp(4));
        wrap.addView(et);
        darkDialog()
                .setTitle("Edit Game Title")
                .setView(wrap)
                .setPositiveButton("Save", (d, w) -> {
                    String t = et.getText().toString().trim();
                    if (!t.isEmpty()) {
                        g.title = t;
                        GameConfig.save(this, library);
                        renderGameList();
                    }
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    //---------------------------------------------------------- Global & Per-Game Settings

    private void showSettingsDialog(final GameConfig.GameEntry game) {
        final boolean isPerGame = (game != null);
        final GameConfig.Settings base = isPerGame
                ? (game.customSettings != null ? game.customSettings.copy() : library.globalSettings.copy())
                : library.globalSettings.copy();

        ScrollView scroll = new ScrollView(this);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(18), dp(12), dp(18), dp(8));
        scroll.addView(box);

        final CheckBox useCustomCheck = isPerGame ? makeCheck("Override global settings for this game", game.useCustomSettings) : null;
        if (useCustomCheck != null) {
            box.addView(useCustomCheck);
            box.addView(spacer(6));
        }

        box.addView(makeText("Performance & Engine Patches", 13, ACCENT, true));
        final CheckBox cap60Check = makeCheck("60 Hz render cap (fixes 90/120 Hz stutter)", base.cap60Hz);
        final CheckBox lightCheck = makeCheck("Half-res lighting & 10s texture GC", base.halfResLighting);
        final CheckBox texCheck = makeCheck("4096 px oversized texture fix", base.fixOversizedTextures);
        final CheckBox opusCheck = makeCheck("Opus audio loop-point reader", base.opusLoops);
        final CheckBox saveFolderCheck = makeCheck("Store saves in game's save/ folder (PC/JoiPlay compatible)", base.saveInGameFolder);
        final CheckBox debugCheck = makeCheck("Enable WebView DevTools debugging (chrome://inspect)", base.debugWebView);
        box.addView(cap60Check);
        box.addView(lightCheck);
        box.addView(texCheck);
        box.addView(opusCheck);
        box.addView(saveFolderCheck);
        box.addView(debugCheck);

        box.addView(spacer(10));
        box.addView(makeText("Cheats & Controls", 13, ACCENT, true));
        final CheckBox cheatCheck = makeCheck("Enable built-in universal Cheat Menu", base.enableCheats);
        final CheckBox jpTransCheck = makeCheck("Translate Japanese cheat labels to English (offline)", base.translateJpCheats);
        final CheckBox npcCheck = makeCheck("Easier NPC interact (tap head/body & auto-interact from any angle)", base.easierNpcInteract);
        final CheckBox padCheck = makeCheck("Show on-screen Gamepad by default", base.showGamepad);
        box.addView(cheatCheck);
        box.addView(jpTransCheck);
        box.addView(npcCheck);
        box.addView(padCheck);

        final TextView opLabel = makeText("Gamepad Opacity: " + base.gamepadOpacity + "%", 13, TEXT_MAIN, false);
        final SeekBar opBar = new SeekBar(this);
        opBar.setMax(80); // 20..100
        opBar.setProgress(base.gamepadOpacity - 20);
        opBar.setOnSeekBarChangeListener(simpleSeek(v -> opLabel.setText("Gamepad Opacity: " + (20 + v) + "%")));
        box.addView(spacer(6));
        box.addView(opLabel);
        box.addView(opBar);

        final TextView scLabel = makeText("Gamepad Scale: " + base.gamepadScale + "%", 13, TEXT_MAIN, false);
        final SeekBar scBar = new SeekBar(this);
        scBar.setMax(70); // 70..140
        scBar.setProgress(base.gamepadScale - 70);
        scBar.setOnSeekBarChangeListener(simpleSeek(v -> scLabel.setText("Gamepad Scale: " + (70 + v) + "%")));
        box.addView(spacer(6));
        box.addView(scLabel);
        box.addView(scBar);

        final TextView pullLabel = makeText("Top Arrow Opacity: " + base.pullTabOpacity + "% (0% = hidden, still tappable)", 13, TEXT_MAIN, false);
        final SeekBar pullBar = new SeekBar(this);
        pullBar.setMax(100); // 0..100
        pullBar.setProgress(base.pullTabOpacity);
        pullBar.setOnSeekBarChangeListener(simpleSeek(v -> pullLabel.setText("Top Arrow Opacity: " + v + "% (0% = hidden, still tappable)")));
        box.addView(spacer(6));
        box.addView(pullLabel);
        box.addView(pullBar);

        box.addView(spacer(10));
        box.addView(makeText("Display Orientation", 13, ACCENT, true));
        final String[] orientVals = new String[]{"landscape", "portrait", "auto"};
        final String[] orientNames = new String[]{"Landscape (Recommended)", "Portrait", "Auto-Rotate"};
        final int[] orientIdx = new int[]{0};
        for (int i = 0; i < orientVals.length; i++) {
            if (orientVals[i].equals(base.orientation)) orientIdx[0] = i;
        }
        final Button orientBtn = makeSmallButton("Orientation: " + orientNames[orientIdx[0]], 0xFF2A3652);
        orientBtn.setOnClickListener(v -> {
            orientIdx[0] = (orientIdx[0] + 1) % orientVals.length;
            orientBtn.setText("Orientation: " + orientNames[orientIdx[0]]);
        });
        box.addView(spacer(4));
        box.addView(orientBtn);

        darkDialog()
                .setTitle(isPerGame ? ("Settings: " + game.title) : "Global Settings")
                .setView(scroll)
                .setPositiveButton("Save", (d, w) -> {
                    base.cap60Hz = cap60Check.isChecked();
                    base.halfResLighting = lightCheck.isChecked();
                    base.fixOversizedTextures = texCheck.isChecked();
                    base.opusLoops = opusCheck.isChecked();
                    base.saveInGameFolder = saveFolderCheck.isChecked();
                    base.debugWebView = debugCheck.isChecked();
                    base.enableCheats = cheatCheck.isChecked();
                    base.translateJpCheats = jpTransCheck.isChecked();
                    base.easierNpcInteract = npcCheck.isChecked();
                    base.showGamepad = padCheck.isChecked();
                    base.gamepadOpacity = 20 + opBar.getProgress();
                    base.gamepadScale = 70 + scBar.getProgress();
                    base.pullTabOpacity = pullBar.getProgress();
                    base.orientation = orientVals[orientIdx[0]];
                    if (isPerGame) {
                        game.useCustomSettings = useCustomCheck.isChecked();
                        game.customSettings = base;
                    } else {
                        library.globalSettings = base;
                    }
                    GameConfig.save(this, library);
                    renderGameList();
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    //---------------------------------------------------------- Add Game Browser

    private void openAddGameBrowser() {
        if (!hasStorageAccess()) {
            requestStorageAccess();
            return;
        }
        File start = new File(Environment.getExternalStorageDirectory(), "Download");
        if (!start.isDirectory()) start = Environment.getExternalStorageDirectory();
        showFolderBrowser(start);
    }

    private void showFolderBrowser(final File dir) {
        File[] raw = dir.listFiles();
        List<File> items = new ArrayList<>();
        if (raw != null) {
            Arrays.sort(raw, (a, b) -> {
                if (a.isDirectory() != b.isDirectory()) return a.isDirectory() ? -1 : 1;
                return a.getName().compareToIgnoreCase(b.getName());
            });
            for (File f : raw) {
                if (f.getName().startsWith(".")) continue;
                if (f.isDirectory() || f.getName().equalsIgnoreCase("index.html")) {
                    items.add(f);
                }
            }
        }

        List<String> labels = new ArrayList<>();
        final boolean hasParent = dir.getParentFile() != null;
        if (hasParent) labels.add("⬆ .. (Up one folder)");
        for (File f : items) {
            if (f.isDirectory()) labels.add("📁 " + f.getName() + "/");
            else labels.add("🎮 " + f.getName() + " (tap to add)");
        }

        darkDialog()
                .setTitle("Pick Game Folder or index.html\n" + shortenPath(dir.getAbsolutePath()))
                .setItems(labels.toArray(new String[0]), (d, which) -> {
                    int idx = which;
                    if (hasParent) {
                        if (idx == 0) {
                            showFolderBrowser(dir.getParentFile());
                            return;
                        }
                        idx--;
                    }
                    File chosen = items.get(idx);
                    if (chosen.isDirectory()) {
                        showFolderBrowser(chosen);
                    } else {
                        tryAddGame(chosen);
                    }
                })
                .setPositiveButton("Use This Folder", (d, w) -> tryAddGame(dir))
                .setNeutralButton("Storage Root", (d, w) -> showFolderBrowser(Environment.getExternalStorageDirectory()))
                .setNegativeButton("Close", null)
                .show();
    }

    private void tryAddGame(File picked) {
        GameConfig.GameEntry detected = GameConfig.detectGame(picked);
        if (detected == null) {
            Toast.makeText(this, "No RPG Maker MV/MZ game (index.html + data/System.json) found here.", Toast.LENGTH_LONG).show();
            return;
        }
        // Check if already added
        for (GameConfig.GameEntry existing : library.games) {
            if (existing.gameRootPath.equals(detected.gameRootPath)) {
                Toast.makeText(this, "Already in library: " + existing.title, Toast.LENGTH_SHORT).show();
                return;
            }
        }
        library.games.add(detected);
        GameConfig.save(this, library);
        renderGameList();
        Toast.makeText(this, "Added " + detected.title + " (" + detected.engine + ")", Toast.LENGTH_SHORT).show();
    }

    //---------------------------------------------------------- Permissions

    private boolean hasStorageAccess() {
        if (Build.VERSION.SDK_INT >= 30) {
            return Environment.isExternalStorageManager();
        }
        return checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    private void updatePermissionUi() {
        if (permCard != null) {
            permCard.setVisibility(hasStorageAccess() ? View.GONE : View.VISIBLE);
        }
    }

    private void requestStorageAccess() {
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                Intent intent = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION);
                intent.setData(Uri.parse("package:" + getPackageName()));
                startActivity(intent);
            } catch (Exception e) {
                startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
            }
        } else {
            requestPermissions(new String[]{
                    Manifest.permission.READ_EXTERNAL_STORAGE,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE
            }, 101);
        }
    }

    //---------------------------------------------------------- UI Helpers

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private LinearLayout makeCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(CARD_BG);
        bg.setCornerRadius(dp(12));
        bg.setStroke(dp(1), CARD_STROKE);
        card.setBackground(bg);
        int p = dp(14);
        card.setPadding(p, p, p, p);
        return card;
    }

    private TextView makeText(String text, int sp, int color, boolean bold) {
        TextView tv = new TextView(this);
        tv.setText(text);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        tv.setTextColor(color);
        if (bold) tv.setTypeface(Typeface.DEFAULT_BOLD);
        return tv;
    }

    private CheckBox makeCheck(String label, boolean checked) {
        CheckBox cb = new CheckBox(this);
        cb.setText(label);
        cb.setTextColor(TEXT_MAIN);
        cb.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        cb.setChecked(checked);
        return cb;
    }

    private EditText makeInput(String initial) {
        EditText et = new EditText(this);
        et.setText(initial);
        et.setTextColor(TEXT_MAIN);
        et.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        et.setSingleLine(true);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF131826);
        bg.setCornerRadius(dp(8));
        bg.setStroke(dp(1), 0xFF314062);
        et.setBackground(bg);
        et.setPadding(dp(12), dp(8), dp(12), dp(8));
        return et;
    }

    private Button makeSmallButton(String label, int color) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(8));
        b.setBackground(bg);
        b.setPadding(dp(12), dp(6), dp(12), dp(6));
        b.setMinHeight(0);
        b.setMinimumHeight(0);
        return b;
    }

    private View spacer(int heightDp) {
        View v = new View(this);
        v.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(heightDp)));
        return v;
    }

    private AlertDialog.Builder darkDialog() {
        return new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert);
    }

    private String formatLastPlayed(long ms) {
        long diff = Math.max(0, System.currentTimeMillis() - ms);
        long min = diff / 60000L;
        if (min < 2) return "Just now";
        if (min < 60) return min + "m ago";
        long hrs = min / 60;
        if (hrs < 24) return hrs + "h ago";
        long days = hrs / 24;
        if (days == 1) return "Yesterday";
        return days + "d ago";
    }

    private String shortenPath(String p) {
        String ext = Environment.getExternalStorageDirectory().getAbsolutePath();
        if (p != null && p.startsWith(ext)) return "/sdcard" + p.substring(ext.length());
        return p == null ? "" : p;
    }

    private interface IntConsumer { void accept(int v); }

    private SeekBar.OnSeekBarChangeListener simpleSeek(IntConsumer onChange) {
        return new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar sb, int p, boolean u) { onChange.accept(p); }
            @Override public void onStartTrackingTouch(SeekBar sb) {}
            @Override public void onStopTrackingTouch(SeekBar sb) {}
        };
    }
}
