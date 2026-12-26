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
import base64, hashlib, http.server, io, ipaddress, json, os, re, socket, struct, sys, tempfile, threading, time, urllib.request, zipfile

HELPER_VERSION = 6
HOST = 'com.turbonzl.turboviewer'
REPO = 'TurboNZL/turboviewer'
API = f'https://api.github.com/repos/{REPO}/releases/latest'
NAME = 'TurboViewer'
MAX_BYTES = 20_000_000
DATA_DIR = os.path.join(os.environ.get('XDG_DATA_HOME') or os.path.join(os.path.expanduser('~'), '.local', 'share'), 'turboviewer')
EXT_DIR = os.path.join(DATA_DIR, 'extension')
HIST_DIR = os.path.join(DATA_DIR, 'history')
LATEST = 'turboviewer-history.json'
MAX_MIRROR = 400_000_000
CHUNK = 400_000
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


# ---- the safety copy: the history kept outside the browser, so signing out, clearing site data or removing the extension cannot take it ----
def _count(path):
    try:
        with open(path, encoding='utf-8') as f:
            j = json.load(f)
        return len(j.get('watches') or []), os.path.getmtime(path)
    except (OSError, ValueError, AttributeError):
        return 0, 0


def _prune(folder, prefix, keep):
    names = sorted(n for n in os.listdir(folder) if n.startswith(prefix) and n.endswith('.json'))
    for n in names[:-keep] if keep else names:
        try:
            os.unlink(os.path.join(folder, n))
        except OSError:
            pass


def mirror(text, folder=None, today=None):
    """Stores a backup the extension sends. Never replaces a bigger copy with an empty or much smaller one without keeping the old one first."""
    folder = folder or HIST_DIR
    try:
        j = json.loads(text)
    except ValueError:
        raise RuntimeError('The safety copy is not valid JSON.')
    if not isinstance(j, dict) or j.get('format') != 'turboviewer-backup' or not isinstance(j.get('watches'), list):
        raise RuntimeError('That is not a TurboViewer backup.')
    n = len(j['watches'])
    if n == 0:
        return {'saved': False, 'reason': 'empty'}
    os.makedirs(folder, mode=0o700, exist_ok=True)
    latest = os.path.join(folder, LATEST)
    old, _ = _count(latest)
    if old and n < old * 0.8:
        with open(latest, 'rb') as f:
            write_atomic(os.path.join(folder, f'turboviewer-history-shrunk-{int(time.time())}.json'), f.read(), 0o600)
        _prune(folder, 'turboviewer-history-shrunk-', 3)
    write_atomic(latest, text.encode('utf-8'), 0o600)
    day = os.path.join(folder, f'turboviewer-history-{today or time.strftime("%Y-%m-%d")}.json')
    if not os.path.exists(day):
        write_atomic(day, text.encode('utf-8'), 0o600)
        _prune(folder, 'turboviewer-history-2', 14)
    return {'saved': True, 'count': n}


def peek(folder=None):
    folder = folder or HIST_DIR
    count, at = _count(os.path.join(folder, LATEST))
    return {'count': count, 'at': int(at * 1000), 'folder': folder}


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


# ---- LAN sync: finding the phone, and being found by it (the browser cannot do UDP or listen on a port) ----
DISCOVERY_PORT = 8766
SYNC_PATH = '/turboviewer-sync'
SEND_LOCK = threading.Lock()


def is_private(ip):
    try:
        a = ipaddress.ip_address(ip)
    except ValueError:
        return False
    return a.version == 4 and a.is_private and not a.is_loopback and not a.is_link_local


