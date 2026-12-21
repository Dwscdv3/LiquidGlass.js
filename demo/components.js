import { GlassMenu } from '../src/liquid-glass.js';
import { wallpaper } from './scenes.js';
import { comparison } from './compare.js';
import { catalog } from './catalog.js';
const symbols = {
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
export function componentLab(root) {
  root.innerHTML = `
    <div class="ui-showroom">
      <div class="ui-landscape">
        <canvas aria-hidden="true"></canvas>
        <h2 id="menu-choice">最近查看</h2>
        <div class="ui-launches">
          <button id="menu-source" aria-label="个人菜单"><span data-glass-content>${icon('user')}</span></button>
          <div id="profile-actions" hidden>
            <button>${icon('clock')}最近查看</button>
            <button>${icon('folders')}我的相册</button>
            <button>${icon('heart')}个人收藏</button>
            <button>${icon('downloads')}离线下载</button>
          </div>
          <button id="menu-more" aria-label="更多操作"><span data-glass-content>${icon('more')}</span></button>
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
      <aside class="ui-notes">
        <h2>从按钮到菜单</h2>
        <p>轻点按钮，或按住滑到目标再松手。点「更多」里的「移入相册」试试子菜单。</p>
        <div class="segment" aria-label="动画速度">
          <button data-speed="1" aria-pressed="true">1×</button>
          <button data-speed=".5" aria-pressed="false">0.5×</button>
          <button data-speed=".25" aria-pressed="false">0.25×</button>
        </div>
        <div class="ui-links"><button id="compare-toggle" aria-controls="compare-menu" aria-expanded="false">逐帧对照</button><a href="https://developer.apple.com/videos/play/wwdc2025/219/?time=305" target="_blank" rel="noreferrer">Apple 原片 ↗</a></div>
        <a class="album-launch" href="#album">打开相册体验 <span aria-hidden="true">↗</span></a>
        <p id="menu-report" aria-live="polite">方向键选择，回车确认，Esc 逐层返回。</p>
      </aside>
    </div>
    <section id="compare-menu" hidden></section>
    <div id="component-catalog" class="lg-ui"></div>`;
  const $ = (q) => root.querySelector(q);
  const launch = (button, menu) =>
    new GlassMenu($(button), $(menu), {
      side: 'top',
      width: 186,
      onSelect: ({ item }) => {
        $('#menu-choice').textContent = item.textContent;
        $('#menu-report').textContent = '已选择「' + item.textContent + '」';
      },
    });
  const menus = [launch('#menu-source', '#profile-actions'), launch('#menu-more', '#extra-actions')];
  const library = catalog($('#component-catalog'), icon);
  const speeds = root.querySelectorAll('[data-speed]');
  let compare;
  $('#compare-toggle').onclick = () => {
    const section = $('#compare-menu');
    if (!section.hidden) {
      compare.close();
      return;
    }
    section.hidden = false;
    compare ??= comparison(section, icon);
    compare.speed(menus[0].surface.speed);
    compare.open();
    $('#compare-toggle').setAttribute('aria-expanded', 'true');
    section.scrollIntoView({ block: 'nearest' });
  };
  for (const button of speeds)
    button.onclick = () => {
      for (const item of speeds) item.setAttribute('aria-pressed', String(button === item));
      for (const menu of menus) menu.surface.speed = +button.dataset.speed;
      compare?.speed(+button.dataset.speed);
    };
  function layout() {
    const c = $('canvas');
    if (!c.clientWidth) return;
    const d = Math.min(1.75, devicePixelRatio);
    const w = Math.round(c.clientWidth * d),
      h = Math.round(c.clientHeight * d);
    if (w !== c.width || h !== c.height) {
      c.width = w;
      c.height = h;
      wallpaper(c);
    }
  }
  new ResizeObserver(layout).observe($('.ui-landscape'));
  function sample() {
    return `<link rel="stylesheet" href="./liquid-glass.css">
<button id="toggle" style="border:0;border-radius:99px;padding:14px;background:transparent">
  <span data-glass-content style="display:inline-block">相册</span>
</button>
<div id="choices" hidden>
  <button data-value="recent">最近查看</button>
  <button data-value="favorites">个人收藏</button>
</div>
<script type="module">
  import { GlassMenu } from './liquid-glass.js';
  const menu = new GlassMenu(document.querySelector('#toggle'),
    document.querySelector('#choices'), {
      onSelect: ({value}) => console.log(value),
    });
  // 卸载时调用 menu.destroy()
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
