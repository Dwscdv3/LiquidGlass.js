import { comparison } from './compare.js';
import { catalog } from './catalog.js';
const symbols = {
  next: '<path d="m9 5 7 7-7 7"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  frames: '<rect x="6" y="4" width="12" height="16" rx="2"/><path d="M2 7v10M22 7v10m-11-8 4 3-4 3z"/>',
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
export function componentLab(root) {
  root.innerHTML = '<div id="component-catalog" class="lg-ui"></div>';
  const $ = (q) => root.querySelector(q);
  const library = catalog($('#component-catalog'), icon, root.dataset.gallery);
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
    compare.speed(library.playback.rate);
    compare.open();
    $('#compare-toggle').setAttribute('aria-expanded', 'true');
    section.scrollIntoView({ block: 'nearest' });
  };
  speed.addEventListener('glassselect', ({ detail: { index } }) => {
    const rate = Number(speed.querySelectorAll('button')[index].dataset.speed);
    library.playback.setRate(rate);
    compare?.speed(rate);
  });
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
    sample,
    leave() {
      compare?.close();
      library.leave();
    },
  };
}
