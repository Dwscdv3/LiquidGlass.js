import { GlassGroup, GlassTabs, LiquidGlass, GlassSlider } from '../src/liquid-glass.js';
import { clamp } from '../src/optics.js';
import { Spring } from '../src/motion.js';
import { wallpaper } from './scenes.js';

const $ = (q) => document.querySelector(q);

const apple = [
  [
    '原位拉伸',
    219,
    'https://devstreaming-cdn.apple.com/videos/wwdc/2025/219/4/476dabc8-f3bb-4190-8929-4ba7131c939d/downloads/wwdc2025-219_sd.mp4',
    [
      ['向右拉', 233.22, 234.57],
      ['向左拉', 234.7, 236],
      ['矩形', 236.15, 238.9],
    ],
  ],
  [
    '按压发光',
    219,
    'https://devstreaming-cdn.apple.com/videos/wwdc/2025/219/4/476dabc8-f3bb-4190-8929-4ba7131c939d/downloads/wwdc2025-219_sd.mp4',
    [
      ['工具栏', 725, 730.72],
      ['播放按钮', 730.8, 736.2],
    ],
  ],
  [
    '按钮分合',
    323,
    'https://devstreaming-cdn.apple.com/videos/wwdc/2025/323/4/0fd37581-632a-4827-b656-d192163cece0/downloads/wwdc2025-323_sd.mp4',
    [
      ['展开', 1242, 1246],
      ['收回', 1270, 1274],
    ],
  ],
  [
    '融合距离',
    284,
    'https://devstreaming-cdn.apple.com/videos/wwdc/2025/284/4/afb20876-65b2-4aeb-bd50-66e4df1b2281/downloads/wwdc2025-284_sd.mp4',
    [['收拢', 1455, 1461.2]],
  ],
];
const mac = [
  [
    '标签切换',
    'tab_switch-1757838526436',
    [
      ['按下', 1.7, 3.1],
      ['滑过标签', 3.1, 7.9],
    ],
    3,
  ],
  [
    '拖动滑块',
    'slider-1757838998748',
    [
      ['变成玻璃', 2.5, 4.8],
      ['滑动', 5.1, 7.4],
    ],
    3,
  ],
  [
    '按压按钮',
    'button_animate-1757837960705',
    [
      ['分享按钮', 0.35, 1.45],
      ['第二次', 3.15, 4.25],
    ],
    3,
  ],
  [
    '标签栏展开',
    'tab_min-1757838646535',
    [
      ['展开', 0.74, 2.4],
      ['切换', 2.45, 5.7],
    ],
    3,
  ],
  [
    '通知分离',
    'notification-1757840169857',
    [
      ['拉开', 1.7, 4.6],
      ['合拢', 7.7, 9.1],
    ],
    6,
  ],
  [
    '工具栏变形',
    'notes_open_note-1757839991072',
    [
      ['打开', 1.8, 3.4],
      ['还原', 4.8, 7.4],
    ],
    6,
  ],
  [
    '应用切换',
    'animate-1757839895340',
    [
      ['主屏幕', 9.4, 11.2],
      ['应用切换', 18, 20.6],
    ],
    6,
  ],
  [
    '应用转场',
    'liquid-1757840387037',
    [
      ['提醒事项', 0.6, 3.9],
      ['邮件', 4.5, 6.5],
    ],
    6,
  ],
];
function recordings() {
  const dialog = $('#clip-dialog'),
    video = $('#recording'),
    cues = $('#clip-cues');
  const list = $('#clips'),
    pin = $('#clip-pin');
  list.after(dialog);
  function display(sideBySide) {
    if (dialog.open) dialog.close();
    list.hidden = sideBySide;
    pin.textContent = sideBySide ? '放大' : '并排对照';
    if (sideBySide) dialog.show();
    else dialog.showModal();
  }
  pin.onclick = () => display(dialog.matches(':modal'));
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !dialog.matches(':modal')) dialog.close();
  });
  const clips = [
    ...apple.map(([title, id, url, points]) => [
      'Apple',
      title,
      url,
      points,
      'https://developer.apple.com/videos/play/wwdc2025/' + id + '/?time=' + Math.floor(points[0][1]),
    ]),
    ...mac.map(([title, file, points, page]) => [
      'MacStories',
      title,
      'https://cdn.macstories.net/' + file + '.mp4',
      points,
      'https://www.macstories.net/stories/ios-and-ipados-26-the-macstories-review/' +
        page +
        '/#' +
        (page === 6
          ? 'the-transforming-nature-of-liquid-glass'
          : file.startsWith('slider')
            ? 'sliders-and-loupes'
            : 'buttons-toolbars-and-tab-bars'),
    ]),
  ];
  let segment;
  const speed = (rate) => {
    video.playbackRate = rate;
    for (const button of document.querySelectorAll('[data-rate]'))
      button.setAttribute('aria-pressed', String(+button.dataset.rate === rate));
  };
  function play() {
    video.play().catch((e) => {
      if (e.name === 'NotSupportedError') $('#clip-error').hidden = false;
    });
  }
  function seek(point) {
    segment = point;
    video.loop = !point;
    for (const el of cues.children) el.setAttribute('aria-pressed', String(el.point === point));
    if (point) video.currentTime = point[1];
    play();
  }
  video.ontimeupdate = () => {
    if (
      segment &&
      !video.paused &&
      !video.seeking &&
      (video.currentTime >= segment[2] || video.currentTime < segment[1] - 0.15)
    )
      video.currentTime = segment[1];
  };
  video.onended = () => {
    if (segment && dialog.open) seek(segment);
  };
  for (const [author, title, url, points, original] of clips) {
    const button = document.createElement('button');
    button.textContent = title;
    button.title = author + ' · ' + title;
    button.onclick = () => {
      $('#clip-title').textContent = title;
      $('#clip-error').hidden = true;
      $('#clip-original').textContent = author + (author === 'Apple' ? ' 原片 ↗' : ' 原文 ↗');
      $('#clip-original').href = original;
      cues.replaceChildren();
      for (const point of [...points, null]) {
        const el = document.createElement('button');
        el.point = point;
        el.textContent = point
          ? point[0] + ' · ' + (point[2] - point[1]).toFixed(1) + 's'
          : '取消循环片段';
        el.title = point ? point[1] + ' – ' + point[2] + ' 秒' : '自由播放全片';
        el.onclick = () => seek(point);
        cues.append(el);
      }
      display(false);
      video.src = url;
      speed(1);
      seek(points[0]);
    };
    $('#clips').append(button);
  }
  for (const button of document.querySelectorAll('[data-rate]'))
    button.onclick = () => speed(+button.dataset.rate);
  video.onerror = () => {
    if (video.hasAttribute('src')) $('#clip-error').hidden = false;
  };
  $('#clip-close').onclick = () => dialog.close();
  dialog.onclose = () => {
    if (dialog.open) return;
    list.hidden = false;
    segment = null;
    video.pause();
    video.removeAttribute('src');
    video.load();
  };
}

