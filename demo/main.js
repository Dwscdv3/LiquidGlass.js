import * as kit from '../src/liquid-glass.js';
import { watchTheme } from '../src/theme.js';
import { clamp } from '../src/optics.js';
import { setupScenes, renderScene, scenes } from './scenes.js';
import { gpuBackdrop, snapshotBackdrop } from './renderers.js';
import { showMeter } from './meter.js';
import { motionLab } from './motion.js';
import { componentLab, icon } from './components.js';
import { albumLab } from './album.js';
import { cornerInspector } from './corner-inspector.js';

const { LiquidGlass, controlFor, defaults, enhance, setTheme } = kit;
const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const appearance = $('#appearance');
const keyName = 'liquid-glass-demo.theme.v1';
function applyAppearance(mode) {
  const root = document.documentElement;
  appearance.value = ['dark', 'light'].includes(mode) ? mode : 'auto';
  setTheme(root, appearance.value);
}
try {
  applyAppearance(localStorage.getItem(keyName));
} catch {
  applyAppearance('auto');
}
watchTheme(document.documentElement, 'inherit', new AbortController().signal, (t) => {
  document.documentElement.dataset.appearance = t;
  $('meta[name=theme-color]').content = t === 'dark' ? '#101115' : '#f6f7f9';
});
appearance.addEventListener('change', () => {
  applyAppearance(appearance.value);
  try {
    localStorage.setItem(keyName, appearance.value);
  } catch {
    /* Offline or storage is disabled. */
  }
});
const stage = $('#stage'),
  surface = $('#surface'),
  host = $('#glass');
const select = $('#route'),
  light = $('#light');
let glass;
const lightNames = { sdr: 'SDR', avif: 'HDR AVIF', gpu: 'WebGPU', css: 'CSS HDR' };
const lensNames = {
  css: 'CSS 模糊',
  svg: 'SVG 实时折射',
  snapshot: '快照 + WebGL',
  gpu: 'WebGPU 画布',
  html: 'HTML-in-Canvas + GPU',
};
let scene = 0,
  renderer,
  generation = 0,
  message = '',
  snapshotTime = 0,
  drag,
  positioning = false,
  resizeFrame;
let position = { x: 0.5, y: 0.5 };
// Page navigation, history and the lab's Reset button all use the same
// selection model as pointer, touch and keyboard input.
function choices(key) {
  return $('button[data-' + key + ']').parentElement;
}
function press(key, value) {
  const group = controlFor(choices(key));
  const index = group.buttons.findIndex((b) => b.dataset[key] === String(value));
  if (index !== -1 && index !== group.selected) group.select(index, { silent: true });
}
function group(key, cb) {
  const host = choices(key);
  host.addEventListener('glassselect', ({ detail }) => {
    cb(controlFor(host).buttons[detail.index].dataset[key]);
  });
}