def local_ip():
    """This computer's address on the local network (the one a route to the LAN would use), or None."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('10.255.255.255', 1))  # no packet is sent; it only picks the interface
        ip = s.getsockname()[0]
        return ip if is_private(ip) else None
    except OSError:
        return None
    finally:
        s.close()


def discover(wait=1.5, port=DISCOVERY_PORT, targets=None, accept=None, all_devices=False):
    """Asks the local network "TVSYNC?" and lists the phones that answer: [{address, name}]: those with their pairing screen
    open, or (all_devices) every one running TurboViewer, to find a linked phone whose address changed."""
    targets_default, ip_now = targets is None, None
    if targets is None:
        ip = ip_now = local_ip()
        targets = ['255.255.255.255'] + ([ip.rsplit('.', 1)[0] + '.255'] if ip else [])
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    found = {}
    try:
        for t in targets:
            try:
                s.sendto(b'TVSYNC?', (t, port))
            except OSError:
                pass
        end = time.time() + wait
        while time.time() < end:
            s.settimeout(max(0.05, end - time.time()))
            try:
                data, (ip, _) = s.recvfrom(512)
            except (socket.timeout, OSError):
                break
            try:
                j = json.loads(data.decode('utf-8'))
                p = int(j['port'])
            except (ValueError, KeyError, TypeError):
                continue
            if j.get('tv') == 1 and (all_devices or j.get('open') is not False) and (accept or is_private)(ip) and 1024 <= p <= 65535:
                found[f'{ip}:{p}'] = {'address': f'{ip}:{p}', 'name': re.sub(r'[^\w .-]', '', str(j.get('name', 'Phone')))[:40] or 'Phone'}
    finally:
        s.close()
    if not found and targets_default and ip_now and is_private(ip_now):
        found.update(sweep(ip_now, all_devices=all_devices))
    return list(found.values())


def sweep(ip, port=8765, timeout=0.4, all_devices=False):
    """(round 23) Some routers do not pass broadcasts between their 2.4 GHz and 5 GHz networks or to wired computers; a phone with its pairing
    screen open still answers a plain request. Asks every address of this computer's own /24 network for /turboviewer-sync/hello, in parallel."""
    base = ip.rsplit('.', 1)[0]
    found, lock = {}, threading.Lock()

    def one(host):
        try:
            with socket.create_connection((host, port), timeout=timeout) as c:
                c.settimeout(1.0)
                c.sendall(f'GET /turboviewer-sync/hello HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n'.encode())
                data = b''
                while len(data) < 4096:
                    chunk = c.recv(1024)
                    if not chunk:
                        break
                    data += chunk
            j = json.loads(data.split(b'\r\n\r\n', 1)[1].decode('utf-8'))
            if j.get('tv') == 1 and (all_devices or j.get('open') is not False):
                with lock:
                    found[f'{host}:{port}'] = {'address': f'{host}:{port}', 'name': re.sub(r'[^\w .-]', '', str(j.get('name', 'Phone')))[:40] or 'Phone'}
        except (OSError, ValueError, IndexError, AttributeError):
            pass

    threads = [threading.Thread(target=one, args=(f'{base}.{i}',), daemon=True) for i in range(1, 255) if f'{base}.{i}' != ip]
    for t in threads:
        t.start()
    for t in threads:
        t.join(3)
    return found


