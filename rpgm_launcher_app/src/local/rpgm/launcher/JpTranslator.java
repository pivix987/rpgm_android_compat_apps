package local.rpgm.launcher;

import android.content.res.AssetManager;
import android.os.Environment;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.GZIPInputStream;

/**
 * 100% offline Japanese -> English translator for RPG Maker cheat labels
 * (items, weapons, armors, switches, variables, map names, event names).
 *
 * Uses bundled assets/jp_dict.tsv.gz (EDRDG JMdict + curated RPGM/slang glossary),
 * optional /sdcard/RPGMFastPlay/custom_dict.tsv user overrides, a greedy longest-match
 * compound segmenter, and a Katakana -> Romaji fallback for names/loanwords.
 */
public class JpTranslator {

    private static volatile JpTranslator INSTANCE = null;
    private static final int MAX_KEY_LEN = 12;

    private final Map<String, String> dict;

    private JpTranslator(Map<String, String> dict) {
        this.dict = dict;
    }

    public static JpTranslator getInstance(AssetManager assets) {
        JpTranslator inst = INSTANCE;
        if (inst != null) return inst;
        synchronized (JpTranslator.class) {
            if (INSTANCE != null) return INSTANCE;
            Map<String, String> map = new HashMap<>(400000);
            loadGzipAsset(assets, "jp_dict.tsv.gz", map);
            loadCustomGlossary(map);
            INSTANCE = new JpTranslator(map);
            return INSTANCE;
        }
    }

    private static void loadGzipAsset(AssetManager assets, String name, Map<String, String> out) {
        try (InputStream raw = assets.open(name);
             GZIPInputStream gz = new GZIPInputStream(raw, 32768);
             BufferedReader r = new BufferedReader(new InputStreamReader(gz, StandardCharsets.UTF_8), 32768)) {
            String line;
            while ((line = r.readLine()) != null) {
                int tab = line.indexOf('\t');
                if (tab > 0 && tab < line.length() - 1) {
                    out.put(line.substring(0, tab), line.substring(tab + 1));
                }
            }
        } catch (Exception ignored) {
        }
    }

