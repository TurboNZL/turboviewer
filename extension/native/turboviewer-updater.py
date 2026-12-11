#!/usr/bin/env python3
"""TurboViewer updater: a small helper outside the browser that installs extension releases.

The extension's "Update now" button talks to it through the browser's native messaging (the browser starts it, sends one
request on stdin, reads the answers on stdout). It only ever downloads the latest release of TurboNZL/turboviewer from
GitHub over HTTPS, checks the zip is a TurboViewer release of that version, and writes it into the extension's folder.
It never takes a URL or a path from the browser.

Run by hand:  turboviewer-updater.py --update   (install the latest release now)
              turboviewer-updater.py --status   (versions and folder)
              turboviewer-updater.py --id       (the extension ID the browser gives the folder's manifest key)
"""
import base64, hashlib, io, json, os, re, struct, sys, tempfile, urllib.request, zipfile

HELPER_VERSION = 1
HOST = 'com.turbonzl.turboviewer'
REPO = 'TurboNZL/turboviewer'
API = f'https://api.github.com/repos/{REPO}/releases/latest'
NAME = 'TurboViewer'
MAX_BYTES = 20_000_000
DATA_DIR = os.path.join(os.environ.get('XDG_DATA_HOME') or os.path.join(os.path.expanduser('~'), '.local', 'share'), 'turboviewer')
EXT_DIR = os.path.join(DATA_DIR, 'extension')
UA = f'turboviewer-updater/{HELPER_VERSION}'


# ---- versions and releases (same rules as src/core/update.ts) ----
def parse_version(v):
    v = (v or '').strip()
    return [int(x) for x in v.lstrip('v').split('.')] if re.fullmatch(r'v?\d+(\.\d+){0,3}', v) else None


def is_newer(candidate, current):
    a, b = parse_version(candidate), parse_version(current)
    if not a or not b:
        return False
    n = max(len(a), len(b))
    a, b = a + [0] * (n - len(a)), b + [0] * (n - len(b))
    return a > b


def parse_release(j):
    if not isinstance(j, dict) or not isinstance(j.get('tag_name'), str) or j.get('draft') or j.get('prerelease') or not parse_version(j['tag_name']):
        return None
    version = j['tag_name'].strip().lstrip('v')
    want = f'turboviewer-{version}-extension.zip'
    url = next((a.get('browser_download_url') for a in j.get('assets') or [] if a.get('name') == want and str(a.get('browser_download_url', '')).startswith('https://github.com/')), None)
    return {'version': version, 'zip_url': url}