class Listener:
    """Holds a sealed backup for a phone to fetch and takes the phone's sealed backup, for the minutes a pairing QR code is on screen."""
    MAX_BODY = 64 * 1024 * 1024
    PORT = 8767

    def __init__(self, sealed, on_received, lifetime=600, name='A computer', on_ask=None):
        outer = self
        # (24 Dec) a phone can also find this computer over Wi-Fi and ask to pair: the person accepts on the page, and only then does that phone get the code
        self.asker, self.answer, self.code = None, '', ''
        ours = lambda ip: is_private(ip) or ip == '127.0.0.1'

        class Handler(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _ok(self, body=b'', code=200):
                self.send_response(code)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.send_header('Content-Length', str(len(body)))
                self.send_header('Connection', 'close')
                self.end_headers()
                self.wfile.write(body)

            def do_GET(self):
                if not is_private(self.client_address[0]) and self.client_address[0] != '127.0.0.1':
                    return self._ok(b'no', 403)
                if self.path == SYNC_PATH + '/hello':
                    return self._ok(json.dumps({'tv': 1, 'name': name, 'open': True}).encode('utf-8'))
                if self.path == SYNC_PATH + '/ask':
                    st = 'none' if self.client_address[0] != outer.asker else (outer.answer or 'waiting')
                    return self._ok(json.dumps({'state': st, **({'code': outer.code} if st == 'yes' else {})}).encode('utf-8'))
                self._ok(sealed.encode('utf-8')) if self.path == SYNC_PATH else self._ok(b'not found', 404)

            def do_POST(self):
                n = int(self.headers.get('Content-Length') or 0)
                if self.path == SYNC_PATH + '/ask' and on_ask and 0 < n <= 2000 and ours(self.client_address[0]):
                    try:
                        who = re.sub(r'[^\w .()-]', '', str(json.loads(self.rfile.read(n).decode('utf-8')).get('device', ''))).strip()[:40]
                    except (ValueError, AttributeError):
                        who = ''
                    outer.asker, outer.answer = self.client_address[0], ''
                    on_ask(who or 'A phone')
                    return self._ok(b'{"state":"waiting"}')
                if self.path != SYNC_PATH or not 0 < n <= Listener.MAX_BODY or not (is_private(self.client_address[0]) or self.client_address[0] == '127.0.0.1'):
                    return self._ok(b'no', 400)
                on_received(self.rfile.read(n).decode('utf-8'))
                self._ok(b'{"ok":true}')

        try:
            self.server = http.server.ThreadingHTTPServer(('0.0.0.0', self.PORT), Handler)
        except OSError:  # another browser's card is open: the QR code still works from any port
            self.server = http.server.ThreadingHTTPServer(('0.0.0.0', 0), Handler)
        self.port = self.server.server_address[1]
        self.address = local_ip() or '127.0.0.1'
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.timer = threading.Timer(lifetime, self.stop)
        self.timer.daemon = True
        self.timer.start()

    def reply(self, yes, code):
        self.code, self.answer = (str(code) if yes else ''), ('yes' if yes else 'no')

    def stop(self):
        self.timer.cancel()
        threading.Thread(target=self.server.shutdown, daemon=True).start()
        self.server.server_close()


# ---- native messaging: 4-byte length (native byte order) then UTF-8 JSON, both ways ----
def read_message(stream):
    raw = stream.read(4)
    if len(raw) < 4:
        return None
    n = struct.unpack('=I', raw)[0]
    if n > MAX_MIRROR:
        raise RuntimeError('Message too large.')
    return json.loads(stream.read(n).decode('utf-8'))


def send(msg, stream=None):
    stream = stream or sys.stdout.buffer
    b = json.dumps(msg).encode('utf-8')
    with SEND_LOCK:  # the listener's threads send too
        stream.write(struct.pack('=I', len(b)) + b)
        stream.flush()


def status():
    try:
        v = folder_version(EXT_DIR)
    except Exception as e:
        v = f'unknown ({e})'
    return {'type': 'hello', 'helper': HELPER_VERSION, 'folder': EXT_DIR, 'version': v, 'distro': distro_name(), 'browser': browser_name()}


def distro_name():
    """The Linux distribution's own name (os-release NAME), for the default device name; empty when it is not Linux or not readable."""
    try:
        with open('/etc/os-release', encoding='utf-8') as f:
            for line in f:
                if line.startswith('NAME='):
                    return line.split('=', 1)[1].strip().strip('"\'')[:30]
    except OSError:
        pass
    return ''


KNOWN_BROWSERS = (('helium', 'Helium'), ('thorium', 'Thorium'), ('cromite', 'Cromite'), ('brave', 'Brave'), ('vivaldi', 'Vivaldi'),
                  ('opera', 'Opera'), ('msedge', 'Edge'), ('edge', 'Edge'), ('ungoogled', 'Chromium'), ('chromium', 'Chromium'), ('chrome', 'Chrome'))


def browser_name():
    """Which browser started this helper, from the parent processes' program paths (Helium says it is Google Chrome to pages). Only a known name is
    returned, never the path."""
    pid = os.getppid()
    for _ in range(4):
        try:
            exe = os.path.realpath(f'/proc/{pid}/exe').lower()
            with open(f'/proc/{pid}/cmdline', 'rb') as f:
                cmd = f.read().split(b'\0')[0].decode('utf-8', 'replace').lower()
            for key, name in KNOWN_BROWSERS:
                if key in exe or key in cmd:
                    return name
            with open(f'/proc/{pid}/stat', encoding='utf-8') as f:
                pid = int(f.read().rsplit(')', 1)[1].split()[1])
        except (OSError, ValueError, IndexError):
            break
    return ''


# ---- plugins downloaded on the extension's page ----
# A browser extension may only run code inside its own folder, so the page downloads a plugin and the helper writes it into
# <extension>/plugins/dl/<id>/. Release updates never touch that folder (install() writes only the release's own files).
PLUGIN_ID = re.compile(r'^[a-z0-9][a-z0-9-]{0,39}$')
PLUGIN_CODE_MAX = 5 * 1024 * 1024


def plugin_dir(folder, pid):
    if not isinstance(pid, str) or not PLUGIN_ID.match(pid):
        raise RuntimeError('That plugin name is not allowed.')
    return os.path.join(folder, 'plugins', 'dl', pid)


def plugin_put(folder, pid, manifest, code):
    where = plugin_dir(folder, pid)
    if not os.path.exists(os.path.join(folder, 'manifest.json')):
        raise RuntimeError(f'{NAME} is not installed in {folder} yet. Install it with the one-command installer first.')
    if not isinstance(manifest, str) or len(manifest) > 100_000:
        raise RuntimeError("The plugin's description is missing or too large.")
    try:
        m = json.loads(manifest)
    except ValueError:
        raise RuntimeError("The plugin's description is not JSON.")
    if not isinstance(m, dict) or m.get('id') != pid:
        raise RuntimeError("The plugin's description names another plugin.")
    if not isinstance(code, str) or not code or len(code.encode('utf-8')) > PLUGIN_CODE_MAX:
        raise RuntimeError("The plugin's code is missing or larger than 5 MB.")
    write_atomic(os.path.join(where, 'index.js'), code.encode('utf-8'))
    write_atomic(os.path.join(where, 'plugin.json'), manifest.encode('utf-8'))
    return where


def plugin_drop(folder, pid):
    where = plugin_dir(folder, pid)
    for name in ('index.js', 'plugin.json'):
        try:
            os.unlink(os.path.join(where, name))
        except FileNotFoundError:
            pass
    try:
        os.rmdir(where)
    except OSError:
        pass


def serve():
    listener = None
    while True:
        msg = read_message(sys.stdin.buffer)
        if msg is None:
            if listener:
                listener.stop()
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
        elif kind == 'mirror':
            try:
                send({'type': 'mirrored', **mirror(str(msg.get('json', '')))})
            except Exception as e:
                send({'type': 'error', 'msg': str(e) or e.__class__.__name__})
        elif kind == 'discover':
            try:
                send({'type': 'phones', 'phones': discover(all_devices=msg.get('all') is True), 'me': local_ip()})
            except Exception as e:
                send({'type': 'error', 'msg': str(e) or e.__class__.__name__})
        elif kind == 'listen':
            try:
                if listener:
                    listener.stop()
                listener = Listener(str(msg.get('sealed', '')), lambda body: send({'type': 'received', 'json': body}),
                                    name=re.sub(r'[^\w .()-]', '', str(msg.get('name', '')))[:40] or 'A computer', on_ask=lambda who: send({'type': 'asking', 'name': who}))
                send({'type': 'listening', 'address': listener.address, 'port': listener.port})
            except Exception as e:
                send({'type': 'error', 'msg': str(e) or e.__class__.__name__})
        elif kind == 'answer':
            if listener:
                listener.reply(msg.get('yes') is True, msg.get('code', ''))
        elif kind == 'unlisten':
            if listener:
                listener.stop()
                listener = None
            send({'type': 'stopped'})
        elif kind == 'peek':
            send({'type': 'history', **peek()})
        elif kind == 'fetch':
            try:
                with open(os.path.join(HIST_DIR, LATEST), encoding='utf-8') as f:
                    text = f.read()
                parts = [text[i:i + CHUNK] for i in range(0, len(text), CHUNK)] or ['']
                for i, part in enumerate(parts):
                    send({'type': 'chunk', 'i': i, 'of': len(parts), 'data': part})
                send({'type': 'fetched', 'chunks': len(parts)})
            except Exception as e:
                send({'type': 'error', 'msg': str(e) or e.__class__.__name__})
        elif kind == 'plugin-put':
            try:
                plugin_put(EXT_DIR, msg.get('id'), msg.get('manifest'), msg.get('code'))
                send({'type': 'plugin-saved', 'id': msg.get('id'), 'folder': EXT_DIR})
            except Exception as e:
                send({'type': 'error', 'msg': str(e) or e.__class__.__name__})
        elif kind == 'plugin-drop':
            try:
                plugin_drop(EXT_DIR, msg.get('id'))
                send({'type': 'plugin-dropped', 'id': msg.get('id')})
            except Exception as e:
                send({'type': 'error', 'msg': str(e) or e.__class__.__name__})
        else:
            send({'type': 'error', 'msg': 'Unknown request.'})


def hand_over(argv, ext=None, data=None):
    """Since helper 7 the work is done by a Rust program that comes with the release (native/turboviewer-helper). Browsers that were told to start this file
    get that one through here. When it is not there or cannot run on this computer, this file does the work as before."""
    import subprocess
    ext, data = ext or EXT_DIR, data or DATA_DIR
    new, mine = os.path.join(ext, 'native', 'turboviewer-helper'), os.path.join(data, 'turboviewer-helper')
    if not sys.platform.startswith('linux') or '--python' in argv:
        return
    for again in (False, True):
        try:
            if again or not os.path.exists(mine):  # the first time, or the one there does not run: the release's
                with open(new, 'rb') as f:
                    write_atomic(mine, f.read(), 0o755)
            if subprocess.run([mine, '--status'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10).returncode == 0:
                os.execv(mine, [mine, *argv])
        except (OSError, subprocess.SubprocessError):
            pass


def main(argv):
    hand_over(argv)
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
