import { enhance, glassFor, setTheme } from '../src/liquid-glass.js';
import { alertDuration, animateAlert, interruptDialog } from '../src/dialog-motion.js';
import { reveal } from '../src/sidebar.js';
import { PressMotion } from '../src/motion.js';
import { accentPose } from './phone-button.js';
import { clamp } from '../src/optics.js';
import { smooth } from '../src/trajectory.js';
import { appExample } from './phone-tabs.js';
import { dropletCurve, selectorCurve } from './phone-droplet.js';
import { barReplay, menuSpot, sample } from './phone-toolbar.js';

const $ = (id) => document.getElementById(id);
const ui = enhance(document.body, {
  byId: {
    more: { align: 'end', glass: { styled: true } },
    addHost: { pressStyle: 'accent' },
    fps: { selected: 1 },
    appBar: { selected: 2 },
    format: { selected: 1 },
    settings: { mode: 'push' },
    favorite: { glass: false, transition: 'callout', side: 'top' },
  },
});
const appBar = appExample($('library'), ui.get($('appBar')));
const nav = ui.get($('notes')),
  bar = nav.toolbar;
const menu = ui.get($('more')),
  s = menu.surface;
const seg = ui.get($('fps')),
  slider = ui.get($('rate'));
const notes = $('entries'),
  folders = $('folders'),
  settings = $('settings');
const split = ui.get(settings),
  tip = ui.get($('favorite'));
const address = ui.get($('address')),
  warning = ui.get($('warning'));
const pan = (view) => window.dispatchEvent(new CustomEvent('paneview', { detail: view }));
const accent = glassFor($('addHost')),
  source = menu.glass;
const rows = Array.from($('actions').querySelectorAll('button'));
const bitrate = () => {
  $('bitrate').textContent = (6 * $('rate').valueAsNumber).toFixed(1) + ' Mbps';
};
$('rate').addEventListener('input', bitrate);
bitrate();

// All actions stay in this document. No part of the original recording,
// its notes or the user's other data is needed for these sample screens.
const newFolder = $('newFolder'),
  folderList = $('folderList');