export function motionLab() {
  const sliders = new Map(
    Array.from(document.querySelectorAll('#motion .sliders input'), (e) => [e, new GlassSlider(e)])
  );
  const stretch = $('#stretch'),
    pair = $('#pair'),
    main = $('#merge-main'),
    dot = $('#merge-dot'),
    stage = $('.motion-stage');
  const lens = new LiquidGlass(stretch, { bezel: 16, refraction: 27, blur: 0.75 });
  const share = new LiquidGlass($('#share'), { bezel: 15, refraction: 23, blur: 0.65 });
  const group = new GlassGroup(pair, { spacing: 24, bezel: 15, refraction: 24, blur: 1.2 });
  const tabs = new GlassTabs($('#tabs'), { selected: 1 });
  const gap = new Spring(14),
    reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0,
    previous,
    goal = 14,
    pointer,
    changed = false;
  const minWidth = () => main.offsetWidth + dot.offsetWidth;
  const maxGap = () => Math.min(76, Math.max(0, pair.clientWidth - minWidth() - 8));
  function updateRange(id, value, suffix) {
    const control = $('#' + id);
    control.value = value;
    sliders.get(control).refresh();
    control.style.setProperty(
      '--pct',
      ((value - control.min) / (control.max - control.min)) * 100 + '%'
    );
    $('output[for=' + id + ']').value =
      (suffix === '%' ? Math.round(value * 100) : Math.round(value)) + suffix;
  }
  function drawPair() {
    if (!pair.clientWidth) return;
    const distance = Math.round(clamp(gap.x, 0, maxGap()));
    const left = (pair.clientWidth - minWidth() - distance) / 2;
    main.style.left = left + 'px';
    dot.style.left = left + main.offsetWidth + distance + 'px';
    const joined = distance <= group.spacing;
    pair.dataset.joined = String(joined);
    dot.setAttribute('aria-label', joined ? '左右拖动或点击分离' : '左右拖动或点击融合');
    updateRange('join-gap', distance, ' px');
    group.refresh();
  }
  function tick(t) {
    frame = 0;
    gap.step(goal, Math.max(0, t - previous) / 1000, 21, 0.68);
    previous = t;
    drawPair();
    if (gap.v || gap.x !== goal) frame = requestAnimationFrame(tick);
  }
  function setGap(value, animate = false) {
    cancelAnimationFrame(frame);
    frame = 0;
    goal = clamp(value, 0, maxGap());
    if (!animate || reduced.matches) {
      gap.reset(goal);
      drawPair();
      return;
    }
    previous = performance.now();
    frame = requestAnimationFrame(tick);
  }
  function toggle() {
    setGap(
      goal > group.spacing ? Math.round(group.spacing * 0.46) : Math.max(62, group.spacing + 26),
      true
    );
  }
  main.onclick = toggle;
  dot.onclick = (e) => {
    if (e.detail === 0 || !changed) toggle();
  };
  dot.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    dot.setPointerCapture(e.pointerId);
    changed = false;
    pointer = { id: e.pointerId, x: e.clientX, gap: gap.x };
    setGap(gap.x);
  };
  dot.onpointermove = (e) => {
    if (pointer?.id !== e.pointerId) return;
    const dx = e.clientX - pointer.x;
    if (Math.abs(dx) > 2) changed = true;
    if (changed) setGap(pointer.gap + 2 * dx);
  };
  dot.onlostpointercapture =
    dot.onpointercancel =
    dot.onpointerup =
      (e) => {
        if (e.pointerId !== pointer?.id) return;
        pointer = null;
      };
  dot.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    setGap(gap.x + (e.key === 'ArrowLeft' ? -2 : 2));
  };
  const grid = $('#motion-grid');
  function setGrid(on) {
    stage.toggleAttribute('data-grid', on);
    grid.setAttribute('aria-pressed', String(on));
  }
  grid.onclick = () => setGrid(!stage.hasAttribute('data-grid'));
  function settings() {
    const strength = +$('#motion-gain').value;
    lens.set({ motionStrength: strength });
    share.set({ motionStrength: strength });
    updateRange('motion-gain', strength, '%');
    group.spacing = +$('#join-radius').value;
    updateRange('join-radius', group.spacing, ' px');
    drawPair();
  }
  $('#motion-gain').oninput = $('#join-radius').oninput = settings;
  $('#join-gap').oninput = (e) => setGap(+e.target.value);
  $('#motion-reset').onclick = () => {
    $('#motion-gain').value = 1;
    $('#join-radius').value = 24;
    setGrid(false);
    settings();
    setGap(14);
    tabs.select(1);
  };
  const describe = () => {
    $('#motion-state').textContent =
      (reduced.matches ? '系统已启用减少动态效果。 ' : '') +
      (lens.state.hdr ? 'HDR · ' : 'SDR · ') +
      '仅按下的控件提亮。标签栏高度 64 px，选中块从 56 px 升至 73 px。';
  };
  stretch.addEventListener('glasschange', describe);
  reduced.addEventListener('change', () => {
    describe();
    setGap(goal);
  });
  function layout() {
    if (!stage.clientWidth) return;
    const art = $('#motion-art');
    const w = stage.clientWidth,
      h = stage.clientHeight;
    const scale = Math.min(devicePixelRatio, Math.sqrt(1500000 / (w * h)));
    const width = Math.round(w * scale),
      height = Math.round(h * scale);
    if (art.width !== width || art.height !== height) {
      art.width = width;
      art.height = height;
      wallpaper(art, true);
    }
    $('#join-gap').max = maxGap();
    setGap(goal);
    lens.refresh();
    share.refresh();
    tabs.refresh();
    describe();
  }
  recordings();
  settings();
  layout();
  new ResizeObserver(layout).observe(stage);
  return {
    layout,
    leave() {
      if ($('#clip-dialog').open) $('#clip-dialog').close();
    },
  };
}
