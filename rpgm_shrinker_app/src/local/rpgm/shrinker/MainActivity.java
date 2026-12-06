package local.rpgm.shrinker;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;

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
    private CheckBox apngPaletteCheck;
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
        root.setFocusable(true);
        root.setFocusableInTouchMode(true);
        root.requestFocus();
        int pad = dp(16);
        root.setPadding(pad, dp(28), pad, dp(24));
        scroll.addView(root);

        // Header with version badge
        LinearLayout headerRow = new LinearLayout(this);
        headerRow.setOrientation(LinearLayout.HORIZONTAL);
        headerRow.setGravity(Gravity.CENTER_VERTICAL);
        TextView title = makeText("RPGM Shrinker", 22, TEXT_MAIN, true);
        TextView verBadge = makeText("v1.1", 11, 0xFF9AC5F4, true);
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(0xFF1F2B44);
        badgeBg.setCornerRadius(dp(10));
        badgeBg.setStroke(dp(1), 0xFF3A5282);
        verBadge.setBackground(badgeBg);
        verBadge.setPadding(dp(8), dp(3), dp(8), dp(3));
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        badgeLp.setMargins(dp(10), 0, 0, 0);
        headerRow.addView(title);
        headerRow.addView(verBadge, badgeLp);
        root.addView(headerRow);

        TextView subtitle = makeText("Smart WebP/Opus/540p compressor & JoiPlay optimizer for RPG Maker MV / MZ (folder, .zip, .7z, .rar)", 13, TEXT_SUB, false);
        subtitle.setPadding(0, dp(4), 0, dp(14));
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
        pathCard.addView(makeText("1. GAME & OUTPUT", 11, 0xFF7FA8D9, true));
        pathCard.addView(spacer(6));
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
        optCard.addView(makeText("2. QUALITY & OPTIONS", 11, 0xFF7FA8D9, true));
        optCard.addView(spacer(8));

        // 1-tap quality presets
        LinearLayout presetRow = new LinearLayout(this);
        presetRow.setOrientation(LinearLayout.HORIZONTAL);
        Button pHigh = makeButton("High (Lossless/90)", 0xFF283552);
        Button pBal = makeButton("Balanced (95/85)", 0xFF334A75);
        Button pMax = makeButton("Max Shrink (85/75)", 0xFF283552);
        for (Button pb : new Button[]{pHigh, pBal, pMax}) {
            pb.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            pb.setPadding(dp(6), dp(7), dp(6), dp(7));
        }
        LinearLayout.LayoutParams plp1 = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.2f);
        plp1.setMargins(0, 0, dp(4), 0);
        LinearLayout.LayoutParams plp2 = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.05f);
        plp2.setMargins(dp(2), 0, dp(2), 0);
        LinearLayout.LayoutParams plp3 = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.1f);
        plp3.setMargins(dp(4), 0, 0, 0);
        presetRow.addView(pHigh, plp1);
        presetRow.addView(pBal, plp2);
        presetRow.addView(pMax, plp3);
        optCard.addView(presetRow);
        optCard.addView(spacer(10));

        heroQLabel = makeText("CGs & Portraits Quality: 95 (high)", 14, TEXT_MAIN, false);
        heroQBar = new SeekBar(this);
        heroQBar.setMax(26); // 75..100, 26 = Lossless WebP
        heroQBar.setProgress(20); // 95
        heroQBar.setOnSeekBarChangeListener(simpleSeek(v -> heroQLabel.setText(
                "CGs & Portraits Quality: " + (v >= 26 ? "Lossless WebP" : String.valueOf(75 + v)))));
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

        pHigh.setOnClickListener(v -> { heroQBar.setProgress(26); bgQBar.setProgress(25); }); // Lossless / 90
        pBal.setOnClickListener(v -> { heroQBar.setProgress(20); bgQBar.setProgress(20); });  // 95 / 85
        pMax.setOnClickListener(v -> { heroQBar.setProgress(10); bgQBar.setProgress(10); });  // 85 / 75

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
        apngPaletteCheck = new CheckBox(this);
        apngPaletteCheck.setText("Compress APNG animations with 256-color palette (~50-70% smaller; uncheck for lossless APNG)");
        apngPaletteCheck.setTextColor(TEXT_MAIN);
        apngPaletteCheck.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        apngPaletteCheck.setChecked(true);
        optCard.addView(apngPaletteCheck);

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
        joiPlayCheck.setText("Inject JoiPlay patches (Opus loops, 60 Hz cap, 4096px fix, half-res lighting, RAM cache guard)");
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
        cancelBtn.setAlpha(0.45f);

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
        LinearLayout logHdr = new LinearLayout(this);
        logHdr.setOrientation(LinearLayout.HORIZONTAL);
        logHdr.setGravity(Gravity.CENTER_VERTICAL);
        TextView logTitle = makeText("3. PROGRESS & LOG", 11, 0xFF7FA8D9, true);
        Button copyLogBtn = makeButton("Copy Log", 0xFF283552);
        copyLogBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        copyLogBtn.setPadding(dp(10), dp(4), dp(10), dp(4));
        copyLogBtn.setOnClickListener(v -> {
            ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                cm.setPrimaryClip(ClipData.newPlainText("RPGM Shrinker Log", outputLog.getText().toString()));
                Toast.makeText(this, "Log copied to clipboard", Toast.LENGTH_SHORT).show();
            }
        });
        logHdr.addView(logTitle, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        logHdr.addView(copyLogBtn);
        outCard.addView(logHdr);
        outCard.addView(spacer(6));

        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(1000);
        progressBar.setProgress(0);
        statusLabel = makeText("Ready. Select a game folder or archive and tap Preview Size.", 13, TEXT_SUB, false);
        statusLabel.setPadding(0, dp(6), 0, dp(8));

        outputLog = new TextView(this);
        outputLog.setTextColor(0xFFD8E4F2);
        outputLog.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        outputLog.setTypeface(Typeface.MONOSPACE);
        outputLog.setTextIsSelectable(true);
        outputLog.setText("Preview and compression logs will appear here.\nCancelling mid-run keeps completed files so you can resume with the same settings.");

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
        o.heroQuality = heroQBar.getProgress() >= 26 ? ShrinkEngine.PathRule.MODE_LOSSLESS : (75 + heroQBar.getProgress());
        o.bgQuality = 65 + bgQBar.getProgress();
        o.compressApng = true;
        o.apngPalette = apngPaletteCheck.isChecked();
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
        previewBtn.setAlpha(isBusy ? 0.45f : 1.0f);
        startBtn.setEnabled(!isBusy);
        startBtn.setAlpha(isBusy ? 0.45f : 1.0f);
        cancelBtn.setEnabled(isBusy);
        cancelBtn.setAlpha(isBusy ? 1.0f : 0.45f);
        if (pathRulesBtn != null) {
            pathRulesBtn.setEnabled(!isBusy);
            pathRulesBtn.setAlpha(isBusy ? 0.45f : 1.0f);
        }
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
            if (pathRulesBtn != null) pathRulesBtn.setText("Path Quality Overrides…");
            return;
        }
        if (pathRulesBtn != null) pathRulesBtn.setText("Path Quality Overrides (" + pathRules.size() + ")…");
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
        final boolean hasMatchingScan = (lastScan != null && currentInput.equals(lastScanPath));
        final ShrinkEngine.GameScan scan = hasMatchingScan ? lastScan : null;

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(BG_DARK);
        root.setPadding(dp(12), dp(10), dp(12), dp(10));

        // Top action bar inside visual browser
        LinearLayout topActions = new LinearLayout(this);
        topActions.setOrientation(LinearLayout.HORIZONTAL);
        Button addCustomBtn = makeButton("＋ Custom Path", ACCENT);
        addCustomBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        addCustomBtn.setPadding(dp(10), dp(7), dp(10), dp(7));
        topActions.addView(addCustomBtn, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        final AlertDialog[] dlgRef = new AlertDialog[1];

        if (!hasMatchingScan) {
            View sp = new View(this);
            sp.setLayoutParams(new LinearLayout.LayoutParams(dp(8), 1));
            topActions.addView(sp);
            Button scanBtn = makeButton("🔍 Scan Folders", ACCENT_GREEN);
            scanBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            scanBtn.setPadding(dp(10), dp(7), dp(10), dp(7));
            scanBtn.setOnClickListener(v -> {
                if (dlgRef[0] != null) dlgRef[0].dismiss();
                scanForPathPicker();
            });
            topActions.addView(scanBtn, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        }
        root.addView(topActions);
        root.addView(spacer(8));

        ScrollView scroll = new ScrollView(this);
        LinearLayout cards = new LinearLayout(this);
        cards.setOrientation(LinearLayout.VERTICAL);
        scroll.addView(cards);
        int sheetH = Math.round(getResources().getDisplayMetrics().heightPixels * 0.68f);
        root.addView(scroll, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, sheetH));

        final AtomicBoolean dialogClosed = new AtomicBoolean(false);
        final java.util.concurrent.ExecutorService thumbPool = java.util.concurrent.Executors.newFixedThreadPool(2);

        // Build unified list: active rules first, then top detected folders
        List<String> shownPaths = new ArrayList<>();
        if (hasMatchingScan) {
            List<ShrinkEngine.FolderSummary> folders = ShrinkEngine.listImageFolders(scan);
            // Active rules first
            for (ShrinkEngine.PathRule r : pathRules) {
                ShrinkEngine.FolderSummary match = null;
                for (ShrinkEngine.FolderSummary f : folders) {
                    if (f.path.equalsIgnoreCase(r.pattern)) { match = f; break; }
                }
                cards.addView(buildPathPreviewCard(r.pattern, match, scan, dialogClosed, thumbPool));
                cards.addView(spacer(10));
                shownPaths.add(r.pattern.toLowerCase(Locale.ROOT));
            }
            int added = 0;
            for (ShrinkEngine.FolderSummary f : folders) {
                if (added >= 24) break;
                if (shownPaths.contains(f.path.toLowerCase(Locale.ROOT))) continue;
                cards.addView(buildPathPreviewCard(f.path, f, scan, dialogClosed, thumbPool));
                cards.addView(spacer(10));
                added++;
            }
        } else {
            for (ShrinkEngine.PathRule r : pathRules) {
                cards.addView(buildPathPreviewCard(r.pattern, null, null, dialogClosed, thumbPool));
                cards.addView(spacer(10));
            }
            if (pathRules.isEmpty()) {
                cards.addView(makeText("Tap 'Scan Folders' to browse image folders with live thumbnail previews, or tap '＋ Custom Path' to add a keyword rule.", 13, TEXT_SUB, false));
            }
        }

        addCustomBtn.setOnClickListener(v -> {
            if (dlgRef[0] != null) dlgRef[0].dismiss();
            showAddCustomPathDialog();
        });

        AlertDialog.Builder b = new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle("Path Quality Overrides")
                .setView(root)
                .setPositiveButton("Done", null);
        if (!pathRules.isEmpty()) {
            b.setNeutralButton("Clear All", (d, w) -> {
                pathRules.clear();
                updatePathRulesSummary();
            });
        }
        AlertDialog dlg = b.create();
        dlg.setOnDismissListener(d -> {
            dialogClosed.set(true);
            thumbPool.shutdownNow();
        });
        dlgRef[0] = dlg;
        dlg.show();
    }

    private View buildPathPreviewCard(final String path, final ShrinkEngine.FolderSummary summary,
                                      final ShrinkEngine.GameScan scan,
                                      final AtomicBoolean dialogClosed,
                                      final java.util.concurrent.ExecutorService thumbPool) {
        final LinearLayout card = makeCard();
        card.setPadding(dp(11), dp(10), dp(11), dp(10));

        // Header row: path + stats
        LinearLayout hdr = new LinearLayout(this);
        hdr.setOrientation(LinearLayout.HORIZONTAL);
        hdr.setGravity(Gravity.CENTER_VERTICAL);
        TextView pathTv = makeText(path, 13, TEXT_MAIN, true);
        pathTv.setSingleLine(true);
        pathTv.setEllipsize(TextUtils.TruncateAt.MIDDLE);
        hdr.addView(pathTv, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        if (summary != null) {
            hdr.addView(makeText(formatMb(summary.totalBytes) + " (" + summary.imageCount + ")", 11, TEXT_SUB, false));
        }
        card.addView(hdr);

        // Inline 1-tap quality chip rows (zero extra popups!)
        card.addView(spacer(7));
        final int[] chipModes = new int[]{
                Integer.MIN_VALUE,
                ShrinkEngine.PathRule.MODE_KEEP_ORIGINAL,
                ShrinkEngine.PathRule.MODE_LOSSLESS,
                98, 95, 90, 85, 75
        };
        final String[] chipLabels = new String[]{
                "Default", "Orig", "Lossless", "Q98", "Q95", "Q90", "Q85", "Q75"
        };
        final Button[] chipBtns = new Button[chipModes.length];

        final Runnable syncChips = () -> {
            ShrinkEngine.PathRule cur = findRuleByPattern(path);
            int activeMode = (cur != null) ? cur.quality : Integer.MIN_VALUE;
            GradientDrawable cBg = new GradientDrawable();
            cBg.setColor(cur != null ? 0xFF1B273E : CARD_BG);
            cBg.setCornerRadius(dp(10));
            cBg.setStroke(dp(1), cur != null ? ACCENT : 0xFF28324A);
            card.setBackground(cBg);
            for (int i = 0; i < chipBtns.length; i++) {
                boolean on = (chipModes[i] == activeMode);
                GradientDrawable bg = new GradientDrawable();
                bg.setColor(on ? (activeMode == Integer.MIN_VALUE ? 0xFF394A6E : ACCENT_GREEN) : 0xFF232C42);
                bg.setCornerRadius(dp(6));
                if (on) bg.setStroke(dp(1), 0xFF8BE5B5);
                chipBtns[i].setBackground(bg);
                chipBtns[i].setTextColor(on ? Color.WHITE : 0xFFB5C3DE);
            }
        };

        for (int rowIdx = 0; rowIdx < 2; rowIdx++) {
            LinearLayout chipRow = new LinearLayout(this);
            chipRow.setOrientation(LinearLayout.HORIZONTAL);
            for (int j = 0; j < 4; j++) {
                final int idx = rowIdx * 4 + j;
                Button b = new Button(this);
                b.setText(chipLabels[idx]);
                b.setAllCaps(false);
                b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
                b.setPadding(dp(4), dp(5), dp(4), dp(5));
                b.setMinHeight(0);
                b.setMinimumHeight(0);
                b.setMinWidth(0);
                b.setMinimumWidth(0);
                b.setOnClickListener(v -> {
                    ShrinkEngine.PathRule prev = findRuleByPattern(path);
                    if (prev != null) pathRules.remove(prev);
                    if (chipModes[idx] != Integer.MIN_VALUE) {
                        pathRules.add(new ShrinkEngine.PathRule(path, chipModes[idx]));
                    }
                    updatePathRulesSummary();
                    syncChips.run();
                });
                chipBtns[idx] = b;
                LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
                lp.setMargins(j > 0 ? dp(4) : 0, rowIdx > 0 ? dp(4) : 0, 0, 0);
                chipRow.addView(b, lp);
            }
            card.addView(chipRow);
        }
        syncChips.run();

        // Thumbnail preview strip (auto-loads for folders/.zip; on-demand button for .7z/.rar + 🎲 shuffle)
        if (scan != null) {
            card.addView(spacer(8));
            final LinearLayout strip = new LinearLayout(this);
            strip.setOrientation(LinearLayout.HORIZONTAL);
            strip.setGravity(Gravity.CENTER_VERTICAL);

            final LinearLayout thumbsRow = new LinearLayout(this);
            thumbsRow.setOrientation(LinearLayout.HORIZONTAL);
            thumbsRow.setGravity(Gravity.CENTER_VERTICAL);
            strip.addView(thumbsRow, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

            final Button shuffleBtn = makeButton("🎲", 0xFF28344E);
            shuffleBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            shuffleBtn.setPadding(dp(9), dp(7), dp(9), dp(7));
            shuffleBtn.setMinHeight(0);
            shuffleBtn.setMinimumHeight(0);
            strip.addView(shuffleBtn);
            card.addView(strip);

            final File sevenZipBin = new File(getApplicationInfo().nativeLibraryDir, "lib7zz.so");
            final Runnable loadThumbs = () -> {
                thumbsRow.removeAllViews();
                thumbsRow.addView(makeText(scan.is7zOrRar ? "Extracting 3 previews from archive…" : "Loading previews…", 11, TEXT_SUB, false));
                thumbPool.submit(() -> {
                    if (dialogClosed.get()) return;
                    final List<Bitmap> bmps = ShrinkEngine.sampleFolderThumbnails(scan, path, 3, dp(80), sevenZipBin);
                    runOnUiThread(() -> {
                        if (dialogClosed.get()) return;
                        thumbsRow.removeAllViews();
                        if (bmps.isEmpty()) {
                            thumbsRow.addView(makeText("No preview available", 11, TEXT_SUB, false));
                            return;
                        }
                        int sz = dp(72);
                        for (final Bitmap bmp : bmps) {
                            ImageView iv = new ImageView(MainActivity.this);
                            iv.setImageBitmap(bmp);
                            iv.setScaleType(ImageView.ScaleType.CENTER_CROP);
                            GradientDrawable bg = new GradientDrawable();
                            bg.setColor(0xFF0E121B);
                            bg.setCornerRadius(dp(6));
                            iv.setBackground(bg);
                            iv.setClipToOutline(true);
                            iv.setOnClickListener(v -> showZoomedPreview(path, bmp));
                            LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(sz, sz);
                            lp.setMargins(0, 0, dp(6), 0);
                            thumbsRow.addView(iv, lp);
                        }
                    });
                });
            };
            shuffleBtn.setOnClickListener(v -> loadThumbs.run());

            if (scan.is7zOrRar) {
                Button loadBtn = makeButton("👁 Preview 3 Random Images", 0xFF2B3D60);
                loadBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
                loadBtn.setPadding(dp(10), dp(6), dp(10), dp(6));
                loadBtn.setMinHeight(0);
                loadBtn.setMinimumHeight(0);
                loadBtn.setOnClickListener(v -> loadThumbs.run());
                thumbsRow.addView(loadBtn);
            } else {
                loadThumbs.run();
            }
        }

        return card;
    }

    private void showZoomedPreview(String path, Bitmap bmp) {
        ImageView iv = new ImageView(this);
        iv.setImageBitmap(bmp);
        iv.setAdjustViewBounds(true);
        iv.setScaleType(ImageView.ScaleType.FIT_CENTER);
        iv.setPadding(dp(12), dp(12), dp(12), dp(12));
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setTitle(path)
                .setView(iv)
                .setPositiveButton("Close", null)
                .show();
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
