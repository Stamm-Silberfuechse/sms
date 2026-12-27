"""Tests of the release package (package.py) and the installer (sms-update), #5. Standard library only:

python3 -m unittest -q test_release   (in deploy/release)
"""

import hashlib
import importlib.machinery
import importlib.util
import io
import json
import tarfile
import tempfile
import unittest
from pathlib import Path

import package

HERE = Path(__file__).resolve().parent
COMPOSE = (HERE.parent / 'compose.yaml').read_text()
IMAGE = 'ghcr.io/stamm-silberfuechse/sms-api:2026.12.27-1@sha256:' + 'a' * 64


def load_installer():
    loader = importlib.machinery.SourceFileLoader('sms_update', str(HERE / 'sms-update'))
    spec = importlib.util.spec_from_loader('sms_update', loader)
    module = importlib.util.module_from_spec(spec)
    loader.exec_module(module)
    return module


upd = load_installer()


class ComposeTest(unittest.TestCase):
    def test_api_image_pinned_and_build_gone(self):
        out = package.release_compose(COMPOSE, IMAGE)
        self.assertIn(f'    image: {IMAGE}\n', out)
        self.assertNotIn('build:', out.replace('# build', ''))
        self.assertNotIn('SMS_COMMIT: ${SMS_COMMIT', out)
        self.assertNotIn('${API_IMAGE', out)

    def test_other_services_untouched(self):
        out = package.release_compose(COMPOSE, IMAGE)
        for line in COMPOSE.splitlines():
            if line.strip().startswith('image:') and 'API_IMAGE' not in line:
                self.assertIn(line, out)
        self.assertIn('    restart: unless-stopped\n    logging: *logging\n    # ffmpeg', out)

    def test_refuses_unknown_compose(self):
        with self.assertRaises(ValueError):
            package.release_compose('services:\n  api:\n    image: sms-api:dev\n', IMAGE)


class PackageTest(unittest.TestCase):
    def make(self, tmp: Path, version='2026.12.27+1') -> Path:
        app = tmp / 'dist'
        (app / 'assets').mkdir(parents=True, exist_ok=True)
        (app / 'index.html').write_text('<html><head></head></html>')
        (app / 'assets' / 'a.js').write_text('x')
        return package.build(HERE.parent.parent, app, version, IMAGE, tmp / 'out')

    def test_contents(self):
        with tempfile.TemporaryDirectory() as t:
            target = self.make(Path(t))
            self.assertEqual(target.name, 'sms-2026.12.27-1.tar.gz')
            with tarfile.open(target) as tar:
                names = set(tar.getnames())
                version = tar.extractfile('sms/VERSION').read().decode()
                mode = tar.getmember('sms/sms-update').mode
            self.assertEqual(version, '2026.12.27+1\n')
            for name in (
                'compose.yaml',
                'sms-admin.py',
                'generate-env.py',
                'csp.py',
                'sms-update',
                'INSTALL.md',
                'app/index.html',
            ):
                self.assertIn(f'sms/{name}', names)
            self.assertTrue(any(n.startswith('sms/db/migrations/') for n in names))
            self.assertEqual(mode & 0o111, 0o111)
            for bad in ('.env', 'sms.config.yaml', 'api/', 'update.sh', 'build-api.sh', '__pycache__'):
                self.assertFalse(any(bad in n for n in names), bad)
            upd.verify(target)

    def test_refuses_config_and_bad_input(self):
        with tempfile.TemporaryDirectory() as t:
            tmp = Path(t)
            with self.assertRaises(ValueError):
                self.make(tmp, version='2026.12')
            (tmp / 'dist').mkdir(exist_ok=True)
            (tmp / 'dist' / 'config.json').write_text('{}')
            with self.assertRaises(ValueError):
                self.make(tmp)
            with self.assertRaises(ValueError):
                package.build(HERE.parent.parent, tmp / 'dist', '2026.12.27+1', 'sms-api:latest', tmp / 'out')

    def test_changelog_section(self):
        text = '# Änderungen\n\n## 2026.12.27+1 · Titel\n\n- a\n\n## 2026.12.26+5\n\n- b\n'
        self.assertEqual(package.section(text, '2026.12.27+1'), '## 2026.12.27+1 · Titel\n\n- a\n')
        self.assertEqual(package.section(text, '2026.12.26+5'), '## 2026.12.26+5\n\n- b\n')
        self.assertEqual(package.section(text, '2026.1.1+1'), '')