function status() {
  const { hdr, light: source, reason, lens } = glass.state;
  const mode = lens === 'external' ? select.value : lens;
  $('#active').textContent = lensNames[mode] + '  /  ' + lightNames[source];
  $('#lamp').classList.toggle('warn', !!reason || !!message);
  const display = hdr ? '浏览器报告 HDR 可用' : '浏览器当前报告 SDR';
  const notes = [display];
  if (glass.state.appearance)
    notes.push(
      '常规玻璃 · ' +
        (glass.state.appearance === 'dark' ? '深色' : '浅色') +
        (glass.state.busy ? ' · 加强对比' : '')
    );
  if (message) notes.push(message);
  if (reason) notes.push(reason + '，使用 SDR');
  if (source === 'css') notes.push('实验特性，颜色可能在合成时被截为 SDR');
  if (mode === 'snapshot')
    notes.push(snapshotTime ? '快照耗时 ' + snapshotTime + ' ms，内容变化后需刷新' : '正在生成快照');
  if (mode === 'css') notes.push('此路径没有背景位移');
  $('#note').textContent = notes.join(' · ');
  $('#capture').hidden = mode !== 'snapshot';
  for (const id of ['refraction', 'bezel']) $('#' + id).disabled = mode === 'css';
  $('#peak').disabled = source === 'sdr';
}
function place(x = position.x, y = position.y) {
  const w = stage.clientWidth,
    h = stage.clientHeight;
  if (!w || !h) return;
  const dx = (host.offsetWidth / 2 + 4) / w,
    dy = (host.offsetHeight / 2 + 4) / h;
  position = { x: clamp(x, dx, 1 - dx), y: clamp(y, dy, 1 - dy) };
  host.style.left = position.x * 100 + '%';
  host.style.top = position.y * 100 + '%';
  glass.environment?.refresh();
  renderer?.draw();
}
function shape(key) {
  host.dataset.shape = key;
  $('#smoothing').hidden = key !== 'box';
  $('#inspect-corner').hidden = key !== 'box';
  $('#text-toggle').title = key === 'circle' ? '显示或隐藏图标' : '显示或隐藏文字';
  press('shape', key);
  glass.refresh();
  place();
}
function variant(key) {
  press('variant', key);
  glass.set({ variant: key });
  sliders();
  renderer?.draw();
}
function sliders() {
  for (const input of $$('#lab .sliders input')) {
    const v = glass.options[input.id];
    input.value = v;
    controlFor(input).refresh();
    $('output[for="' + input.id + '"]').value =
      input.id === 'shine' || input.id === 'cornerSmoothing'
        ? Math.round(v * 100) + '%'
        : input.id === 'peak'
          ? v.toFixed(1) + '×'
          : v + ' px';
  }
}
for (const input of $$('#lab .sliders input')) {
  input.oninput = () => {
    glass.set({ [input.id]: +input.value });
    sliders();
    renderer?.draw();
  };
}

async function route() {
  const current = ++generation;
  renderer?.dispose();
  renderer = null;
  message = '';
  snapshotTime = 0;
  const kind = select.value;
  renderScene(surface, scene);
  function fallback(e) {
    if (generation !== current) return;
    generation++;
    renderer?.dispose();
    renderer = null;
    message = e.message + '，已切到 DOM 模式';
    glass.set({ lens: 'auto' });
    status();
  }
  if (['css', 'svg', 'auto'].includes(kind)) {
    glass.set({ lens: kind });
    status();
    return;
  }
  if (kind === 'gpu' && scene === 2) {
    fallback(Error('已知画布无法采样网页列表'));
    return;
  }
  try {
    const r =
      kind === 'snapshot'
        ? snapshotBackdrop(surface, glass, fallback, (t) => {
            snapshotTime = t;
            status();
          })
        : await gpuBackdrop(surface, glass, kind === 'html', fallback);
    if (generation !== current) {
      r.dispose();
      return;
    }
    renderer = r;
    glass.set({ lens: 'external' });
    r.mount();
    status();
  } catch (e) {
    fallback(e);
  }
}
function changeScene(key) {
  scene = Number(key);
  press('scene', scene);
  stage.dataset.tone = scene >= 1 && scene <= 3 ? 'light' : 'dark';
  $('#scene-name').textContent = '0' + (scene + 1) + '　' + scenes[scene];
  hint();
  route();
}
select.onchange = route;
light.onchange = () => glass.set({ light: light.value });
$('#capture').onclick = () => renderer?.update();
group('scene', changeScene);
group('variant', variant);
group('shape', shape);
function toggleText(show) {
  $('.glass-content').hidden = !show;
  $('#text-toggle').setAttribute('aria-pressed', String(show));
  $('#text-toggle').setAttribute('aria-label', show ? '隐藏镜片文字' : '显示镜片文字');
}
$('#text-toggle').onclick = () => toggleText($('.glass-content').hidden);
$('#fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await stage.requestFullscreen();
  } catch {
    message = '此窗口不允许全屏';
    status();
  }
};
function hint() {
  $('#hint').textContent = positioning
    ? '拖动定位，或用方向键微调'
    : scene === 2
      ? '滚动网页，按住镜片向外拉伸'
      : scene === 5
        ? '按住镜片，观察上下两边的竖线'
        : scene === 6
          ? '按住镜片，观察左右两边的横线'
          : '按住向四周拉伸，松开复原';
  $('#position').setAttribute('aria-pressed', String(positioning));
  $('#position').textContent = positioning ? '完成定位' : '调整位置';
  host.toggleAttribute('data-position', positioning);
  host.setAttribute('aria-label', $('#hint').textContent);
}
function setPositioning(on) {
  positioning = on;
  if (!on) {
    drag = null;
    delete host.dataset.drag;
  }
  glass.set({ interactive: !on });
  hint();
}
$('#position').onclick = () => setPositioning(!positioning);
$('#recenter').onclick = () => {
  setPositioning(false);
  place(0.5, 0.5);
};
host.addEventListener(
  'wheel',
  (e) => {
    if (scene !== 2 || e.ctrlKey || !e.deltaY) return;
    const list = surface.querySelector('.feed');
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? list.clientHeight : 1;
    const top = list.scrollTop;
    list.scrollTop += e.deltaY * unit;
    if (top !== list.scrollTop) e.preventDefault();
  },
  { passive: false }
);
host.onpointerdown = (e) => {
  if (!positioning || !e.isPrimary || e.button !== 0 || drag) return;
  const b = host.getBoundingClientRect();
  drag = { id: e.pointerId, dx: e.clientX - b.left - b.width / 2, dy: e.clientY - b.top - b.height / 2 };
  host.setPointerCapture(e.pointerId);
  host.dataset.drag = '';
};
host.onpointermove = (e) => {
  if (drag?.id !== e.pointerId) return;
  const b = stage.getBoundingClientRect();
  place((e.clientX - b.left - drag.dx) / b.width, (e.clientY - b.top - drag.dy) / b.height);
};
host.onlostpointercapture =
  host.onpointercancel =
  host.onpointerup =
    (e) => {
      if (drag?.id !== e.pointerId) return;
      drag = null;
      delete host.dataset.drag;
    };
