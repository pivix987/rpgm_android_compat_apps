package local.rpgm.shrinker;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Native Android UI for RPGM Shrinker.
 * Lets the user browse a game folder or .zip archive on phone storage,
 * preview estimated post-compression sizes, and run multi-threaded WebP
 * compression + optional JoiPlay performance patches with no PC or Termux.
 */
public class MainActivity extends Activity {

    private static final int BG_DARK = 0xFF10131C;
    private static final int CARD_BG = 0xFF181D2B;
    private static final int ACCENT = 0xFF4F9BE8;
    private static final int ACCENT_GREEN = 0xFF2E8B57;
    private static final int ACCENT_RED = 0xFFB03A48;
    private static final int TEXT_MAIN = 0xFFECEFF4;
    private static final int TEXT_SUB = 0xFF9AA8C4;

    private TextView permBanner;
    private Button permButton;
    private EditText inputPathBox;
    private EditText outputPathBox;
    private TextView heroQLabel;
    private SeekBar heroQBar;
    private TextView bgQLabel;
    private SeekBar bgQBar;
    private TextView pathRulesSummary;
    private Button pathRulesBtn;
    private CheckBox audioCheck;
    private CheckBox videoCheck;
    private CheckBox joiPlayCheck;
    private Button previewBtn;
    private Button startBtn;
    private Button cancelBtn;
    private ProgressBar progressBar;
    private TextView statusLabel;
    private TextView outputLog;