def get(url, limit=MAX_BYTES):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/vnd.github+json' if 'api.github.com' in url else '*/*'})
    with urllib.request.urlopen(req, timeout=60) as r:
        if not r.geturl().startswith('https://'):
            raise RuntimeError('The download was redirected away from HTTPS.')
        data = r.read(limit + 1)
    if len(data) > limit:
        raise RuntimeError('The download is larger than expected.')
    return data


# ---- checking a release zip ----
def safe_path(p):
    if not p or p.startswith('/') or '\\' in p or re.match(r'^[A-Za-z]:', p) or any(s in ('', '.', '..') for s in p.split('/')):
        raise RuntimeError(f'The download holds a file name that is not allowed ({p!r}).')
    return p


def plan(zip_bytes, expected_version):
    """Opens the zip and checks it is TurboViewer at the expected version with the files its manifest needs. Returns [(path, bytes)]."""
    try:
        z = zipfile.ZipFile(io.BytesIO(zip_bytes))
    except zipfile.BadZipFile:
        raise RuntimeError('The download is not a zip.')
    files, total = [], 0
    for info in z.infolist():
        if info.is_dir():
            continue
        total += info.file_size
        if total > 4 * MAX_BYTES:
            raise RuntimeError('The download unpacks to more than expected.')
        files.append((safe_path(info.filename), z.read(info)))
    have = {p for p, _ in files}
    if 'manifest.json' not in have:
        raise RuntimeError('The download is not a TurboViewer release (no manifest.json).')
    try:
        m = json.loads(dict(files)['manifest.json'])
    except ValueError:
        raise RuntimeError('The downloaded manifest.json is damaged.')
    if m.get('name') != NAME:
        raise RuntimeError(f'The download is for "{m.get("name")}", not {NAME}.')
    if m.get('version') != expected_version:
        raise RuntimeError(f'Expected version {expected_version} but the download is {m.get("version")}.')
    needed = [(m.get('background') or {}).get('service_worker')] + [j for c in m.get('content_scripts') or [] for j in c.get('js') or []] + ['stats.html', 'stats.js']
    missing = [n for n in needed if n and n not in have]
    if missing:
        raise RuntimeError(f'The download is incomplete (missing {", ".join(missing)}).')
    return files


def folder_version(folder):
    """The folder must be empty (a first install) or hold this extension. Returns its version, or '' when empty."""
    p = os.path.join(folder, 'manifest.json')
    if not os.path.exists(p):
        if os.path.isdir(folder) and os.listdir(folder):
            raise RuntimeError(f'{folder} has files but no manifest.json; not touching it.')
        return ''
    with open(p, encoding='utf-8') as f:
        m = json.load(f)
    if m.get('name') != NAME:
        raise RuntimeError(f'{folder} holds "{m.get("name")}", not {NAME}.')
    return m.get('version', '')


def write_atomic(path, data, mode=0o644):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix='.tv-')
    try:
        with os.fdopen(fd, 'wb') as f:
            f.write(data)
        os.chmod(tmp, mode)
        os.replace(tmp, path)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def write_files(folder, files):
    """Every file but the manifest first, the manifest last: a failure half way leaves the old manifest (and version) in place."""
    for p, data in sorted(files, key=lambda f: f[0] == 'manifest.json'):
        write_atomic(os.path.join(folder, *p.split('/')), data, 0o755 if p.endswith(('.py', '.sh')) else 0o644)


def extension_id(key_b64):
    """Chromium's ID for a manifest "key": the first 128 bits of SHA-256 of the public key, as letters a to p."""
    h = hashlib.sha256(base64.b64decode(key_b64)).hexdigest()[:32]
    return ''.join(chr(ord('a') + int(c, 16)) for c in h)


def update_self(folder):
    """A release can carry a newer copy of this helper; when it does, it replaces the installed one."""
    new = os.path.join(folder, 'native', 'turboviewer-updater.py')
    me = os.path.realpath(__file__)
    if not os.path.exists(new) or os.path.realpath(new) == me:
        return
    with open(new, 'rb') as f:
        data = f.read()
    with open(me, 'rb') as f:
        if f.read() == data:
            return
    write_atomic(me, data, 0o755)


def install(folder=EXT_DIR, step=lambda m: None):
    """Installs the latest release into `folder`. Returns (version, installed?)."""
    step('Checking the extension folder…')
    current = folder_version(folder)
    step('Asking GitHub for the latest release…')
    rel = parse_release(json.loads(get(API, 1_000_000)))
    if not rel:
        raise RuntimeError('GitHub has no usable TurboViewer release right now.')
    if current and not is_newer(rel['version'], current):
        return current, False
    if not rel['zip_url']:
        raise RuntimeError(f'Release {rel["version"]} has no extension zip.')
    step(f'Downloading {rel["version"]}…')
    data = get(rel['zip_url'])
    step('Checking the download…')
    files = plan(data, rel['version'])
    step(f'Writing {len(files)} files…')
    write_files(folder, files)
    try:
        update_self(folder)
    except OSError:
        pass  # the old helper keeps working
    return rel['version'], True


# ---- native messaging: 4-byte length (native byte order) then UTF-8 JSON, both ways ----
def read_message(stream):
    raw = stream.read(4)
    if len(raw) < 4:
        return None
    n = struct.unpack('=I', raw)[0]
    if n > 1_000_000:
        raise RuntimeError('Message too large.')
    return json.loads(stream.read(n).decode('utf-8'))


def send(msg, stream=None):
    stream = stream or sys.stdout.buffer
    b = json.dumps(msg).encode('utf-8')
    stream.write(struct.pack('=I', len(b)) + b)
    stream.flush()


def status():
    try:
        v = folder_version(EXT_DIR)
    except Exception as e:
        v = f'unknown ({e})'
    return {'type': 'hello', 'helper': HELPER_VERSION, 'folder': EXT_DIR, 'version': v}


def serve():
    while True:
        msg = read_message(sys.stdin.buffer)
        if msg is None:
            return
        kind = msg.get('type') if isinstance(msg, dict) else None
        if kind == 'hello':
            send(status())
        elif kind == 'install':
            try:
                version, done = install(EXT_DIR, lambda m: send({'type': 'step', 'msg': m}))
                send({'type': 'done', 'version': version, 'installed': done, 'folder': EXT_DIR})
            except Exception as e:
                send({'type': 'error', 'msg': str(e) or e.__class__.__name__})
        else:
            send({'type': 'error', 'msg': 'Unknown request.'})


def main(argv):
    if '--update' in argv:
        try:
            version, done = install(EXT_DIR, print)
        except Exception as e:
            print(f'Update failed: {e}', file=sys.stderr)
            return 1
        print(f'Installed {version} into {EXT_DIR}.' if done else f'Already up to date ({version}).')
        return 0
    if '--status' in argv:
        print(json.dumps(status(), indent=2))
        return 0
    if '--id' in argv:
        folder = argv[argv.index('--id') + 1] if len(argv) > argv.index('--id') + 1 else EXT_DIR
        with open(os.path.join(folder, 'manifest.json'), encoding='utf-8') as f:
            print(extension_id(json.load(f)['key']))
        return 0
    serve()  # started by the browser (argv holds the calling extension's origin)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
