"""Build and sign RPGMShrinker-debug.apk without Gradle.

Usage:
    python build_app.py <android_sdk> <jdk_home>
"""
import glob
import os
import shutil
import subprocess
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sdk = os.path.abspath(sys.argv[1])
jdk = os.path.abspath(sys.argv[2])

bt = sorted(glob.glob(os.path.join(sdk, 'build-tools', '*')))[-1]
android_jar = sorted(glob.glob(os.path.join(sdk, 'platforms', 'android-*', 'android.jar')))[-1]
work = os.path.join(HERE, 'build_work')
shutil.rmtree(work, ignore_errors=True)
os.makedirs(work)

env = dict(os.environ, JAVA_HOME=jdk, PATH=os.path.join(jdk, 'bin') + os.pathsep + os.environ['PATH'])


def tool(name):
    for ext in ('.exe', '.bat', ''):
        p = os.path.join(bt, name + ext)
        if os.path.exists(p):
            return p
    raise FileNotFoundError(name)


def run(*cmd):
    print('>', ' '.join(os.path.basename(c) if i == 0 else c for i, c in enumerate(cmd))[:180])
    subprocess.run(cmd, check=True, env=env)


# Compile resources (app icon) + link manifest
base_apk = os.path.join(work, 'base.apk')
res_dir = os.path.join(HERE, 'res')
link_cmd = [tool('aapt2'), 'link', '-o', base_apk, '-I', android_jar,
            '--manifest', os.path.join(HERE, 'AndroidManifest.xml')]
if os.path.isdir(res_dir):
    res_zip = os.path.join(work, 'res.zip')
    run(tool('aapt2'), 'compile', '--dir', res_dir, '-o', res_zip)
    link_cmd.append(res_zip)
run(*link_cmd)

# Compile Java -> DEX
classes = os.path.join(work, 'classes')
os.makedirs(classes)
sources = glob.glob(os.path.join(HERE, 'src', '**', '*.java'), recursive=True)
run(os.path.join(jdk, 'bin', 'javac.exe' if os.name == 'nt' else 'javac'),
    '--release', '11', '-classpath', android_jar, '-d', classes, *sources)
dex = os.path.join(work, 'dex')
os.makedirs(dex)
run(tool('d8'), '--release', '--min-api', '26', '--lib', android_jar, '--output', dex,
    *glob.glob(os.path.join(classes, '**', '*.class'), recursive=True))

# Package DEX + assets/joiplay_patches.js + bundled arm64 native binaries
unsigned = os.path.join(work, 'unsigned.apk')
shutil.copyfile(base_apk, unsigned)
with zipfile.ZipFile(unsigned, 'a') as z:
    z.write(os.path.join(dex, 'classes.dex'), 'classes.dex', compress_type=zipfile.ZIP_DEFLATED)
    z.write(os.path.join(HERE, 'assets', 'joiplay_patches.js'), 'assets/joiplay_patches.js', compress_type=zipfile.ZIP_DEFLATED)
    lib_dir = os.path.join(HERE, 'libs', 'arm64-v8a')
    if os.path.isdir(lib_dir):
        for name in sorted(os.listdir(lib_dir)):
            if name.endswith('.so'):
                z.write(os.path.join(lib_dir, name), 'lib/arm64-v8a/' + name, compress_type=zipfile.ZIP_DEFLATED)

aligned = os.path.join(work, 'aligned.apk')
run(tool('zipalign'), '-f', '-p', '4', unsigned, aligned)

keystore = os.environ.get('KEYSTORE_PATH') or os.path.join(HERE, 'debug.keystore')
ks_pass = os.environ.get('KEYSTORE_PASS', 'android')
key_pass = os.environ.get('KEY_PASS', ks_pass)
if not os.path.exists(keystore):
    run(os.path.join(jdk, 'bin', 'keytool.exe' if os.name == 'nt' else 'keytool'),
        '-genkeypair', '-keystore', keystore, '-storepass', ks_pass, '-keypass', key_pass,
        '-alias', 'androiddebugkey', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
        '-dname', 'CN=Android Debug,O=Android,C=US')

out_apk = os.path.join(HERE, 'RPGMShrinker-release.apk' if os.environ.get('KEYSTORE_PATH') else 'RPGMShrinker-debug.apk')
run(tool('apksigner'), 'sign', '--ks', keystore, '--ks-pass', 'pass:' + ks_pass, '--key-pass', 'pass:' + key_pass,
    '--out', out_apk, aligned)
run(tool('apksigner'), 'verify', '--print-certs', out_apk)
shutil.rmtree(work, ignore_errors=True)
print(f'Built {out_apk} ({os.path.getsize(out_apk) / 1024:.1f} KB)')
