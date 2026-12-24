// Self-contained, read-only browser preview. This file is deliberately outside the
// reusable library bundle. None of the application server code is imported.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { galleryFixture } from './gallery-fixture.mjs';
import { landscape } from '../demo/landscape.js';
const app = '.worktrees/PERView',
  src = join(app, 'web');
const read = (name) => readFile(join(src, name), 'utf8');
const script = (text) => '<script>' + text.replace(/<\/script/gi, '<\\/script') + '</script>';
function preview(fixture, illustrate) {
  const params = new URLSearchParams(location.search);
  const off = params.get('glass') === 'off';
  const { art, data } = fixture(innerWidth < 600, illustrate);
  if (params.get('overlay') === '1') data('/api/settings').settings.overlayInfo = true;
  const cache = new Map();
  window.galleryPhoto = (path) => {
    if (!cache.has(path))
      cache.set(
        path,
        'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(art(path)).replaceAll("'", '%27')
      );
    return cache.get(path);
  };
  window.fetch = async (path, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase();
    if (typeof path !== 'string' || !path.startsWith('/api/'))
      return new Response(null, { status: 404 });
    if (method !== 'GET' && method !== 'HEAD' && path !== '/api/settings')
      return Response.json({ error: '离线预览不执行写操作' }, { status: 403 });
    return Response.json(data(path, method, opts.body));
  };
  const hint = document.getElementById('previewHint'),
    swap = document.getElementById('previewSwap');
  const idle = '色廊  ·  实验预览，作品和账号均为虚构';
  let timer;
  function readonly(event) {
    if (event) {
      event.stopImmediatePropagation();
      event.preventDefault();
    }
    hint.textContent = '此预览只演示浏览和外观，不执行账号、复制或下载操作';
    clearTimeout(timer);
    timer = setTimeout(() => (hint.textContent = idle), 2600);
  }
  hint.textContent = idle;
  window.open = () => {
    readonly();
    return null;
  };
  swap.textContent = off ? '体验玻璃' : '对比原版';
  swap.onclick = () => {
    params.set('glass', off ? 'on' : 'off');
    params.set('overlay', document.body.classList.contains('overlay-info') ? '1' : '0');
    location.search = params.toString();
  };
  document.addEventListener(
    'click',
    (e) => {
      // Both keyboard activation and pointer selection click a command row.
      // The artwork preview is a sibling of the commands in the same popover.
      if (
        e.target.closest(
          'a:not(#previewSource), #accountPop button,#accountPop .acct-row,#btnConfig,#lbShare,#lbCopy,.card-copy,.card-bm,.side-right button,.lb-panel button,.stars,.ctx-menu,#glassCardActions,.side-menu,#followsRefresh,#addAuthor,.auto-fetch button'
        )
      )
        readonly(e);
    },
    true
  );
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        e.target.closest('input,textarea,[contenteditable=true]') ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return;
      if (['t', 'c', 'l', 'b', 'e'].includes(e.key.toLowerCase())) readonly(e);
    },
    true
  );
  document.addEventListener('submit', readonly, true);
}
let html = await read('index.html');
const license = await readFile(join(app, 'LICENSE'), 'utf8');
const csp =
  "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'";
html = html
  .replace(
    '<meta charset="utf-8">',
    () => '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + csp + '">'
  )
  .replace('<title>色廊</title>', '<title>色廊 · 液态玻璃实验预览</title>')
  .replace(/<link rel="icon"[^>]*>/, '<link rel="icon" href="data:,">')
  .replace(
    '<body>',
    () =>
      `<body>
  <style>
  #previewBar {user-select:none;font:12px/16px var(--ui-font);display:flex;align-items:center;gap:10px;padding:5px 14px;color:var(--muted);background:var(--panel);border-bottom:1px solid var(--line);flex:none}
  #previewSwap{margin-left:auto;flex:none;color:var(--accent);background:transparent;cursor:pointer;font:inherit;font-weight:550;border:0;border-radius:16px;padding:5px 9px}
  #previewSwap:hover{background:var(--panel-2)}
  #previewSource{flex:none;color:var(--accent);text-decoration:none}
  #previewSource:hover{text-decoration:underline}
  </style>
  <div id="previewBar"><span id="previewHint" role="status"></span><button id="previewSwap" type="button"></button><a id="previewSource" href="https://github.com/Dwscdv3/pixiv-PERView/tree/experiment/liquid-glass-ui" rel="noopener noreferrer" target="_blank">色廊源码 ↗</a></div>` +
      script(
        '(' + preview.toString() + ')(' + galleryFixture.toString() + ',' + landscape.toString() + ')'
      )
  );
for (const [, name] of [...html.matchAll(/<link rel="stylesheet" href="([\w.-]+)\?v=\d+">/g)]) {
  let source = await read(name);
  if (name === 'liquid-glass.css')
    source = source.replace(/url\(["']?NotoSansSC\.woff2\?v=\d+["']?\)/g, 'local("Noto Sans SC")');
  html = html.replace(
    new RegExp('<link rel="stylesheet" href="' + name.replace('.', '\\.') + '\\?v=\\d+">'),
    () => '<style>' + source + '</style>'
  );
}
for (const [tag, name] of [...html.matchAll(/<script src="([\w.-]+)\?v=\d+"><\/script>/g)]) {
  let js = await read(name);
  if (name === 'app.js') {
    // Make the image URL expressions emit local, synthetic data URLs.
    // Their source is entirely deterministic, no runtime prototype changes.
    js = js.replace(
      /\/api\/(?:avatar|thumb|full)\/\$\{[^}]+\}[^"`\n]*/g,
      (path) => '${galleryPhoto(`' + path + '`)}'
    );
  }
  html = html.replace(tag, () => script(js));
}
if (/<script src=|<link rel="stylesheet"/.test(html)) throw Error('Expected a self-contained preview');
html = html.replace(
  '</body>',
  () => '<script type="text/plain" id="license">色廊 · GPL-3.0-or-later\n' + license + '</script></body>'
);
export const galleryHTML = html;
await mkdir('dist', { recursive: true });
await writeFile('dist/ColorGallery-preview.html', html);
console.log('dist/ColorGallery-preview.html, only synthetic media and stubbed API');