host.onkeydown = (e) => {
  if (!positioning) {
    if (e.key === ' ') e.preventDefault();
    return;
  }
  if (e.key === 'Escape' || e.key === 'Enter') {
    setPositioning(false);
    return;
  }
  if (e.key === 'Home') {
    place(0.5, 0.5);
    e.preventDefault();
    return;
  }
  const step = e.shiftKey ? 1 : 12;
  const d = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] }[
    e.key
  ];
  if (!d) return;
  e.preventDefault();
  place(position.x + d[0] / stage.clientWidth, position.y + d[1] / stage.clientHeight);
};
$('#reset').onclick = () => {
  setPositioning(false);
  select.value = 'auto';
  light.value = 'auto';
  controlFor(select).refresh();
  controlFor(light).refresh();
  glass.set(defaults);
  shape('pill');
  press('variant', 'clear');
  place(0.5, 0.5);
  toggleText(true);
  sliders();
  route();
};
function layout() {
  if (!stage.clientWidth) return;
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    renderScene(surface, scene);
    glass.refresh();
    place();
    renderer?.update();
  });
}
new ResizeObserver(layout).observe(stage);
window.addEventListener('resize', layout);
let effects, components, album;
function page(key) {
  const immersive = key === 'album';
  $('#album').hidden = !immersive;
  $('body > header').hidden = $('main').hidden = immersive;
  document.documentElement.toggleAttribute('data-album', immersive);
  if (!immersive) album?.leave();
  if (!immersive) press('page', key);
  for (const name of ['lab', 'motion', 'hdr', 'components']) $('#' + name).hidden = key !== name;
  if (key !== 'components') components?.leave();
  if (key !== 'motion') effects?.leave();
  if (immersive) {
    album ??= albumLab($('#album'), icon, appearance);
    album.show();
  } else if (key === 'hdr') {
    if (!controlFor($('#rerun'))) enhance($('#hdr'));
    showMeter();
  } else if (key === 'components') {
    if (!components) components = componentLab($('#components'));
    components.layout();
  } else if (key === 'motion') {
    if (!effects) effects = motionLab();
    else effects.layout();
  } else if (!glass) startLab();
  else layout();
}
function currentPage() {
  const key = location.hash.slice(1);
  return ['lab', 'motion', 'hdr', 'components', 'album'].includes(key)
    ? key
    : stripeScene
      ? 'lab'
      : document.documentElement.dataset.start || 'components';
}
function navigate() {
  page(currentPage());
}
group('page', (key) => {
  if (location.hash === '#' + key) page(key);
  else location.hash = key;
});
window.addEventListener('hashchange', navigate);
$('#rerun').onclick = showMeter;

