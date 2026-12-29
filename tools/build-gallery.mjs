// Self-contained, read-only browser preview. This file is deliberately outside the
// reusable library bundle. None of the application server code is imported.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { transform } from 'esbuild';
import { galleryFixture, galleryRoot as app, galleryWeb as src } from './gallery-fixture.mjs';
import { landscape } from '../demo/landscape.js';
const read = (name) => readFile(join(src, name), 'utf8');
const script = (text) => '<script>' + text.replace(/<\/script/gi, '<\\/script') + '</script>';
// A short original text keeps the chapter list, bookmarks and progress
// usable in a single file, including on machines with no local server.
function sampleBook() {
  const chapters = [
    [
      '一　渡口',
      '最后一只渡船离岸时，阿澄在候船室捡到一本图书证。塑封的边沿磨得发白，照片栏里画着一艘蓝色小船。',
      '背面盖了枚小小的章。她把纸片侧向灯光，才读出那几个凹进去的字。',
      '“还书处随水位移动。”',
    ],
    [
      '二　借阅日',
      '第二天正好赶集。她问过卖豆花的阿婆，又问了补鞋的师傅。两人都说，那是老沙洲上的图书室，早就搬走了。',
      '“几点搬的？”一个扎红头绳的孩子从摊子底下钻出来。',
      '阿澄愣住了。她原本想问的是哪一年。',
    ],
    [
      '三　水尺',
      '孩子领她走到石阶尽头。桥墩上钉着三把水尺，一把标着数字，另两把写着地名。',
      '这会儿，水刚漫过“南街”，离“榕树码头”还差两指。孩子指着岸边那棵大树说，等到影子碰着你的鞋尖，就往下看。',
    ],
    [
      '四　开门',
      '树影只差一点的时候，水面下先传来一声铃响。',
      '一艘平底船从桥洞里滑了出来。船舱两侧全是书架，靠窗留着一张小桌，台灯的拉线轻轻敲着玻璃。',
      '“今天开得晚，”船上的老人说，“上游有风。”',
    ],
    [
      '五　失物',
      '阿澄把图书证递过去。老人从抽屉里拿出一沓一模一样的证，铺得满桌都是，每张上面都画着一艘小船。',
      '“我想还给丢了它的人。”',
      '“那你得先借一本书。”老人翻开登记簿，指了指最后一栏。那一栏写着“下一位读者”。',
    ],
    [
      '六　夹页',
      '她借了一本河道图志。书里夹着历年读者画的地图，有的标出哪里能捡到蓝玻璃，有的只画了一条回家的近路。',
      '最新的一张画到候船室就断了。纸的右下角，铅笔写着一句话。',
      '“请把你今天走过的路接上。”',
    ],
    [
      '七　下游',
      '傍晚，阿澄用红铅笔画上豆花摊、补鞋的棚子和三把水尺。她小心地把纸夹回书里，沿着河堤跑到下一站。',
      '船还没来。等船的长椅上坐着一个背书包的小姑娘，正用鞋尖在地上画画。',
      '阿澄把图书证放在长椅的另一头，让那艘蓝色小船朝着她。',
    ],
  ];
  const content = chapters
    .map(
      ([title, ...lines]) => '[chapter:' + title + ']\n' + lines.map((line) => '　　' + line).join('\n')
    )
    .join('\n[newpage]\n');
  const marks = [
    '还书处随水位移动。',
    '她原本想问的是哪一年。',
    '水刚漫过“南街”',
    '水面下先传来一声铃响。',
    '下一位读者',
    '请把你今天走过的路接上。',
    '让那艘蓝色小船朝着她。',
  ].map((quote, i) => {
    const position = content.indexOf(quote);
    if (position < 0) throw Error('Missing preview bookmark');
    return { position, end: position + quote.length, note: '', updated: i + 1 };
  });
  return {
    pid: '21005',
    title: '水上的图书室',
    pages: chapters.length,
    cover: true,
    content,
    reading: { uid: '1001', position: 0, percent: 0, marks },
  };
}

