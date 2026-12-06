package local.rpgm.shrinker;

import android.content.res.AssetManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Core engine for RPGM Shrinker.
 *
 * Accepts either an extracted PC game folder or a .zip archive, auto-detects
 * RPG Maker MV (www/) or MZ (root) layout and encryption (RPGMV header),
 * provides a fast sampled size preview, and runs multi-threaded content-aware
 * WebP compression with optional JoiPlay performance patches.
 */
public class ShrinkEngine {

    private static final byte[] PNG_MAGIC = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A};
    private static final byte[] RPGMV_MAGIC = new byte[]{0x52, 0x50, 0x47, 0x4D, 0x56, 0x00, 0x00, 0x00};
    private static final byte[] OGG_MAGIC = new byte[]{0x4F, 0x67, 0x67, 0x53}; // "OggS"

    private static final String[] LOSSLESS_KEYWORDS = {
            "characters", "system", "faces", "tilesets", "enemies",
            "sv_actors", "sv_enemies", "hud", "battlehud", "/ui/", "menu"
    };
    private static final String[] HERO_ART_KEYWORDS = {
            "/cg/", "hcg", "gallery", "pictures", "portrait",
            "bust", "stand", "tachie", "event", "actor"
    };

    public static class PathRule {
        public static final int MODE_KEEP_ORIGINAL = -2;
        public static final int MODE_LOSSLESS = -1;

        public final String pattern;
        public final int quality; // MODE_KEEP_ORIGINAL, MODE_LOSSLESS, or 50..100

        public PathRule(String pattern, int quality) {
            String p = pattern == null ? "" : pattern.trim().replace('\\', '/');
            while (p.startsWith("/")) p = p.substring(1);
            while (p.endsWith("/")) p = p.substring(0, p.length() - 1);
            this.pattern = p;
            this.quality = quality;
        }

        public String qualityLabel() {
            if (quality == MODE_KEEP_ORIGINAL) return "Original (no re-encode)";
            if (quality == MODE_LOSSLESS) return "Lossless WebP";
            return "WebP Q" + quality;
        }

        public String shortLabel() {
            if (quality == MODE_KEEP_ORIGINAL) return "orig";
            if (quality == MODE_LOSSLESS) return "lossless";
            return "Q" + quality;
        }
    }

    public static class FolderSummary {
        public final String path;
        public final int imageCount;
        public final long totalBytes;

        public FolderSummary(String path, int imageCount, long totalBytes) {
            this.path = path;
            this.imageCount = imageCount;
            this.totalBytes = totalBytes;
        }
    }

    public static class Options {
        public int heroQuality = 95;
        public int bgQuality = 85;
        public boolean compressApng = true;
        public boolean apngPalette = true; // true = 256-color palette APNG (~50-70% smaller), false = strict lossless APNG
        public boolean compressAudio = true;
        public boolean compressVideo = true;
        public boolean joiPlayPatches = true;
        public File ffmpegBin = null;
        public File sevenZipBin = null;
        public File tempDir = null;
        public List<PathRule> pathRules = new ArrayList<>();
    }

    public interface ProgressListener {
        void onExtractProgress(int percent, String detail);
        void onProgress(int done, int total, long origBytes, long outBytes, String currentFile);
        void onLog(String message);
    }

    public static class EntryRef {
        public final String relPath;     // relative to game root (e.g. "img/pictures/foo.rpgmvp")
        public final File diskFile;      // non-null for folder source
        public final String zipEntryName;// non-null for zip source
        public final long size;

        EntryRef(String relPath, File diskFile, String zipEntryName, long size) {
            this.relPath = relPath;
            this.diskFile = diskFile;
            this.zipEntryName = zipEntryName;
            this.size = size;
        }
    }

    public static class GameScan {
        public final File inputFile;
        public final boolean isZip;
        public final boolean is7zOrRar;
        public final String archiveRootPrefix;
        public final String gameTitle;
        public final String engineType; // "MV" or "MZ"
        public final byte[] encryptionKey; // null if unencrypted
        public final List<EntryRef> entries;
        public final long totalBytes;

        GameScan(File inputFile, boolean isZip, boolean is7zOrRar, String archiveRootPrefix,
                 String gameTitle, String engineType, byte[] encryptionKey,
                 List<EntryRef> entries, long totalBytes) {
            this.inputFile = inputFile;
            this.isZip = isZip;
            this.is7zOrRar = is7zOrRar;
            this.archiveRootPrefix = archiveRootPrefix;
            this.gameTitle = gameTitle;
            this.engineType = engineType;
            this.encryptionKey = encryptionKey;
            this.entries = entries;
            this.totalBytes = totalBytes;
        }
    }

    public static class CategoryStat {
        public final String name;
        public final String tier;
        public long origBytes;
        public long estBytes;
        public int fileCount;

        CategoryStat(String name, String tier) {
            this.name = name;
            this.tier = tier;
        }
    }

    public static class PreviewResult {
        public final GameScan scan;
        public final List<CategoryStat> categories;
        public final long totalOrigBytes;
        public final long totalEstBytes;

        PreviewResult(GameScan scan, List<CategoryStat> categories, long totalOrigBytes, long totalEstBytes) {
            this.scan = scan;
            this.categories = categories;
            this.totalOrigBytes = totalOrigBytes;
            this.totalEstBytes = totalEstBytes;
        }
    }

    public static class CompressResult {
        public final int filesProcessed;
        public final int imagesCompressed;
        public final long totalOrigBytes;
        public final long totalOutBytes;
        public final boolean cancelled;

        CompressResult(int filesProcessed, int imagesCompressed, long totalOrigBytes, long totalOutBytes, boolean cancelled) {
            this.filesProcessed = filesProcessed;
            this.imagesCompressed = imagesCompressed;
            this.totalOrigBytes = totalOrigBytes;
            this.totalOutBytes = totalOutBytes;
            this.cancelled = cancelled;
        }
    }

    //---------------------------------------------------------- scanning

    public static GameScan scanInput(File input, File sevenZipBin) throws IOException {
        if (!input.exists()) {
            throw new IOException("Path does not exist: " + input.getAbsolutePath());
        }
        String low = input.getName().toLowerCase(Locale.ROOT);
        if (input.isFile() && low.endsWith(".zip")) {
            return scanZip(input);
        } else if (input.isFile() && (low.endsWith(".7z") || low.endsWith(".rar"))) {
            return scan7zOrRar(input, sevenZipBin);
        } else if (input.isDirectory()) {
            return scanFolder(input);
        } else {
            throw new IOException("Input must be an extracted game folder or a .zip / .7z / .rar archive.");
        }
    }

    private static GameScan scanFolder(File rootDir) throws IOException {
        File gameRoot = findGameRootInFolder(rootDir, 0);
        if (gameRoot == null) {
            throw new IOException("Could not find data/System.json inside " + rootDir.getAbsolutePath());
        }
        String engine = gameRoot.getName().equalsIgnoreCase("www") ? "MV" : "MZ";
        byte[] sysBytes = readAllBytes(new File(gameRoot, "data/System.json"));
        String[] meta = parseSystemJson(sysBytes);

        List<EntryRef> entries = new ArrayList<>();
        long[] total = new long[]{0};
        walkFolder(gameRoot, "", entries, total);
        return new GameScan(rootDir, false, false, "", meta[0], engine, hexToBytes(meta[1]), entries, total[0]);
    }

    private static File findGameRootInFolder(File dir, int depth) {
        if (depth > 6 || dir == null || !dir.isDirectory()) return null;
        File sys = new File(dir, "data/System.json");
        if (sys.isFile()) return dir;
        File www = new File(dir, "www");
        if (www.isDirectory() && new File(www, "data/System.json").isFile()) return www;
        File[] children = dir.listFiles();
        if (children != null) {
            for (File c : children) {
                if (c.isDirectory()) {
                    File found = findGameRootInFolder(c, depth + 1);
                    if (found != null) return found;
                }
            }
        }
        return null;
    }

    private static void walkFolder(File dir, String prefix, List<EntryRef> out, long[] total) {
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File f : children) {
            String rel = prefix.isEmpty() ? f.getName() : prefix + "/" + f.getName();
            if (f.isDirectory()) {
                if (!shouldSkipDir(rel)) {
                    walkFolder(f, rel, out, total);
                }
            } else if (f.isFile() && !shouldSkipFile(rel)) {
                long sz = f.length();
                out.add(new EntryRef(rel, f, null, sz));
                total[0] += sz;
            }
        }
    }

    private static GameScan scanZip(File zipFile) throws IOException {
        try (ZipFile zf = new ZipFile(zipFile)) {
            String rootPrefix = null;
            ZipEntry sysEntry = null;
            Enumeration<? extends ZipEntry> en = zf.entries();
            while (en.hasMoreElements()) {
                ZipEntry e = en.nextElement();
                if (e.isDirectory()) continue;
                String name = e.getName().replace('\\', '/');
                String low = name.toLowerCase(Locale.ROOT);
                if (low.endsWith("data/system.json")) {
                    rootPrefix = name.substring(0, name.length() - "data/system.json".length());
                    sysEntry = e;
                    break;
                }
            }
            if (sysEntry == null) {
                throw new IOException("Could not find data/System.json inside ZIP archive.");
            }
            String engine = rootPrefix.toLowerCase(Locale.ROOT).endsWith("www/") ? "MV" : "MZ";
            byte[] sysBytes = readZipEntry(zf, sysEntry);
            String[] meta = parseSystemJson(sysBytes);

            List<EntryRef> entries = new ArrayList<>();
            long total = 0;
            en = zf.entries();
            while (en.hasMoreElements()) {
                ZipEntry e = en.nextElement();
                if (e.isDirectory()) continue;
                String name = e.getName().replace('\\', '/');
                if (!name.startsWith(rootPrefix)) continue;
                String rel = name.substring(rootPrefix.length());
                if (rel.isEmpty() || shouldSkipFile(rel)) continue;
                long sz = Math.max(0, e.getSize());
                entries.add(new EntryRef(rel, null, e.getName(), sz));
                total += sz;
            }
            return new GameScan(zipFile, true, false, rootPrefix, meta[0], engine, hexToBytes(meta[1]), entries, total);
        }
    }

    private static GameScan scan7zOrRar(File archiveFile, File sevenZipBin) throws IOException {
        if (sevenZipBin == null || !sevenZipBin.isFile()) {
            throw new IOException("7-Zip binary (lib7zz.so) not found in app.");
        }
        List<String> listCmd = new ArrayList<>();
        listCmd.add(sevenZipBin.getAbsolutePath());
        listCmd.add("l");
        listCmd.add("-slt");
        listCmd.add("-ba");
        listCmd.add(archiveFile.getAbsolutePath());
        byte[] outBytes = runProcessCapture(listCmd);
        if (outBytes == null || outBytes.length == 0) {
            throw new IOException("Empty output listing archive: " + archiveFile.getName());
        }

        String text = new String(outBytes, StandardCharsets.UTF_8);
        List<String[]> rawFiles = new ArrayList<>(); // [path, sizeStr]
        String curPath = null;
        String curSize = "0";
        boolean isFolder = false;
        for (String line : text.split("\\r?\\n")) {
            if (line.isEmpty()) {
                if (curPath != null && !isFolder) {
                    rawFiles.add(new String[]{curPath.replace('\\', '/'), curSize});
                }
                curPath = null;
                curSize = "0";
                isFolder = false;
            } else if (line.startsWith("Path = ")) {
                curPath = line.substring(7);
            } else if (line.startsWith("Size = ")) {
                curSize = line.substring(7).trim();
            } else if (line.startsWith("Folder = ")) {
                if (line.substring(9).trim().equals("+")) isFolder = true;
            } else if (line.startsWith("Attributes = ")) {
                if (line.substring(13).trim().startsWith("D")) isFolder = true;
            }
        }
        if (curPath != null && !isFolder) {
            rawFiles.add(new String[]{curPath.replace('\\', '/'), curSize});
        }

        String rootPrefix = null;
        String sysArchPath = null;
        for (String[] pair : rawFiles) {
            String low = pair[0].toLowerCase(Locale.ROOT);
            if (low.endsWith("data/system.json")) {
                rootPrefix = pair[0].substring(0, pair[0].length() - "data/system.json".length());
                sysArchPath = pair[0];
                break;
            }
        }
        if (sysArchPath == null) {
            throw new IOException("Could not find data/System.json inside " + archiveFile.getName());
        }

        String engine = rootPrefix.toLowerCase(Locale.ROOT).endsWith("www/") ? "MV" : "MZ";
        List<String> sysCmd = new ArrayList<>();
        sysCmd.add(sevenZipBin.getAbsolutePath());
        sysCmd.add("e");
        sysCmd.add("-so");
        sysCmd.add("-bd");
        sysCmd.add("-y");
        sysCmd.add(archiveFile.getAbsolutePath());
        sysCmd.add(sysArchPath);
        byte[] sysBytes = runProcessCapture(sysCmd);
        String[] meta = sysBytes != null ? parseSystemJson(sysBytes) : new String[]{archiveFile.getName(), null};

        List<EntryRef> entries = new ArrayList<>();
        long total = 0;
        for (String[] pair : rawFiles) {
            String name = pair[0];
            if (!name.startsWith(rootPrefix)) continue;
            String rel = name.substring(rootPrefix.length());
            if (rel.isEmpty() || shouldSkipFile(rel)) continue;
            long sz = 0;
            try { sz = Math.max(0, Long.parseLong(pair[1])); } catch (NumberFormatException ignored) {}
            entries.add(new EntryRef(rel, null, name, sz));
            total += sz;
        }
        return new GameScan(archiveFile, false, true, rootPrefix, meta[0], engine, hexToBytes(meta[1]), entries, total);
    }

    private static boolean shouldSkipDir(String rel) {
        String low = rel.toLowerCase(Locale.ROOT);
        return low.equals("save") || low.startsWith("save/")
                || low.equals("locales") || low.equals("swiftshader");
    }

    private static boolean shouldSkipFile(String rel) {
        String low = rel.toLowerCase(Locale.ROOT);
        if (low.startsWith("save/") || low.equals("supertoolsengine.html")) return true;
        return low.endsWith(".exe") || low.endsWith(".dll") || low.endsWith(".pak")
                || low.endsWith(".rar") || low.endsWith(".7z") || low.endsWith(".aseprite");
    }

    //---------------------------------------------------------- preview

    public static PreviewResult preview(GameScan scan, Options opts, AtomicBoolean cancelled) throws IOException {
        Map<String, List<EntryRef>> grouped = new LinkedHashMap<>();
        for (EntryRef ref : scan.entries) {
            PathRule matched = isImageCandidate(ref.relPath) ? matchPathRule(ref.relPath, opts) : null;
            String cat = (matched != null) ? matched.pattern : categoryOf(ref.relPath);
            grouped.computeIfAbsent(cat, k -> new ArrayList<>()).add(ref);
        }

        List<CategoryStat> stats = new ArrayList<>();
        long totalOrig = 0;
        long totalEst = 0;

        ZipFile zf = scan.isZip ? new ZipFile(scan.inputFile) : null;
        try {
            for (Map.Entry<String, List<EntryRef>> entry : grouped.entrySet()) {
                if (cancelled.get()) break;
                String cat = entry.getKey();
                List<EntryRef> list = entry.getValue();
                long catOrig = 0;
                List<EntryRef> imgCandidates = new ArrayList<>();
                for (EntryRef r : list) {
                    catOrig += r.size;
                    if (isImageCandidate(r.relPath) && r.size > 4096) {
                        imgCandidates.add(r);
                    }
                }
                PathRule catRule = matchPathRule(cat, opts);
                CategoryStat st = new CategoryStat(cat, catRule != null ? catRule.shortLabel() : tierLabel(cat, opts));
                st.origBytes = catOrig;
                st.fileCount = list.size();

                if (imgCandidates.isEmpty()) {
                    if (opts.compressAudio && isAudioCategory(cat)) {
                        st.estBytes = Math.round(catOrig * 0.35);
                    } else if (opts.compressVideo && cat.equalsIgnoreCase("movies")) {
                        st.estBytes = Math.round(catOrig * 0.20);
                    } else {
                        st.estBytes = catOrig;
                    }
                } else if (scan.is7zOrRar) {
                    // Solid 7z/RAR archives are expensive to random-seek; use fast empirical tier ratios
                    double ratio;
                    if (catRule != null) {
                        if (catRule.quality == PathRule.MODE_KEEP_ORIGINAL) ratio = 1.0;
                        else if (catRule.quality == PathRule.MODE_LOSSLESS) ratio = 0.62;
                        else if (catRule.quality >= 98) ratio = 0.35;
                        else if (catRule.quality >= 95) ratio = 0.24;
                        else if (catRule.quality >= 90) ratio = 0.19;
                        else ratio = 0.15;
                    } else if (isLosslessCategory(cat)) ratio = 0.62;
                    else if (isHeroArtCategory(cat)) ratio = opts.heroQuality == PathRule.MODE_LOSSLESS ? 0.60 : (opts.heroQuality >= 95 ? 0.24 : 0.18);
                    else ratio = 0.15;
                    st.estBytes = Math.round(catOrig * ratio);
                } else {
                    // Sample up to 3 evenly spaced images across this category
                    imgCandidates.sort((a, b) -> Long.compare(a.size, b.size));
                    int[] picks = pickSampleIndices(imgCandidates.size(), 3);
                    long sampleOrig = 0;
                    long sampleOut = 0;
                    for (int idx : picks) {
                        if (cancelled.get()) break;
                        EntryRef r = imgCandidates.get(idx);
                        byte[] raw = readEntry(r, zf);
                        byte[] out = tryCompressImage(raw, r.relPath, scan.encryptionKey, opts);
                        sampleOrig += raw.length;
                        sampleOut += (out != null ? out.length : raw.length);
                    }
                    double ratio = sampleOrig > 0 ? (double) sampleOut / (double) sampleOrig : 1.0;
                    st.estBytes = Math.round(catOrig * ratio);
                }
                stats.add(st);
                totalOrig += st.origBytes;
                totalEst += st.estBytes;
            }
        } finally {
            if (zf != null) zf.close();
        }

        stats.sort((a, b) -> Long.compare(b.origBytes, a.origBytes));
        return new PreviewResult(scan, stats, totalOrig, totalEst);
    }

    private static int[] pickSampleIndices(int n, int k) {
        if (n <= k) {
            int[] res = new int[n];
            for (int i = 0; i < n; i++) res[i] = i;
            return res;
        }
        return new int[]{n / 4, n / 2, (3 * n) / 4};
    }

    //---------------------------------------------------------- compression

    public static CompressResult compress(GameScan scan, File outDir, Options opts,
                                          AssetManager assets, AtomicBoolean cancelled,
                                          ProgressListener listener) throws IOException {
        if (!outDir.exists() && !outDir.mkdirs()) {
            throw new IOException("Could not create output folder: " + outDir.getAbsolutePath());
        }

        // For .7z / .rar archives, extract the game root once with lib7zz.so into a temporary
        // staging folder (skipping PC binaries), then compress and delete each extracted file
        // immediately so peak storage stays low.
        File extractTmp = null;
        GameScan activeScan = scan;
        boolean deleteSourceAfter = false;
        if (scan.is7zOrRar) {
            if (opts.sevenZipBin == null || !opts.sevenZipBin.isFile()) {
                throw new IOException("7-Zip binary (lib7zz.so) not found.");
            }
            // Stage in internal app cacheDir (native ext4/f2fs, no /sdcard FUSE overhead = 5-10x faster!)
            File stageParent = (opts.tempDir != null && opts.tempDir.isDirectory()) ? opts.tempDir : outDir;
            extractTmp = new File(stageParent, "extract_tmp");
            deleteRecursive(extractTmp);
            if (!extractTmp.mkdirs()) {
                throw new IOException("Could not create staging folder: " + extractTmp.getAbsolutePath());
            }
            if (listener != null) {
                listener.onLog("Extracting " + scan.inputFile.getName() + " with 7-Zip...");
                listener.onExtractProgress(0, scan.inputFile.getName());
            }
            List<String> xCmd = new ArrayList<>();
            xCmd.add(opts.sevenZipBin.getAbsolutePath());
            xCmd.add("x");
            xCmd.add("-y");
            xCmd.add("-bsp1");
            xCmd.add("-o" + extractTmp.getAbsolutePath());
            xCmd.add(scan.inputFile.getAbsolutePath());
            if (scan.archiveRootPrefix != null && !scan.archiveRootPrefix.isEmpty()) {
                xCmd.add(scan.archiveRootPrefix + "*");
            }
            xCmd.add("-x!*.exe");
            xCmd.add("-x!*.dll");
            xCmd.add("-x!*.pak");
            xCmd.add("-x!*.rar");
            xCmd.add("-x!*.7z");
            xCmd.add("-x!*.aseprite");
            boolean ok = runExtractWithProgress(xCmd, opts.sevenZipBin.getParent(), cancelled, listener);
            if (cancelled.get()) {
                deleteRecursive(extractTmp);
                return new CompressResult(0, 0, 0, 0, true);
            }
            if (!ok) {
                deleteRecursive(extractTmp);
                throw new IOException("7-Zip failed to extract " + scan.inputFile.getName());
            }
            activeScan = scanFolder(extractTmp);
            deleteSourceAfter = true;
            if (listener != null) {
                listener.onLog("Extraction complete (" + activeScan.entries.size() + " files). Compressing...");
            }
        }

        // For MV games, preserve the www/ folder so JoiPlay finds index.html cleanly.
        File gameOutRoot = "MV".equals(activeScan.engineType) ? new File(outDir, "www") : outDir;
        if (!gameOutRoot.exists() && !gameOutRoot.mkdirs()) {
            throw new IOException("Could not create game output folder: " + gameOutRoot.getAbsolutePath());
        }

        // Resume support: if a previous run into this output folder was cancelled with identical
        // settings, skip files that were already atomically written to completion.
        File resumeMeta = new File(outDir, ".shrink_resume_meta");
        String resumeSig = computeResumeSignature(scan, opts);
        boolean resumeMode = false;
        if (resumeMeta.isFile()) {
            try {
                String prevSig = new String(readAllBytes(resumeMeta), StandardCharsets.UTF_8);
                resumeMode = resumeSig.equals(prevSig);
            } catch (Exception ignored) {
            }
        }
        try {
            writeAllBytes(resumeMeta, resumeSig.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {
        }
        final boolean canResume = resumeMode;
        if (canResume && listener != null) {
            listener.onLog("Resuming previous run (settings match): skipping already-completed files...");
        }

        int total = activeScan.entries.size();
        AtomicInteger done = new AtomicInteger(0);
        AtomicInteger resumedFiles = new AtomicInteger(0);
        AtomicInteger compressedImages = new AtomicInteger(0);
        AtomicLong origBytes = new AtomicLong(0);
        AtomicLong outBytes = new AtomicLong(0);

        int threads = Math.max(2, Math.min(4, Runtime.getRuntime().availableProcessors() / 2));
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        List<Future<?>> futures = new ArrayList<>();

        // ZipFile is thread-safe for concurrent getInputStream() calls in Android's libcore
        final ZipFile zf = activeScan.isZip ? new ZipFile(activeScan.inputFile) : null;
        final GameScan finalScan = activeScan;
        final boolean cleanupEach = deleteSourceAfter;

        try {
            for (final EntryRef ref : activeScan.entries) {
                futures.add(pool.submit(() -> {
                    if (cancelled.get()) return;
                    File target = new File(gameOutRoot, ref.relPath);
                    File parent = target.getParentFile();
                    if (parent != null && !parent.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        parent.mkdirs();
                    }
                    File tmpFile = new File(parent, target.getName() + ".shrinktmp");
                    try {
                        boolean isPluginsJs = "js/plugins.js".equalsIgnoreCase(ref.relPath);
                        if (canResume && !isPluginsJs && target.isFile() && target.length() > 0) {
                            resumedFiles.incrementAndGet();
                            origBytes.addAndGet(ref.size);
                            outBytes.addAndGet(target.length());
                        } else if (isImageCandidate(ref.relPath)) {
                            byte[] raw = readEntry(ref, zf);
                            byte[] out = tryCompressImage(raw, ref.relPath, finalScan.encryptionKey, opts);
                            if (cancelled.get()) return;
                            if (out != null && out.length < raw.length) {
                                writeAllBytesAtomic(target, tmpFile, out);
                                compressedImages.incrementAndGet();
                                origBytes.addAndGet(raw.length);
                                outBytes.addAndGet(out.length);
                            } else {
                                writeAllBytesAtomic(target, tmpFile, raw);
                                origBytes.addAndGet(raw.length);
                                outBytes.addAndGet(raw.length);
                            }
                        } else if (opts.compressAudio && isAudioCandidate(ref.relPath) && hasFfmpeg(opts)) {
                            byte[] raw = readEntry(ref, zf);
                            byte[] out = tryCompressAudio(raw, ref.relPath, finalScan.encryptionKey, opts);
                            if (cancelled.get()) return;
                            if (out != null && out.length < raw.length) {
                                writeAllBytesAtomic(target, tmpFile, out);
                                compressedImages.incrementAndGet();
                                origBytes.addAndGet(raw.length);
                                outBytes.addAndGet(out.length);
                            } else {
                                writeAllBytesAtomic(target, tmpFile, raw);
                                origBytes.addAndGet(raw.length);
                                outBytes.addAndGet(raw.length);
                            }
                        } else if (opts.compressVideo && isVideoCandidate(ref.relPath) && hasFfmpeg(opts)) {
                            long inLen = copyEntry(ref, zf, tmpFile);
                            long outLen = tryCompressVideoInPlace(tmpFile, ref.relPath, opts);
                            if (cancelled.get()) return;
                            moveIntoPlace(tmpFile, target);
                            if (outLen > 0 && outLen < inLen) {
                                compressedImages.incrementAndGet();
                                origBytes.addAndGet(inLen);
                                outBytes.addAndGet(outLen);
                            } else {
                                origBytes.addAndGet(inLen);
                                outBytes.addAndGet(inLen);
                            }
                        } else {
                            long copied = copyEntry(ref, zf, tmpFile);
                            if (cancelled.get()) return;
                            moveIntoPlace(tmpFile, target);
                            origBytes.addAndGet(copied);
                            outBytes.addAndGet(copied);
                        }
                    } catch (Throwable t) {
                        if (listener != null) {
                            listener.onLog("Warning (" + ref.relPath + "): " + t.getMessage());
                        }
                    } finally {
                        if (tmpFile.exists()) {
                            //noinspection ResultOfMethodCallIgnored
                            tmpFile.delete();
                        }
                        if (cleanupEach && ref.diskFile != null) {
                            //noinspection ResultOfMethodCallIgnored
                            ref.diskFile.delete();
                        }
                    }
                    int d = done.incrementAndGet();
                    if (listener != null && (d % 25 == 0 || d == total)) {
                        listener.onProgress(d, total, origBytes.get(), outBytes.get(), ref.relPath);
                    }
                }));
            }

            for (Future<?> f : futures) {
                try {
                    f.get();
                } catch (Exception ignored) {
                }
            }
        } finally {
            pool.shutdownNow();
            if (zf != null) zf.close();
            if (extractTmp != null) deleteRecursive(extractTmp);
        }

        if (canResume && resumedFiles.get() > 0 && listener != null) {
            listener.onLog("Resumed: skipped " + resumedFiles.get() + " already-completed files.");
        }

        if (!cancelled.get()) {
            if (opts.joiPlayPatches) {
                applyJoiPlayPatches(gameOutRoot, assets, listener);
            }
            //noinspection ResultOfMethodCallIgnored
            resumeMeta.delete();
        }

        return new CompressResult(done.get(), compressedImages.get(), origBytes.get(), outBytes.get(), cancelled.get());
    }

    private static void applyJoiPlayPatches(File gameOutRoot, AssetManager assets, ProgressListener listener) {
        try {
            // 1. Copy js/plugins/joiplay_patches.js as a real RPG Maker plugin so JoiPlay
            //    always loads it (JoiPlay can ignore custom <script> tags in index.html).
            File jsDir = new File(gameOutRoot, "js");
            File pluginsDir = new File(jsDir, "plugins");
            if (!pluginsDir.exists()) pluginsDir.mkdirs();
            File patchFile = new File(pluginsDir, "joiplay_patches.js");
            try (InputStream in = assets.open("joiplay_patches.js");
                 FileOutputStream out = new FileOutputStream(patchFile)) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }

            // 2. Register joiplay_patches at the end of js/plugins.js AND lower
            //    DhoomCacheManager Cache Limit (750 -> 150 MP) if present.
            File pluginsFile = new File(jsDir, "plugins.js");
            if (pluginsFile.isFile()) {
                String pluginsJs = new String(readAllBytes(pluginsFile), StandardCharsets.UTF_8);
                boolean modified = false;

                if (pluginsJs.contains("DhoomCacheManager")) {
                    Pattern p = Pattern.compile("(\"Cache Limit\"\\s*:\\s*\")(\\d+)(\")");
                    Matcher m = p.matcher(pluginsJs);
                    if (m.find()) {
                        int val = Integer.parseInt(m.group(2));
                        if (val > 150) {
                            pluginsJs = m.replaceFirst("$1150$3");
                            modified = true;
                            if (listener != null) {
                                listener.onLog("Lowered DhoomCacheManager Cache Limit (" + val + " -> 150 MP)");
                            }
                        }
                    }
                }

                if (!pluginsJs.contains("\"joiplay_patches\"")) {
                    int closeBracket = pluginsJs.lastIndexOf(']');
                    if (closeBracket > 0) {
                        int prevNonWs = closeBracket - 1;
                        while (prevNonWs >= 0 && Character.isWhitespace(pluginsJs.charAt(prevNonWs))) {
                            prevNonWs--;
                        }
                        String prefix = (prevNonWs >= 0 && pluginsJs.charAt(prevNonWs) == '[') ? "\n" : ",\n";
                        String entry = "{\"name\":\"joiplay_patches\",\"status\":true,\"description\":\"RPGM Shrinker mobile performance patches\",\"parameters\":{}}\n";
                        pluginsJs = pluginsJs.substring(0, prevNonWs + 1) + prefix + entry + pluginsJs.substring(closeBracket);
                        modified = true;
                        if (listener != null) {
                            listener.onLog("Registered joiplay_patches as a plugin in js/plugins.js");
                        }
                    }
                }

                if (modified) {
                    writeAllBytes(pluginsFile, pluginsJs.getBytes(StandardCharsets.UTF_8));
                }
            }
        } catch (Exception e) {
            if (listener != null) listener.onLog("Warning: JoiPlay patch step skipped: " + e.getMessage());
        }
    }

    //---------------------------------------------------------- WebP encoding

    private static boolean isImageCandidate(String relPath) {
        String low = relPath.toLowerCase(Locale.ROOT);
        return low.endsWith(".rpgmvp") || low.endsWith(".png_") || low.endsWith(".png");
    }

    /**
     * Returns the APNG num_plays value from the 'acTL' chunk (>= 0) if this is an animated PNG,
     * or -1 if it is a normal static PNG.
     */
    private static int readApngPlayCount(byte[] png) {
        if (png == null || png.length < 24) return -1;
        int pos = 8; // skip 8-byte PNG signature
        int limit = Math.min(png.length - 12, 65536);
        while (pos <= limit) {
            int len = ((png[pos] & 0xFF) << 24)
                    | ((png[pos + 1] & 0xFF) << 16)
                    | ((png[pos + 2] & 0xFF) << 8)
                    | (png[pos + 3] & 0xFF);
            if (len < 0) return -1;
            int t0 = png[pos + 4] & 0xFF, t1 = png[pos + 5] & 0xFF,
                t2 = png[pos + 6] & 0xFF, t3 = png[pos + 7] & 0xFF;
            if (t0 == 'a' && t1 == 'c' && t2 == 'T' && t3 == 'L') {
                if (len >= 8 && pos + 16 <= png.length) {
                    int plays = ((png[pos + 12] & 0xFF) << 24)
                            | ((png[pos + 13] & 0xFF) << 16)
                            | ((png[pos + 14] & 0xFF) << 8)
                            | (png[pos + 15] & 0xFF);
                    return Math.max(0, plays);
                }
                return 0;
            }
            if ((t0 == 'I' && t1 == 'D' && t2 == 'A' && t3 == 'T')
                    || (t0 == 'I' && t1 == 'E' && t2 == 'N' && t3 == 'D')) return -1;
            long next = (long) pos + 12L + len;
            if (next <= pos || next > png.length - 12) return -1;
            pos = (int) next;
        }
        return -1;
    }

    /** Re-compress an APNG via FFmpeg while preserving frames, timing, play count, and valid APNG chunks. */
    private static byte[] tryCompressApng(byte[] body, int numPlays, boolean usePalette,
                                          byte[] encKey, boolean encrypted, byte[] header, Options opts) {
        File inTmp = null;
        File outTmp = null;
        try {
            inTmp = File.createTempFile("apng_in_", ".png", opts.tempDir);
            outTmp = File.createTempFile("apng_out_", ".apng", opts.tempDir);
            writeAllBytes(inTmp, body);

            List<String> cmd = new ArrayList<>();
            cmd.add(opts.ffmpegBin.getAbsolutePath());
            cmd.add("-y");
            cmd.add("-loglevel"); cmd.add("error");
            cmd.add("-i"); cmd.add(inTmp.getAbsolutePath());
            if (usePalette) {
                cmd.add("-lavfi");
                cmd.add("split[s0][s1];[s0]palettegen=reserve_transparent=on:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3");
            }
            cmd.add("-c:v"); cmd.add("apng");
            cmd.add("-pred"); cmd.add("mixed");
            cmd.add("-plays"); cmd.add(String.valueOf(numPlays));
            cmd.add("-f"); cmd.add("apng");
            cmd.add(outTmp.getAbsolutePath());

            if (!runFfmpeg(cmd, opts) || !outTmp.isFile() || outTmp.length() == 0) return null;
            byte[] encoded = readAllBytes(outTmp);
            if (encoded.length >= body.length) return null;
            if (!startsWith(encoded, PNG_MAGIC) || readApngPlayCount(encoded) < 0) return null;

            if (encrypted) {
                xorHeadInPlace(encoded, encKey);
                byte[] wrapped = new byte[16 + encoded.length];
                System.arraycopy(header, 0, wrapped, 0, 16);
                System.arraycopy(encoded, 0, wrapped, 16, encoded.length);
                return wrapped;
            }
            return encoded;
        } catch (Exception e) {
            return null;
        } finally {
            if (inTmp != null) inTmp.delete();
            if (outTmp != null) outTmp.delete();
        }
    }

    private static byte[] tryCompressImage(byte[] raw, String relPath, byte[] encKey, Options opts) {
        if (raw == null || raw.length < 32) return null;

        PathRule customRule = matchPathRule(relPath, opts);
        if (customRule != null && customRule.quality == PathRule.MODE_KEEP_ORIGINAL) {
            return null;
        }

        boolean encrypted = startsWith(raw, RPGMV_MAGIC);
        byte[] header = null;
        byte[] body;
        if (encrypted) {
            if (encKey == null || encKey.length < 16) return null;
            header = new byte[16];
            System.arraycopy(raw, 0, header, 0, 16);
            body = new byte[raw.length - 16];
            System.arraycopy(raw, 16, body, 0, body.length);
            xorHeadInPlace(body, encKey);
        } else {
            body = raw;
        }

        if (!startsWith(body, PNG_MAGIC)) return null;
        // Animated PNGs (APNG, containing an 'acTL' chunk) must stay valid APNG for pixi-apng.js.
        // Re-encode with FFmpeg's APNG encoder (lossless or 256-color palette) instead of WebP.
        int apngPlays = readApngPlayCount(body);
        if (apngPlays >= 0) {
            if (!opts.compressApng || !hasFfmpeg(opts)) return null;
            boolean usePalette = opts.apngPalette && (customRule == null || customRule.quality != PathRule.MODE_LOSSLESS);
            return tryCompressApng(body, apngPlays, usePalette, encKey, encrypted, header, opts);
        }

        // Check bounds first without decoding pixels
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(body, 0, body.length, bounds);
        int w = bounds.outWidth;
        int h = bounds.outHeight;
        if (w <= 0 || h <= 0 || Math.max(w, h) > 16383) return null;

        BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
        decodeOpts.inPreferredConfig = Bitmap.Config.ARGB_8888;
        Bitmap bmp = BitmapFactory.decodeByteArray(body, 0, body.length, decodeOpts);
        if (bmp == null) return null;

        try {
            byte[] best = null;
            boolean forceLossless;
            int lossyQ;
            if (customRule != null) {
                forceLossless = (customRule.quality == PathRule.MODE_LOSSLESS);
                lossyQ = customRule.quality;
            } else {
                boolean isHero = isHeroArtCategory(relPath);
                forceLossless = isLosslessCategory(relPath)
                        || (isHero && opts.heroQuality == PathRule.MODE_LOSSLESS)
                        || Math.max(w, h) <= 256 || ((long) w * h <= 65536L);
                lossyQ = isHero ? opts.heroQuality : opts.bgQuality;
            }

            byte[] lossless = encodeWebP(bmp, true, 100);
            best = lossless;

            if (!forceLossless) {
                byte[] lossy = encodeWebP(bmp, false, lossyQ);
                if (lossy != null && (best == null || lossy.length < best.length)) {
                    best = lossy;
                }
            }

            if (best == null || best.length >= body.length) return null;

            if (encrypted) {
                xorHeadInPlace(best, encKey);
                byte[] wrapped = new byte[16 + best.length];
                System.arraycopy(header, 0, wrapped, 0, 16);
                System.arraycopy(best, 0, wrapped, 16, best.length);
                return wrapped;
            }
            return best;
        } finally {
            bmp.recycle();
        }
    }

    @SuppressWarnings("deprecation")
    private static byte[] encodeWebP(Bitmap bmp, boolean lossless, int quality) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(65536);
        Bitmap.CompressFormat fmt;
        if (Build.VERSION.SDK_INT >= 30) {
            fmt = lossless ? Bitmap.CompressFormat.WEBP_LOSSLESS : Bitmap.CompressFormat.WEBP_LOSSY;
        } else {
            fmt = Bitmap.CompressFormat.WEBP;
        }
        int q = lossless ? 100 : Math.max(50, Math.min(100, quality));
        return bmp.compress(fmt, q, out) ? out.toByteArray() : null;
    }

    //---------------------------------------------------------- Audio & Video (ffmpeg)

    private static boolean hasFfmpeg(Options opts) {
        return opts.ffmpegBin != null && opts.ffmpegBin.isFile() && opts.tempDir != null;
    }

    private static boolean isAudioCandidate(String relPath) {
        String low = relPath.toLowerCase(Locale.ROOT);
        return low.endsWith(".rpgmvo") || low.endsWith(".ogg_") || low.endsWith(".ogg");
    }

    private static boolean isVideoCandidate(String relPath) {
        String low = relPath.toLowerCase(Locale.ROOT);
        return low.endsWith(".webm") || low.endsWith(".mp4");
    }

    private static boolean isAudioCategory(String cat) {
        String low = cat.toLowerCase(Locale.ROOT);
        return low.startsWith("audio/") || low.equals("charts");
    }

    private static String audioBitrateFor(String relPath) {
        String low = relPath.toLowerCase(Locale.ROOT);
        if (low.contains("audio/voice/")) return "48k";
        if (low.contains("audio/se/")) return "64k";
        if (low.contains("audio/bgs/")) return "80k";
        return "96k";
    }

    private static byte[] tryCompressAudio(byte[] raw, String relPath, byte[] encKey, Options opts) {
        if (raw == null || raw.length < 64) return null;

        boolean encrypted = startsWith(raw, RPGMV_MAGIC);
        byte[] header = null;
        byte[] body;
        if (encrypted) {
            if (encKey == null || encKey.length < 16) return null;
            header = new byte[16];
            System.arraycopy(raw, 0, header, 0, 16);
            body = new byte[raw.length - 16];
            System.arraycopy(raw, 16, body, 0, body.length);
            xorHeadInPlace(body, encKey);
        } else {
            body = raw;
        }

        if (!startsWith(body, OGG_MAGIC)) return null;
        // Skip if already Opus
        if (indexOfAscii(body, "OpusHead", Math.min(body.length, 512)) >= 0) return null;

        long[] loopTags = parseVorbisLoopTags(body); // [sampleRate, loopStart, loopLength]
        File inTmp = null;
        File outTmp = null;
        try {
            inTmp = File.createTempFile("in_", ".ogg", opts.tempDir);
            outTmp = File.createTempFile("out_", ".ogg", opts.tempDir);
            writeAllBytes(inTmp, body);

            List<String> cmd = new ArrayList<>();
            cmd.add(opts.ffmpegBin.getAbsolutePath());
            cmd.add("-y");
            cmd.add("-loglevel");
            cmd.add("error");
            cmd.add("-i");
            cmd.add(inTmp.getAbsolutePath());
            cmd.add("-vn");
            cmd.add("-c:a");
            cmd.add("libopus");
            cmd.add("-ar");
            cmd.add("48000");
            cmd.add("-b:a");
            cmd.add(audioBitrateFor(relPath));
            if (loopTags[0] > 0 && loopTags[1] >= 0) {
                long scaledStart = Math.round(loopTags[1] * 48000.0 / loopTags[0]);
                cmd.add("-metadata:s:a:0");
                cmd.add("LOOPSTART=" + scaledStart);
            }
            if (loopTags[0] > 0 && loopTags[2] > 0) {
                long scaledLen = Math.round(loopTags[2] * 48000.0 / loopTags[0]);
                cmd.add("-metadata:s:a:0");
                cmd.add("LOOPLENGTH=" + scaledLen);
            }
            cmd.add("-f");
            cmd.add("ogg");
            cmd.add(outTmp.getAbsolutePath());

            if (!runFfmpeg(cmd, opts) || !outTmp.isFile() || outTmp.length() == 0) return null;
            byte[] encoded = readAllBytes(outTmp);
            if (encoded.length >= body.length) return null;

            if (encrypted) {
                xorHeadInPlace(encoded, encKey);
                byte[] wrapped = new byte[16 + encoded.length];
                System.arraycopy(header, 0, wrapped, 0, 16);
                System.arraycopy(encoded, 0, wrapped, 16, encoded.length);
                return wrapped;
            }
            return encoded;
        } catch (Exception e) {
            return null;
        } finally {
            if (inTmp != null) inTmp.delete();
            if (outTmp != null) outTmp.delete();
        }
    }

    private static long tryCompressVideoInPlace(File videoFile, String relPath, Options opts) {
        if (!videoFile.isFile() || videoFile.length() < 512 * 1024) return videoFile.length();
        boolean isWebm = relPath.toLowerCase(Locale.ROOT).endsWith(".webm");
        File outTmp = null;
        try {
            outTmp = File.createTempFile("vid_", isWebm ? ".webm" : ".mp4", opts.tempDir);
            List<String> cmd = new ArrayList<>();
            cmd.add(opts.ffmpegBin.getAbsolutePath());
            cmd.add("-y");
            cmd.add("-loglevel");
            cmd.add("error");
            cmd.add("-i");
            cmd.add(videoFile.getAbsolutePath());
            cmd.add("-vf");
            cmd.add("scale='min(960,iw)':'min(540,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2");
            if (isWebm) {
                cmd.add("-c:v"); cmd.add("libvpx-vp9");
                cmd.add("-crf"); cmd.add("42");
                cmd.add("-b:v"); cmd.add("0");
                cmd.add("-deadline"); cmd.add("realtime");
                cmd.add("-cpu-used"); cmd.add("7");
                cmd.add("-row-mt"); cmd.add("1");
                cmd.add("-threads"); cmd.add("4");
                cmd.add("-c:a"); cmd.add("libopus");
                cmd.add("-b:a"); cmd.add("64k");
                cmd.add("-f"); cmd.add("webm");
            } else {
                cmd.add("-c:v"); cmd.add("libx264");
                cmd.add("-crf"); cmd.add("32");
                cmd.add("-preset"); cmd.add("veryfast");
                cmd.add("-pix_fmt"); cmd.add("yuv420p");
                cmd.add("-c:a"); cmd.add("aac");
                cmd.add("-b:a"); cmd.add("64k");
                cmd.add("-movflags"); cmd.add("+faststart");
                cmd.add("-f"); cmd.add("mp4");
            }
            cmd.add(outTmp.getAbsolutePath());

            if (!runFfmpeg(cmd, opts) || !outTmp.isFile() || outTmp.length() == 0) {
                return videoFile.length();
            }
            if (outTmp.length() < videoFile.length()) {
                long newLen = outTmp.length();
                try (InputStream in = new BufferedInputStream(new FileInputStream(outTmp), 65536);
                     BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(videoFile), 65536)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
                return newLen;
            }
            return videoFile.length();
        } catch (Exception e) {
            return videoFile.length();
        } finally {
            if (outTmp != null) outTmp.delete();
        }
    }

    private static boolean runFfmpeg(List<String> cmd, Options opts) {
        String ldPath = (opts.ffmpegBin != null && opts.ffmpegBin.getParent() != null)
                ? opts.ffmpegBin.getParent() : null;
        return runSimpleProcess(cmd, ldPath);
    }

    private static boolean runExtractWithProgress(List<String> cmd, String ldLibraryPath,
                                                  AtomicBoolean cancelled, ProgressListener listener) {
        Process proc = null;
        try {
            ProcessBuilder pb = new ProcessBuilder(cmd);
            if (ldLibraryPath != null) {
                pb.environment().put("LD_LIBRARY_PATH", ldLibraryPath);
            }
            pb.redirectErrorStream(true);
            proc = pb.start();
            Pattern pctPat = Pattern.compile("(\\d{1,3})%(?:\\s+(\\d+))?");
            int lastPct = -1;
            int lastFiles = -1;
            StringBuilder lineBuf = new StringBuilder();
            try (InputStream in = proc.getInputStream()) {
                byte[] buf = new byte[1024];
                int n;
                while ((n = in.read(buf)) > 0) {
                    if (cancelled.get()) {
                        proc.destroyForcibly();
                        return false;
                    }
                    for (int i = 0; i < n; i++) {
                        char ch = (char) (buf[i] & 0xFF);
                        if (ch == '\r' || ch == '\n') {
                            if (lineBuf.length() > 0) {
                                String line = lineBuf.toString().trim();
                                lineBuf.setLength(0);
                                Matcher m = pctPat.matcher(line);
                                if (m.find()) {
                                    int pct = Math.max(0, Math.min(100, Integer.parseInt(m.group(1))));
                                    int files = m.group(2) != null ? Integer.parseInt(m.group(2)) : -1;
                                    if (listener != null && (pct != lastPct || (files > 0 && files - lastFiles >= 250))) {
                                        lastPct = pct;
                                        if (files > 0) lastFiles = files;
                                        String detail = files > 0 ? (files + " files") : "";
                                        listener.onExtractProgress(pct, detail);
                                    }
                                }
                            }
                        } else if (lineBuf.length() < 200) {
                            lineBuf.append(ch);
                        }
                    }
                }
            }
            return proc.waitFor() == 0;
        } catch (Exception e) {
            if (proc != null) proc.destroyForcibly();
            return false;
        }
    }

    private static boolean runSimpleProcess(List<String> cmd, String ldLibraryPath) {
        try {
            ProcessBuilder pb = new ProcessBuilder(cmd);
            if (ldLibraryPath != null) {
                pb.environment().put("LD_LIBRARY_PATH", ldLibraryPath);
            }
            pb.redirectErrorStream(true);
            Process proc = pb.start();
            try (InputStream in = proc.getInputStream()) {
                byte[] buf = new byte[4096];
                while (in.read(buf) > 0) { /* drain */ }
            }
            return proc.waitFor() == 0;
        } catch (Exception e) {
            return false;
        }
    }

    private static byte[] runProcessCapture(List<String> cmd) throws IOException {
        ProcessBuilder pb = new ProcessBuilder(cmd);
        if (!cmd.isEmpty()) {
            File bin = new File(cmd.get(0));
            if (bin.getParent() != null) {
                pb.environment().put("LD_LIBRARY_PATH", bin.getParent());
            }
        }
        Process proc = pb.start();
        final ByteArrayOutputStream err = new ByteArrayOutputStream(1024);
        Thread errReader = new Thread(() -> {
            try (InputStream es = proc.getErrorStream()) {
                byte[] buf = new byte[4096];
                int n;
                while ((n = es.read(buf)) > 0) err.write(buf, 0, n);
            } catch (IOException ignored) {
            }
        });
        errReader.start();
        ByteArrayOutputStream out = new ByteArrayOutputStream(65536);
        try (InputStream in = proc.getInputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
        int code;
        try {
            code = proc.waitFor();
            errReader.join(2000);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException("Process interrupted");
        }
        if (code != 0) {
            String errMsg = new String(err.toByteArray(), StandardCharsets.UTF_8).trim();
            throw new IOException("7-Zip exit " + code + (errMsg.isEmpty() ? "" : ": " + errMsg));
        }
        return out.toByteArray();
    }

    private static void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) deleteRecursive(c);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    /** Parse Vorbis sample rate and LOOPSTART / LOOPLENGTH comments from an Ogg Vorbis header. */
    private static long[] parseVorbisLoopTags(byte[] data) {
        long sampleRate = 0;
        long loopStart = -1;
        long loopLength = -1;
        int limit = Math.min(data.length - 16, 65536);
        for (int i = 0; i < limit; i++) {
            // Identification header: 0x01 + "vorbis"
            if (sampleRate == 0 && data[i] == 0x01 && matchesAscii(data, i + 1, "vorbis") && i + 16 <= data.length) {
                sampleRate = readUInt32LE(data, i + 12);
            }
            // Comment header: 0x03 + "vorbis"
            if (data[i] == 0x03 && matchesAscii(data, i + 1, "vorbis")) {
                int at = i + 7;
                if (at + 4 > data.length) break;
                int vendorLen = (int) readUInt32LE(data, at);
                at += 4 + Math.max(0, vendorLen);
                if (at + 4 > data.length) break;
                int count = (int) Math.min(readUInt32LE(data, at), 256);
                at += 4;
                for (int c = 0; c < count && at + 4 <= data.length; c++) {
                    int len = (int) readUInt32LE(data, at);
                    at += 4;
                    if (len < 0 || at + len > data.length) break;
                    if (len <= 64) {
                        String s = new String(data, at, len, StandardCharsets.US_ASCII);
                        int eq = s.indexOf('=');
                        if (eq > 0) {
                            String k = s.substring(0, eq).toUpperCase(Locale.ROOT);
                            String v = s.substring(eq + 1).trim();
                            try {
                                if ("LOOPSTART".equals(k)) loopStart = Long.parseLong(v);
                                else if ("LOOPLENGTH".equals(k)) loopLength = Long.parseLong(v);
                            } catch (NumberFormatException ignored) {
                            }
                        }
                    }
                    at += len;
                }
                break;
            }
        }
        return new long[]{sampleRate, loopStart, loopLength};
    }

    private static boolean matchesAscii(byte[] data, int off, String ascii) {
        if (off + ascii.length() > data.length) return false;
        for (int i = 0; i < ascii.length(); i++) {
            if ((data[off + i] & 0xFF) != ascii.charAt(i)) return false;
        }
        return true;
    }

    private static int indexOfAscii(byte[] data, String ascii, int limit) {
        int end = Math.min(limit, data.length) - ascii.length();
        for (int i = 0; i <= end; i++) {
            if (matchesAscii(data, i, ascii)) return i;
        }
        return -1;
    }

    private static long readUInt32LE(byte[] data, int off) {
        return ((long) (data[off] & 0xFF))
                | (((long) (data[off + 1] & 0xFF)) << 8)
                | (((long) (data[off + 2] & 0xFF)) << 16)
                | (((long) (data[off + 3] & 0xFF)) << 24);
    }

    //---------------------------------------------------------- classification

    public static PathRule matchPathRule(String relPath, Options opts) {
        if (relPath == null || opts == null || opts.pathRules == null || opts.pathRules.isEmpty()) {
            return null;
        }
        String relLow = relPath.replace('\\', '/').toLowerCase(Locale.ROOT);
        while (relLow.startsWith("/")) relLow = relLow.substring(1);
        PathRule best = null;
        int bestLen = -1;
        for (PathRule r : opts.pathRules) {
            if (r == null || r.pattern.isEmpty()) continue;
            String pat = r.pattern.toLowerCase(Locale.ROOT);
            boolean matches = relLow.equals(pat)
                    || relLow.startsWith(pat + "/")
                    || ("/" + relLow + "/").contains("/" + pat + "/")
                    || relLow.contains(pat);
            if (matches && pat.length() > bestLen) {
                best = r;
                bestLen = pat.length();
            }
        }
        return best;
    }

    /**
     * Returns top-level image folders found in a scanned game (2 path segments deep,
     * e.g. "img/pictures", "img/parallaxes", "img/karryn"), sorted by total size descending.
     * Overrides on a top-level folder automatically apply to all nested child folders.
     */
    public static List<FolderSummary> listImageFolders(GameScan scan) {
        Map<String, long[]> map = new LinkedHashMap<>(); // path -> [count, bytes]
        if (scan == null || scan.entries == null) return Collections.emptyList();
        for (EntryRef ref : scan.entries) {
            if (!isImageCandidate(ref.relPath)) continue;
            String[] parts = ref.relPath.split("/");
            if (parts.length < 2) continue;
            // Top-level image folder (e.g. img/pictures); counts and overrides include child folders
            String d2 = parts[0] + "/" + parts[1];
            long[] st2 = map.computeIfAbsent(d2, k -> new long[2]);
            st2[0]++;
            st2[1] += ref.size;
        }
        List<FolderSummary> out = new ArrayList<>();
        for (Map.Entry<String, long[]> e : map.entrySet()) {
            out.add(new FolderSummary(e.getKey(), (int) e.getValue()[0], e.getValue()[1]));
        }
        out.sort((a, b) -> Long.compare(b.totalBytes, a.totalBytes));
        return out;
    }

    /**
     * Decodes up to maxThumbs random image thumbnails from a folder (supporting extracted folders,
     * .zip archives, AND .7z/.rar archives via lib7zz.so, plus RPGMV decryption).
     */
    public static List<Bitmap> sampleFolderThumbnails(GameScan scan, String folderPath, int maxThumbs, int thumbPx, File sevenZipBin) {
        List<Bitmap> out = new ArrayList<>();
        if (scan == null || folderPath == null || folderPath.isEmpty()) return out;
        String prefix = folderPath.replace('\\', '/').toLowerCase(Locale.ROOT);
        while (prefix.startsWith("/")) prefix = prefix.substring(1);
        while (prefix.endsWith("/")) prefix = prefix.substring(0, prefix.length() - 1);

        List<EntryRef> matches = new ArrayList<>();
        for (EntryRef ref : scan.entries) {
            if (!isImageCandidate(ref.relPath)) continue;
            String low = ref.relPath.replace('\\', '/').toLowerCase(Locale.ROOT);
            if (low.startsWith(prefix + "/") || low.contains("/" + prefix + "/") || low.contains(prefix)) {
                matches.add(ref);
            }
        }
        if (matches.isEmpty()) return out;
        Collections.shuffle(matches);

        ZipFile zf = null;
        try {
            if (scan.isZip) zf = new ZipFile(scan.inputFile);
            int tried = 0;
            int maxTries = scan.is7zOrRar ? maxThumbs : (maxThumbs * 3);
            for (EntryRef ref : matches) {
                if (out.size() >= maxThumbs || tried >= maxTries) break;
                tried++;
                try {
                    byte[] raw;
                    if (scan.is7zOrRar) {
                        if (sevenZipBin == null || !sevenZipBin.isFile() || ref.zipEntryName == null) break;
                        List<String> cmd = new ArrayList<>();
                        cmd.add(sevenZipBin.getAbsolutePath());
                        cmd.add("e");
                        cmd.add("-so");
                        cmd.add("-bd");
                        cmd.add("-y");
                        cmd.add(scan.inputFile.getAbsolutePath());
                        cmd.add(ref.zipEntryName);
                        raw = runProcessCapture(cmd);
                    } else {
                        raw = readEntry(ref, zf);
                    }
                    if (raw == null || raw.length < 32) continue;
                    byte[] body = raw;
                    if (startsWith(raw, RPGMV_MAGIC)) {
                        if (scan.encryptionKey == null || scan.encryptionKey.length < 16) continue;
                        body = new byte[raw.length - 16];
                        System.arraycopy(raw, 16, body, 0, body.length);
                        xorHeadInPlace(body, scan.encryptionKey);
                    }
                    BitmapFactory.Options bo = new BitmapFactory.Options();
                    bo.inJustDecodeBounds = true;
                    BitmapFactory.decodeByteArray(body, 0, body.length, bo);
                    if (bo.outWidth <= 0 || bo.outHeight <= 0) continue;

                    int sample = 1;
                    int maxDim = Math.max(bo.outWidth, bo.outHeight);
                    while (maxDim / (sample * 2) >= thumbPx) sample *= 2;

                    BitmapFactory.Options dec = new BitmapFactory.Options();
                    dec.inSampleSize = sample;
                    dec.inPreferredConfig = Bitmap.Config.RGB_565;
                    Bitmap bmp = BitmapFactory.decodeByteArray(body, 0, body.length, dec);
                    if (bmp != null) out.add(bmp);
                } catch (Throwable ignored) {
                }
            }
        } catch (IOException ignored) {
        } finally {
            if (zf != null) {
                try { zf.close(); } catch (IOException ignored) {}
            }
        }
        return out;
    }

    private static String categoryOf(String relPath) {
        String low = relPath.toLowerCase(Locale.ROOT);
        String[] parts = relPath.split("/");
        if (parts.length >= 2 && parts[0].equalsIgnoreCase("img")) {
            if (parts.length >= 3 && parts[1].equalsIgnoreCase("pictures") && parts[2].equalsIgnoreCase("cg")) {
                return "img/pictures/CG";
            }
            return "img/" + parts[1];
        }
        if (parts.length >= 2 && parts[0].equalsIgnoreCase("audio")) {
            return "audio/" + parts[1];
        }
        if (low.startsWith("movies/")) return "movies";
        return parts[0];
    }

    private static boolean isLosslessCategory(String relPath) {
        String low = "/" + relPath.toLowerCase(Locale.ROOT);
        for (String k : LOSSLESS_KEYWORDS) {
            if (low.contains(k)) return true;
        }
        return false;
    }

    private static boolean isHeroArtCategory(String relPath) {
        String low = "/" + relPath.toLowerCase(Locale.ROOT);
        for (String k : HERO_ART_KEYWORDS) {
            if (low.contains(k)) return true;
        }
        return false;
    }

    private static String tierLabel(String cat, Options opts) {
        String low = "/" + cat.toLowerCase(Locale.ROOT) + "/";
        if (isAudioCategory(cat)) return opts.compressAudio ? "Opus" : "copy";
        if (cat.equalsIgnoreCase("movies")) return opts.compressVideo ? "540p" : "copy";
        if (!low.startsWith("/img/")) return "copy";
        if (isLosslessCategory(cat)) return "lossless";
        if (isHeroArtCategory(cat)) return opts.heroQuality == PathRule.MODE_LOSSLESS ? "lossless" : ("Q" + opts.heroQuality);
        return "Q" + opts.bgQuality;
    }

    //---------------------------------------------------------- I/O helpers

    private static byte[] readEntry(EntryRef ref, ZipFile zf) throws IOException {
        if (ref.diskFile != null) return readAllBytes(ref.diskFile);
        return readZipEntry(zf, zf.getEntry(ref.zipEntryName));
    }

    private static long copyEntry(EntryRef ref, ZipFile zf, File dst) throws IOException {
        try (InputStream in = ref.diskFile != null
                ? new BufferedInputStream(new FileInputStream(ref.diskFile), 32768)
                : new BufferedInputStream(zf.getInputStream(zf.getEntry(ref.zipEntryName)), 32768);
             BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(dst), 32768)) {
            byte[] buf = new byte[32768];
            long total = 0;
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                total += n;
            }
            return total;
        }
    }

    private static byte[] readAllBytes(File file) throws IOException {
        try (InputStream in = new BufferedInputStream(new FileInputStream(file), 32768)) {
            return readStream(in, (int) Math.min(file.length(), 16 * 1024 * 1024));
        }
    }

    private static byte[] readZipEntry(ZipFile zf, ZipEntry entry) throws IOException {
        try (InputStream in = new BufferedInputStream(zf.getInputStream(entry), 32768)) {
            return readStream(in, (int) Math.max(4096, Math.min(entry.getSize(), 16 * 1024 * 1024)));
        }
    }

    private static byte[] readStream(InputStream in, int initialCap) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream(Math.max(4096, initialCap));
        byte[] buf = new byte[32768];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        return out.toByteArray();
    }

    private static void writeAllBytes(File file, byte[] data) throws IOException {
        try (BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(file), 32768)) {
            out.write(data);
        }
    }

    private static void writeAllBytesAtomic(File target, File tmpFile, byte[] data) throws IOException {
        writeAllBytes(tmpFile, data);
        moveIntoPlace(tmpFile, target);
    }

    private static void moveIntoPlace(File tmpFile, File target) throws IOException {
        if (target.exists()) {
            //noinspection ResultOfMethodCallIgnored
            target.delete();
        }
        if (!tmpFile.renameTo(target)) {
            try (InputStream in = new BufferedInputStream(new FileInputStream(tmpFile), 32768);
                 BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(target), 32768)) {
                byte[] buf = new byte[32768];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            //noinspection ResultOfMethodCallIgnored
            tmpFile.delete();
        }
    }

    private static String computeResumeSignature(GameScan scan, Options opts) {
        StringBuilder sb = new StringBuilder();
        sb.append("v1|");
        sb.append(scan.inputFile.getAbsolutePath()).append('|');
        sb.append(scan.inputFile.length()).append('|');
        sb.append(opts.heroQuality).append('|');
        sb.append(opts.bgQuality).append('|');
        sb.append(opts.apngPalette).append('|');
        sb.append(opts.compressAudio).append('|');
        sb.append(opts.compressVideo).append('|');
        if (opts.pathRules != null && !opts.pathRules.isEmpty()) {
            List<String> rules = new ArrayList<>();
            for (PathRule r : opts.pathRules) {
                if (r != null && !r.pattern.isEmpty()) {
                    rules.add(r.pattern.toLowerCase(Locale.ROOT) + "=" + r.quality);
                }
            }
            Collections.sort(rules);
            for (String r : rules) sb.append(r).append(';');
        }
        return sb.toString();
    }

    private static String[] parseSystemJson(byte[] bytes) {
        String title = "RPG Maker Game";
        String key = null;
        try {
            String s = new String(bytes, StandardCharsets.UTF_8);
            if (s.startsWith("\uFEFF")) s = s.substring(1);
            JSONObject obj = new JSONObject(s);
            title = obj.optString("gameTitle", title);
            String k = obj.optString("encryptionKey", "");
            if (k.length() >= 32) key = k;
        } catch (Exception ignored) {
        }
        return new String[]{title, key};
    }

    private static byte[] hexToBytes(String hex) {
        if (hex == null || hex.length() < 32) return null;
        byte[] out = new byte[16];
        for (int i = 0; i < 16; i++) {
            out[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        }
        return out;
    }

    private static boolean startsWith(byte[] data, byte[] prefix) {
        if (data.length < prefix.length) return false;
        for (int i = 0; i < prefix.length; i++) {
            if (data[i] != prefix[i]) return false;
        }
        return true;
    }

    private static void xorHeadInPlace(byte[] data, byte[] key) {
        int n = Math.min(16, data.length);
        for (int i = 0; i < n; i++) {
            data[i] ^= key[i];
        }
    }
}