$('create').onclick = () => {
  newFolder.hidden = !newFolder.hidden;
  if (!newFolder.hidden) newFolder.elements[0].focus();
};
newFolder.onsubmit = (e) => {
  e.preventDefault();
  const name = newFolder.elements[0].value.trim();
  if (!name) return;
  const item = folderList.firstElementChild.cloneNode(true);
  item.querySelector('svg').nextSibling.textContent = name;
  item.querySelector('small').textContent = '0';
  folderList.append(item);
  newFolder.reset();
  newFolder.hidden = true;
};
$('edit').onclick = () => {
  const on = folders.classList.toggle('editing');
  $('edit').querySelector('[data-glass-content]').textContent = on ? '完成' : '编辑';
};
folderList.addEventListener('click', (e) => {
  const item = e.target.closest('button');
  if (!item) return;
  if (folders.classList.contains('editing')) {
    e.preventDefault();
    if (folderList.childElementCount > 1) item.remove();
  } else {
    notes.dataset.title = item.querySelector('svg').nextSibling.textContent.trim();
    $('notes').style.setProperty('--count', '"' + item.querySelector('small').textContent + ' 条笔记"');
  }
});
$('more').addEventListener('glassaction', ({ detail }) => {
  const { item, value } = detail;
  if (value === 'grid')
    item.querySelector('span').textContent = notes.classList.toggle('grid') ? '列表视图' : '画廊视图';
  if (value === 'select')
    item.querySelector('span').textContent = notes.classList.toggle('selecting')
      ? '完成选择'
      : '选择笔记';
  if (value === 'attachments')
    item.querySelector('span').textContent = notes.classList.toggle('attachments')
      ? '所有笔记'
      : '查看附件';
});
notes.addEventListener('click', (e) => {
  if (notes.classList.contains('selecting')) e.target.closest('article')?.classList.toggle('marked');
});
let hosts = 0;
$('addHost').onclick = () => {
  $('result').textContent = '正在添加示例主机';
  address.show($('addHost'));
  pan('alert');
};
$('address').addEventListener('glassclose', (e) => {
  if (playing || resetting) return;
  if (e.detail.value === 'ok' && !$('device').value.trim()) {
    warning.show($('addHost'));
    return;
  }
  if (e.detail.value === 'ok' || e.detail.value === 'example') {
    $('computer').textContent =
      e.detail.value === 'example' ? 'Studio ' + ++hosts : $('device').value.trim();
    $('result').textContent = '已添加示例主机';
    $('device').value = '';
    pan('sidebar');
  } else {
    $('result').textContent = '';
    pan('accent');
  }
});
$('warning').addEventListener('glassclose', () => {
  if (playing || resetting) return;
  $('result').textContent = '';
  pan('accent');
});
$('games').onclick = () => {
  $('result').textContent = '应用列表 · 桌面';
  pan('sidebar');
};
$('launch').onclick = () => {
  $('result').textContent = '已选择示例桌面。本演示不连接网络。';
};
$('saveFps').onclick = () => {
  $('saveFps').textContent = $('favorite').toggleAttribute('data-saved') ? '取消收藏' : '收藏';
};
function resolution(i) {
  Array.from($('pixels').children).forEach((btn, j) =>
    btn.setAttribute('aria-pressed', String(j === i))
  );
  $('dimension').textContent = ['1560 × 720', '2340 × 1080', '3840 × 2160', '安全区域', '自动'][i];
}
$('pixels').onclick = (e) => {
  const index = Array.from($('pixels').children).indexOf(e.target);
  if (index !== -1) resolution(index);
};
$('prefMore').addEventListener('glassaction', () => {
  resolution(1);
  $('rate').value = '83';
  $('rate').dispatchEvent(new Event('input', { bubbles: true }));
  $('fps').querySelectorAll('button')[1].click();
  $('format').querySelectorAll('button')[1].click();
  if (!$('custom').checked) $('custom').click();
});
settings.addEventListener('glassbeforeopen', (e) => {
  if (!playing && !resetting && e.target === settings) pan('sidebar');
});
settings.addEventListener('glassclose', (e) => {
  if (!playing && !resetting && e.target === settings) pan('sidebar');
});
$('usb').onclick = () => {
  $('result').textContent = $('usb').toggleAttribute('data-checked')
    ? '已选用 USB 连接'
    : '已选用无线连接';
};
$('help').onclick = () => {
  $('result').textContent = '按住蓝色按钮往外拉，松开后回弹。';
};

const limit = (x) => clamp(x, 0, 1);
function stableScene(page) {
  nav.finish();
  if (page === 'notes' && nav.depth === 1) nav.push('notes');
  if (page === 'folders' && nav.depth !== 1) nav.pop();
  nav.finish();
  nav.backAnim?.cancel();
  nav.backAnim = null;
  nav.back.inert = false;
  nav.back.hidden = nav.depth === 1;
  nav.back.style.removeProperty('opacity');
  nav.back.style.removeProperty('scale');
  nav.title.style.removeProperty('opacity');
  bar.finish();
  bar.show(page, { immediate: true });
}
function closeMenu() {
  if (menu.visible) menu.close({ immediate: true, restore: false });
}
function halt(o, prop) {
  cancelAnimationFrame(o[prop]);
  o[prop] = 0;
}
function settleControls() {
  halt(seg, 'frame');
  halt(slider, 'raf');
  seg.pressure.reset(0);
  seg.vertical.reset();
  seg.droplet.reset();
  slider.droplet.reset();
  seg.position.reset(seg.selected);
  seg.mark(seg.selected);
  seg.paint();
  slider.position.reset((slider.target = slider.fraction()));
  slider.lift.reset(0);
  slider.paint();
}
let chapter,
  playing = false,
  resetting = false,
  mode;
