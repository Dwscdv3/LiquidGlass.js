import { existsSync } from 'node:fs';
import { fontCSS } from './font-css.mjs';
import { galleryWeb } from './gallery-fixture.mjs';
import { build } from 'esbuild';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';

await mkdir('dist', { recursive: true });
const bundle = {
  bundle: true,
  target: 'chrome120',
  minify: true,
  legalComments: 'inline',
  charset: 'utf8',
};
await build({
  ...bundle,
  entryPoints: ['src/liquid-glass.js'],
  format: 'esm',
  outfile: 'dist/liquid-glass.js',
});
await build({
  ...bundle,
  entryPoints: ['src/liquid-glass.js'],
  globalName: 'LiquidGlassJS',
  format: 'iife',
  outfile: 'dist/liquid-glass.global.js',
});
const result = await build({ ...bundle, entryPoints: ['demo/main.js'], format: 'iife', write: false });
const read = (path) => readFile(path, 'utf8');
await writeFile(
  'dist/quickstart.html',
  (await read('demo/quickstart.html')).replaceAll('../dist/', './')
);
const uiStyle = await read('src/liquid-glass.css');
const ofl = (await read('assets/NotoSansSC-OFL.txt')).replace(/[ \t]+$/gm, '');
const inlineFace = (await readFile('assets/NotoSansSC-UI.woff2')).toString('base64');
await copyFile('assets/NotoSansSC-UI.woff2', 'dist/NotoSansSC-UI.woff2');
const components = '/* ' + ofl + ' */\n' + fontCSS(uiStyle, inlineFace);
await copyFile('assets/NotoSansSC.woff2', 'dist/NotoSansSC.woff2');
await copyFile('src/liquid-glass.d.ts', 'dist/liquid-glass.d.ts');
await copyFile('assets/NotoSansSC-OFL.txt', 'dist/NotoSansSC-OFL.txt');
await writeFile('dist/liquid-glass.css', fontCSS(uiStyle));
const [html, css, capture, license] = await Promise.all([
  read('index.html'),
  read('demo/style.css'),
  read('node_modules/html2canvas/dist/html2canvas.min.js'),
  read('node_modules/html2canvas/LICENSE'),
]);
if (
  !html.includes('<link rel="stylesheet" href="./demo/style.css">') ||
  !html.includes('<script src="./node_modules/html2canvas/dist/html2canvas.min.js"></script>') ||
  !html.includes('<script type="module" src="./demo/main.js"></script>')
) {
  throw Error('Expected demo assets were not found in index.html');
}
function script(text) {
  return '<script>' + text.replace(/<\/script/gi, '<\\/script') + '</script>';
}
// Preserve the single-file demos. Photos stay outside the library bundles.
let demo = result.outputFiles[0].text;
for (const name of ['alpine', 'coast', 'dunes']) {
  const path = './demo/' + name + '.webp';
  const data = await readFile(path);
  if (!demo.includes(path)) throw Error('Missing demo photograph ' + path);
  demo = demo.replaceAll(path, 'data:image/webp;base64,' + data.toString('base64'));
}
// A plain library checkout has no 色廊 worktree. Never pick up an
// arbitrary stale preview from dist when preparing the public site.
const gallery = existsSync(galleryWeb + '/index.html')
  ? (await import('./build-gallery.mjs')).galleryHTML
  : null;
const galleryLink = ' data-gallery="./dist/ColorGallery-preview.html?overlay=1"';
const home = html.replace(galleryLink, gallery ? galleryLink.replace('./dist/', './') : '');
const offline = home
  .replaceAll('./demo/phone.html', './LiquidGlass-phone.html')
  .replace(
    '<link rel="stylesheet" href="./src/liquid-glass.css">',
    () => '<style>' + components + '</style>'
  )
  .replace('<link rel="stylesheet" href="./demo/style.css">', () => '<style>' + css + '</style>')
  .replace('<script src="./node_modules/html2canvas/dist/html2canvas.min.js"></script>', () =>
    script('/* html2canvas\n' + license + '*/\n' + capture)
  )
  .replace('<script type="module" src="./demo/main.js"></script>', () => script(demo));
await writeFile('dist/LiquidGlass.html', offline);
await writeFile('dist/LiquidGlass-loading.html', offline.replace('<html ', '<html data-prewarm '));
await writeFile('dist/LiquidGlass-motion.html', offline.replace('<html ', '<html data-start="motion" '));
await writeFile(
  'dist/LiquidGlass-components.html',
  offline.replace('<html ', '<html data-start="components" ')
);
await writeFile('dist/LiquidGlass-album.html', offline.replace('<html ', '<html data-start="album" '));
console.log('Offline demo: dist/LiquidGlass.html');

// Place the phone in a separate browsing context. An open popover then
// occupies only the phone, leaving the scrubber usable at all times.
async function phonePage(name) {
  const [page, styles, js] = await Promise.all([
    read('demo/' + name + '.html'),
    read('demo/' + name + '.css'),
    build({ ...bundle, entryPoints: ['demo/' + name + '.js'], format: 'iife', write: false }),
  ]);
  return page
    .replace(
      '<link rel="stylesheet" href="../src/liquid-glass.css">',
      () => '<style>' + components + '</style>'
    )
    .replace('<link rel="stylesheet" href="./' + name + '.css">', () => '<style>' + styles + '</style>')
    .replace('<script type="module" src="./' + name + '.js"></script>', () =>
      script(js.outputFiles[0].text)
    );
}
const [phone, stage, series, cues, colors, crests, tabs] = await Promise.all([
  phonePage('phone'),
  phonePage('phone-stage'),
  read('demo/phone-data.json'),
  read('demo/phone-cues.json'),
  read('demo/phone-color.json'),
  read('demo/phone-crest.json'),
  read('demo/phone-tab.json'),
]);
const embed = stage
  .replaceAll('&', '&amp;')
  .replaceAll('"', '&quot;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;');
const json = (raw) => JSON.stringify(JSON.parse(raw)).replaceAll('<', '\\u003c');
const report = phone
  .replace('src="./phone-stage.html"', () => 'srcdoc="' + embed + '"')
  .replace('<script id="series" type="application/json">', (a) => a + json(series))
  .replace('<script id="cues" type="application/json">', (a) => a + json(cues))
  .replace('<script id="colors" type="application/json">', (a) => a + json(colors))
  .replace('<script id="tabs" type="application/json">', (a) => a + json(tabs))
  .replace('<script id="crests" type="application/json">', (a) => a + json(crests))
  .replace('href="../index.html"', 'href="./LiquidGlass.html"');
await writeFile('dist/LiquidGlass-phone.html', report);
console.log('Phone measurements: dist/LiquidGlass-phone.html');

if (process.argv.includes('--pages')) {
  const { writePages } = await import('./pages.mjs');
  await writePages({
    html: home,
    app: result.outputFiles[0].contents,
    report,
    capture,
    license,
    gallery,
  });
}
