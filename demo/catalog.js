import { enhance, controlFor, GlassSearch } from '../src/liquid-glass.js';
import { examples } from './examples.js';
import { sections, topics, scopes } from './inventory.js';
import { wallpaper } from './scenes.js';
import { reduceMotion } from '../src/dom.js';

import { bindBar } from './bar.js';
const featured = [
  'buttons',
  'toggles',
  'segmented-controls',
  'tab-bars',
  'sliders',
  'pickers',
  'sheets',
  'context-menus',
  'calendar',
  'group',
  'action-sheets',
  'navigation-bar',
];
const reported = [
  'sidebars',
  'path-controls',
  'tab-bars',
  'collections',
  'ornaments',
  'segmented-controls',
  'column-views',
];
function setupCard(card, slug) {
  const $ = (q) => card.querySelector(q);
  const all = (q) => Array.from(card.querySelectorAll(q));
  const report = (msg) => {
    if ($('.case-report')) $('.case-report').textContent = msg;
  };
  let ticks = 0;
  const refresh = async (signal) => {
    await new Promise((resolve) => setTimeout(resolve, 450));
    if (signal.aborted) return;
    const list = $('#pull-list');
    list.append(list.querySelector('li'));
    report('刷新了 ' + ++ticks + ' 次');
  };
  const ui = enhance(card, {
    byId: {
      'filter-wheel': {},
      'thumb-grid': { columns: (el) => getComputedStyle(el).gridTemplateColumns.split(' ').length },
      'check-selection': { multiple: true },
      'launch-context': { glass: false },
      'launch-home': { glass: false },
      'launch-info': { width: 220, transition: 'callout' },
      'photo-side': { open: true },
      'pull-list': { load: refresh },
      'sheet-panel': { modal: false },
      'sheet-preview': { modal: false },
      'sheet-edit': { detent: 'medium' },
    },
  });
  if (slug === 'auto-toolbar') bindBar(card, ui.get($('[data-lg=tabbar]')));
  if (slug === 'token-fields') ui.get($('input')).setTokens(['风景']);
  if (slug === 'pickers') {
    const input = $('select');
    input.selectedIndex = 2;
    ui.get(input).refresh();
  }
  if (slug === 'time') {
    all('select').forEach((s, i) => {
      s.selectedIndex = i ? 41 : 9;
      ui.get(s).refresh();
    });
  }
  if (slug === 'image-views') {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 340;
    wallpaper(c);
    $('img').src = c.toDataURL();
  }
  if (slug === 'activity-views') {
    const button = $('[data-lg-dismiss=share]');
    button.disabled = !navigator.share;
    if (button.disabled) report('浏览器未提供系统分享，可复制标题。');
    button.addEventListener('click', async () => {
      try {
        await navigator.share({ title: '海边散步', text: '海边散步 · 8 张照片' });
        report('已调用系统分享。');
      } catch (e) {
        report(e.name === 'AbortError' ? '已取消分享。' : '当前环境无法分享。');
      }
    });
    $('[data-lg-dismiss=copy]').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText('海边散步');
        report('已复制相册标题。');
      } catch {
        report('当前环境无法访问剪贴板。');
      }
    });
  }
  card.addEventListener('glassaction', (e) => {
    report('已选择「' + e.detail.item.textContent.trim() + '」');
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
      add: '已添加到示例相册',
      cover: '已设为示例封面',
      delete: '已删除示例照片',
      confirm: '已确认',
      close: '已关闭',
    }[e.detail.value];
    if (message) report(message);
  });
  card.addEventListener('glasspage', (e) => report('第 ' + (e.detail.index + 1) + ' 页，共 4 页'));
  card.addEventListener('glasstokens', (e) => report('当前有 ' + e.detail.values.length + ' 个标签。'));
  card.addEventListener('glasscopy', (e) => report('已复制 ' + e.detail.length + ' 个字符。'));
  card.addEventListener('glasserror', () => report('当前环境无法完成此操作。'));
  card.addEventListener('glassselect', (e) => {
    const { index, indices, item } = e.detail;
    if (reported.includes(slug)) {
      const button = item || e.target.querySelectorAll('button')[index];
      report('当前选择「' + button.textContent.trim() + '」');
    }
    if (slug === 'split-views') $('.case-thumb').className = 'case-thumb art-' + index;
    if (slug === 'column-views' && e.target === $('.lg-rows')) {
      const column = all('.lg-rows')[1];
      const names = index ? ['晚霞', '沙滩'] : ['雨天', '夜光'];
      Array.from(column.children, (b, i) => {
        b.textContent = names[i];
      });
      ui.get(column).select(0);
    }
    if (slug === 'edit-list') report('选中 ' + indices.length + ' 项');
    if (slug === 'charts') report(item.getAttribute('aria-label'));
    if (slug === 'ornaments') $('.case-scene').className = 'case-scene art-' + index;
    if (slug === 'sidebars') $('[data-lg-main]').className = 'case-scene art-' + (index + 1);
  });
  card.addEventListener('input', (e) => {
    const input = e.target;
    if (slug === 'color-wells') {
      const hex = $('#demo-ink').value;
      const opacity = $('#demo-opacity').valueAsNumber;
      report(hex.toUpperCase() + (opacity === 100 ? '' : ' · ' + opacity + '%'));
      card.style.setProperty('--sample-color', hex);
    }
    if (slug === 'digit-entry-views') {
      input.value = input.value.replace(/[^0-9]/g, '').slice(0, 4);
      report(input.value.length === 4 ? '编号完整' : '还需 ' + (4 - input.value.length) + ' 位');
    }
    if (slug === 'search-fields') {
      const needle = input.value.trim().toLowerCase();
      for (const li of all('li')) li.hidden = !li.textContent.toLowerCase().includes(needle);
      report(all('li:not([hidden])').length + ' 个相册');
    }
    if (slug === 'activity-rings' || slug === 'gauges') {
      $('.lg-ring').style.setProperty('--value', input.value / 100);
      $('.case-ring').setAttribute('aria-valuenow', input.value);
    }
    if (slug === 'controls') {
      card.toggleAttribute('data-reader', input.checked);
      report(input.checked ? '阅读模式已开启。' : '阅读模式已关闭。');
    }
    if (slug === 'widgets') report('完成 ' + all('input:checked').length + ' / 2 项');
    if (slug === 'sliders' || slug === 'gauges') $('[data-value]').textContent = input.value + '%';
    if (slug === 'text-fields' || slug === 'text-views')
      report(input.value.length + ' / ' + input.maxLength);
    if (slug === 'combo-boxes') report(input.value || '未指定地点');
    if (slug === 'rating-indicators') report(input.value + ' 星');
    if (slug === 'badges') $('.lg-badge').textContent = input.value;
    if (slug === 'virtual-keyboards') input.value = input.value.replace(/[^0-9]/g, '').slice(0, 5);
  });
  card.addEventListener('change', (e) => {
    const input = e.target;
    if (slug === 'image-wells') {
      const file = input.files?.[0];
      if (!file) return;
      if (!/^image\/(png|jpeg|webp|avif)$/.test(file.type)) {
        report('请选择支持的静态图片。');
        return;
      }
      const image = $('img'),
        url = URL.createObjectURL(file);
      image.onload = () => {
        URL.revokeObjectURL(url);
        image.hidden = false;
        report(file.name);
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        image.hidden = true;
        report('无法读取这张图片。');
      };
      image.src = url;
    }
    if (slug === 'time')
      report(
        all('select')
          .map((e) => e.value)
          .join(' ∶ ')
      );
    if (['pickers', 'pop-up-buttons', 'calendar', 'steppers'].includes(slug))
      report(input.value ? '当前值为 ' + input.value : '已清空。');
    if (slug === 'toggles') report('已开启 ' + all('input:checked').length + ' 项');
  });
  card.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.closest('.lg-keypad')) {
      const entry = $('input');
      entry.value =
        b.textContent === '清空'
          ? ''
          : b.textContent === '退格'
            ? entry.value.slice(0, -1)
            : (entry.value + b.textContent).slice(0, 5);
      entry.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (b.hasAttribute('data-sort')) {
      const dir = b.dataset.sort === 'asc' ? -1 : 1;
      b.dataset.sort = dir === 1 ? 'asc' : 'desc';
      const number = (row) => parseFloat(row.cells[1].textContent);
      const rows = all('tbody tr').sort((a, b) => dir * (number(a) - number(b)));
      $('tbody').append(...rows);
      b.textContent = '大小 ' + (dir === 1 ? '↑' : '↓');
      b.parentElement.setAttribute('aria-sort', dir === 1 ? 'ascending' : 'descending');
    }
    if (b.closest('#demo-merge')) {
      const group = $('#demo-merge'),
        widget = controlFor(group);
      const split = group.toggleAttribute('data-split');
      group.firstElementChild.setAttribute('aria-pressed', String(!split));
      cancelAnimationFrame(group.frame);
      const start = performance.now();
      const tick = (now) => {
        widget.refresh();
        if (now - start < 475 && !reduceMotion().matches) group.frame = requestAnimationFrame(tick);
      };
      group.frame = requestAnimationFrame(tick);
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
      case 'expand': {
        const expanded = b.getAttribute('aria-expanded') !== 'true';
        b.setAttribute('aria-expanded', String(expanded));
        report(expanded ? '6 月 11 日 · 12 张照片 · 41 MB' : '点封面查看详细信息。');
        break;
      }
      case 'progress': {
        if (card.timer) {
          clearInterval(card.timer);
          card.timer = null;
          b.textContent = '继续';
          break;
        }
        const progress = $('progress');
        if (progress.value === 100) progress.value = 0;
        b.textContent = '暂停';
        card.timer = setInterval(() => {
          progress.value = Math.min(100, progress.value + 4);
          $('[data-value]').textContent = progress.value + '%';
          if (progress.value === 100) {
            clearInterval(card.timer);
            card.timer = null;
            b.textContent = '重新开始';
          }
        }, 110);
        break;
      }
      case 'shortcut':
        $('textarea').hidden = false;
        $('textarea').focus();
        report('草稿只在本页保留。');
        break;
      case 'goal': {
        const v = (Number($('.case-ring').getAttribute('aria-valuenow')) + 10) % 110;
        $('.case-ring').setAttribute('aria-valuenow', v);
        $('.lg-ring').style.setProperty('--value', v / 100);
        report(v + '%');
        break;
      }
      case 'live': {
        const p = $('progress');
        p.value = (p.value % 3) + 1;
        $('output').textContent = ['打包', '在途', '已送达'][p.value - 1];
        break;
      }
      case 'route':
        report('沿河向北 200 米，再向左转。');
        break;
      case 'air':
        $('.case-status span').textContent = ++ticks % 2 ? '✈　 ▰' : '▂▄▆ 　5G　▰';
        break;
      case 'face':
        $('.case-clock').style.setProperty(
          '--clock-color',
          ['#a6f4f1', '#ffe195', '#ffadca'][++ticks % 3]
        );
        break;
      case 'refresh':
        ui.get($('#pull-list')).run();
        break;
      case 'pause': {
        const paused = b.textContent === '暂停';
        $('.lg-spinner').style.animationPlayState = paused ? 'paused' : 'running';
        b.textContent = paused ? '继续' : '暂停';
        break;
      }
      case 'empty': {
        const empty = b.textContent === '新建相册';
        $('.lg-empty strong').textContent = empty ? '未命名相册' : '这里还没有照片';
        $('.lg-empty p').textContent = empty ? '0 张照片' : '创建相册，开始整理照片。';
        b.textContent = empty ? '移除相册' : '新建相册';
        break;
      }
    }
  });
  return ui;
}
function snippet(slug, markup) {
  const extra =
    {
      'edit-list': ', {list:{multiple:true}}',
      'context-menus': ', {context:{glass:false}}',
      popovers: ", {popover:{width:220,transition:'callout'}}",
      sidebars: ', {sidebar:{open:true}}',
      'home-screen-quick-actions': ', {context:{glass:false}}',
      sheets: ", {sheet:{detent:'medium'}}",
      panels: ', {panel:{modal:false}}',
      windows: ', {window:{modal:false}}',
      'refresh-control': ', {refresh:{async load(signal){\n    // 在这里读取数据并更新列表\n  }}}',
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

export function catalog(root, icon) {
  const markup = examples(icon);
  const filters = [['featured', '常用'], ...sections.map((s) => [s.key, s.title]), ['all', '全部']];
  root.innerHTML = `
   <div class="catalog-heading">
     <h2>组件目录 <output id="catalog-count" aria-live="polite"></output></h2>
     <label class="catalog-scale">控件大小
       <select id="catalog-scale">
        <option value="1">100%</option>
        <option value="1.25">125%</option>
        <option value="1.375" selected>137.5% · 默认</option>
        <option value="1.5">150%</option>
       </select>
     </label>
     <input type="search" placeholder="搜索控件、菜单、Picker…" id="catalog-query" aria-label="搜索组件">
   </div>
   <div id="catalog-filters" role="group" aria-label="组件类别">
     ${filters.map(([key, title]) => `<button data-category="${key}" type="button">${title}</button>`).join('')}
   </div>
   <div id="catalog-grid"></div>
   <div class="lg-empty" hidden id="catalog-no-results"><strong>没有匹配的组件</strong><button class="lg-action" type="button">显示全部</button></div>
   <footer class="catalog-end">网页示例覆盖 <a href="https://developer.apple.com/design/human-interface-guidelines/components" target="_blank" rel="noreferrer">Apple 组件指南</a> 的 64 个条目和 12 种常用组合。系统体验只在页内演示。</footer>
 `;
  const query = root.querySelector('#catalog-query');
  const grid = root.querySelector('#catalog-grid');
  const pages = new Map();
  const scale = root.querySelector('#catalog-scale');
  scale.addEventListener('change', () => {
    grid.style.setProperty('--lg-scale', scale.value);
    for (const { card, ui } of pages.values()) if (!card.hidden) ui.refresh();
  });
  const empty = root.querySelector('#catalog-no-results');
  const search = new GlassSearch(query);
  let category = 'featured';
  function render(item) {
    const { slug, name, scope, category } = item;
    const card = document.createElement('article');
    card.className = 'case-card';
    card.dataset.example = slug;
    const url =
      category === 'ios'
        ? 'https://developer.apple.com/documentation/uikit/views-and-controls'
        : 'https://developer.apple.com/design/human-interface-guidelines/' + slug;
    card.innerHTML = `<div class="case-heading">
    <h3>${name}</h3><button class="case-code" title="查看接入代码" aria-label="${name}的接入代码">‹/›</button>
    </div><div class="case-body">${markup[slug]}</div>
    <div class="case-foot"><a href="${url}" target="_blank" rel="noreferrer">${slug.replaceAll('-', ' ')} ↗</a><span>${scopes[scope]}</span></div>`;
    grid.append(card);
    card.querySelector('.case-code').onclick = () => {
      document.querySelector('#sample').textContent = snippet(slug, markup[slug]);
      document.querySelector('#code-note').textContent =
        name + '的最小接入示例。演示专用内容、配图、布局和业务回调请按项目替换。';
      document.querySelector('#copy').textContent = '复制代码';
      document.querySelector('#snippet').showModal();
    };
    const ui = setupCard(card, slug);
    pages.set(slug, { card, ui });
    return { card, ui };
  }
  function refresh() {
    const q = query.value.trim().toLowerCase().replaceAll('-', ' ');
    const exact = topics.find((t) => t.slug === query.value.trim().toLowerCase());
    const list = exact
      ? [exact]
      : q
        ? topics.filter((t) =>
            [t.name, t.slug.replaceAll('-', ' '), t.control, 'glass' + t.control, scopes[t.scope]].some(
              (value) => value.toLowerCase().includes(q)
            )
          )
        : category === 'featured'
          ? featured.map((slug) => topics.find((t) => t.slug === slug))
          : category === 'all'
            ? topics
            : topics.filter((t) => t.category === category);
    for (const button of root.querySelectorAll('[data-category]')) {
      button.setAttribute('aria-pressed', String(!q && button.dataset.category === category));
    }
    for (const { card } of pages.values()) card.hidden = true;
    list.forEach((item, index) => {
      const { card } = pages.get(item.slug) || render(item);
      card.hidden = false;
      card.style.order = index;
    });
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
  const target = new URL(location.href).searchParams.get('component');
  if (topics.some((t) => t.slug === target)) {
    query.value = target;
    search.refresh();
    requestAnimationFrame(() => root.scrollIntoView({ block: 'start' }));
  }
  refresh();
  return {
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