function reset() {
  resetting = true;
  if (chapter === 'tabbar') appBar.stop();
  closeMenu();
  tip.close({ immediate: true, restore: false });
  ui.get($('prefMore')).close({ immediate: true, restore: false });
  if (address.host.open) address.close('', true);
  if (warning.host.open) warning.close('', true);
  $('address').removeAttribute('data-hold');
  $('address').style.transform = '';
  $('favorite').removeAttribute('data-hold');
  resetting = false;
  source.feedback.reset();
  accent.feedback.reset();
  settleControls();
  stableScene('folders');
  $('result').textContent = '';
}
function prepare(name) {
  if (playing && chapter === name) return;
  reset();
  playing = true;
  chapter = name;
  mode = '';
  document.body.dataset.chapter = name;
  document.body.toggleAttribute('data-rehearsal', true);
  const controls = ['accent', 'alert', 'sidebar', 'tip', 'segment', 'slider'].includes(name);
  settings.hidden = !controls;
  $('notes').hidden = controls || name === 'tabbar';
  $('library').hidden = name !== 'tabbar';
  if (name === 'tabbar') {
    appBar.prepare();
    return;
  }
  if (controls) {
    split.show(['tip', 'slider', 'segment'].includes(name), { immediate: true });
    split.refresh();
    resolution(1);
    $('device').value = '';
    $('rate').value = 83;
    bitrate();
    seg.selected = 1;
    seg.refresh();
    ui.get($('format')).refresh();
    slider.layout();
    settleControls();
    accent.refresh();
    for (const el of $('hosts').querySelectorAll('button')) glassFor(el)?.refresh();
    ui.get($('hosts')).refresh();
  } else {
    stableScene(name === 'toolbar' ? 'folders' : 'notes');
    source.refresh();
  }
}
function seekMenu(t, sliding) {
  // Both contacts lift the same anchored button. Infer a fixed
  // position from each light pool, independent of the moving contour.
  const second = !sliding && t >= 4.55;
  const open = (second ? 3020 : 1274) / 600,
    close = (second ? 3732 : 2187) / 600,
    peak = second ? 3010 / 600 : open;
  if (!sliding && (t <= peak || t >= close + 0.466)) {
    closeMenu();
    if (t <= peak) {
      const state = new PressMotion();
      const down = second ? 2924 / 600 : 1.99;
      if (t >= down) {
        state.touch(1, true);
        state.menuStart = peak - down - 0.018;
        state.step(true, t - down);
      }
      const [x, y] = second ? [0.36, 0.615] : [0.25, 0.5];
      source.feedback.present(state, x, y);
    } else source.feedback.reset();
    return;
  }
  if (!menu.opened) {
    source.feedback.reset();
    menu.open();
    halt(menu, 'focusing');
  }
  halt(s, 'raf');
  s.lift = s.edges = s.landing = null;
  s.goal = 1;
  const trigger = $('more').getBoundingClientRect();
  const size = t < close && !sliding ? (second ? 157 / 3 : 55.5) : 44;
  s.from = {
    x: trigger.x + (trigger.width - size) / 2,
    y: trigger.y + (trigger.height - size) / 2,
    width: size,
    height: size,
    radius: size / 2,
  };
  if (sliding) {
    s.motion.reset(1);
    s.draw();
    // The pill centres come from the recording. Pointer coordinates
    // beyond the border are inferred from the visible deformations.
    const y = sample(
      [
        [8.6, 77],
        [8.958, 78],
        [9.066, 86],
        [9.147, 106.5],
        [9.2, 134],
        [9.259, 137],
        [9.3, 151],
        [9.37, 170],
        [9.61, 181],
        [9.77, 197],
        [10.0, 212],
        [10.28, 266],
        [10.75, 301],
        [11.21, 200],
        [11.7, 155],
        [11.95, 120],
        [12.3, 77],
        [12.41, 76],
        [12.62, 128],
        [12.99, 217],
        [13.5, 291],
        [13.79, 286],
      ],
      t
    );
    const spot = menuSpot(t);
    const level = spot.level * (1 - smooth(13.79, 14.23, t));
    if (level > 0) {
      const row = y < 98 ? rows[0] : y < 116 ? null : y < 154 ? rows[1] : rows[2];
      menu.contact.pose(row, 248, y, level, smooth(8.78, 8.94, t) * (1 - smooth(9.07, 9.32, t)), spot);
      // Later the finger returns past the left edge. The first row
      // catches some light then, but there is no second selection fill.
      const opacity =
        smooth(8.848, 8.916, t) * (0.55 + 0.45 * smooth(9.08, 9.33, t)) * (1 - smooth(9.55, 9.715, t));
      s.viewport.querySelector('.lg-menu-capsule').style.opacity = String(opacity);
    } else menu.contact.clear(true);
  } else {
    s.motion.seek(t < close, Math.max(0, t - (t < close ? open : close)));
    s.draw();
  }
}
function seekBar(t, cues) {
  const { phase, pull, age, progress } = barReplay(t, cues);
  if (phase !== mode) {
    mode = phase;
    stableScene(phase === 'folders' || phase === 'split' ? 'folders' : 'notes');
    if (phase === 'notes' || phase === 'folders') return;
    nav.prepare(folders, notes, 0);
    bar.start(bar.byName.get('folders'), bar.byName.get('notes'));
    bar.phase = phase;
  }
  if (phase === 'notes' || phase === 'folders') return;
  nav.slide.reset(progress);
  nav.paint();
  nav.back.hidden = false;
  nav.back.style.opacity = nav.title.style.opacity = limit(progress * 1.3);
  nav.back.style.scale = String(1 - 0.136 * pull);
  bar.fraction = pull;
  bar.sample(age);
}
function seekControls(name, t, cues) {
  if (name === 'accent') {
    const state = accentPose(t * 600);
    if (accent.size) {
      // Brightest spot offsets relative to the changing glass centre.
      const [w, h] = accent.size,
        m = state.matrix(w, h);
      const focus = (col, size) =>
        clamp(0.5 + sample(cues.contactLight, t * 600, col) / (3 * size), 0, 1);
      accent.feedback.present(state, focus(3, w * m[0]), focus(4, h * m[3]));
    } else accent.feedback.present(state, 0.5, 0.5);
    // Seeking presents the measured pose without a pointer event.
    // Recompute the same live connections used for a real press.
    ui.get($('hosts')).refresh();
    return;
  }
  const segment = name === 'segment';
  const data = cues[name];
  const end = segment ? 27.113 : 38.735,
    start = segment ? 20.24 : 27.726;
  const down = smooth(start, start + 0.095, t) * (1 - smooth(end, end + 0.145, t));
  const initial = segment ? 1 : 0.83;
  const fraction = (time) =>
    (1 - smooth(start, data[0][0] / 600, time)) * initial +
    smooth(start, data[0][0] / 600, time) *
      // The captured track includes both 11 pt caps beyond centre travel.
      ((sample(data, time * 600) - (segment ? 418 : 199)) / (segment ? 503 : 940));
  const at = fraction(t);
  const curve = segment ? selectorCurve(data) : dropletCurve(data, false);
  const strain = sample(curve, t * 600);
  const speed = sample(curve, t * 600, 2);
  if (segment) {
    halt(seg, 'frame');
    seg.pressure.reset(down);
    seg.position.reset(clamp(at, -0.18, 1.18) * down + Math.round(limit(at)) * (1 - down));
    seg.droplet.reset(strain, speed);
    seg.mark((seg.selected = Math.round(limit(at))));
    seg.paint();
  } else {
    halt(slider, 'raf');
    $('rate').value = String(Math.round(limit(at) * 100));
    slider.lift.reset(down);
    slider.position.reset((slider.target = limit(at)));
    slider.droplet.reset(strain, speed);
    slider.paint();
    bitrate();
  }
}
function seekAlert(t) {
  const first = t >= 10.685 && t < 12.757;
  const second = t >= 13.008 && t < 14.445;
  if (!first && address.host.open) address.close('', true);
  if (!second && warning.host.open) warning.close('', true);
  if (!first && !second) return;
  const target = first ? address : warning;
  const start = first ? 10.685 : 13.008,
    end = first ? 12.4067 : 14.095;
  const open = t < end;
  const phase = (first ? 'a' : 'b') + (open ? 'in' : 'out');
  if (!target.host.open) target.show($('addHost'));
  if (phase !== mode || !target.animation) {
    interruptDialog(target);
    animateAlert(target, open);
    mode = phase;
  }
  const ms = clamp((t - (open ? start : end)) * 1000, 0, alertDuration);
  for (const anim of [target.animation, target.veil]) {
    if (!anim) continue;
    anim.pause();
    anim.currentTime = ms;
  }
  const held = smooth(11.922, 12.06, t) * (1 - smooth(12.407, 12.542, t));
  $('address').toggleAttribute('data-hold', held > 0);
  $('address').style.transform = held > 0 ? 'scale(' + (1 + 0.012 * held) + ')' : '';
}
function seekSidebar(t) {
  const open = t > 15.4;
  if (split.opened !== open) split.show(open, { immediate: true });
  split.paint(reveal.at((t - 15.4) * 1000)[0]);
}
function seekTip(t) {
  $('favorite').toggleAttribute('data-hold', t >= 16.64 && t < 18.31);
  if (t < 17.19 || t >= 18.527) {
    if (tip.visible) tip.close({ immediate: true, restore: false });
    return;
  }
  if (!tip.opened) {
    tip.open();
    halt(tip, 'focusing');
  }
  halt(tip.surface, 'raf');
  tip.surface.seek(t < 18.291, (t - (t < 18.291 ? 17.19 : 18.291)) * 1000);
}
let lastPose;
function seek(name, t, cues) {
  lastPose = [name, t, cues];
  prepare(name);
  if (name === 'tabbar') appBar.seek(t, cues.tabs);
  else if (name === 'menu' || name === 'slide') seekMenu(t, name === 'slide');
  else if (name === 'toolbar') seekBar(t, cues);
  else if (name === 'sidebar') seekSidebar(t);
  else if (name === 'tip') seekTip(t);
  else if (name === 'alert') seekAlert(t);
  else {
    seekControls(name, t, cues);
    if (name === 'accent') seekAlert(t);
  }
}
function live(keep = false) {
  if (!playing) return;
  playing = false;
  document.body.removeAttribute('data-rehearsal');
  split.finish();
  if (chapter === 'tabbar') appBar.stop();
  $('favorite').removeAttribute('data-hold');
  $('address').removeAttribute('data-hold');
  $('address').style.transform = '';
  if (tip.visible) {
    if (keep) tip.surface.play(true, true);
    else tip.close({ restore: false, immediate: true });
  }
  for (const d of [address, warning]) {
    if (!d.host.open) continue;
    interruptDialog(d);
    if (chapter === 'accent' && !keep) {
      resetting = true;
      d.close('', true);
      resetting = false;
    }
  }
  if (chapter === 'alert' && !address.host.open && !warning.host.open) address.show($('addHost'));
  if (chapter === 'sidebar' && !keep) split.show(false, { immediate: true });
  source.feedback.reset();
  accent.feedback.reset();
  settleControls();
  if (chapter === 'toolbar') {
    stableScene(keep && nav.depth > 1 ? 'notes' : 'folders');
  } else if (menu.visible) {
    menu.contact.clear(true);
    if (keep && s.progress.x > 0.5) s.play(true, true);
    else closeMenu();
  }
}
function takeOver() {
  if (!playing) return;
  live(true);
  window.dispatchEvent(new Event('takeover'));
}
document.addEventListener('pointerdown', takeOver, true);
document.addEventListener('keydown', takeOver, true);
function paper(value) {
  document.documentElement.dataset.paper = value;
  setTheme(document.documentElement, value === 'light' ? 'light' : 'dark');
  if (menu.visible) s.draw();
  if (tip.visible) tip.surface.draw();
}
// File dialogs and the parent's playback controls can blur this frame.
// Restore the selected recording frame, while live popovers still dismiss.
window.addEventListener('blur', () =>
  requestAnimationFrame(() => {
    if (!playing) return;
    if (
      ((chapter === 'menu' || chapter === 'slide') && !menu.visible) ||
      (chapter === 'tip' && !tip.visible)
    )
      seek(...lastPose);
  })
);
function crop(name) {
  document.body.dataset.crop = name;
}
window.trial = { seek, live, paper, crop };
