import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { landscapes } from '../demo/landscapes.js';

// Only ship the static demo and the files used by the public code examples.
// In particular, dist/ can also hold local archives and unrelated applications.
export async function writePages({ html, app, report, capture, license, gallery }) {
  const mark = html.match(/<div class="brand">\s*(<svg[^>]*>[\s\S]*?<\/svg>)/)?.[1];
  if (!mark || !report.includes('href="./LiquidGlass.html"')) throw Error('Check demo markup');
  const icon = '<link rel="icon" type="image/svg+xml" href="./mark.svg">';
  const version = (data) => createHash('sha256').update(data).digest('hex').slice(0, 12);
  const css = await readFile('demo/style.css');
  const start = html
    .replace('./demo/style.css', './demo/style.css?v=' + version(css))
    .replace(
      '</head>',
      '  ' + icon + '\n  <link rel="preload" as="image" href="' + landscapes[0].src + '">\n</head>'
    )
    .replace('./src/liquid-glass.css', './liquid-glass.css')
    .replace(
      '<script src="./node_modules/html2canvas/dist/html2canvas.min.js">',
      '<script defer src="./demo/html2canvas.min.js">'
    )
    .replace(
      '<script type="module" src="./demo/main.js">',
      `<script defer src="./demo/main.js?v=${version(app)}">`
    )
    .replaceAll('./demo/phone.html', './LiquidGlass-phone.html');
  const phone = report
    .replace('</head>', icon + '\n</head>')
    .replace('href="./LiquidGlass.html"', 'href="./"');

  const files = new Map([
    ['.nojekyll', ''],
    ['index.html', start],
    ['mark.svg', mark.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')],
    ['LiquidGlass-phone.html', phone],
    ['demo/main.js', app],
    ['demo/html2canvas.min.js', '/* html2canvas\n' + license + '*/\n' + capture],
    ['demo/style.css', css],
  ]);
  if (gallery) files.set('ColorGallery-preview.html', gallery);
  for (const { src } of landscapes) {
    if (!/^\.\/demo\/[a-z0-9-]+\.webp$/.test(src)) throw Error('Invalid landscape path: ' + src);
    files.set(src.slice(2), await readFile(src));
  }
  for (const name of [
    'liquid-glass.js',
    'liquid-glass.global.js',
    'liquid-glass.d.ts',
    'liquid-glass.css',
    'NotoSansSC-UI.woff2',
    'NotoSansSC.woff2',
    'NotoSansSC-OFL.txt',
    'quickstart.html',
  ]) {
    const data = await readFile('dist/' + name);
    files.set(
      name,
      name === 'quickstart.html' ? data.toString().replace('<title>', icon + '\n<title>') : data
    );
  }

  // Fail closed if a previous build or an unrelated tool left extra files.
  const out = 'dist/pages/';
  await mkdir(out + 'demo', { recursive: true });
  for (const prefix of ['', 'demo/']) {
    for (const entry of await readdir(out + prefix, { withFileTypes: true })) {
      if (!prefix && entry.name === 'demo' && entry.isDirectory()) continue;
      if (!entry.isFile() || !files.has(prefix + entry.name)) {
        throw Error('Unexpected Pages output: ' + prefix + entry.name);
      }
    }
  }
  for (const [path, data] of files) await writeFile(out + path, data);
  console.log('GitHub Pages: ' + out + 'index.html (' + files.size + ' files)');
}