$('#code').onclick = () => {
  if (!$('#components').hidden) {
    $('#sample').textContent = components.sample();
    $('#code-note').textContent = '将 liquid-glass.css 与 liquid-glass.js 一起放到页面旁。';
    return;
  }
  if (!$('#motion').hidden) {
    $('#sample').textContent = [
      '<button id="action"><span data-glass-content>播放</span></button>',
      '<div id="tools"><button>工具箱</button><button>＋</button></div>',
      '<div id="tabs"><button>主页</button><button>探索</button><button>收藏</button></div>',
      '<style>',
      '  button { border: 0; background: transparent; color: inherit; border-radius: 99px; padding: 0 20px; height: 64px; }',
      '  #action { touch-action: none; user-select: none; }',
      '  [data-glass-content] { display: inline-block; }',
      '  #tools { display: flex; gap: ' + $('#join-gap').value + 'px; padding: 16px; }',
      '  #tabs { display: flex; width: 327px; border-radius: 99px; background: #20285080; }',
      '  #tabs button { flex: 1; }',
      '  #tabs button[aria-pressed="true"] { color: #88dbff; }',
      '</style>',
      '<script type="module">',
      "  import { LiquidGlass, GlassGroup, GlassTabs } from './liquid-glass.js';",
      "  const action = new LiquidGlass(document.querySelector('#action'), {",
      '    refraction: 27, bezel: 16, blur: .75, motionStrength: ' + $('#motion-gain').value,
      '  });',
      "  const tools = new GlassGroup(document.querySelector('#tools'), { spacing: " +
        $('#join-radius').value +
        ' });',
      "  const tabs = new GlassTabs(document.querySelector('#tabs'), { selected: 1 });",
      "  tabs.host.addEventListener('glassselect', e => console.log(e.detail.index));",
      '  // 工具按钮的位置改变后调用 tools.refresh()',
      '  // 移除时依次调用 action.destroy()、tools.destroy()、tabs.destroy()',
      '</script>',
    ].join('\n');
    $('#code-note').textContent =
      '按钮原位拉伸。用 data-glass-content 标记要随玻璃一起移动的图标和文字。';
    return;
  }
  const options = { ...(glass?.options ?? defaults) };
  const custom = options.lens === 'external';
  if (custom) options.lens = 'auto';
  const radius = host.dataset.shape === 'box' ? 42 : 999;
  const lines = [
    '<button id="action">Liquid Glass</button>',
    '<style>',
    '#action {',
    '  padding: 24px 48px; border: none;',
    '  background: transparent; border-radius: ' + radius + 'px;',
    '  color: inherit; font: inherit;',
    '}',
    '</style>',
    '<script type="module">',
    "  import { LiquidGlass } from './liquid-glass.js';",
    "  const glass = new LiquidGlass(document.querySelector('#action'), {",
    ...Object.entries(options)
      .filter(
        ([key, value]) =>
          defaults[key] !== value ||
          (options.variant === 'regular' && ['blur', 'refraction', 'bezel', 'saturation'].includes(key))
      )
      .map(([key, value]) => '    ' + key + ': ' + JSON.stringify(value) + ','),
    '  });',
    '  // 移除时调用 glass.destroy()',
    '</script>',
  ];
  $('#sample').textContent = lines.join('\n');
  $('#code-note').textContent = custom
    ? '实验渲染器依赖指定背景。导出的示例使用 DOM 自动模式并保留材质参数。'
    : '通过 localhost 或 HTTPS 加载模块。无需重建页面内容。';
};
$('#snippet').addEventListener('glassbeforeopen', () => {
  $('#copy').textContent = '复制代码';
});
$('#snippet').addEventListener('glassopen', () => {
  $('#snippet').scrollTop = 0;
  $('#snippet pre').scrollTo(0, 0);
});
$('#copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('#sample').textContent);
    $('#copy').textContent = '已复制';
  } catch {
    const range = document.createRange();
    range.selectNodeContents($('#sample'));
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    $('#copy').textContent = '已选中，请手动复制';
  }
};

