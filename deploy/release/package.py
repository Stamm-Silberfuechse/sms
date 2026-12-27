#!/usr/bin/env python3
"""Assembles the release package of one version (#5): what a server needs besides Docker, Python 3 and PyYAML.

    python3 deploy/release/package.py --src CHECKOUT --app CHECKOUT/dist --version 2026.12.27+1 \\
        --api-image ghcr.io/stamm-silberfuechse/sms-api@sha256:... --out OUT

CHECKOUT is the source of the released tag; the scripts of this folder (sms-update, INSTALL.md) come from the checkout this file
lives in, so an older tag can be packaged with the current installer. Writes OUT/sms-<version with - instead of +>.tar.gz and its
.sha256. The package has one folder `sms/` with:

    compose.yaml          the backend stack, sms-api as a pinned image instead of a build
    db/                   init scripts, migrations, database tests, grants
    app/                  the built app (without config.json: sms-update writes it per installation)
    sms-admin.py, generate-env.py, csp.py, check-tokens.py, storage-gateway.sh, sms.config.example.yaml, IMPORT.md,
    authentik/, secrets/README.md, sms-update, INSTALL.md, CHANGELOG.md, VERSION

Never in it: .env, sms.config.yaml, secrets, sources of sms-api (they are in the image) or anything of the development checkout.
"""

import argparse
import hashlib
import io
import re
import sys
import tarfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
# files of deploy/ that go along as they are
DEPLOY_FILES = (
    'sms-admin.py',
    'generate-env.py',
    'csp.py',
    'check-tokens.py',
    'storage-gateway.sh',
    'sms.config.example.yaml',
    'IMPORT.md',
    'secrets/README.md',
)
DEPLOY_DIRS = ('db', 'authentik')
EXECUTABLE = {'sms-update', 'sms-admin.py', 'generate-env.py', 'csp.py', 'check-tokens.py', 'storage-gateway.sh'}
VERSION = re.compile(r'^\d{4}\.\d{1,2}\.\d{1,2}\+\d+$')
IMAGE = re.compile(r'^[a-z0-9._-]+(:\d+)?(/[a-z0-9._-]+)+(:[\w.-]+)?@sha256:[0-9a-f]{64}$')
# the api service's image line and build block in deploy/compose.yaml
API_IMAGE_LINE = re.compile(r'^(\s+)image: \$\{API_IMAGE:-[^}]*\}\s*$', re.M)


def release_compose(text: str, image: str) -> str:
    """compose.yaml with sms-api as the pinned image: the api service loses its `build:` block, its image line names the image"""
    lines = text.splitlines(keepends=True)
    out, i, in_api = [], 0, False
    while i < len(lines):
        line = lines[i]
        if re.match(r'^  [a-z][\w-]*:\s*$', line):
            in_api = line.strip() == 'api:'
        if in_api and re.match(r'^    build:\s*$', line):
            i += 1
            # the block: everything indented deeper than `build:` (and the comments inside it)
            while i < len(lines) and (lines[i].startswith('      ') or not lines[i].strip()):
                i += 1
            continue
        out.append(line)
        i += 1
    result, n = API_IMAGE_LINE.subn(lambda m: f'{m.group(1)}image: {image}', ''.join(out))
    if n != 1:
        raise ValueError('compose.yaml: the image line of the api service (image: ${API_IMAGE:-...}) was not found exactly once')
    if re.search(r'^    build:', result, re.M):
        raise ValueError('compose.yaml: a build block is left')
    header = (
        f'# Release package: sms-api is the image {image.split("@", maxsplit=1)[0]}, pinned by digest.\n'
        '# Do not edit here: sms-update replaces this file with every update. Settings: .env (ports, project, profiles).\n'
    )
    return header + result


def section(changelog: str, version: str) -> str:
    """the changelog section of this version (empty when there is none)"""
    m = re.search(rf'^## {re.escape(version)}\b.*?(?=^## |\Z)', changelog, re.M | re.S)
    return m.group(0).strip() + '\n' if m else ''


def add(tar: tarfile.TarFile, name: str, data: bytes, mtime: float) -> None:
    info = tarfile.TarInfo(f'sms/{name}')
    info.size = len(data)
    info.mtime = int(mtime)
    info.mode = 0o755 if Path(name).name in EXECUTABLE else 0o644
    info.uname = info.gname = 'root'
    tar.addfile(info, io.BytesIO(data))


def files_below(root: Path):
    for path in sorted(root.rglob('*')):
        if path.is_file() and '__pycache__' not in path.parts and path.name != '.DS_Store':
            yield path


def build(src: Path, app: Path, version: str, image: str, out: Path) -> Path:
    if not VERSION.match(version):
        raise ValueError(f'not a release version: {version!r} (expected <year>.<month>.<day>+<n>)')
    if not IMAGE.match(image):
        raise ValueError(f'the api image must be pinned by digest (name@sha256:...): {image!r}')
    if not (app / 'index.html').is_file():
        raise ValueError(f'{app} holds no built app (index.html missing)')
    if (app / 'config.json').exists():
        raise ValueError(f"{app}/config.json exists: the package must not carry an installation's config")
    deploy = src / 'deploy'
    mtime = time.time()
    out.mkdir(parents=True, exist_ok=True)
    target = out / f'sms-{version.replace("+", "-")}.tar.gz'
    with tarfile.open(target, 'w:gz') as tar:
        add(tar, 'VERSION', f'{version}\n'.encode(), mtime)
        add(tar, 'compose.yaml', release_compose((deploy / 'compose.yaml').read_text(), image).encode(), mtime)
        for name in DEPLOY_FILES:
            path = deploy / name
            if path.exists():
                add(tar, name, path.read_bytes(), mtime)
        for name in DEPLOY_DIRS:
            for path in files_below(deploy / name):
                add(tar, path.relative_to(deploy).as_posix(), path.read_bytes(), mtime)
        for path in files_below(app):
            add(tar, f'app/{path.relative_to(app).as_posix()}', path.read_bytes(), mtime)
        changelog = (src / 'CHANGELOG.md').read_text() if (src / 'CHANGELOG.md').exists() else ''
        add(tar, 'CHANGELOG.md', (section(changelog, version) or f'## {version}\n').encode(), mtime)
        add(tar, 'sms-update', (HERE / 'sms-update').read_bytes(), mtime)
        add(tar, 'INSTALL.md', (HERE / 'INSTALL.md').read_bytes(), mtime)
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    (out / f'{target.name}.sha256').write_text(f'{digest}  {target.name}\n')
    return target


def main(argv: list[str]) -> None:
    p = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    p.add_argument('--src', required=True, type=Path)
    p.add_argument('--app', required=True, type=Path)
    p.add_argument('--version', required=True)
    p.add_argument('--api-image', required=True)
    p.add_argument('--out', required=True, type=Path)
    args = p.parse_args(argv)
    try:
        target = build(args.src, args.app, args.version, args.api_image, args.out)
    except ValueError as e:
        sys.exit(str(e))
    print(target)


if __name__ == '__main__':
    main(sys.argv[1:])
