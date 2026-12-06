"""Build compact offline JP->EN dictionary (assets/jp_dict.tsv.gz) from EDRDG JMdict + jp_slang.tsv.

Downloads the official EDRDG JMdict_e.gz (English-only JMdict, CC BY-SA 4.0),
extracts concise 1-2 word glosses per kanji/kana entry, merges assets/jp_slang.tsv
(which takes highest priority), and writes assets/jp_dict.tsv.gz (~2-3 MB).

Usage (Python 3 stdlib only):
    python build_jp_dict.py
"""
import gzip
import os
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, 'assets')
SLANG_PATH = os.path.join(ASSETS, 'jp_slang.tsv')
OUT_PATH = os.path.join(ASSETS, 'jp_dict.tsv.gz')
JMDICT_URL = 'http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz'
CACHE_XML_GZ = os.path.join(HERE, 'build_work', 'JMdict_e.gz')

PARENS_RE = re.compile(r'\s*\([^)]*\)')
TO_PREFIX_RE = re.compile(r'^to\s+', re.IGNORECASE)


def clean_gloss(g):
    g = PARENS_RE.sub('', g).strip()
    g = TO_PREFIX_RE.sub('', g).strip()
    # Keep gloss concise for cheat menu labels
    if len(g) > 28:
        parts = re.split(r'[,;/]', g)
        g = parts[0].strip()[:28].rstrip()
    return g


def load_slang():
    slang = {}
    if not os.path.isfile(SLANG_PATH):
        return slang
    with open(SLANG_PATH, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            parts = line.split('\t', 1)
            if len(parts) == 2 and parts[0] and parts[1]:
                slang[parts[0]] = parts[1]
    return slang


def download_jmdict():
    os.makedirs(os.path.dirname(CACHE_XML_GZ), exist_ok=True)
    if os.path.isfile(CACHE_XML_GZ) and os.path.getsize(CACHE_XML_GZ) > 5 * 1024 * 1024:
        print(f'Using cached {CACHE_XML_GZ}')
        return
    print(f'Downloading {JMDICT_URL} ...')
    req = urllib.request.Request(JMDICT_URL, headers={'User-Agent': 'RPGMFastPlay-DictBuilder/1.0'})
    with urllib.request.urlopen(req, timeout=180) as resp, open(CACHE_XML_GZ, 'wb') as out:
        while True:
            chunk = resp.read(65536)
            if not chunk:
                break
            out.write(chunk)
    print(f'Downloaded {os.path.getsize(CACHE_XML_GZ) / (1024 * 1024):.2f} MB')


def parse_jmdict():
    """Stream-parse JMdict_e.gz into {jp_term: concise_english}."""
    entries = {}
    # Track priority so common words (ichi1/news1/spec1/gai1) win over rare homographs
    prios = {}

    with gzip.open(CACHE_XML_GZ, 'rb') as gz:
        context = ET.iterparse(gz, events=('end',))
        for _, elem in context:
            if elem.tag != 'entry':
                continue
            kebs = []
            rebs = []
            prio = 0
            for k_ele in elem.findall('k_ele'):
                keb = k_ele.findtext('keb')
                if keb:
                    kebs.append(keb)
                if k_ele.findall('ke_pri'):
                    prio = 2
            for r_ele in elem.findall('r_ele'):
                reb = r_ele.findtext('reb')
                if reb:
                    rebs.append(reb)
                if r_ele.findall('re_pri'):
                    prio = max(prio, 1)

            glosses = []
            for sense in elem.findall('sense'):
                for g in sense.findall('gloss'):
                    if g.text:
                        cg = clean_gloss(g.text)
                        if cg and cg.lower() not in (x.lower() for x in glosses):
                            glosses.append(cg)
                            if len(glosses) >= 1:
                                break
                if glosses:
                    break

            if glosses:
                en = glosses[0]
                # Title-case first letter for clean cheat labels
                if en:
                    en = en[0].upper() + en[1:]
                # Prefer kanji forms; include kana readings (especially katakana or kana-only words)
                for k in kebs:
                    if len(k) <= 12 and (k not in entries or prio > prios.get(k, -1)):
                        entries[k] = en
                        prios[k] = prio
                for r in rebs:
                    # Skip 1-char kana to avoid noisy single-kana over-matching (e.g. リ -> Re- inside names)
                    if len(r) == 1 and ('\u3040' <= r <= '\u30ff'):
                        continue
                    # For words with kanji, only keep katakana or high-priority kana readings
                    is_kata = all('\u30a0' <= ch <= '\u30ff' or ch == 'ー' for ch in r)
                    if (not kebs or is_kata or prio >= 1) and len(r) <= 14:
                        if r not in entries or prio > prios.get(r, -1):
                            entries[r] = en
                            prios[r] = prio

            elem.clear()

    return entries


def main():
    download_jmdict()
    print('Parsing JMdict_e.gz ...')
    entries = parse_jmdict()
    print(f'Extracted {len(entries):,} JMdict terms')

    slang = load_slang()
    entries.update(slang)
    print(f'Merged {len(slang):,} curated RPGM/slang overrides -> {len(entries):,} total entries')

    os.makedirs(ASSETS, exist_ok=True)
    with gzip.open(OUT_PATH, 'wt', encoding='utf-8', compresslevel=9) as out:
        for jp in sorted(entries.keys()):
            en = entries[jp].replace('\t', ' ').replace('\n', ' ').strip()
            if jp and en:
                out.write(f'{jp}\t{en}\n')

    sz_kb = os.path.getsize(OUT_PATH) / 1024
    print(f'Wrote {OUT_PATH} ({sz_kb:.1f} KB)')


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print(f'Error: {e}', file=sys.stderr)
        sys.exit(1)