    private final AtomicBoolean cancelled = new AtomicBoolean(false);
    private volatile boolean busy = false;
    private ShrinkEngine.GameScan lastScan = null;
    private String lastScanPath = "";
    private final List<ShrinkEngine.PathRule> pathRules = new ArrayList<>();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        buildUi();
        updatePermissionUi();
    }

    @Override
    protected void onResume() {
        super.onResume();
        updatePermissionUi();
    }

    //---------------------------------------------------------- UI construction

    private void buildUi() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BG_DARK);
        scroll.setFillViewport(true);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(16);
        root.setPadding(pad, dp(28), pad, dp(24));
        scroll.addView(root);

        // Header
        TextView title = makeText("RPGM Shrinker", 22, TEXT_MAIN, true);
        TextView subtitle = makeText("Smart WebP/Opus/540p compressor & JoiPlay optimizer for RPG Maker MV / MZ (folder, .zip, .7z, .rar)", 13, TEXT_SUB, false);
        subtitle.setPadding(0, dp(2), 0, dp(14));
        root.addView(title);
        root.addView(subtitle);

        // Permission banner (shown only when storage access isn't granted yet)
        LinearLayout permCard = makeCard();
        permBanner = makeText("Storage access is needed to read game folders / ZIPs and write the shrunk copy.", 13, 0xFFFFD27D, false);
        permButton = makeButton("Grant Storage Access", 0xFFC47A1E);
        permButton.setOnClickListener(v -> requestStorageAccess());
        permCard.addView(permBanner);
        permCard.addView(spacer(8));
        permCard.addView(permButton);
        permCard.setTag("permCard");
        root.addView(permCard);
        root.addView(spacer(10));

        // Paths card
        LinearLayout pathCard = makeCard();
        pathCard.addView(makeText("Game Folder or Archive (.zip / .7z / .rar)", 13, TEXT_SUB, true));
        inputPathBox = makeInput(Environment.getExternalStorageDirectory().getAbsolutePath() + "/Download");
        pathCard.addView(inputPathBox);
        Button browseIn = makeButton("Browse Folder / Archive", ACCENT);
        browseIn.setOnClickListener(v -> openFileBrowser(true));
        pathCard.addView(spacer(6));
        pathCard.addView(browseIn);

        pathCard.addView(spacer(12));
        pathCard.addView(makeText("Output Folder (source is never modified)", 13, TEXT_SUB, true));
        outputPathBox = makeInput(Environment.getExternalStorageDirectory().getAbsolutePath() + "/Games/ShrunkGame");
        pathCard.addView(outputPathBox);
        Button browseOut = makeButton("Choose Output Parent Folder", 0xFF334366);
        browseOut.setOnClickListener(v -> openFileBrowser(false));
        pathCard.addView(spacer(6));
        pathCard.addView(browseOut);
        root.addView(pathCard);
        root.addView(spacer(10));

        // Quality & Options card
        LinearLayout optCard = makeCard();
        heroQLabel = makeText("CGs & Portraits Quality: 95 (high)", 14, TEXT_MAIN, false);
        heroQBar = new SeekBar(this);
        heroQBar.setMax(25); // 75..100
        heroQBar.setProgress(20); // 95
        heroQBar.setOnSeekBarChangeListener(simpleSeek(v -> heroQLabel.setText("CGs & Portraits Quality: " + (75 + v))));
        optCard.addView(heroQLabel);
        optCard.addView(heroQBar);

        optCard.addView(spacer(8));
        bgQLabel = makeText("Backgrounds / FX / Maps Quality: 85", 14, TEXT_MAIN, false);
        bgQBar = new SeekBar(this);
        bgQBar.setMax(30); // 65..95
        bgQBar.setProgress(20); // 85
        bgQBar.setOnSeekBarChangeListener(simpleSeek(v -> bgQLabel.setText("Backgrounds / FX / Maps Quality: " + (65 + v))));
        optCard.addView(bgQLabel);
        optCard.addView(bgQBar);

        optCard.addView(spacer(6));
        optCard.addView(makeText("UI, pixel art, characters, tilesets & small sprites (<256 px) are kept lossless.", 12, TEXT_SUB, false));

        optCard.addView(spacer(10));
        pathRulesSummary = makeText("Path Overrides: None (using default tiers)", 12, 0xFF9AC5F4, false);
        optCard.addView(pathRulesSummary);
        optCard.addView(spacer(4));
        pathRulesBtn = makeButton("Path Quality Overrides…", 0xFF334366);
        pathRulesBtn.setOnClickListener(v -> openPathRulesDialog());
        optCard.addView(pathRulesBtn);

        optCard.addView(spacer(10));
        audioCheck = new CheckBox(this);
        audioCheck.setText("Compress Ogg audio to Opus (96/80/64/48 kbps, preserves loop points)");
        audioCheck.setTextColor(TEXT_MAIN);
        audioCheck.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        audioCheck.setChecked(true);
        optCard.addView(audioCheck);

        videoCheck = new CheckBox(this);
        videoCheck.setText("Downscale WebM / MP4 videos to 540p (fast VP9 / H.264)");
        videoCheck.setTextColor(TEXT_MAIN);
        videoCheck.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        videoCheck.setChecked(true);
        optCard.addView(videoCheck);

        joiPlayCheck = new CheckBox(this);
        joiPlayCheck.setText("Inject JoiPlay patches (Opus loops, 60 Hz cap, 4096px fix, half-res lighting, 150 MP cache)");
        joiPlayCheck.setTextColor(TEXT_MAIN);
        joiPlayCheck.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        joiPlayCheck.setChecked(true);
        optCard.addView(joiPlayCheck);
        root.addView(optCard);
        root.addView(spacer(12));

        // Action buttons row
        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        previewBtn = makeButton("Preview Size", ACCENT);
        startBtn = makeButton("Compress", ACCENT_GREEN);
        cancelBtn = makeButton("Cancel", ACCENT_RED);
        cancelBtn.setEnabled(false);

        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        lp.setMargins(0, 0, dp(6), 0);
        btnRow.addView(previewBtn, lp);
        LinearLayout.LayoutParams lp2 = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        lp2.setMargins(dp(3), 0, dp(3), 0);
        btnRow.addView(startBtn, lp2);
        LinearLayout.LayoutParams lp3 = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 0.8f);
        lp3.setMargins(dp(6), 0, 0, 0);
        btnRow.addView(cancelBtn, lp3);
        root.addView(btnRow);
        root.addView(spacer(10));

        // Progress & output card
        LinearLayout outCard = makeCard();
        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(1000);
        progressBar.setProgress(0);
        statusLabel = makeText("Ready. Select a game folder or .zip and tap Preview Size.", 13, TEXT_SUB, false);
        statusLabel.setPadding(0, dp(6), 0, dp(8));

        outputLog = new TextView(this);
        outputLog.setTextColor(0xFFD8E4F2);
        outputLog.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        outputLog.setTypeface(Typeface.MONOSPACE);
        outputLog.setTextIsSelectable(true);
        outputLog.setText("Preview and compression logs will appear here.");

        outCard.addView(progressBar);
        outCard.addView(statusLabel);
        outCard.addView(outputLog);
        root.addView(outCard);

        previewBtn.setOnClickListener(v -> runPreview());
        startBtn.setOnClickListener(v -> runCompression());
        cancelBtn.setOnClickListener(v -> {
            cancelled.set(true);
            statusLabel.setText("Cancelling...");
        });

        setContentView(scroll);
    }

    //---------------------------------------------------------- permissions

    private boolean hasStorageAccess() {
        if (Build.VERSION.SDK_INT >= 30) {
            return Environment.isExternalStorageManager();
        }
        return checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    private void updatePermissionUi() {
        boolean ok = hasStorageAccess();
        View card = (View) permBanner.getParent();
        card.setVisibility(ok ? View.GONE : View.VISIBLE);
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

    //---------------------------------------------------------- built-in browser

    private void openFileBrowser(boolean forInput) {
        if (!hasStorageAccess()) {
            requestStorageAccess();
            return;
        }
        File start = new File(forInput ? inputPathBox.getText().toString().trim() : outputPathBox.getText().toString().trim());
        if (!start.exists()) start = Environment.getExternalStorageDirectory();
        if (start.isFile()) start = start.getParentFile();
        showBrowserDialog(start != null ? start : Environment.getExternalStorageDirectory(), forInput);
    }

    private void showBrowserDialog(final File dir, final boolean forInput) {
        File[] raw = dir.listFiles();
        List<File> items = new ArrayList<>();
        if (raw != null) {
            Arrays.sort(raw, (a, b) -> {
                if (a.isDirectory() != b.isDirectory()) return a.isDirectory() ? -1 : 1;
                return a.getName().compareToIgnoreCase(b.getName());
            });
            for (File f : raw) {
                if (f.getName().startsWith(".")) continue;
                String low = f.getName().toLowerCase(Locale.ROOT);
                boolean isArchive = low.endsWith(".zip") || low.endsWith(".7z") || low.endsWith(".rar");
                if (f.isDirectory() || (forInput && isArchive)) {
                    items.add(f);
                }
            }
        }

        List<String> labels = new ArrayList<>();
        final boolean hasParent = dir.getParentFile() != null;
        if (hasParent) labels.add("⬆ .. (Up one folder)");
        for (File f : items) {
            if (f.isDirectory()) {
                labels.add("📁 " + f.getName() + "/");
            } else {
                labels.add("📦 " + f.getName() + " (" + formatMb(f.length()) + ")");
            }
        }

        new AlertDialog.Builder(this)
                .setTitle(dir.getAbsolutePath())
                .setItems(labels.toArray(new String[0]), (d, which) -> {
                    int idx = which;
                    if (hasParent) {
                        if (idx == 0) {
                            showBrowserDialog(dir.getParentFile(), forInput);
                            return;
                        }
                        idx--;
                    }
                    File chosen = items.get(idx);
                    if (chosen.isDirectory()) {
                        showBrowserDialog(chosen, forInput);
                    } else {
                        setSelectedInput(chosen);
                    }
                })
                .setPositiveButton(forInput ? "Use This Folder" : "Select This Folder", (d, w) -> {
                    if (forInput) {
                        setSelectedInput(dir);
                    } else {
                        outputPathBox.setText(dir.getAbsolutePath());
                    }
                })
                .setNegativeButton("Close", null)
                .show();
    }

    private void setSelectedInput(File input) {
        inputPathBox.setText(input.getAbsolutePath());
        String baseName = input.getName();
        String low = baseName.toLowerCase(Locale.ROOT);
        if (low.endsWith(".zip") || low.endsWith(".rar")) {
            baseName = baseName.substring(0, baseName.length() - 4);
        } else if (low.endsWith(".7z")) {
            baseName = baseName.substring(0, baseName.length() - 3);
        }
        File parent = input.getParentFile() != null ? input.getParentFile() : Environment.getExternalStorageDirectory();
        outputPathBox.setText(new File(parent, baseName + "_shrunk").getAbsolutePath());
    }

    //---------------------------------------------------------- preview & compress

    private ShrinkEngine.Options readOptions() {
        ShrinkEngine.Options o = new ShrinkEngine.Options();
        o.heroQuality = 75 + heroQBar.getProgress();
        o.bgQuality = 65 + bgQBar.getProgress();
        o.compressAudio = audioCheck.isChecked();
        o.compressVideo = videoCheck.isChecked();
        o.joiPlayPatches = joiPlayCheck.isChecked();
        o.ffmpegBin = new File(getApplicationInfo().nativeLibraryDir, "libffmpeg.so");
        o.sevenZipBin = new File(getApplicationInfo().nativeLibraryDir, "lib7zz.so");
        o.tempDir = getCacheDir();
        o.pathRules = new ArrayList<>(pathRules);
        return o;
    }

    private void setBusy(boolean isBusy) {
        busy = isBusy;
        previewBtn.setEnabled(!isBusy);
        startBtn.setEnabled(!isBusy);
        cancelBtn.setEnabled(isBusy);
        if (pathRulesBtn != null) pathRulesBtn.setEnabled(!isBusy);
        if (isBusy) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }

    //---------------------------------------------------------- per-path quality overrides

    private void updatePathRulesSummary() {
        if (pathRules.isEmpty()) {
            pathRulesSummary.setText("Path Overrides: None (using default tiers)");
            return;
        }
        StringBuilder sb = new StringBuilder();
        sb.append("Path Overrides (").append(pathRules.size()).append("): ");
        for (int i = 0; i < pathRules.size(); i++) {
            if (i > 0) sb.append(", ");
            ShrinkEngine.PathRule r = pathRules.get(i);
            sb.append(r.pattern).append(" -> ").append(r.shortLabel());
        }
        pathRulesSummary.setText(sb.toString());
    }

    private void openPathRulesDialog() {
        if (busy) return;
        String currentInput = inputPathBox.getText().toString().trim();
        boolean hasMatchingScan = (lastScan != null && currentInput.equals(lastScanPath));

        final List<String> labels = new ArrayList<>();
        final List<Runnable> actions = new ArrayList<>();

        // 1. Existing active rules (tap to edit or remove)
        for (final ShrinkEngine.PathRule rule : pathRules) {
            labels.add("★ " + rule.pattern + "  [" + rule.shortLabel() + "]");
            actions.add(() -> showQualityPickerDialog(rule.pattern, rule));
        }

        // 2. Add custom path or keyword
        labels.add("＋ Add custom path or keyword…");
        actions.add(this::showAddCustomPathDialog);

        // 3. Either scan the game or list detected image folders
        if (!hasMatchingScan) {
            labels.add("🔍 Scan game to pick from image folders…");
            actions.add(this::scanForPathPicker);
        } else {
            List<ShrinkEngine.FolderSummary> folders = ShrinkEngine.listImageFolders(lastScan);
            int shown = 0;
            for (final ShrinkEngine.FolderSummary f : folders) {
                if (shown >= 35) break;
                if (findRuleByPattern(f.path) != null) continue;
                labels.add("📁 " + f.path + "  (" + formatMb(f.totalBytes) + ", " + f.imageCount + " imgs)");
                actions.add(() -> showQualityPickerDialog(f.path, null));
                shown++;
            }
        }

        AlertDialog.Builder b = new AlertDialog.Builder(this)
                .setTitle("Path Quality Overrides")
                .setItems(labels.toArray(new String[0]), (d, which) -> actions.get(which).run())
                .setPositiveButton("Done", null);
        if (!pathRules.isEmpty()) {
            b.setNeutralButton("Clear All", (d, w) -> {
                pathRules.clear();
                updatePathRulesSummary();
            });
        }
        b.show();
    }

    private ShrinkEngine.PathRule findRuleByPattern(String pattern) {
        if (pattern == null) return null;
        String norm = new ShrinkEngine.PathRule(pattern, 95).pattern.toLowerCase(Locale.ROOT);
        for (ShrinkEngine.PathRule r : pathRules) {
            if (r.pattern.toLowerCase(Locale.ROOT).equals(norm)) return r;
        }
        return null;
    }

    private void showAddCustomPathDialog() {
        final EditText et = makeInput("");
        et.setHint("e.g. img/pictures/CG or img/karryn");
        et.setHintTextColor(0xFF6B7894);
        LinearLayout wrap = new LinearLayout(this);
        wrap.setOrientation(LinearLayout.VERTICAL);
        wrap.setPadding(dp(18), dp(10), dp(18), dp(4));
        wrap.addView(makeText("Enter a folder path or filename keyword (case-insensitive, longest match wins):", 12, TEXT_SUB, false));
        wrap.addView(spacer(8));
        wrap.addView(et);

        new AlertDialog.Builder(this)
                .setTitle("Custom Path / Keyword")
                .setView(wrap)
                .setPositiveButton("Choose Quality", (d, w) -> {
                    String pat = et.getText().toString().trim();
                    if (!pat.isEmpty()) {
                        showQualityPickerDialog(pat, findRuleByPattern(pat));
                    }
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    private void showQualityPickerDialog(final String pattern, final ShrinkEngine.PathRule existing) {
        final List<String> opts = new ArrayList<>();
        final List<Integer> modes = new ArrayList<>();
        opts.add("Original PNG (no re-encode)");
        modes.add(ShrinkEngine.PathRule.MODE_KEEP_ORIGINAL);
        opts.add("Lossless WebP (exact pixels, smaller)");
        modes.add(ShrinkEngine.PathRule.MODE_LOSSLESS);
        opts.add("WebP Q98 (near-lossless)");
        modes.add(98);
        opts.add("WebP Q95 (high)");
        modes.add(95);
        opts.add("WebP Q90 (balanced)");
        modes.add(90);
        opts.add("WebP Q85 (compact)");
        modes.add(85);
        opts.add("WebP Q75 (small)");
        modes.add(75);
        if (existing != null) {
            opts.add("✕ Remove this override");
            modes.add(Integer.MIN_VALUE);
        }

        new AlertDialog.Builder(this)
                .setTitle("Quality for: " + pattern)
                .setItems(opts.toArray(new String[0]), (d, which) -> {
                    int mode = modes.get(which);
                    ShrinkEngine.PathRule prev = findRuleByPattern(pattern);
                    if (prev != null) pathRules.remove(prev);
                    if (mode != Integer.MIN_VALUE) {
                        pathRules.add(new ShrinkEngine.PathRule(pattern, mode));
                    }
                    updatePathRulesSummary();
                    openPathRulesDialog();
                })
                .setNegativeButton("Back", (d, w) -> openPathRulesDialog())
                .show();
    }

    private void scanForPathPicker() {
        if (!hasStorageAccess()) {
            requestStorageAccess();
            return;
        }
        final File input = new File(inputPathBox.getText().toString().trim());
        final File sevenZipBin = new File(getApplicationInfo().nativeLibraryDir, "lib7zz.so");
        setBusy(true);
        progressBar.setIndeterminate(true);
        statusLabel.setText("Scanning game folders...");

        new Thread(() -> {
            try {
                ShrinkEngine.GameScan scan = ShrinkEngine.scanInput(input, sevenZipBin);
                lastScan = scan;
                lastScanPath = input.getAbsolutePath();
                runOnUiThread(() -> {
                    progressBar.setIndeterminate(false);
                    progressBar.setProgress(0);
                    statusLabel.setText("Scan complete (" + scan.entries.size() + " files). Choose folders to override.");
                    setBusy(false);
                    openPathRulesDialog();
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    progressBar.setIndeterminate(false);
                    statusLabel.setText("Scan failed: " + e.getMessage());
                    setBusy(false);
                });
            }
        }).start();
    }

    private void runPreview() {
        if (busy) return;
        if (!hasStorageAccess()) {
            requestStorageAccess();
            return;
        }
        final File input = new File(inputPathBox.getText().toString().trim());
        final ShrinkEngine.Options opts = readOptions();
        cancelled.set(false);
        setBusy(true);
        progressBar.setIndeterminate(true);
        statusLabel.setText("Scanning and sampling images...");
        outputLog.setText("");

        new Thread(() -> {
            try {
                ShrinkEngine.GameScan scan = ShrinkEngine.scanInput(input, opts.sevenZipBin);
                lastScan = scan;
                lastScanPath = input.getAbsolutePath();
                ShrinkEngine.PreviewResult res = ShrinkEngine.preview(scan, opts, cancelled);

                StringBuilder sb = new StringBuilder();
                sb.append("Game:   ").append(scan.gameTitle).append("\n");
                sb.append("Engine: RPG Maker ").append(scan.engineType)
                        .append(scan.encryptionKey != null ? " (encrypted)" : " (unencrypted)")
                        .append(scan.isZip ? " [ZIP]\n" : (scan.is7zOrRar ? " [7z/RAR]\n" : " [Folder]\n"));
                sb.append("Files:  ").append(scan.entries.size()).append("\n\n");
                sb.append(String.format(Locale.US, "%-19s %6s %8s -> %8s\n", "Category", "Tier", "Orig", "Est."));
                sb.append("----------------------------------------------\n");
                for (ShrinkEngine.CategoryStat st : res.categories) {
                    if (st.origBytes < 1024 * 1024) continue;
                    String name = st.name.length() > 19 ? st.name.substring(0, 19) : st.name;
                    sb.append(String.format(Locale.US, "%-19s %6s %8s -> %8s\n",
                            name, st.tier, formatMb(st.origBytes), formatMb(st.estBytes)));
                }
                sb.append("----------------------------------------------\n");
                int pct = res.totalOrigBytes > 0
                        ? (int) Math.round((1.0 - (double) res.totalEstBytes / res.totalOrigBytes) * 100) : 0;
                sb.append(String.format(Locale.US, "TOTAL:  %s -> ~%s (-%d%%)\n",
                        formatMb(res.totalOrigBytes), formatMb(res.totalEstBytes), pct));

                runOnUiThread(() -> {
                    progressBar.setIndeterminate(false);
                    progressBar.setProgress(1000);
                    statusLabel.setText("Preview ready. Tap Compress to build the shrunk folder.");
                    outputLog.setText(sb.toString());
                    setBusy(false);
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    progressBar.setIndeterminate(false);
                    statusLabel.setText("Preview failed.");
                    outputLog.setText("Error: " + e.getMessage());
                    setBusy(false);
                });
            }
        }).start();
    }

    private void runCompression() {
        if (busy) return;
        if (!hasStorageAccess()) {
            requestStorageAccess();
            return;
        }
        final File input = new File(inputPathBox.getText().toString().trim());
        final File output = new File(outputPathBox.getText().toString().trim());
        if (output.getAbsolutePath().equals(input.getAbsolutePath())) {
            outputLog.setText("Error: Output folder must be different from input folder.");
            return;
        }
        final ShrinkEngine.Options opts = readOptions();
        cancelled.set(false);
        setBusy(true);
        progressBar.setIndeterminate(false);
        progressBar.setProgress(0);
        statusLabel.setText("Preparing...");
        final StringBuilder logBuf = new StringBuilder();
        outputLog.setText("Starting compression...\n");

        new Thread(() -> {
            long t0 = System.currentTimeMillis();
            try {
                ShrinkEngine.GameScan scan = (lastScan != null && input.getAbsolutePath().equals(lastScanPath))
                        ? lastScan : ShrinkEngine.scanInput(input, opts.sevenZipBin);
                ShrinkEngine.CompressResult res = ShrinkEngine.compress(
                        scan, output, opts, getAssets(), cancelled,
                        new ShrinkEngine.ProgressListener() {
                            @Override
                            public void onExtractProgress(int percent, String detail) {
                                runOnUiThread(() -> {
                                    progressBar.setProgress(percent * 10);
                                    String extra = (detail != null && !detail.isEmpty()) ? "  (" + detail + ")" : "";
                                    statusLabel.setText(String.format(Locale.US,
                                            "Extracting archive: %d%%%s", percent, extra));
                                });
                            }

                            @Override
                            public void onProgress(int done, int total, long origB, long outB, String current) {
                                int prog = total > 0 ? (int) ((done * 1000L) / total) : 0;
                                runOnUiThread(() -> {
                                    progressBar.setProgress(prog);
                                    statusLabel.setText(String.format(Locale.US,
                                            "Compressing: %d / %d files  |  %s -> %s",
                                            done, total, formatMb(origB), formatMb(outB)));
                                });
                            }

                            @Override
                            public void onLog(String message) {
                                synchronized (logBuf) {
                                    logBuf.append(message).append('\n');
                                }
                                runOnUiThread(() -> outputLog.setText(logBuf.toString()));
                            }
                        });

                long sec = Math.max(1, (System.currentTimeMillis() - t0) / 1000);
                int pct = res.totalOrigBytes > 0
                        ? (int) Math.round((1.0 - (double) res.totalOutBytes / res.totalOrigBytes) * 100) : 0;
                String summary = (res.cancelled ? "CANCELLED.\n" : "DONE!\n")
                        + String.format(Locale.US,
                        "Files processed:   %d (%d assets compressed)\n"
                                + "Size:              %s -> %s (-%d%%)\n"
                                + "Elapsed:           %dm %02ds\n"
                                + "Output folder:     %s\n\n"
                                + "Next: Open JoiPlay -> (+) -> select index.html inside the output folder.",
                        res.filesProcessed, res.imagesCompressed,
                        formatMb(res.totalOrigBytes), formatMb(res.totalOutBytes), pct,
                        sec / 60, sec % 60, output.getAbsolutePath());

                runOnUiThread(() -> {
                    progressBar.setProgress(res.cancelled ? progressBar.getProgress() : 1000);
                    statusLabel.setText(res.cancelled ? "Cancelled." : "Compression complete!");
                    outputLog.setText(summary + (logBuf.length() > 0 ? "\n\nNotes:\n" + logBuf : ""));
                    setBusy(false);
                });
            } catch (Exception e) {
                runOnUiThread(() -> {
                    statusLabel.setText("Compression failed.");
                    outputLog.setText("Error: " + e.getMessage());
                    setBusy(false);
                });
            }
        }).start();
    }

    //---------------------------------------------------------- UI helpers

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private LinearLayout makeCard() {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        int p = dp(14);
        card.setPadding(p, p, p, p);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(CARD_BG);
        bg.setCornerRadius(dp(10));
        bg.setStroke(dp(1), 0xFF28324A);
        card.setBackground(bg);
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

    private EditText makeInput(String initial) {
        EditText et = new EditText(this);
        et.setText(initial);
        et.setTextColor(TEXT_MAIN);
        et.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        et.setSingleLine(true);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF0E121B);
        bg.setCornerRadius(dp(6));
        bg.setStroke(dp(1), 0xFF334366);
        et.setBackground(bg);
        int p = dp(10);
        et.setPadding(p, dp(8), p, dp(8));
        return et;
    }

    private Button makeButton(String label, int color) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(8));
        b.setBackground(bg);
        b.setPadding(dp(12), dp(10), dp(12), dp(10));
        return b;
    }

    private View spacer(int heightDp) {
        View v = new View(this);
        v.setLayoutParams(new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(heightDp)));
        return v;
    }

    private interface IntConsumer {
        void accept(int val);
    }

    private SeekBar.OnSeekBarChangeListener simpleSeek(IntConsumer onChange) {
        return new SeekBar.OnSeekBarChangeListener() {
            @Override public void onProgressChanged(SeekBar seekBar, int progress, boolean fromUser) { onChange.accept(progress); }
            @Override public void onStartTrackingTouch(SeekBar seekBar) {}
            @Override public void onStopTrackingTouch(SeekBar seekBar) {}
        };
    }

    private static String formatMb(long bytes) {
        if (bytes >= 1024L * 1024L * 1024L) {
            return String.format(Locale.US, "%.2f GB", bytes / (1024.0 * 1024.0 * 1024.0));
        }
        return String.format(Locale.US, "%.1f MB", bytes / (1024.0 * 1024.0));
    }
}
