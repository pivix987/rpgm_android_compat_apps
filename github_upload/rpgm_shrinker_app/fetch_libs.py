"""Download prebuilt Android arm64-v8a native binaries into libs/arm64-v8a/.

Uses only the Python 3 standard library. Run once before build_app.py:
    python fetch_libs.py
"""
import io
import lzma
import os
import sys
import tarfile
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, 'libs', 'arm64-v8a')

FFMPEG_URL = 'https://github.com/Tyrrrz/FFmpegBin/releases/latest/download/ffmpeg-android-arm64.zip'
FBJNI_URL = 'https://repo1.maven.org/maven2/com/facebook/fbjni/fbjni/0.6.0/fbjni-0.6.0.aar'
SEVENZIP_DEB_URL = 'https://packages.termux.dev/apt/termux-main/pool/main/7/7zip/7zip_26.06_aarch64.deb'


def download(url):
    print(f'Downloading {url} ...')
    req = urllib.request.Request(url, headers={'User-Agent': 'RPGMShrinker-fetch_libs/1.0'})
    with urllib.request.urlopen(req, timeout=120) as resp:
        return resp.read()


def extract_deb_member(deb_bytes, target_suffix):
    """Minimal pure-Python Debian .deb (ar + data.tar.xz/gz/zst) extractor."""
    if not deb_bytes.startswith(b'!<arch>\n'):
        raise ValueError('Not a valid .deb (ar) archive')
    pos = 8
    while pos + 60 <= len(deb_bytes):
        header = deb_bytes[pos:pos + 60]
        name = header[0:16].decode('ascii', errors='ignore').strip().rstrip('/')
        size = int(header[48:58].decode('ascii').strip())
        pos += 60
        payload = deb_bytes[pos:pos + size]
        pos += size + (size % 2)  # 2-byte alignment
        if name.startswith('data.tar'):
            if name.endswith('.xz'):
                tar_bytes = lzma.decompress(payload)
                mode = 'r:'
            else:
                tar_bytes = payload
                mode = 'r:*'
            with tarfile.open(fileobj=io.BytesIO(tar_bytes), mode=mode) as tf:
                for m in tf.getmembers():
                    if m.isfile() and m.name.endswith(target_suffix):
                        return tf.extractfile(m).read()
    raise FileNotFoundError(f'Member ending with {target_suffix} not found in .deb')


def main():
    os.makedirs(OUT_DIR, exist_ok=True)

    # 1. FFmpeg (libffmpeg.so)
    ffmpeg_out = os.path.join(OUT_DIR, 'libffmpeg.so')
    if os.path.isfile(ffmpeg_out):
        print(f'Already exists: {ffmpeg_out}')
    else:
        raw = download(FFMPEG_URL)
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            match = next((n for n in z.namelist() if os.path.basename(n) == 'ffmpeg'), None)
            if not match:
                raise RuntimeError('ffmpeg binary not found in zip')
            with open(ffmpeg_out, 'wb') as f:
                f.write(z.read(match))
        print(f'Saved {ffmpeg_out} ({os.path.getsize(ffmpeg_out) / (1024 * 1024):.1f} MB)')

    # 2. libc++_shared.so
    libcpp_out = os.path.join(OUT_DIR, 'libc++_shared.so')
    if os.path.isfile(libcpp_out):
        print(f'Already exists: {libcpp_out}')
    else:
        raw = download(FBJNI_URL)
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            with open(libcpp_out, 'wb') as f:
                f.write(z.read('jni/arm64-v8a/libc++_shared.so'))
        print(f'Saved {libcpp_out} ({os.path.getsize(libcpp_out) / 1024:.1f} KB)')

    # 3. 7-Zip Android-Bionic (lib7zz.so)
    sevenz_out = os.path.join(OUT_DIR, 'lib7zz.so')
    if os.path.isfile(sevenz_out):
        print(f'Already exists: {sevenz_out}')
    else:
        raw = download(SEVENZIP_DEB_URL)
        bin_bytes = extract_deb_member(raw, '/bin/7zz')
        with open(sevenz_out, 'wb') as f:
            f.write(bin_bytes)
        print(f'Saved {sevenz_out} ({os.path.getsize(sevenz_out) / (1024 * 1024):.2f} MB)')

    print('All arm64-v8a libraries ready. Run build_app.py next.')


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print(f'Error: {e}', file=sys.stderr)
        sys.exit(1)
