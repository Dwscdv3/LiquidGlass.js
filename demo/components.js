import { MotionClock } from '../src/timeline.js';
import { enhance } from '../src/liquid-glass.js';
import { landscapes } from './landscapes.js';
import { comparison } from './compare.js';
import { catalog } from './catalog.js';
const symbols = {
  next: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  mountain: '<path d="m2 19 8-14 5 8 2-4 5 10Z"/><path d="m7 10 3 2 2-2"/>',
  waves:
    '<path d="M2 6q2.5-2.8 5 0t5 0 5 0 5 0M2 12q2.5-2.8 5 0t5 0 5 0 5 0M2 18q2.5-2.8 5 0t5 0 5 0 5 0"/>',
  dune: '<circle cx="7" cy="7" r="2.8"/><path d="M2 18c7 0 9-8 15-8 2 0 4 1 5 2M11 15c4 0 5 4 11 4"/>',
  frames: '<rect x="6" y="4" width="12" height="16" rx="2"/><path d="M2 7v10M22 7v10m-11-8 4 3-4 3z"/>',
  expand: '<path d="M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6"/>',
  contract: '<path d="M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3"/>',
  go: '<path d="M5 19 19 5M6 5h13v13"/>',
  code: '<path d="m7 7-5 5 5 5m10-10 5 5-5 5m-3-14-4 18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 7 0 0 1 16 0Z"/>',
  folders: '<path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  heart: '<path d="M12 21S2 14 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 6-10 13-10 13Z"/>',
  downloads: '<path d="M12 2v13m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4"/>',
  share:
    '<path d="M8 8H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2h-2M12 14V2m-4 4 4-4 4 4"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
};
export const icon = (key) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  symbols[key] +
  '</svg>';