    private static void loadCustomGlossary(Map<String, String> out) {
        try {
            File custom = new File(new File(Environment.getExternalStorageDirectory(), "RPGMFastPlay"), "custom_dict.tsv");
            if (!custom.isFile()) return;
            try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(custom), StandardCharsets.UTF_8))) {
                String line;
                while ((line = r.readLine()) != null) {
                    line = line.trim();
                    if (line.isEmpty() || line.startsWith("#")) continue;
                    int sep = line.indexOf('\t');
                    if (sep < 0) sep = line.indexOf('=');
                    if (sep > 0 && sep < line.length() - 1) {
                        out.put(line.substring(0, sep).trim(), line.substring(sep + 1).trim());
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }

    public static boolean containsJapanese(String s) {
        if (s == null || s.isEmpty()) return false;
        for (int i = 0; i < s.length(); i++) {
            if (isJpChar(s.charAt(i))) return true;
        }
        return false;
    }

    private static boolean isJpChar(char c) {
        return (c >= '\u3040' && c <= '\u30ff')   // Hiragana + Katakana
                || (c >= '\u4e00' && c <= '\u9fff') // CJK Unified Ideographs
                || (c >= '\u3400' && c <= '\u4dbf') // CJK Extension A
                || c == '\u3005';                   // 々 iteration mark
    }

    private static boolean isKatakana(char c) {
        return (c >= '\u30a0' && c <= '\u30ff') || c == '\u30fc';
    }

    public String translate(String input) {
        if (input == null || input.isEmpty() || dict.isEmpty() || !containsJapanese(input)) {
            return input == null ? "" : input;
        }
        String trimmed = input.trim();
        String exact = dict.get(trimmed);
        if (exact != null) return exact;

        StringBuilder out = new StringBuilder(trimmed.length() * 2);
        int n = trimmed.length();
        int i = 0;
        while (i < n) {
            char c = trimmed.charAt(i);
            if (!isJpChar(c)) {
                // Normalize common Japanese/dev separators cleanly
                if (c == '_' || c == '　') {
                    appendSpace(out);
                } else if (c == '：' || c == ':') {
                    appendToken(out, ":");
                } else if (c == '／' || c == '/') {
                    appendToken(out, "/");
                } else if (c == '【' || c == '「' || c == '『' || c == '（') {
                    appendSpace(out);
                    out.append('[');
                } else if (c == '】' || c == '」' || c == '』' || c == '）') {
                    out.append(']');
                    appendSpace(out);
                } else {
                    out.append(c);
                }
                i++;
                continue;
            }

            // Katakana run: check full run (and greedy prefix >= 2) in dict, else transliterate whole run to Romaji
            if (isKatakana(c)) {
                int start = i;
                while (i < n && isKatakana(trimmed.charAt(i))) i++;
                String kata = trimmed.substring(start, i);
                String fullHit = dict.get(kata);
                if (fullHit != null) {
                    appendToken(out, fullHit);
                } else {
                    appendToken(out, katakanaToRomaji(kata));
                }
                continue;
            }

            // Greedy longest-match against JMdict + slang glossary
            int maxLen = Math.min(MAX_KEY_LEN, n - i);
            String hit = null;
            int hitLen = 0;
            for (int len = maxLen; len >= 1; len--) {
                String sub = trimmed.substring(i, i + len);
                String val = dict.get(sub);
                if (val != null) {
                    hit = val;
                    hitLen = len;
                    break;
                }
            }

            if (hit != null) {
                appendToken(out, hit);
                i += hitLen;
                continue;
            }

            // Common single-char Japanese particles inside compound names
            if (c == 'の') {
                appendToken(out, "of");
            } else if (c == 'と') {
                appendToken(out, "&");
            } else if (c == 'や') {
                appendToken(out, "/");
            } else if (c == 'は' || c == 'が' || c == 'を' || c == 'に' || c == 'で' || c == 'へ' || c == 'も' || c == 'な') {
                appendSpace(out);
            } else {
                // Unknown single kanji/kana: keep as-is
                out.append(c);
            }
            i++;
        }

        return out.toString().replaceAll("\\s+", " ").replaceAll("\\[\\s+", "[").replaceAll("\\s+\\]", "]").trim();
    }

    private static void appendSpace(StringBuilder sb) {
        int len = sb.length();
        if (len > 0 && sb.charAt(len - 1) != ' ' && sb.charAt(len - 1) != '[') {
            sb.append(' ');
        }
    }

    private static void appendToken(StringBuilder sb, String tok) {
        if (tok == null || tok.isEmpty()) return;
        appendSpace(sb);
        sb.append(tok);
    }

    //---------------------------------------------------------- Katakana -> Romaji

    private static final Map<String, String> KATA_MAP = buildKataMap();

    private static Map<String, String> buildKataMap() {
        Map<String, String> m = new HashMap<>();
        String[][] pairs = {
                {"キャ","kya"},{"キュ","kyu"},{"キョ","kyo"},{"シャ","sha"},{"シュ","shu"},{"ショ","sho"},
                {"チャ","cha"},{"チュ","chu"},{"チョ","cho"},{"ニャ","nya"},{"ニュ","nyu"},{"ニョ","nyo"},
                {"ヒャ","hya"},{"ヒュ","hyu"},{"ヒョ","hyo"},{"ミャ","mya"},{"ミュ","myu"},{"ミョ","myo"},
                {"リャ","rya"},{"リュ","ryu"},{"リョ","ryo"},{"ギャ","gya"},{"ギュ","gyu"},{"ギョ","gyo"},
                {"ジャ","ja"},{"ジュ","ju"},{"ジョ","jo"},{"ビャ","bya"},{"ビュ","byu"},{"ビョ","byo"},
                {"ピャ","pya"},{"ピュ","pyu"},{"ピョ","pyo"},{"ファ","fa"},{"フィ","fi"},{"フェ","fe"},{"フォ","fo"},
                {"ティ","ti"},{"ディ","di"},{"トゥ","tu"},{"ドゥ","du"},{"ウィ","wi"},{"ウェ","we"},{"ウォ","wo"},
                {"ヴァ","va"},{"ヴィ","vi"},{"ヴ","vu"},{"ヴェ","ve"},{"ヴォ","vo"},{"チェ","che"},{"シェ","she"},{"ジェ","je"},
                {"ア","a"},{"イ","i"},{"ウ","u"},{"エ","e"},{"オ","o"},
                {"カ","ka"},{"キ","ki"},{"ク","ku"},{"ケ","ke"},{"コ","ko"},
                {"サ","sa"},{"シ","shi"},{"ス","su"},{"セ","se"},{"ソ","so"},
                {"タ","ta"},{"チ","chi"},{"ツ","tsu"},{"テ","te"},{"ト","to"},
                {"ナ","na"},{"ニ","ni"},{"ヌ","nu"},{"ネ","ne"},{"ノ","no"},
                {"ハ","ha"},{"ヒ","hi"},{"フ","fu"},{"ヘ","he"},{"ホ","ho"},
                {"マ","ma"},{"ミ","mi"},{"ム","mu"},{"メ","me"},{"モ","mo"},
                {"ヤ","ya"},{"ユ","yu"},{"ヨ","yo"},
                {"ラ","ra"},{"リ","ri"},{"ル","ru"},{"レ","re"},{"ロ","ro"},
                {"ワ","wa"},{"ヲ","wo"},{"ン","n"},
                {"ガ","ga"},{"ギ","gi"},{"グ","gu"},{"ゲ","ge"},{"ゴ","go"},
                {"ザ","za"},{"ジ","ji"},{"ズ","zu"},{"ゼ","ze"},{"ゾ","zo"},
                {"ダ","da"},{"ヂ","ji"},{"ヅ","zu"},{"デ","de"},{"ド","do"},
                {"バ","ba"},{"ビ","bi"},{"ブ","bu"},{"ベ","be"},{"ボ","bo"},
                {"パ","pa"},{"ピ","pi"},{"プ","pu"},{"ペ","pe"},{"ポ","po"},
                {"ァ","a"},{"ィ","i"},{"ゥ","u"},{"ェ","e"},{"ォ","o"},
                {"ャ","ya"},{"ュ","yu"},{"ョ","yo"}
        };
        for (String[] p : pairs) m.put(p[0], p[1]);
        return m;
    }

    private static String katakanaToRomaji(String kata) {
        StringBuilder sb = new StringBuilder();
        int n = kata.length();
        boolean geminate = false;
        for (int i = 0; i < n; ) {
            char ch = kata.charAt(i);
            if (ch == 'ッ') {
                geminate = true;
                i++;
                continue;
            }
            if (ch == 'ー') {
                if (sb.length() > 0) {
                    char prev = sb.charAt(sb.length() - 1);
                    if ("aeiou".indexOf(prev) >= 0) sb.append(prev);
                }
                i++;
                continue;
            }
            String syl = null;
            if (i + 1 < n) {
                syl = KATA_MAP.get(kata.substring(i, i + 2));
                if (syl != null) i += 2;
            }
            if (syl == null) {
                syl = KATA_MAP.get(kata.substring(i, i + 1));
                i++;
            }
            if (syl != null) {
                if (geminate && syl.length() > 0) {
                    sb.append(syl.charAt(0));
                    geminate = false;
                }
                sb.append(syl);
            } else {
                geminate = false;
            }
        }
        if (sb.length() == 0) return kata;
        sb.setCharAt(0, Character.toUpperCase(sb.charAt(0)));
        return sb.toString();
    }
}
