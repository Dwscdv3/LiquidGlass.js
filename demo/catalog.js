import { enhance, controlFor } from '../src/liquid-glass.js';
import { MotionClock } from '../src/timeline.js';
import { examples } from './examples.js';
import { sections, topics } from './inventory.js';
import { landscapes } from './landscapes.js';
import { reduceMotion } from '../src/dom.js';

import { bindBar } from './bar.js';
const featured = [
  'buttons',
  'menus',
  'group',
  'toolbars',
  'pop-up-buttons',
  'pull-down-buttons',
  'segmented-controls',
  'sliders',
  'toggles',
  'tab-bars',
  'calendar',
  'sheets',
  'context-menus',
  'navigation-bar',
  'auto-toolbar',
];
// Keep the taller scrolling examples together, followed by the photo strip.
const tall = ['search-fields', 'navigation-bar', 'auto-toolbar', 'scroll-edges', 'image-views'];
const allTopics = [
  ...topics.filter((t) => !tall.includes(t.slug)),
  ...topics.filter((t) => tall.includes(t.slug)),
];
const reported = ['tab-bars', 'segmented-controls'];
const swatches = { buttons: 'art-0', menus: 'art-1', group: 'fusion-scene' };
function bindEdge(card, ui) {
  const feed = card.querySelector('#edge-feed');
  const title = card.querySelector('header strong');
  const edge = ui.get(feed).edge;
  const blur = card.querySelector('#edge-blur');
  const dim = card.querySelector('#edge-dim');
  const index = () =>
    Math.max(0, Math.min(landscapes.length - 1, Math.round(feed.scrollTop / feed.clientHeight)));
  let position = 1;
  const caption = () => {
    if (!feed.clientHeight) return;
    position = feed.scrollTop / feed.clientHeight;
    const next = landscapes[index()].title;
    if (title.textContent !== next) title.textContent = next;
  };
  feed.addEventListener('scroll', caption, { passive: true });
  card.addEventListener('click', (e) => {
    const button = e.target.closest('[data-step]');
    if (!button) return;
    const i = (index() + Number(button.dataset.step) + landscapes.length) % landscapes.length;
    feed.scrollTo({
      top: i * feed.clientHeight,
      behavior: reduceMotion().matches ? 'instant' : 'smooth',
    });
  });
  card.addEventListener('input', () => {
    edge.setGradient({ blur: blur.valueAsNumber, dim: dim.valueAsNumber / 100 });
    card.querySelector('output[for=edge-blur]').value = blur.value + ' px';
    card.querySelector('output[for=edge-dim]').value = dim.value + '%';
  });
  // Moving the card between categories can reset its scrollport. Keep
  // the same photo and fractional offset across reparenting and resizing.
  return () => {
    feed.scrollTop = position * feed.clientHeight;
    edge.refresh();
    caption();
  };
}
function setupCard(card, slug) {
  const $ = (q) => card.querySelector(q);
  const all = (q) => Array.from(card.querySelectorAll(q));
  const report = (msg) => {
    if ($('.case-report')) $('.case-report').textContent = msg;
  };
  for (const img of all('img[data-landscape]')) img.src = landscapes[img.dataset.landscape].src;
  const ui = enhance(card, {
    byId: {
      'launch-context': { glass: false },
      'launch-info': { transition: 'callout' },
      'sheet-edit': { detent: 'medium' },
    },
  });
  if (slug === 'auto-toolbar') bindBar(card, ui.get($('[data-lg=tabbar]')));
  card.addEventListener('glassaction', (e) => {
    report(
      (slug === 'pull-down-buttons' ? '已选择操作「' : '已选择「') +
        e.detail.item.textContent.trim() +
        '」'
    );
  });
  card.addEventListener('glassclose', (e) => {
    if (!e.target.matches('dialog')) return;
    if (slug === 'sheets') {
      const form = e.target.querySelector('form');
      if (e.detail.value === 'save') {
        for (const field of form.elements) {
          if (field.type === 'radio' || field.type === 'checkbox') field.defaultChecked = field.checked;
          else if (field.matches('input,textarea')) field.defaultValue = field.value;
        }
        report('已保存「' + form.querySelector('.lg-text').value + '」');
        return;
      }
      form.reset();
    }
    const message = {
      cancel: '已取消',
      done: '已完成',
      save: '已保存本页修改',
      remove: '已移除示例相册',
      confirm: '已确认',
      close: '已关闭',
    }[e.detail.value];
    if (message) report(message);
  });
  card.addEventListener('glasserror', () => report('当前环境无法完成此操作。'));
  card.addEventListener('glassselect', (e) => {
    const { index, item } = e.detail;
    if (reported.includes(slug)) {
      const button = item || e.target.querySelectorAll('button')[index];
      report('当前选择「' + button.textContent.trim() + '」');
    }
  });
  card.addEventListener('input', (e) => {
    const input = e.target;
    if (slug === 'color-wells') {
      const hex = $('#demo-ink').value;
      const opacity = $('#demo-opacity').valueAsNumber;
      report(hex.toUpperCase() + (opacity === 100 ? '' : ' · ' + opacity + '%'));
      card.style.setProperty('--sample-color', hex);
    }
    if (slug === 'search-fields') {
      const needle = input.value.trim().toLowerCase();
      for (const li of all('li')) li.hidden = !li.textContent.toLowerCase().includes(needle);
      report(all('li:not([hidden])').length + ' 个相册');
    }
    if (slug === 'sliders') $('[data-value]').textContent = input.value + '%';
  });
  card.addEventListener('change', (e) => {
    const input = e.target;
    if (['pop-up-buttons', 'calendar'].includes(slug))
      report(input.value ? '当前值为 ' + input.value : '已清空。');
    if (slug === 'toggles') report('已开启 ' + all('input:checked').length + ' 项');
  });
  card.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.closest('#demo-merge')) {
      const group = $('#demo-merge');
      const split = group.toggleAttribute('data-split');
      group.firstElementChild.setAttribute('aria-pressed', String(!split));
      controlFor(group).refresh();
      report(split ? '两枚按钮已分离。' : '两枚按钮已融合。');
    }
    switch (b.dataset.demo) {
      case 'tools': {
        const bar = controlFor($('[data-lg=toolbar]'));
        bar.show(bar.value === 'album' ? 'edit' : 'album');
        report(bar.value === 'edit' ? '轻点或按住省略号打开菜单。' : '已回到相册工具栏。');
        break;
      }
      case 'favorite': {
        const liked = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', String(liked));
        report(liked ? '已加入个人收藏' : '已取消收藏');
        break;
      }
      case 'save':
        report('已保存在本页');
        break;
    }
  });
  return ui;
}
function snippet(slug, markup) {
  if (slug === 'scroll-edges')
    return `<link rel="stylesheet" href="./liquid-glass.css">
<section class="lg-ui" style="position:relative; isolation:isolate">
  <div id="feed" data-lg="scroll" data-lg-header="bar" data-lg-edge="gradient" style="height:320px">
    <!-- 替换成你的滚动内容 -->
    <img src="./photo-1.webp" alt="" style="display:block;width:100%;height:620px;object-fit:cover">
  </div>
  <header id="bar"
          style="position:absolute;inset:0 0 auto;padding:24px;color:white">
    风景照片
  </header>
</section>
<label>模糊 <input id="blur" data-lg="slider" type="range" max="48" value="4"></label>
<label>变暗 <input id="dim" data-lg="slider" type="range" max="100" value="40"></label>
<script type="module">
  import { enhance } from './liquid-glass.js';
  const ui = enhance(document);
  const edge = ui.get(document.querySelector('#feed')).edge;
  const blur = document.querySelector('#blur');
  const dim = document.querySelector('#dim');
  const paint = () => edge.setGradient({
    blur: blur.valueAsNumber,
    dim: dim.valueAsNumber / 100
  });
  blur.addEventListener('input', paint);
  dim.addEventListener('input', paint);
  paint();
</script>`;
  markup = markup.replace(/data-landscape="(\d+)"/g, 'src="./photo-$1.webp"');
  const extra =
    {
      'context-menus': ', {context:{glass:false}}',
      popovers: ", {popover:{transition:'callout'}}",
      sheets: ", {sheet:{detent:'medium'}}",
    }[slug] || '';
  return `<link rel="stylesheet" href="./liquid-glass.css">
<section class="lg-ui" id="sample-${slug}" data-lg-theme="auto">
  ${markup.replace(/<output class="case-report"[^>]*>[^<]*<\/output>/g, '').replace(/><(?=(?:div|button|input|dialog|label|section)\b)/g, '>\n  <')}
</section>
<script type="module">
  import { enhance } from './liquid-glass.js';
  const area = document.querySelector('#sample-${slug}');
  const ui = enhance(area${extra});
  area.addEventListener('glassaction', event => console.log(event.detail.value));
  area.addEventListener('glassselect', event => console.log(event.detail.index));
  // 卸载时调用 ui.destroy()
</script>`;
}