const instructions = '滑动标签切换风景，按住两侧按钮滑选菜单。';
export function componentLab(root) {
  root.innerHTML = `
    <div class="ui-showroom">
      <div class="ui-landscape">
        <div class="ui-pictures">
          ${landscapes.map(({ src, alt }, i) => `<img src="${src}" alt="${alt}" aria-hidden="${i !== 0}" fetchpriority="${i === 0 ? 'high' : 'low'}">`).join('')}
        </div>
        <div class="ui-scene-title">
          <div class="ui-index"><span id="scene-number">01</span><i></i>${String(landscapes.length).padStart(2, '0')}</div>
          <h2 id="scene-title">${landscapes[0].title}</h2>
          <p id="menu-report" aria-live="polite">${instructions}</p>
        </div>
        <div class="ui-expand lg-ui" data-lg-theme="dark">
          <button type="button" data-lg="button" data-lg-icon aria-label="全屏查看" title="全屏查看">${icon('expand')}</button>
        </div>
        <div class="ui-launches lg-ui">
          <button type="button" class="lg-button" data-lg="menu" data-lg-icon id="menu-source" aria-controls="profile-actions" aria-label="个人菜单">${icon('user')}</button>
          <div id="profile-actions" hidden>
            <button>${icon('clock')}最近查看</button>
            <button>${icon('folders')}我的相册</button>
            <button>${icon('heart')}个人收藏</button>
            <button>${icon('downloads')}离线下载</button>
          </div>
          <div class="lg-tabs ui-scenes" data-lg="tabs" data-lg-theme="dark" aria-label="切换风景">
            ${landscapes.map(({ icon: key, label }) => `<button type="button">${icon(key)}${label}</button>`).join('')}
          </div>
          <button type="button" class="lg-button" data-lg="menu" data-lg-icon id="menu-more" aria-controls="extra-actions" aria-label="更多操作">${icon('more')}</button>
          <div id="extra-actions" hidden>
            <button>${icon('heart')}加入收藏</button>
            <button data-lg-submenu="choose-album">${icon('folders')}移入相册</button>
            <div id="choose-album" hidden>
              <button data-lg-back>相册</button>
              <button>${icon('folders')}海边散步</button>
              <button>${icon('folders')}山间小路</button>
              <button>${icon('folders')}六月来信</button>
              <button>${icon('folders')}日常</button>
            </div>
            <hr><button data-destructive>移出列表</button>
          </div>
        </div>
      </div>
      <div class="ui-controls">
        <div class="ui-playback lg-ui">
          <span>动效速度</span>
          <div id="ui-speed" data-lg="segment" aria-label="动效速度">
            <button data-speed="1">1×</button>
            <button data-speed=".5">0.5×</button>
            <button data-speed=".25">0.25×</button>
          </div>
        </div>
        <div class="ui-links">
          <button id="compare-toggle" data-lg="button" aria-controls="compare-menu" aria-expanded="false">${icon('frames')}逐帧对照</button>
          <a data-lg="button" href="https://developer.apple.com/videos/play/wwdc2025/219/?time=305" target="_blank" rel="noreferrer">Apple 原片 ${icon('go')}</a>
        </div>
        <div class="demo-links">
          ${root.dataset.gallery ? `<a data-lg="button" class="gallery-launch" href="${root.dataset.gallery}" target="_blank" rel="noopener noreferrer">色廊预览 ${icon('go')}</a>` : ''}
          <a data-lg="button" data-primary class="album-launch" href="#album">打开相册体验 ${icon('go')}</a>
        </div>
      </div>
    </div>
    <section id="compare-menu" hidden></section>
    <div id="component-catalog" class="lg-ui"></div>`;
  const $ = (q) => root.querySelector(q);
  const preview = $('.ui-showroom');
  const playback = new MotionClock($('.ui-landscape'), $('#component-catalog'));
  const ui = enhance(preview, {
    menu: { side: 'top' },
    tabs: { glass: { variant: 'clear', blur: 4, saturation: 1.2 } },
  });
  preview.addEventListener('glassaction', ({ detail }) => {
    $('#menu-report').textContent = '已选择「' + detail.item.textContent.trim() + '」';
  });
  const menus = [ui.get($('#menu-source')), ui.get($('#menu-more'))];
  const library = catalog($('#component-catalog'), icon);
  const selector = $('.ui-scenes');
  const tabs = ui.get(selector);
  selector.addEventListener('glassselect', ({ detail: { index } }) => {
    root
      .querySelectorAll('.ui-pictures img')
      .forEach((el, i) => el.setAttribute('aria-hidden', String(i !== index)));
    $('#scene-number').textContent = String(index + 1).padStart(2, '0');
    $('#scene-title').textContent = landscapes[index].title;
    $('#menu-report').textContent = instructions;
  });
  const frame = $('.ui-landscape');
  const expand = $('.ui-expand button');
  if (document.fullscreenEnabled) {
    const glyph = expand.querySelector('svg');
    expand.onclick = async () => {
      try {
        if (document.fullscreenElement === frame) await document.exitFullscreen();
        else await frame.requestFullscreen();
      } catch {
        $('#menu-report').textContent = '此浏览器未允许全屏显示。';
      }
    };
    document.addEventListener('fullscreenchange', () => {
      const full = document.fullscreenElement === frame;
      expand.title = full ? '退出全屏' : '全屏查看';
      expand.setAttribute('aria-label', expand.title);
      glyph.innerHTML = full ? symbols.contract : symbols.expand;
    });
  } else expand.hidden = true;
  const speed = $('#ui-speed');
  let compare;
  $('#compare-toggle').onclick = () => {
    const section = $('#compare-menu');
    if (!section.hidden) {
      compare.close();
      return;
    }
    section.hidden = false;
    compare ??= comparison(section, icon);
    compare.speed(playback.rate);
    compare.open();
    $('#compare-toggle').setAttribute('aria-expanded', 'true');
    section.scrollIntoView({ block: 'nearest' });
  };
  speed.addEventListener('glassselect', ({ detail: { index } }) => {
    const rate = Number(speed.querySelectorAll('button')[index].dataset.speed);
    playback.setRate(rate);
    compare?.speed(rate);
  });
  function layout() {
    tabs.refresh();
  }
  function sample() {
    return `<link rel="stylesheet" href="./liquid-glass.css">
<div class="lg-ui" id="album">
  <button type="button" data-lg="menu" aria-controls="choices">相册</button>
  <div id="choices" hidden>
    <button data-value="recent">最近查看</button>
    <button data-value="favorites">个人收藏</button>
  </div>
</div>
<script type="module">
  import { enhance } from './liquid-glass.js';
  const album = document.querySelector('#album');
  const ui = enhance(album, { menu: { side: 'top' } });
  album.addEventListener('glassaction', ({ detail }) => console.log(detail.value));
  // 卸载时调用 ui.destroy()
</script>`;
  }
  return {
    layout,
    sample,
    leave() {
      compare?.close();
      library.leave();
      menus.forEach((m) => m.close({ immediate: true, restore: false }));
    },
  };
}
