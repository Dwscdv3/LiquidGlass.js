import { enhance, GlassMenu, GlassScrollEdge } from '../src/liquid-glass.js';
import { barControls } from './bar.js';
import { landscape } from './landscape.js';

const titles = [
  '云海',
  '南风',
  '蓝调时刻',
  '冬日来信',
  '海盐与玫瑰',
  '晓色',
  '暮光',
  '潮间带',
  '晚星',
  '薄荷岛',
  '春风',
  '四月平原',
  '紫色山谷',
  '白露',
  '夏日终曲',
  '落日之后',
];
const themes = ['auto', 'light', 'dark'];
const glyph = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

export function albumLab(root, icon, appearance) {
  root.innerHTML = `
 <div class="album-flow" data-lg-scroll-root tabindex="-1">
   <div id="album-pictures" data-lg="photos"></div>
   <div class="album-empty" hidden>
    <h2>暂无图片</h2>
    <p></p>
    <button type="button" id="album-import" data-lg="button" data-primary>选取图片</button>
   </div>
 </div>
 <div class="album-head">
  <button type="button" id="album-back" data-lg="button" aria-label="返回组件库" data-lg-icon="back"></button>
  <strong class="album-name" aria-hidden="true">相册</strong>
  <button type="button" id="album-add" data-lg="button" aria-label="打开本机图片" title="只在本页临时预览">${glyph('M5 12h14M12 5v14')}</button>
  <button type="button" id="album-more" data-lg="menu" data-lg-target="album-actions" aria-label="更多操作">${icon('more')}</button>
  <div hidden id="album-actions">
    <button type="button" data-value="layout">${glyph('M3 4h18M3 12h18M3 20h18M7 2v4M17 10v4M10 18v4')}外观与布局</button>
    <button type="button" data-value="order" data-lg-submenu="album-sort">${glyph('M4 5h13M4 11h9M4 17h6M18 10v11m-3-3 3 3 3-3')}排序</button>
    <div id="album-sort" hidden>
     <button type="button" data-lg-back>排序</button>
     <button type="button" role="menuitemradio" aria-checked="true" data-value="new">最近加入</button>
     <button type="button" role="menuitemradio" aria-checked="false" data-value="name">按名称</button>
    </div><hr>
    <button type="button" data-value="open">${icon('folders')}打开本机图片</button>
  </div>
 </div>
 <button type="button" hidden id="album-preview" aria-label="打开大图"><img alt=""></button>
 <div id="album-image-actions" hidden aria-label="图片操作">
   <button type="button" data-value="view">${glyph('M3 5h18v14H3zM4 17l5-6 4 4 3-4 5 6M14 8h.3')}打开大图</button>
   <button type="button" data-value="heart">${icon('heart')}<span>收藏</span></button>
   <button type="button" data-value="details">${glyph('M12 17v-5M12 8v-.2M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0')}显示信息</button>
 </div>
 <input hidden id="album-files" type="file" accept="image/png,image/jpeg,image/avif,image/webp,image/gif" multiple>
 <div class="album-foot">${barControls(icon)}</div>
 <dialog id="album-options" data-lg="sheet" aria-labelledby="album-options-heading">
   <div class="lg-sheet-header">
    <h2 id="album-options-heading">外观与布局</h2>
    <button type="button" data-lg-dismiss="ok" data-lg="button" data-lg-icon="done" data-primary aria-label="完成"></button>
   </div>
   <div class="album-option-set">
    <span>外观</span>
    <div data-lg="segment" id="album-theme" aria-label="外观"><button>跟随系统</button><button>浅色</button><button>深色</button></div>
    <label for="album-columns">每行图片 <output for="album-columns"></output></label>
    <input type="range" data-lg="slider" id="album-columns" min="2" max="5" step="1" value="4">
    <label for="album-captions">显示标题<input type="checkbox" id="album-captions" data-lg="switch" checked></label>
   </div>
   <p>本机图片只在当前页面显示，刷新后清空。</p>
 </dialog>
 <div class="album-info" role="status" hidden></div>`;
  const $ = (s) => root.querySelector(s);
  const flow = $('.album-flow'),
    head = $('.album-head'),
    foot = $('.album-foot');
  const bar = foot.querySelector('[data-lg=tabbar]');
  bar.querySelector('[data-lg-rail] button:nth-child(3) span').textContent = '本机';
  const search = bar.querySelector('input[type=search]');
  search.placeholder = '搜索图片';
  search.setAttribute('aria-label', '搜索图片');
  const [heart, next] = bar.querySelectorAll('[data-lg-accessory] button');
  heart.setAttribute('aria-label', '收藏图片');
  next.setAttribute('aria-label', '下一张图片');
  const preview = bar.querySelector('.mini-cover');
  const title = bar.querySelector('strong');
  const grid = $('#album-pictures'),
    columns = $('#album-columns'),
    captions = $('#album-captions');
  const input = $('#album-files'),
    info = $('.album-info');
  const empty = $('.album-empty');
  const request = () => input.click();
  const ui = enhance(root, {
    button: { variant: 'regular', blur: 12, bezel: 11, refraction: 16, shine: 0.7 },
    tabbar: { scrollTarget: flow },
    byId: {
      'album-more': {
        width: 224,
        align: 'end',
        side: 'bottom',
        glass: { variant: 'regular', blur: 12, bezel: 11, refraction: 16, shine: 0.7 },
      },
      'album-theme': { selected: themes.indexOf(appearance.value) },
      'album-options': { detent: 'medium' },
    },
  });
  const top = new GlassScrollEdge(head, { scrollTarget: flow, distance: 160 });
  const bottom = new GlassScrollEdge(foot, { scrollTarget: flow, distance: 95, side: 'bottom' });
  const viewer = ui.get(grid),
    tabs = ui.get(bar),
    options = ui.get($('#album-options'));
  const more = $('#album-more'),
    menu = ui.get(more),
    theme = ui.get($('#album-theme'));
  const photoActions = $('#album-image-actions');
  const peek = $('#album-preview');
  const context = new GlassMenu(grid, photoActions, {
    contextTarget: '[data-lg-photo]',
    activation: 'context',
    glass: false,
    preview: peek,
    width: 224,
  });
  let chosen;
  const pool = [],
    urls = new Set();
  let active,
    visible = [],
    sort = 'new',
    setting = false,
    loaded = false,
    timer;
  function entry(name, url, liked, local = false) {
    const el = document.createElement('button');
    el.type = 'button';
    el.dataset.lgPhoto = '';
    el.setAttribute('aria-haspopup', 'menu');
    el.setAttribute('aria-controls', photoActions.id);
    el.title = '点按打开，长按或右键预览';
    el.className = 'album-tile';
    const image = new Image();
    image.alt = name;
    image.decoding = 'async';
    image.dataset.lgSample = '';
    image.addEventListener('load', () => {
      if (image.getBoundingClientRect().y < window.innerHeight) top.refresh();
    });
    image.src = url;
    const text = document.createElement('span');
    text.textContent = name;
    el.append(image, text);
    return { name, url, liked, local, el };
  }
  function highlight(item) {
    active = item;
    if (!item) {
      preview.style.backgroundImage = 'none';
      title.textContent = '没有图片';
      heart.setAttribute('aria-pressed', 'false');
      next.disabled = heart.disabled = true;
      return;
    }
    next.disabled = visible.length < 2;
    heart.disabled = false;
    preview.style.backgroundImage = `url("${item.url}")`;
    title.textContent = item.name;
    heart.setAttribute('aria-pressed', String(item.liked));
  }
  function render(keep = false) {
    if (context.visible) context.close({ immediate: true, restore: false });
    const q = tabs.searching ? search.value.trim().toLocaleLowerCase() : '';
    visible = pool.filter(
      (it) =>
        it.name.toLocaleLowerCase().includes(q) &&
        (!tabs.selected || (tabs.selected === 1 ? it.liked : it.local))
    );
    if (sort === 'name') visible.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
    grid.replaceChildren(...visible.map((it) => it.el));
    empty.hidden = !!visible.length;
    empty.querySelector('p').textContent = q
      ? '没有匹配的图片，换个词试试。'
      : tabs.selected === 1
        ? '点下方的爱心，把喜欢的图片放在这里。'
        : '选取的图片只在本页临时显示。';
    $('#album-import').hidden = !!q || tabs.selected === 1;
    if (!keep) flow.scrollTop = 0;
    highlight(keep && visible.includes(active) ? active : visible[0]);
    top.refresh();
    bottom.refresh();
    for (const node of root.querySelectorAll('[role=menuitemradio]'))
      node.setAttribute('aria-checked', String(node.dataset.value === sort));
    const name = ['相册', '收藏', '本机'][tabs.selected];
    $('.album-name').textContent = name;
    grid.setAttribute('aria-label', name + '，共 ' + visible.length + ' 张');
    requestAnimationFrame(() => {
      if (!root.hidden) {
        ui.refresh();
        top.refresh();
        bottom.refresh();
      }
    });
  }
  function resize() {
    const n = Number(columns.value);
    root.style.setProperty('--album-columns', n);
    root.style.setProperty('--album-density', String(Math.max(0, n - 2) / 3));
    root.toggleAttribute('data-no-captions', !captions.checked);
    $('output[for=album-columns]').value = n + ' 张';
    top.refresh();
    bottom.refresh();
  }
  function announce(text) {
    info.hidden = false;
    info.textContent = text;
    clearTimeout(timer);
    timer = setTimeout(() => (info.hidden = true), 3800);
  }
  input.onchange = async () => {
    const files = Array.from(input.files);
    input.value = '';
    if (!files.length) return;
    const batch = [];
    for (const file of files) {
      if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type)) continue;
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
        urls.add(url);
        batch.push(entry(file.name.replace(/\.[a-z0-9]+$/i, ''), url, false, true));
      } catch {
        URL.revokeObjectURL(url);
      }
    }
    if (batch.length) {
      pool.unshift(...batch);
      tabs.search(false);
      tabs.select(2, { silent: true });
      render();
    }
    announce(
      batch.length
        ? '已临时打开 ' + batch.length + ' 张图片，刷新后清空。'
        : '无法打开图片，请选择 PNG、JPEG、WebP、GIF 或 AVIF。'
    );
  };
  window.addEventListener('pagehide', (e) => {
    if (!e.persisted) for (const url of urls) URL.revokeObjectURL(url);
  });
  $('#album-back').onclick = () => (location.hash = 'components');
  $('#album-add').onclick = $('#album-import').onclick = request;
  more.addEventListener('glassaction', (e) => {
    const value = e.detail.value;
    if (value === 'layout') setting = true;
    else if (value === 'open') request();
    else if (['new', 'name'].includes(value)) {
      sort = value;
      render();
    }
  });
  more.addEventListener('glassclose', () => {
    if (setting && !root.hidden) {
      setting = false;
      options.show(more);
    }
  });
  columns.oninput = captions.onchange = resize;
  $('#album-theme').addEventListener('glassselect', (e) => {
    appearance.value = themes[e.detail.index];
    appearance.dispatchEvent(new Event('change'));
  });
  heart.onclick = () => {
    if (!active) return;
    active.liked = !active.liked;
    if (tabs.selected === 1) render(true);
    else highlight(active);
  };
  next.onclick = () => {
    if (!active) return;
    const item = visible[(visible.indexOf(active) + 1) % visible.length];
    highlight(item);
    item.el.scrollIntoView({
      block: 'center',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  };
  bar.querySelector('[data-lg-accessory]').addEventListener('click', (e) => {
    if (!e.target.closest('button') && active) viewer.open(active.el);
  });
  bar.addEventListener('glassselect', () => render());
  bar.addEventListener('glasssearch', () => render());
  bar.addEventListener('glasscollapse', (e) => foot.toggleAttribute('data-compact', e.detail.compact));
  search.addEventListener('input', (e) => {
    if (!e.isComposing) render();
  });
  search.addEventListener('compositionend', () => render());
  // The list reuses a single top-layer menu, including for local imports.
  grid.addEventListener('glassbeforeopen', (e) => {
    if (e.detail.panel !== photoActions) return;
    chosen = visible.find((item) => item.el === e.detail.source);
    if (!chosen) {
      e.preventDefault();
      return;
    }
    const image = peek.querySelector('img');
    image.alt = chosen.name;
    image.src = chosen.url;
    photoActions.querySelector('[data-value=heart] span').textContent = chosen.liked
      ? '取消收藏'
      : '收藏';
  });
  const viewPreview = () => {
    if (!chosen) return;
    viewer.open(chosen.el, peek);
    context.close({ immediate: true, restore: false });
  };
  grid.addEventListener('glasspreview', viewPreview);
  grid.addEventListener('glassaction', (e) => {
    if (!chosen || e.detail.trigger !== chosen.el) return;
    if (e.detail.value === 'view') viewPreview();
    if (e.detail.value === 'heart') {
      chosen.liked = !chosen.liked;
      highlight(chosen);
      if (tabs.selected === 1) render(true);
    }
    if (e.detail.value === 'details') {
      const image = chosen.el.querySelector('img');
      announce(chosen.name + ' · ' + image.naturalWidth + ' × ' + image.naturalHeight);
    }
  });
  grid.addEventListener('glassclose', (e) => {
    if (e.detail.panel !== photoActions) return;
    chosen = null;
    peek.querySelector('img').removeAttribute('src');
  });
  grid.addEventListener('glassphoto', (e) => highlight(visible[e.detail.index]));
  flow.addEventListener('scroll', () => head.toggleAttribute('data-far', flow.scrollTop > 105), {
    passive: true,
  });
  return {
    show() {
      if (!loaded) {
        loaded = true;
        for (let n = 0; n < titles.length; n++) {
          const i = [7, 6, 2, 1, 4, 8, 5, 0, 3, 13, 10, 14, 11, 12, 9, 15][n];
          const src =
            'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(landscape('/full/' + (10000 + i)));
          pool.push(entry(titles[i], src, [0, 1, 4, 6, 8, 13].includes(i)));
        }
        columns.value = innerWidth < 690 ? '2' : innerWidth < 950 ? '3' : '4';
        ui.get(columns).refresh();
        resize();
        render();
      }
      theme.select(themes.indexOf(appearance.value), { silent: true });
      ui.refresh();
      top.refresh();
      bottom.refresh();
    },
    leave() {
      setting = false;
      context.close({ immediate: true, restore: false });
      menu.close({ immediate: true, restore: false });
      options.close('cancel', true);
      viewer.close(true);
    },
  };
}