// Shareable test view. Unlike a screenshot, the stripes travel through
// the same rendering path as the other material backgrounds.
const probe = new URLSearchParams(location.search).get('probe');
const stripeScene = probe === 'vertical' ? 5 : probe === 'horizontal' ? 6 : 0;
function startLab() {
  setupScenes(surface);
  enhance($('#lab'), { list: { multiple: true } });
  glass = new LiquidGlass(host);
  cornerInspector(glass);
  glass.onMotion = () => renderer?.draw();
  host.addEventListener('glasschange', status);
  shape(stripeScene === 6 ? 'box' : 'pill');
  if (stripeScene) {
    select.value = 'svg';
    controlFor(select).refresh();
    toggleText(false);
    glass.set({ blur: 0, bezel: 28, refraction: 50, shine: 1 });
  }
  sliders();
  changeScene(stripeScene);
  status();
}
// The normal example opens directly. The loading example overlaps warm-up
// with the same page initialization and never imposes a minimum duration.
async function showLoader() {
  const screen = $('#loading-screen').content.firstElementChild.cloneNode(true);
  const controller = new AbortController();
  const skip = () => controller.abort();
  screen.addEventListener('cancel', skip);
  screen.querySelector('button').addEventListener('click', skip);
  document.body.append(screen);
  let released;
  try {
    screen.showModal();
    // prewarmGlass stops on pointerdown. Keep the modal in the top layer
    // through pointerup and the compatibility click, or a touch can land
    // on a newly revealed control. Listen before the warm-up handler.
    const { signal } = controller;
    window.addEventListener(
      'pointerdown',
      ({ pointerId }) => {
        released = new Promise((resolve) => {
          const finish = (event) => {
            if (event.pointerId !== pointerId) return;
            if (event.type === 'pointercancel') resolve();
            else requestAnimationFrame(resolve);
          };
          window.addEventListener('pointerup', finish, { capture: true, signal });
          window.addEventListener('pointercancel', finish, { capture: true, signal });
          window.addEventListener('blur', resolve, { signal });
          window.addEventListener('pagehide', resolve, { signal });
          document.addEventListener('visibilitychange', resolve, { signal });
          signal.addEventListener('abort', resolve, { once: true });
        });
      },
      { capture: true, once: true, signal }
    );
    await kit.prewarmGlass({ container: screen, signal: controller.signal });
  } catch (error) {
    console.warn('Glass warm-up skipped', error);
  } finally {
    if (released) await released;
    controller.abort();
    screen.close();
    screen.remove();
  }
}
if (
  document.documentElement.hasAttribute('data-prewarm') ||
  new URLSearchParams(location.search).get('prewarm') === '1'
)
  showLoader();

// Populate the sample in each trigger's click handler before the standard
// data-lg-open handler measures and presents the shared code panel.
enhance($('#snippet'));
const initial = $$('header button[data-page]').findIndex((b) => b.dataset.page === currentPage());
enhance($('body > header'), { tabs: { selected: Math.max(0, initial) } });
navigate();
