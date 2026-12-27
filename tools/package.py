"""Build reproducible local packages using only trusted project paths.

Run after npm run build. No network, git history, browser profiles, local
measurements outside the reviewed reports or gallery checkout are needed.
"""
import gzip
from hashlib import sha256
import io
import json
from pathlib import Path
import re
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'dist'
RUNTIME = (
    'liquid-glass.js', 'liquid-glass.global.js', 'liquid-glass.css',
    'liquid-glass.d.ts', 'NotoSansSC-UI.woff2', 'NotoSansSC.woff2',
    'NotoSansSC-OFL.txt', 'quickstart.html',
)
DEMOS = ('LiquidGlass.html', 'LiquidGlass-loading.html', 'LiquidGlass-album.html',
         'LiquidGlass-components.html', 'LiquidGlass-motion.html', 'LiquidGlass-phone.html')
TOP = (
    '.gitattributes', '.gitignore', '.prettierrc.json', 'AGENTS.md', 'README.md', 'GUIDE.md', 'FONTS.md', 'MOTION.md',
    'COMPONENTS.md', 'RESULTS.md', 'PITFALLS.md', 'DENSITY.md', 'index.html', 'package.json', 'package-lock.json',
    'measurements.json', 'motion-measurements.json', 'phone-luminance.csv', 'phone-rim.csv',
    'HDR-PHONE.md', 'demo/phone-data.json', 'demo/phone-cues.json', 'demo/phone-color.json',
    'demo/phone-tab.json', 'demo/phone-crest.json', 'phone-active.csv',
    'test/apple-press.json', 'test/phone-scale.json', 'test/phone-pull.json', 'test/phone-spot.json', 'test/phone-return.json', 'test/phone-tracks.json', 'test/phone-edges.json', 'test/phone-transfer.json', 'test/phone-toolbar.json',
)
FOLDERS = {
    'assets': {'.woff2', '.avif', '.txt'},
    'demo': {'.js', '.css', '.html', '.webp'},
    'src': {'.js', '.ts', '.css'},
    'test': {'.js', '.mjs', '.html', '.ts'},
    'tools': {'.mjs', '.cmd', '.cpp', '.py'},
}


def project_file(path):
    if (not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(ROOT)
            or path.resolve() != path or path.stat().st_size == 0):
        raise ValueError(f'Unexpected project file {path}')
    return path.read_bytes()


def source_files():
    for name in TOP:
        yield name, project_file(ROOT / name)
    for folder, extensions in FOLDERS.items():
        for file in sorted((ROOT / folder).iterdir()):
            if file.name.startswith(('.', '_')) or file.suffix not in extensions:
                continue
            yield f'{folder}/{file.name}', project_file(file)
    for name in RUNTIME + DEMOS:
        yield f'dist/{name}', project_file(OUT / name)


def library(pkg):
    manifest = {
        'name': pkg['name'], 'version': pkg['version'], 'private': True,
        'type': 'module', 'main': './liquid-glass.js', 'types': './liquid-glass.d.ts',
        'exports': {
            '.': {'types': './liquid-glass.d.ts', 'default': './liquid-glass.js'},
            './liquid-glass.css': './liquid-glass.css',
            './liquid-glass.global.js': './liquid-glass.global.js',
        },
        'sideEffects': ['*.css', './liquid-glass.global.js'],
    }
    files = {n: project_file(OUT / n) for n in RUNTIME}
    files['package.json'] = (json.dumps(manifest, indent=2) + '\n').encode()
    files['README.md'] = """# LiquidGlass.js

面向 Chromium 的 DOM 组件库。解压后可直接打开 [quickstart.html](quickstart.html)。
保持两个 WOFF2 和 CSS 在同一目录。普通脚本入口是 `liquid-glass.global.js`，
在页面中提供 `LiquidGlassJS`。搭配 CSS 使用。选择 ES 模块时，通过本地
HTTP 服务或 HTTPS 加载 `liquid-glass.js`。使用本地 npm 压缩包可按以下方式接入。

```js
import { enhance, setTheme } from 'liquid-glass-dom-lab'
import 'liquid-glass-dom-lab/liquid-glass.css'

const root = document.querySelector('.lg-ui')
const ui = enhance(root, { observe: true })
setTheme(root, 'auto')
// 组件所在页面卸载时调用 ui.destroy()
```

在 HTML 中使用 `<section class="lg-ui"><button type="button" data-lg="button">收藏</button></section>`。
`data-lg="menu"` 的触发按钮通过 `aria-controls` 指向菜单面板。系统、浅色和深色主题
对应 `auto`、`light` 和 `dark`。详细接口见 [类型声明](liquid-glass.d.ts)。
在 Chromium 上优先使用 SVG 背景折射和 AVIF 高光。显示器、操作系统和浏览器
需要同时支持 HDR。常规屏幕有 SDR 回退。WebGPU 可选。

已有加载界面时可在可见的加载层上调用 `await prewarmGlass({ container: loading })`，
提前绘制菜单与面板的典型姿态。可以传入 `signal` 中断后续绘制。预热本身也会
占用渲染时间，默认关闭。函数返回时浏览器仍可能继续编译。

随包的 Noto Sans SC 和更名为 LG UI Sans SC 的界面子集适用
[SIL OFL 1.1](NotoSansSC-OFL.txt)。再分发字体时保留授权和版权声明。
苹方只按本地字体名称引用。字体许可仅适用于字体。此为本地实验包。
""".encode()
    return files


