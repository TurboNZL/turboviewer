"""Tests for extension/native/turboviewer-updater.py (run: python3 -I test/helper_test.py). No network: `get` is replaced."""
import importlib.util, io, json, os, struct, sys, tempfile, unittest, zipfile
sys.dont_write_bytecode = True

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('helper', os.path.join(HERE, '..', 'extension', 'native', 'turboviewer-updater.py'))
h = importlib.util.module_from_spec(spec); spec.loader.exec_module(h)


def release_zip(version, extra=None, name='TurboViewer'):
    files = {'manifest.json': json.dumps({'name': name, 'version': version, 'background': {'service_worker': 'background.js'}, 'content_scripts': [{'js': ['content.js']}]}),
             'background.js': 'bg', 'content.js': 'cs', 'stats.html': '<html>', 'stats.js': 'js', 'icons/icon-16.png': 'png', **(extra or {})}
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w', zipfile.ZIP_DEFLATED) as z:
        for k, v in files.items():
            z.writestr(k, v)
    return b.getvalue()


def api_answer(version, url_host='https://github.com/'):
    return json.dumps({'tag_name': f'v{version}', 'assets': [{'name': f'turboviewer-{version}-extension.zip', 'browser_download_url': f'{url_host}TurboNZL/turboviewer/releases/download/v{version}/x.zip'}]}).encode()


