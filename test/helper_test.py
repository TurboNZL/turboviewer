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


if __name__ == '__main__':
    unittest.main()