def write_zip(path, files):
    with zipfile.ZipFile(path, 'w') as z:
        for name, data in sorted(files.items()):
            entry = zipfile.ZipInfo(name)
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            entry.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(entry, data)
    with zipfile.ZipFile(path) as z:
        if z.testzip() or sorted(files) != sorted(z.namelist()):
            raise ValueError(f'Invalid zip {path}')
        for name in files:
            if z.read(name) != files[name]:
                raise ValueError(name)


def write_npm(path, files):
    with path.open('wb') as out:
        with gzip.GzipFile(fileobj=out, mode='wb', filename='', mtime=0) as gz:
            with tarfile.open(fileobj=gz, mode='w|', format=tarfile.USTAR_FORMAT) as archive:
                for name, data in sorted(files.items()):
                    info = tarfile.TarInfo('package/' + name)
                    info.size = len(data)
                    archive.addfile(info, io.BytesIO(data))
    with tarfile.open(path, 'r:gz') as archive:
        if sorted(archive.getnames()) != sorted('package/' + n for n in files):
            raise ValueError('Wrong .tgz file list')
        for name in files:
            if archive.extractfile('package/' + name).read() != files[name]:
                raise ValueError(name)


def main():
    pkg = json.loads(project_file(ROOT / 'package.json'))
    if pkg['name'] != 'liquid-glass-dom-lab' or not re.fullmatch(r'\d+\.\d+\.\d+', pkg['version']):
        raise ValueError('Check package metadata')
    if not OUT.is_dir() or OUT.resolve() != OUT:
        raise ValueError('Build dist/ first')
    files = library(pkg)
    source = dict(source_files())
    # The independent gallery worktree is not part of the source archive.
    for name in ('index.html', *(f'dist/{demo}' for demo in DEMOS)):
        source[name] = re.sub(rb' data-gallery="[^"]*"', b'', source[name], count=1)
    paths = [
        OUT / 'LiquidGlass-library.zip',
        OUT / f"{pkg['name']}-{pkg['version']}.tgz",
        OUT / 'LiquidGlass-prototype.zip',
    ]
    checks = OUT / 'SHA256SUMS.txt'
    if any(p.is_symlink() or p.resolve().parent != OUT for p in paths + [checks]):
        raise ValueError('Unexpected package path')
    write_zip(paths[0], files)
    write_npm(paths[1], files)
    write_zip(paths[2], source)
    lines = []
    for p in paths + [OUT / n for n in DEMOS + RUNTIME]:
        data = project_file(p)
        lines.append(f'{sha256(data).hexdigest()}  {p.name}\n')
        if p in paths:
            print(f'{p.name}  {len(data):,} bytes')
    checks.write_bytes(''.join(lines).encode())
    print(f'{len(files)} runtime files, {len(source)} source files. Contents verified.')


if __name__ == '__main__':
    main()