class Helper(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.folder = os.path.join(self.dir, 'extension')
        self.calls = []

    def serve(self, version, zip_bytes=None, api=None):
        def get(url, limit=h.MAX_BYTES):
            self.calls.append(url)
            return (api or api_answer(version)) if url == h.API else (zip_bytes or release_zip(version))
        h.get = get

    def test_versions(self):
        self.assertTrue(h.is_newer('2026.12.10', '2026.12.9'))
        self.assertFalse(h.is_newer('2026.12.9', '2026.12.9'))
        self.assertFalse(h.is_newer('nope', '1'))

    def test_release_rules(self):
        self.assertIsNone(h.parse_release({'tag_name': 'v1.2', 'draft': True}))
        self.assertIsNone(h.parse_release({'tag_name': 'v1.2', 'prerelease': True}))
        self.assertIsNone(h.parse_release(json.loads(api_answer('1.2', 'https://evil.example/')))['zip_url'])

    def test_first_install_and_update(self):
        self.serve('2026.12.8')
        self.assertEqual(h.install(self.folder), ('2026.12.8', True))
        with open(os.path.join(self.folder, 'icons', 'icon-16.png')) as f:
            self.assertEqual(f.read(), 'png')
        self.assertEqual(h.install(self.folder), ('2026.12.8', False))  # nothing newer: no download
        self.assertEqual(sum(1 for c in self.calls if c != h.API), 1)
        self.serve('2026.12.9')
        self.assertEqual(h.install(self.folder), ('2026.12.9', True))
        self.assertEqual(h.folder_version(self.folder), '2026.12.9')

    def test_plugins_live_inside_the_extension_and_survive_updates(self):
        self.serve('2026.12.8')
        with self.assertRaises(RuntimeError):  # nothing installed yet
            h.plugin_put(self.folder, 'clock', json.dumps({'id': 'clock'}), 'export default {}')
        h.install(self.folder)
        where = h.plugin_put(self.folder, 'clock', json.dumps({'id': 'clock'}), 'export default {}')
        self.assertEqual(where, os.path.join(self.folder, 'plugins', 'dl', 'clock'))
        for bad in ('../x', 'Clock', '', 'a/b', '.x', 'x' * 41):
            with self.assertRaises(RuntimeError):
                h.plugin_put(self.folder, bad, json.dumps({'id': bad}), 'x')
        with self.assertRaises(RuntimeError):  # description names another plugin
            h.plugin_put(self.folder, 'clock', json.dumps({'id': 'other'}), 'x')
        with self.assertRaises(RuntimeError):
            h.plugin_put(self.folder, 'clock', json.dumps({'id': 'clock'}), '')
        self.serve('2026.12.9')
        h.install(self.folder)  # an update leaves downloaded plugins alone
        with open(os.path.join(where, 'index.js')) as f:
            self.assertEqual(f.read(), 'export default {}')
        h.plugin_drop(self.folder, 'clock')
        self.assertFalse(os.path.exists(where))
        h.plugin_drop(self.folder, 'clock')  # twice is fine

    def test_refuses_bad_downloads(self):
        os.makedirs(self.folder)
        with open(os.path.join(self.folder, 'manifest.json'), 'w') as f:
            json.dump({'name': 'TurboViewer', 'version': '1.0'}, f)
        for bad in [release_zip('2.0', name='Other'), release_zip('2.1'), release_zip('2.0', {'../escape.js': 'x'}), b'not a zip']:
            self.serve('2.0', bad)
            with self.assertRaises(RuntimeError):
                h.install(self.folder)
        self.assertEqual(h.folder_version(self.folder), '1.0')
        self.assertFalse(os.path.exists(os.path.join(self.dir, 'escape.js')))

    def test_refuses_foreign_folder(self):
        os.makedirs(self.folder)
        with open(os.path.join(self.folder, 'notes.txt'), 'w') as f:
            f.write('mine')
        with self.assertRaises(RuntimeError):
            h.folder_version(self.folder)

    def test_native_framing(self):
        out = io.BytesIO()
        h.send({'type': 'step', 'msg': 'hi'}, out)
        raw = out.getvalue()
        self.assertEqual(struct.unpack('=I', raw[:4])[0], len(raw) - 4)
        self.assertEqual(h.read_message(io.BytesIO(raw)), {'type': 'step', 'msg': 'hi'})
        self.assertIsNone(h.read_message(io.BytesIO(b'')))


    def test_safety_copy_never_loses_the_big_one(self):
        folder = os.path.join(self.dir, 'history')
        def backup(n):
            return json.dumps({'format': 'turboviewer-backup', 'version': 2, 'watches': [{'id': str(i)} for i in range(n)]})
        self.assertEqual(h.mirror(backup(0), folder), {'saved': False, 'reason': 'empty'})  # an emptied history is never mirrored
        self.assertEqual(h.mirror(backup(100), folder, '2026-12-01'), {'saved': True, 'count': 100})
        self.assertEqual(h.peek(folder)['count'], 100)
        h.mirror(backup(10), folder, '2026-12-02')  # a big drop keeps the old copy aside
        names = os.listdir(folder)
        self.assertTrue(any(n.startswith('turboviewer-history-shrunk-') for n in names))
        self.assertEqual(h.peek(folder)['count'], 10)
        self.assertIn('turboviewer-history-2026-12-01.json', names)
        for bad in ['nope', json.dumps({'format': 'x', 'watches': []}), json.dumps({'format': 'turboviewer-backup', 'watches': 'no'})]:
            with self.assertRaises(RuntimeError):
                h.mirror(bad, folder)
        self.assertEqual(oct(os.stat(os.path.join(folder, h.LATEST)).st_mode & 0o777), '0o600')

    def test_safety_copy_over_a_real_pipe(self):
        import subprocess
        env = dict(os.environ, XDG_DATA_HOME=self.dir)
        text = json.dumps({'format': 'turboviewer-backup', 'version': 2, 'watches': [{'id': 'a', 'pad': 'x' * 1_000_000}]})
        def frame(m):
            b = json.dumps(m).encode(); return struct.pack('=I', len(b)) + b
        p = subprocess.Popen([sys.executable, '-I', h.__file__], stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env)
        out, _ = p.communicate(frame({'type': 'mirror', 'json': text}) + frame({'type': 'peek'}) + frame({'type': 'fetch'}), timeout=30)
        bio, msgs = io.BytesIO(out), []
        while (m := h.read_message(bio)) is not None:
            msgs.append(m)
        self.assertEqual(msgs[0]['type'], 'mirrored'); self.assertEqual(msgs[1]['count'], 1)
        chunks = [m for m in msgs if m['type'] == 'chunk']
        self.assertGreater(len(chunks), 2)
        self.assertEqual(''.join(c['data'] for c in chunks), text)
        self.assertEqual(msgs[-1]['type'], 'fetched')


    def test_finds_a_phone_that_answers_the_probe(self):
        import socket, threading
        phone = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        phone.bind(('127.0.0.1', 0)); port = phone.getsockname()[1]
        def answer():
            data, addr = phone.recvfrom(64)
            if data == b'TVSYNC?':
                phone.sendto(json.dumps({'tv': 1, 'name': 'Pixel 8 <script>', 'port': 8765}).encode(), addr)
        threading.Thread(target=answer, daemon=True).start()
        # a real phone must be on 10/8, 172.16/12 or 192.168/16: loopback is refused unless the test says otherwise
        self.assertEqual(h.discover(0.3, port, ['127.0.0.1']), [])
        threading.Thread(target=answer, daemon=True).start()
        found = h.discover(0.6, port, ['127.0.0.1'], accept=lambda ip: True)
        phone.close()
        self.assertEqual(found, [{'address': '127.0.0.1:8765', 'name': 'Pixel 8 script'}])
        self.assertTrue(h.is_private('192.168.1.5') and h.is_private('10.0.0.2') and not h.is_private('8.8.8.8') and not h.is_private('127.0.0.1') and not h.is_private('not an ip'))

    def test_listener_serves_and_receives_sealed_backups(self):
        import urllib.request
        got = []
        l = h.Listener('{"sealed":1}', got.append, lifetime=30)
        try:
            base = f'http://127.0.0.1:{l.port}{h.SYNC_PATH}'
            self.assertEqual(urllib.request.urlopen(base, timeout=5).read(), b'{"sealed":1}')
            r = urllib.request.urlopen(urllib.request.Request(base, data=b'{"from":"phone"}', method='POST'), timeout=5)
            self.assertEqual(r.status, 200); self.assertEqual(got, ['{"from":"phone"}'])
            with self.assertRaises(Exception):
                urllib.request.urlopen(f'http://127.0.0.1:{l.port}/other', timeout=5)
        finally:
            l.stop()


    def test_a_phone_can_ask_to_pair_and_gets_the_code_only_when_accepted(self):
        import json, urllib.request
        asked = []
        l = h.Listener('{}', lambda b: None, lifetime=30, name='Desk', on_ask=asked.append)
        try:
            base = f'http://127.0.0.1:{l.port}{h.SYNC_PATH}'
            get = lambda p: json.loads(urllib.request.urlopen(base + p, timeout=5).read())
            self.assertEqual(get('/hello'), {'tv': 1, 'name': 'Desk', 'open': True})
            self.assertEqual(get('/ask'), {'state': 'none'})
            urllib.request.urlopen(urllib.request.Request(base + '/ask', data=b'{"device":"Pixel <8>"}', method='POST'), timeout=5)
            self.assertEqual(asked, ['Pixel 8']); self.assertEqual(get('/ask'), {'state': 'waiting'})
            l.reply(True, 'ABCD-EFGH-JKMN')
            self.assertEqual(get('/ask'), {'state': 'yes', 'code': 'ABCD-EFGH-JKMN'})
            l.reply(False, 'x'); self.assertEqual(get('/ask'), {'state': 'no'})
        finally:
            l.stop()

    def test_hands_over_to_the_program_that_came_with_the_release(self):
        import subprocess
        data = os.path.join(self.dir, 'turboviewer'); os.makedirs(os.path.join(data, 'extension', 'native')); new = os.path.join(data, 'extension', 'native', 'turboviewer-helper')
        env = dict(os.environ, XDG_DATA_HOME=self.dir)
        run = lambda: subprocess.run([sys.executable, '-I', h.__file__, '--status'], env=env, capture_output=True, text=True, timeout=30).stdout
        self.assertEqual(json.loads(run())['helper'], h.HELPER_VERSION)
        with open(new, 'w') as f:
            f.write('not a program')
        self.assertEqual(json.loads(run())['helper'], h.HELPER_VERSION)  # cannot run: this file goes on, and takes a better one when a release brings it
        with open(new, 'w') as f:
            f.write('#!/bin/sh\necho rust "$@"\n')
        self.assertEqual(run().strip(), 'rust --status')


if __name__ == '__main__':
    unittest.main()