def tar_with(entries: dict) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode='w:gz') as tar:
        for name, data in entries.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    return buf.getvalue()


class InstallerTest(unittest.TestCase):
    def test_versions(self):
        self.assertEqual(upd.normal('v2026.12.27+1'), '2026.12.27+1')
        self.assertEqual(upd.normal('2026.12.27-1'), '2026.12.27+1')
        self.assertEqual(upd.file_name('2026.12.27+1'), 'sms-2026.12.27-1.tar.gz')
        self.assertLess(upd.version_key('2026.12.9+3'), upd.version_key('2026.12.10+1'))
        self.assertLess(upd.version_key('2026.12.27+2'), upd.version_key('2026.12.27+10'))
        with self.assertRaises(upd.Failure):
            upd.version_key('latest')

    def write(self, root: Path, name: str, data: bytes) -> Path:
        path = root / name
        path.write_bytes(data)
        path.with_name(name + '.sha256').write_text(f'{hashlib.sha256(data).hexdigest()}  {name}\n')
        return path

    def test_unpack_replaces_owned_keeps_settings(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            (root / 'db' / 'migrations').mkdir(parents=True)
            (root / 'db' / 'migrations' / 'gone.sql').write_text('old')
            (root / '.env').write_text('A=1\n')
            (root / 'sms.config.yaml').write_text('mine')
            pkg = self.write(
                root,
                'p.tar.gz',
                tar_with({'sms/VERSION': b'2026.12.27+1\n', 'sms/db/migrations/0001.sql': b'new', 'sms/compose.yaml': b'x'}),
            )
            upd.unpack(pkg, root)
            self.assertFalse((root / 'db' / 'migrations' / 'gone.sql').exists())
            self.assertEqual((root / 'db' / 'migrations' / '0001.sql').read_text(), 'new')
            self.assertEqual((root / '.env').read_text(), 'A=1\n')
            self.assertEqual((root / 'sms.config.yaml').read_text(), 'mine')
            self.assertEqual(upd.installed(root), '2026.12.27+1')
            self.assertEqual(upd.package_version(pkg), '2026.12.27+1')

    def test_unpack_refuses_unsafe_entries(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            for bad in ('sms/../evil', '/etc/passwd', 'other/x', 'sms/.env', 'sms/sms.config.yaml'):
                pkg = self.write(root, 'bad.tar.gz', tar_with({'sms/VERSION': b'2026.12.27+1', bad: b'x'}))
                with self.assertRaises(upd.Failure, msg=bad):
                    upd.unpack(pkg, root)
            self.assertFalse((root / 'VERSION').exists())

    def test_checksum(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            pkg = self.write(root, 'p.tar.gz', b'data')
            upd.verify(pkg)
            pkg.write_bytes(b'other')
            with self.assertRaises(upd.Failure):
                upd.verify(pkg)

    def test_required_env(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            (root / 'compose.yaml').write_text('a: ${A:?missing}\nb: ${B:-x}\nc: ${C:?missing}\n')
            (root / '.env').write_text("A='1'\nC=\n")
            self.assertEqual(upd.required_env(root), ['C'])
            upd.append_env(root, {'C': 'z'})
            self.assertEqual(upd.required_env(root), [])
            self.assertEqual(upd.read_env(root)['A'], '1')

    def test_state(self):
        with tempfile.TemporaryDirectory() as t:
            root = Path(t)
            self.assertEqual(upd.load_state(root), {})
            upd.save_state(root, {'current': '2026.12.27+1'})
            self.assertEqual(json.loads((root / '.releases' / 'state.json').read_text())['current'], '2026.12.27+1')


if __name__ == '__main__':
    unittest.main()