function preview(fixture, illustrate, book) {
  const params = new URLSearchParams(location.search);
  const off = params.get('glass') === 'off';
  const { art, data } = fixture(innerWidth < 600, illustrate, book);
  if (params.get('overlay') === '1') data('/api/settings').settings.overlayInfo = true;
  if (params.get('panes') === '1') data('/api/settings').settings.rightOpen = true;
  if (params.get('reader') === '1') data('/api/settings').settings.filterTypes = ['novel'];
  // Optionally open mid-break. Let the app handle its normal startup
  // snapshot, polling and dismissal, using only the in-memory queue.
  let resume = params.get('rest') === '1' ? performance.now() + 125000 : 0;
  if (resume) {
    data('/api/queue').pacer = {
      enabled: true,
      get paused() {
        return this.remainingMs > 0;
      },
      get remainingMs() {
        return Math.max(0, resume - performance.now());
      },
      pauseMs: 240000,
      pauseRequests: 132,
      limits: { pauseChance: 0.015, perRequestMs: 2000, minPauseMs: 180000, maxPauseMs: 900000 },
    };
  }
  const cache = new Map();
  function picture(path) {
    path = path
      .split('?')[0]
      .replace('/cover/', '/thumb/')
      .replace(
        /^\/api\/(?:full|thumb)\/(\d+)\/(\d+)$/,
        (_, pid, n) => '/api/thumb/' + (Number(pid) + Number(n) * 3)
      );
    if (!cache.has(path)) {
      const svg = art(path);
      cache.set(path, {
        url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg).replaceAll("'", '%27'),
        size: new TextEncoder().encode(svg).byteLength,
      });
    }
    return cache.get(path);
  }
  // A local comparison needs two genuinely different sources. Chromium's
  // canvas can encode WebP offline. The actual app still uses server AVIF.
  async function compress(photo) {
    const image = new Image();
    image.src = photo.url;
    await image.decode();
    const canvas = new OffscreenCanvas(image.naturalWidth, image.naturalHeight);
    canvas.getContext('2d').drawImage(image, 0, 0);
    // The tiny vector originals often beat a normal raster encode. Use a
    // visibly lossy example at the same dimensions for the comparison.
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.04 });
    photo.compressed = URL.createObjectURL(blob);
    return blob.size;
  }
  window.galleryPhoto = (path) => {
    const photo = picture(path);
    return /[?&]v=compressed(?:&|$)/.test(path) ? photo.compressed : photo.url;
  };
  window.fetch = async (path, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase();
    if (typeof path !== 'string' || !path.startsWith('/api/'))
      return new Response(null, { status: 404 });
    if (resume && path === '/api/pacer/skip' && method === 'POST') {
      resume = 0;
      return Response.json({ skipped: true, pacer: data('/api/queue').pacer });
    }
    const progress =
      path === '/api/novel-reading/' + book.pid &&
      method === 'POST' &&
      JSON.parse(opts.body).op === 'progress';
    if (method !== 'GET' && method !== 'HEAD' && path !== '/api/settings' && !progress)
      return Response.json({ error: '离线预览不执行写操作' }, { status: 403 });
    if (method === 'GET' && /^\/api\/media\/\d+\/\d+$/.test(path)) {
      const photo = picture(path.replace('/media/', '/full/'));
      photo.encoding ??= compress(photo);
      return Response.json({
        hasOriginal: true,
        origBytes: photo.size,
        ext: 'SVG',
        hasCompressed: true,
        avifBytes: await photo.encoding,
      });
    }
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
      // The tag picker can occupy a separate pane. Keep navigation live in both.
      if (
        e.target.closest(
          'a:not(#previewSource), #accountPop button,#accountPop .acct-row,#btnConfig,#lbShare,#lbCopy,.card-copy,.card-bm,.side-right button,.lb-panel button:not([data-media-version]),.stars,.ctx-menu,#glassCardActions,#glassViewerActions,:is(#glassSideActions,#glassSideGroups) button:not([data-lg-submenu],[data-lg-back]),.side-menu,#followsRefresh,#addAuthor,.auto-fetch button,#rdEdit,#rdMark,#rdCopy,#rdMarks button:not(.rd-place)'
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
        e.target.closest('.as-stars[role=slider]') &&
        /^(Arrow(Up|Down|Left|Right)|Home|End)$/.test(e.key)
      )
        return readonly(e);
      if (document.querySelector('#reader:not([hidden])')) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') readonly(e);
        return;
      }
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
        '(' +
          preview.toString() +
          ')(' +
          galleryFixture.toString() +
          ',' +
          landscape.toString() +
          ',' +
          JSON.stringify(sampleBook()) +
          ')'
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
    const markup = await transform(await read('novel-markup.js'), {
      format: 'iife',
      globalName: 'GalleryNovelMarkup',
      target: 'chrome120',
      charset: 'utf8',
    });
    const loadMarkup = /import\('\.\/novel-markup\.js\?v=\d+'\)/;
    if (!loadMarkup.test(js)) throw Error('Check the offline reader import');
    js = markup.code + '\n' + js.replace(loadMarkup, 'Promise.resolve(GalleryNovelMarkup)');
    js = js.replaceAll("name: '压缩 avif'", "name: '压缩 WebP'");
    // Make the image URL expressions emit local, synthetic data URLs.
    // Their source is entirely deterministic, no runtime prototype changes.
    js = js.replace(
      /\/api\/(?:avatar|thumb|full|cover)\/\$\{[^}]+\}[^"`\n]*/g,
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