export function catalog(root, icon, gallery) {
  const markup = examples(icon);
  const filters = [['featured', '精选'], ...sections.map((s) => [s.key, s.title]), ['all', '全部']];
  root.innerHTML = `
   <div class="catalog-heading">
     <h2>组件目录 <output id="catalog-count" aria-live="polite"></output></h2>
     <div class="ui-playback">
       <span>动效速度</span>
       <div id="ui-speed" data-lg="segment" aria-label="动效速度">
         <button data-speed="1">1×</button>
         <button data-speed=".5">0.5×</button>
         <button data-speed=".25">0.25×</button>
       </div>
     </div>
     <div class="catalog-scale">控件大小
       <select id="catalog-scale" data-lg="picker" aria-label="控件大小">
        <option value="1">100%</option>
        <option value="1.25">125%</option>
        <option value="1.375" selected>137.5%</option>
        <option value="1.5">150%</option>
       </select>
     </div>
     <input data-lg="search" data-lg-caret type="search" placeholder="搜索控件、菜单、Picker…" id="catalog-query" aria-label="搜索组件">
   </div>
   <div class="catalog-toolbar">
     <div id="catalog-filters" role="group" aria-label="组件类别">
       ${filters.map(([key, title]) => `<button data-lg="button" data-category="${key}" type="button">${title}</button>`).join('')}
     </div>
     <div class="demo-links">
       <button id="compare-toggle" data-lg="button" aria-controls="compare-menu" aria-expanded="false">${icon('frames')}逐帧对照</button>
       ${gallery ? `<a data-lg="button" class="gallery-launch" href="${gallery}" target="_blank" rel="noopener noreferrer">色廊预览 ${icon('go')}</a>` : ''}
       <a data-lg="button" data-primary class="album-launch" href="#album">相册体验 ${icon('go')}</a>
     </div>
   </div>
   <section id="compare-menu" hidden></section>
   <div id="catalog-grid"></div>
   <div hidden id="catalog-no-results"><strong>没有匹配的组件</strong><button data-lg="button" type="button">显示全部</button></div>
   <footer class="catalog-end">本页展示 ${topics.length} 个液态玻璃示例。<a href="https://github.com/Dwscdv3/LiquidGlass.js" target="_blank" rel="noreferrer">GitHub 源码</a> · <a href="https://developer.apple.com/design/human-interface-guidelines/components" target="_blank" rel="noreferrer">Apple 组件指南</a></footer>
 `;
  const query = root.querySelector('#catalog-query');
  const grid = root.querySelector('#catalog-grid');
  // Keep the controls that set playback speed responsive at every rate.
  const playback = new MotionClock(grid);
  const pages = new Map();
  const scale = root.querySelector('#catalog-scale');
  scale.addEventListener('change', () => {
    grid.style.setProperty('--lg-scale', scale.value);
    for (const { card, ui, restore } of pages.values()) {
      if (card.hidden) continue;
      ui.refresh();
      restore?.();
    }
  });
  const empty = root.querySelector('#catalog-no-results');
  // Mount the directory before its lazy cards. Each example owns its own tree.
  const search = enhance(root).get(query);
  let category = 'featured';
  function render(item) {
    const { slug, name } = item;
    const card = document.createElement('article');
    card.className = 'case-card';
    card.dataset.example = slug;
    const url = [
      'navigation-bar',
      'auto-toolbar',
      'group',
      'calendar',
      'confirmation',
      'scroll-edges',
    ].includes(slug)
      ? 'https://developer.apple.com/documentation/uikit/views-and-controls'
      : 'https://developer.apple.com/design/human-interface-guidelines/' + slug;
    card.innerHTML = `<div class="case-heading">
    <h3>${name}</h3>
    <a href="${url}" target="_blank" rel="noreferrer" title="Apple 开发者文档" aria-label="${name}的 Apple 开发者文档"><span lang="en">${slug.replaceAll('-', ' ')}</span>${icon('go')}</a>
    <button type="button" data-lg="button" data-lg-icon data-lg-open="snippet" class="case-code" title="查看接入代码" aria-label="${name}的接入代码">${icon('code')}</button>
    </div><div class="case-body">${markup[slug]}</div>`;
    const report = card.querySelector('.case-report');
    if (report) card.append(report);
    const swatch = swatches[slug];
    if (swatch) card.querySelector('.case-body').classList.add('case-scene', swatch);
    grid.append(card);
    card.querySelector('.case-code').onclick = () => {
      document.querySelector('#sample').textContent = snippet(slug, markup[slug]);
      document.querySelector('#code-note').textContent =
        name + '的最小接入示例。演示专用内容、配图、布局和业务回调请按项目替换。';
    };
    const ui = setupCard(card, slug);
    const entry = { card, ui };
    if (slug === 'scroll-edges') entry.restore = bindEdge(card, ui);
    pages.set(slug, entry);
    return entry;
  }
  function refresh() {
    const q = query.value.trim().toLowerCase().replaceAll('-', ' ');
    const exact = topics.find((t) => t.slug === query.value.trim().toLowerCase());
    const list = exact
      ? [exact]
      : q
        ? topics.filter((t) =>
            [t.name, t.slug.replaceAll('-', ' '), t.control, 'glass' + t.control].some((value) =>
              value.toLowerCase().includes(q)
            )
          )
        : category === 'featured'
          ? featured.map((slug) => topics.find((t) => t.slug === slug))
          : category === 'all'
            ? allTopics
            : topics.filter((t) => t.category === category);
    for (const button of root.querySelectorAll('[data-category]')) {
      const selected = !q && button.dataset.category === category;
      button.setAttribute('aria-pressed', String(selected));
      button.toggleAttribute('data-primary', selected);
    }
    // Keep focus order and visual order identical, including after a search.
    const visible = new Set(list.map((item) => item.slug));
    for (const [slug, { card }] of pages) {
      if (!visible.has(slug)) card.hidden = true;
    }
    let before = grid.firstElementChild;
    for (const item of list) {
      const { card, ui, restore } = pages.get(item.slug) || render(item);
      if (before && card !== before) grid.insertBefore(card, before);
      before = card.nextElementSibling;
      if (card.hidden) {
        card.hidden = false;
        ui.refresh();
      }
      restore?.();
    }
    empty.hidden = !!list.length;
    root.querySelector('#catalog-count').textContent = list.length + ' / ' + topics.length;
  }
  function choose(key) {
    category = key;
    query.value = '';
    search.refresh();
    refresh();
  }
  for (const b of root.querySelectorAll('[data-category]')) b.onclick = () => choose(b.dataset.category);
  empty.querySelector('button').onclick = () => choose('all');
  query.addEventListener('input', (e) => {
    if (!e.isComposing) refresh();
  });
  query.addEventListener('compositionend', refresh);
  const requested = new URL(location.href).searchParams.get('component');
  const target = requested === 'edit-menus' ? 'text-fields' : requested;
  if (topics.some((t) => t.slug === target)) {
    query.value = target;
    search.refresh();
  }
  refresh();
  return {
    playback,
    leave() {
      for (const { card } of pages.values()) {
        for (const el of card.querySelectorAll('[data-lg]')) {
          const widget = controlFor(el);
          if (el.dataset.lg === 'photos') widget?.close(true);
          else if (el.matches('dialog') && el.open) widget.close('cancel', true);
          else (widget?.menu || widget)?.close?.({ restore: false, immediate: true });
        }
      }
    },
  };
}
