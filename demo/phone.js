import { initScale } from './scale-view.js';
import { initRims, compareCrest, contactEdge } from './rim-view.js';
import { LiquidGlass } from '../src/liquid-glass.js';

const $ = (id) => document.getElementById(id);
const chapters = {
  tabbar: {
    source: 'tabs',
    range: [5.74, 19.94],
    start: 7006 / 600,
    scale: 320,
    title: '越过两个标签的玻璃水珠',
    hint: '按住底栏滑过两枚图标，观察透镜边缘的分色、底座的轻微扩张，以及松手后水珠如何回到选中位置。',
    points: [
      ['静止', 5.84],
      ['抬升', 3643 / 600],
      ['拉向右边', 7.4],
      ['中央放大', 6002 / 600],
      ['跨过两项', 7006 / 600],
      ['向左折射', 9003 / 600],
      ['松手', 11462 / 600],
    ],
  },
  menu: {
    source: 'menu',
    range: [1.9, 6.8],
    start: 2.68,
    scale: 800,
    title: '从按钮展开，再回到按钮',
    hint: '两次点按位置不同。看省略号抬起时亮边如何移动，收起时右上角先出现图标，左下方的玻璃跟着收回。直接操作时可以轻点或按住滑选。',
    points: [
      ['按下', 1.99],
      ['最亮', 1274 / 600],
      ['展开', 2.217],
      ['收回', 3.702],
      ['图标重现', 3.84],
      ['第二次点按', 3010 / 600],
      ['再次收回', 6.4],
    ],
  },
  slide: {
    source: 'menu',
    range: [8.65, 14.2],
    start: 9.415,
    scale: 500,
    title: '指尖下的选择胶囊',
    hint: '按住时光斑聚在指尖，滑动时散开。选中胶囊吸附到每一行。拖出后松开，余光向外扩散，菜单保持展开。再点菜单外即可收起。',
    points: [
      ['聚光', 8.98],
      ['跨过分隔线', 9.147],
      ['最后一项', 9.53],
      ['拉住', 10.54],
      ['松手涟漪', 13.95],
    ],
  },
  toolbar: {
    source: 'folders',
    range: [3.32, 9.74],
    start: 6.08,
    scale: 160,
    title: '合成一个按钮，退回时再分开',
    hint: '先短滑，再长滑。留意列表先移动、按钮随后拉宽。长滑松手后，左边的玻璃先扁后圆。直接操作时点开文件夹，再向右滑动列表。',
    points: [
      ['首次并拢', 2097 / 600],
      ['短滑松手', 2789 / 600],
      ['首次分开', 3020 / 600],
      ['并拢', 6.033],
      ['单按钮', 6.6],
      ['向右滑', 8.18],
      ['左侧探出', 5568 / 600],
      ['分离', 9.348],
      ['落定', 9.65],
    ],
  },
  accent: {
    source: 'controls',
    range: [3, 11.1],
    start: 3.5433,
    scale: 1600,
    title: '按下时闪亮，按住时回落',
    hint: '「添加主机」按稳后宽约 132 pt。试试从「向右拉」切到「斜向下拉」，看文字和玻璃怎样一起变窄、变高。点「直接操作」可以自己拉动。',
    points: [
      ['按下', 1936 / 600],
      ['最亮', 2126 / 600],
      ['按稳', 2347 / 600],
      ['向右拉', 2839 / 600],
      ['向左拉', 3812 / 600],
      ['斜向下拉', 5477 / 600],
      ['松手', 6380 / 600],
    ],
  },
  alert: {
    source: 'controls',
    range: [10.59, 14.55],
    start: 11.922,
    scale: 240,
    title: '放大入场，原位淡出',
    hint: '提醒框从约 120% 收到原尺寸。按住确认时边缘略微向外，释放后文字和遮罩一同消失。直接操作时保留空地址，按确认可以打开第二个提示。',
    points: [
      ['出现', 10.752],
      ['按住确认', 12.29],
      ['淡出', 12.49],
      ['提示', 13.427],
      ['关闭', 14.178],
    ],
  },
  sidebar: {
    source: 'controls',
    range: [14.33, 16.38],
    start: 15.467,
    scale: 160,
    title: '主页面向右推开',
    hint: '左侧设置项的位置保持固定，主页面在约 300 毫秒内让出空间。两帧之间有近 0.90 秒的间隔，起动时刻为估计值。点左上角按钮可以切换侧栏。',
    points: [
      ['收起', 14.53],
      ['初现', 15.4333],
      ['中途', 15.5],
      ['落定', 15.7167],
    ],
  },
  tip: {
    source: 'controls',
    range: [16.55, 18.81],
    start: 17.54,
    scale: 160,
    title: '带尖角的玻璃气泡',
    hint: '气泡先从左侧展开，略微放大后回稳。收起时文字和玻璃一起缩向底部尖角。直接操作时点击「串流帧率」即可打开。',
    points: [
      ['准备', 17.155],
      ['浮现', 17.232],
      ['回稳', 17.607],
      ['消失', 18.377],
      ['复原', 18.527],
    ],
  },
  segment: {
    source: 'controls',
    range: [19.92, 27.5],
    start: 24.195,
    scale: 160,
    title: '透明的选择块滑过文字',
    hint: '按住帧率选项，蓝色填充会退去，变成有厚度的玻璃。拖动时文字在透镜边缘折射，松手后选择块贴回底座。',
    points: [
      ['提起', 20.33],
      ['向外拉', 22.2],
      ['横移', 24.195],
      ['快速横移', 25.75],
      ['拉长', 25.885],
      ['反冲', 15661 / 600],
      ['落下', 27.21],
    ],
  },
  slider: {
    source: 'controls',
    range: [27.62, 39.07],
    start: 29.982,
    scale: 160,
    title: '从实心滑块到透明透镜',
    hint: '白色滑块在按下时变宽，露出底下的轨道。可以直接在网页上来回拖动，观察滑块两端的形变和轨道折射。',
    points: [
      ['起点', 27.65],
      ['抬升', 27.82],
      ['向左拉', 29.98],
      ['快速横移', 18209 / 600],
      ['拉长', 18270 / 600],
      ['反冲', 18410 / 600],
      ['向右拉', 31.88],
      ['落下', 38.84],
    ],
  },
};
const recordings = { tabs: '17:53:25', menu: '11:17:27', folders: '11:18:42', controls: '11:33:29' };
const display = matchMedia('(dynamic-range: high)');
function capability() {
  $('display').textContent = display.matches ? 'HDR 可用' : 'SDR 预览';
  $('display').toggleAttribute('enabled', display.matches);
}
capability();
display.addEventListener('change', capability);
const read = async (key, name) => {
  const inline = $(key).textContent.trim();
  if (inline) return JSON.parse(inline);
  const res = await fetch('./phone-' + name + '.json');
  if (!res.ok) throw Error('Missing measurements');
  return res.json();
};
function notice(message) {
  $('notice').hidden = !message;
  $('notice').textContent = message;
}
const iframe = $('stage');
const frameReady = new Promise((ok, fail) => {
  function ready() {
    const api = iframe.contentWindow.trial;
    if (api) ok(api);
    else fail(Error('Unavailable stage'));
  }
  if (iframe.contentWindow.trial) ready();
  else iframe.addEventListener('load', ready, { once: true });
});
const loaded = Promise.all([
  frameReady,
  read('series', 'data'),
  read('cues', 'cues'),
  read('colors', 'color'),
  read('crests', 'crest'),
  read('tabs', 'tab'),
]);
let trial, data, cues, colors, crests;
let current,
  info,
  frames,
  first,
  last,
  frameIndex,
  request = 0,
  origin,
  t,
  manual = false,
  fresh = true;
const now = () => performance.now() / 1000;
const format = (x) => x.toFixed(3) + ' s';
let wide = false,
  panTo = 'menu';
const crop = { accent: 437, alert: 218.5, sidebar: 0, tip: 35.5, segment: 35.5, slider: 35.5 };
function resize() {
  const landscape = info?.source === 'controls';
  const full = wide && landscape;
  document.body.toggleAttribute('data-landscape', landscape);
  document.body.toggleAttribute('data-full', full);
  $('wide').hidden = !landscape;
  $('wide').setAttribute('aria-pressed', String(full));
  $('wide').textContent = full ? '放大控件' : '完整横屏';
  const w = $('frame').getBoundingClientRect().width;
  trial?.crop(full ? '' : panTo);
  const shift = full ? 0 : crop[panTo] || 0;
  $('surface').style.transform = 'scale(' + w / (full ? 812 : 375) + ') translateX(-' + shift + 'px)';
}
function pan(view) {
  if (view === panTo) return;
  panTo = view;
  resize();
}
new ResizeObserver(resize).observe($('frame'));
resize();
function nearest(ticks) {
  let i = 0,
    j = frames.length - 1;
  while (j - i > 1) {
    const m = (i + j) >> 1;
    if (frames[m][0] <= ticks) i = m;
    else j = m;
  }
  return ticks - frames[i][0] <= frames[j][0] - ticks ? i : j;
}
function select(selector, fn) {
  for (const item of document.querySelectorAll(selector))
    item.setAttribute('aria-pressed', String(fn(item)));
}
const ratio = (pts) => (pts - first) / (last - first);
function drawChart() {
  $('start').textContent = format(first / 600);
  $('end').textContent = format(last / 600);
  $('count').textContent = frames.length + ' 帧';
  $('lines').replaceChildren();
  for (let i = 0; i <= 4; i++) {
    const line = document.createElement('div'),
      label = document.createElement('span');
    label.textContent = (info.scale / 4) * i;
    line.style.bottom = 25 * i + '%';
    line.append(label);
    $('lines').append(line);
  }
  const path = (col) =>
    frames
      .map(
        (row, i) =>
          (i ? 'L' : 'M') +
          (500 * ratio(row[0])).toFixed(2) +
          ' ' +
          (140 * (1 - row[col] / info.scale)).toFixed(2)
      )
      .join('');
  $('crest').setAttribute('d', path(1));
  $('mean').setAttribute('d', path(2));
  $('area').setAttribute('d', path(2) + 'L500 140H0Z');
  $('jump').replaceChildren();
  for (const [label, time] of info.points) {
    const b = document.createElement('button');
    const i = nearest(time * 600);
    b.textContent = label;
    b.dataset.frame = i;
    b.title = format(frames[i][0] / 600);
    b.onclick = () => go(i);
    $('jump').append(b);
  }
  $('seek').min = first;
  $('seek').max = last;
}
function show(i) {
  if (frameIndex === i && !manual) return;
  if (manual) setManual(false);
  frameIndex = i;
  const [pts, peak, pool] = frames[i];
  pan(current === 'accent' && pts / 600 >= 10.685 ? 'alert' : current);
  const before = document.activeElement;
  trial.seek(current, pts / 600, cues);
  if (document.activeElement === iframe && before && before !== iframe)
    before.focus({ preventScroll: true });
  $('peak').textContent = peak.toFixed(1);
  $('pool').textContent = pool.toFixed(1);
  $('time').value = format(pts / 600);
  $('seek').value = pts;
  $('seek').setAttribute('aria-valuetext', format(pts / 600));
  $('cursor').style.left = 100 * ratio(pts) + '%';
  $('maxPoint').style.top = 100 - (peak * 100) / info.scale + '%';
  $('avgPoint').style.top = 100 - (pool * 100) / info.scale + '%';
  $('prev').disabled = i === 0;
  $('next').disabled = i === frames.length - 1;
  select('#jump button', (b) => Number(b.dataset.frame) === i);
  syncMovie(pts / 600);
}
function stop() {
  cancelAnimationFrame(request);
  request = 0;
  $('play').setAttribute('aria-label', '播放');
}
function go(i) {
  stop();
  fresh = false;
  show(Math.max(0, Math.min(frames.length - 1, i)));
}
function tick() {
  const elapsed = t + (now() - origin) * Number($('speed').value);
  if (elapsed >= last / 600) {
    show(frames.length - 1);
    stop();
    return;
  }
  let i = nearest(elapsed * 600);
  if (i > 0 && frames[i][0] > elapsed * 600) i--;
  show(i);
  request = requestAnimationFrame(tick);
}
function play(fromStart = false) {
  if (fromStart || fresh || manual || frameIndex === frames.length - 1) go(0);
  stop();
  t = frames[frameIndex][0] / 600;
  origin = now();
  $('play').setAttribute('aria-label', '暂停');
  request = requestAnimationFrame(tick);
}
function setManual(on) {
  manual = on;
  $('live').setAttribute('aria-pressed', String(on));
  $('live').querySelector('span').textContent = on ? '回到对照' : '直接操作';
  $('overlay').hidden = on || !clips.has(info.source);
  $('mix').hidden = $('overlay').hidden;
  $('clipHint').textContent = on
    ? '正在直接操作。曲线停在切换前的原始帧。'
    : clips.has(info.source)
      ? '已叠加本地录屏。拖动下方比例可切换到完整录屏画面。'
      : '可载入 ' + recordings[info.source] + ' 的原始录屏，在网页控件上叠加对照。';
}
function choose(key) {
  stop();
  current = key;
  info = chapters[key];
  panTo = current;
  resize();
  document.body.dataset.chapter = key;
  frames = data[info.source].frames.filter(
    ([pts]) => pts >= 600 * info.range[0] && pts <= 600 * info.range[1]
  );
  first = frames[0][0];
  last = frames.at(-1)[0];
  frameIndex = -1;
  $('take').textContent = '录屏 ' + recordings[info.source];
  $('title').textContent = info.title;
  $('hint').textContent = info.hint;
  select('#chapters button', (b) => b.dataset.key === current);
  drawChart();
  loadMovie();
  setManual(false);
  show(nearest(600 * info.start));
  fresh = true;
}
// Display measured patch values inside each ring. The field between them is
// the fitted luminance, with the same fixed reference white for every frame.
function spotDiagram(row, circle) {
  $('spotDetail').hidden = !row;
  if (!row) return;
  const [, base, amplitude, dx, dy, sigma, , , values] = circle ? row.slice(1) : row;
  const radius = circle ? row[1] : 77;
  const canvas = $('spotMap');
  const c = canvas.getContext('2d');
  const cx = circle ? 110 : 220,
    cy = 92;
  canvas.width = 2 * cx;
  canvas.height = 2 * cy;
  canvas.setAttribute(
    'aria-label',
    circle ? '圆钮内侧十六处实测亮度与光斑拟合中心' : '蓝色按钮上、下两条带的实测亮度'
  );
  $('spotNote').textContent = circle
    ? `圆点是 16 处实测值。十字是光斑拟合中心，相对按钮中心向左 ${(-dx).toFixed(1)}、向下 ${dy.toFixed(1)} 像素。`
    : '两排圆点是 14 处实测值。底色由光斑模型估算，已去掉字形。';
  $('spotDetail').toggleAttribute('data-circle', circle);
  const gray = (value) => {
    const n = Math.round(255 * (1.055 * (value / 100) ** (1 / 2.4) - 0.055));
    return 'rgb(' + n + ' ' + n + ' ' + n + ')';
  };
  const g = c.createRadialGradient(cx + dx, cy + dy, 0, cx + dx, cy + dy, 3 * sigma);
  for (let i = 0; i <= 48; i++) {
    g.addColorStop(i / 48, gray(base + amplitude * Math.exp(-0.5 * (i / 16) ** 2)));
  }
  c.fillStyle = g;
  c.lineWidth = 2;
  c.strokeStyle = '#9297a5';
  c.beginPath();
  if (circle) c.arc(cx, cy, radius, 0, 2 * Math.PI);
  else c.roundRect(18, cy - 77, 404, 154, 77);
  c.fill();
  c.stroke();
  c.strokeStyle = '#ffdb8d';
  for (const [i, nit] of values.entries()) {
    c.fillStyle = gray(nit);
    c.beginPath();
    const angle = (i * Math.PI) / 8;
    if (circle)
      c.arc(
        cx + 0.76 * radius * Math.sin(angle),
        cy - 0.76 * radius * Math.cos(angle),
        4.5,
        0,
        2 * Math.PI
      );
    else c.arc(cx + [-134, -99, -52, 0, 52, 99, 134][i % 7], cy + (i < 7 ? -43 : 43), 9, 0, 2 * Math.PI);
    c.fill();
    c.stroke();
  }
  if (circle) {
    c.strokeStyle = '#1a2632';
    c.beginPath();
    c.moveTo(cx + dx - 7, cy + dy);
    c.lineTo(cx + dx + 7, cy + dy);
    c.moveTo(cx + dx, cy + dy - 7);
    c.lineTo(cx + dx, cy + dy + 7);
    c.stroke();
  }
  $('spread').textContent = (sigma / 3).toFixed(1) + ' pt';
}
function zones() {
  let chapter, ticks, records, tick;
  const slider = $('contactStep');
  const edge = contactEdge();
  const nit = new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: false,
  });
  function inspect() {
    tick = ticks[Number(slider.value)];
    $('contactTime').value = format(tick / 600);
    const circle = chapter === 'menu';
    spotDiagram(
      (circle ? cues.symbolLight : cues.contactLight).find((r) => r[0] === tick),
      circle
    );
    slider.setAttribute('aria-valuetext', format(tick / 600));
    edge(records[0].edge, records[tick].edge);
    for (const [prefix, record] of [
      ['rest', records[0]],
      ['press', records[tick]],
    ]) {
      $(prefix + 'Bg').textContent = nit.format(record.outside);
      $(prefix + 'Fill').textContent = nit.format(record.fill[1]);
      $(prefix + 'Ink').textContent = nit.format(record.top250);
    }
  }
  function chooseZone(key) {
    chapter = key;
    select('[data-zone]', (item) => item.dataset.zone === key);
    const { source, range } = chapters[key];
    records = data[source].contact;
    ticks = Object.keys(records)
      .map(Number)
      .filter((t) => t >= 600 * range[0] && t <= 600 * range[1]);
    slider.max = ticks.length - 1;
    slider.value = ticks.indexOf(key === 'menu' ? 1274 : 2126);
    inspect();
  }
  slider.oninput = inspect;
  for (const item of document.querySelectorAll('[data-zone]'))
    item.onclick = () => chooseZone(item.dataset.zone);
  $('seeContact').onclick = () => {
    choose(chapter);
    go(nearest(tick));
    if (wide && chapter === 'accent') {
      wide = false;
      resize();
    }
    $('seek').focus({ preventScroll: true });
    $('chapters').scrollIntoView({ block: 'start' });
  };
  chooseZone('menu');
}
function spectrum() {
  let which = 0;
  const sample = () => {
    const d = Number($('probe').value);
    const [a, b] = colors.profiles[which];
    $('probeDepth').textContent = (d / 3).toFixed(2) + ' pt';
    $('probe').setAttribute('aria-valuetext', (d / 3).toFixed(2) + ' 点');
    for (const [key, row] of [
      ['before', a],
      ['after', b],
    ]) {
      $(key).style.setProperty('--mark', (100 * (d + 0.5)) / row.length + '%');
    }
    $('rgbBefore').textContent = a[d].join('  ');
    $('rgbAfter').textContent = b[d].join('  ');
  };
  const setEdge = (i) => {
    which = i;
    const edge = i ? 'bottom' : 'left';
    const row = colors.crests[1][edge];
    select('[data-edge]', (el) => Number(el.dataset.edge) === i);
    compareCrest(edge, row, crests[edge]);
    const [a, b] = colors.profiles[i];
    for (const [key, values] of [
      ['before', a],
      ['after', b],
    ]) {
      $(key).replaceChildren(
        ...values.map((rgb) => {
          const item = document.createElement('i');
          item.style.backgroundColor = 'rgb(' + rgb.join(',') + ')';
          return item;
        })
      );
    }
    $('probe').value = i ? 6 : 7;
    const result = colors.models.fitted.test[i ? 'bottomGreen' : 'leftBlue'];
    const flat = colors.models.blur.test[i ? 'bottomGreen' : 'leftBlue'];
    $('crestNote').textContent =
      '这一段边缘高光的中位数为 ' +
      row.p50.toFixed(2) +
      ' nit。在留出的像素上，增加折射采样后，' +
      (i ? '绿色' : '蓝色') +
      '通道差的均方根误差从 ' +
      flat.toFixed(2) +
      ' 降到 ' +
      result.toFixed(2) +
      '。';
    sample();
  };
  for (const b of document.querySelectorAll('[data-edge]'))
    b.onclick = () => setEdge(Number(b.dataset.edge));
  $('probe').oninput = sample;
  setEdge(0);
}
function optics() {
  spectrum();
  $('frames').textContent = Object.values(data).reduce((s, x) => s + x.frames.length, 0);
  const { black, gray } = data.controls;
  for (const [color, array] of [
    ['black', black],
    ['gray', gray.profile],
  ]) {
    const polar =
      array
        .map((v, i) => {
          const a = (2 * Math.PI * (i + 0.5)) / array.length;
          const r = 26 + 7.3 * v;
          return (i ? 'L' : 'M') + (r * Math.sin(a)).toFixed(2) + ' ' + (-r * Math.cos(a)).toFixed(2);
        })
        .join('') + 'Z';
    $(color + 'Profile').setAttribute('d', polar);
    const ordered = array.toSorted((a, b) => a - b);
    for (const n of [50, 95]) {
      const k = ((array.length - 1) * n) / 100;
      const lower = ordered[Math.floor(k)];
      $(color + n).textContent = (lower + (k % 1) * (ordered[Math.ceil(k)] - lower)).toFixed(2);
    }
  }
  $('rimResult').textContent =
    '单位为 nit。亮度随背景略有变化，两个方向分布的相关系数为 ' +
    gray.correlation.toFixed(3) +
    '。最亮处集中在左上和右下。';
  for (const [name, refraction] of [
    ['flat', 0],
    ['bent', 19],
  ]) {
    new LiquidGlass($(name), {
      refraction,
      bezel: 14,
      blur: 1,
      light: 'sdr',
      theme: 'dark',
      adaptive: false,
    });
  }
  $('offset').oninput = (e) => $('bands').style.setProperty('--shift', e.target.value + 'px');
}
const clips = new Map();
const movie = $('movie');
let targetTime = 0,
  sourceURL;
function syncMovie(time) {
  targetTime = time;
  if ($('overlay').hidden || movie.readyState < 1 || movie.seeking) return;
  // Don't queue a seek for every repaint. Catch up on seeked, including
  // the last requested frame after the user pauses a slow decoder.
  const next = targetTime + 0.0004;
  if (Math.abs(movie.currentTime - next) > 0.0009) movie.currentTime = next;
}
function loadMovie() {
  const url = clips.get(info.source);
  $('overlay').dataset.chapter = current;
  if (url === sourceURL) return;
  sourceURL = url;
  if (url) movie.src = url;
  else movie.removeAttribute('src');
  movie.load();
}
movie.addEventListener('seeked', () => syncMovie(targetTime));
movie.addEventListener('loadedmetadata', () => syncMovie(targetTime));
function release(active) {
  const url = clips.get(active);
  if (!url) return;
  clips.delete(active);
  if (info.source === active) {
    loadMovie();
    setManual(manual);
  }
  URL.revokeObjectURL(url);
}
movie.addEventListener('error', () => {
  if (!sourceURL) return;
  release(info.source);
  notice('浏览器无法解码此录屏。仍可查看全部测量数据和网页动画。');
});
function probe(url) {
  return new Promise((resolve) => {
    const player = document.createElement('video');
    player.muted = true;
    player.preload = 'auto';
    const done = (key) => {
      clearTimeout(timer);
      player.onloadeddata = player.onerror = null;
      player.removeAttribute('src');
      player.load();
      resolve(key);
    };
    const timer = setTimeout(() => done(), 12000);
    player.onloadeddata = () =>
      done(
        Object.keys(recordings).find((k) => Math.abs(player.duration - data[k].duration / 600) < 0.26)
      );
    player.onerror = () => done();
    player.src = url;
  });
}
async function loadLocal(files) {
  if (!files.length) return;
  stop();
  $('load').disabled = true;
  const good = [];
  notice('正在本地读取录屏…');
  try {
    for (const file of files) {
      const url = URL.createObjectURL(file);
      const key = await probe(url);
      if (!key) {
        URL.revokeObjectURL(url);
        continue;
      }
      release(key);
      clips.set(key, url);
      good.push(key);
    }
    if (good.length) {
      if (!good.includes(info.source))
        choose(Object.keys(chapters).find((k) => chapters[k].source === good[0]));
      else {
        loadMovie();
        const i = frameIndex;
        frameIndex = -1;
        go(i);
        setManual(false);
        syncMovie(frames[i][0] / 600);
      }
    }
    const missing = files.length - good.length;
    notice(missing ? missing + ' 段未载入，请检查视频时长和浏览器 HEVC 支持。数据回放仍可使用。' : '');
  } finally {
    $('load').disabled = false;
  }
}
loaded
  .then((values) => {
    [trial, data, cues, colors, crests] = values;
    data.tabs = values[5];
    cues.tabs = data.tabs.selector;
    iframe.contentWindow.addEventListener('paneview', (e) => pan(e.detail));
    $('wide').onclick = () => {
      wide = !wide;
      resize();
    };
    iframe.contentWindow.addEventListener('takeover', () => {
      stop();
      setManual(true);
    });
    for (const b of document.querySelectorAll('#chapters button'))
      b.onclick = () => choose(b.dataset.key);
    for (const b of document.querySelectorAll('[data-paper]'))
      b.onclick = () => {
        select('[data-paper]', (el) => el === b);
        trial.paper(b.dataset.paper);
      };
    $('seek').oninput = (e) => go(nearest(Number(e.target.value)));
    $('seek').onkeydown = (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      go(frameIndex + (e.key === 'ArrowRight' ? 1 : -1));
    };
    $('play').onclick = () => (request ? stop() : play());
    $('restart').onclick = () => play(true);
    $('prev').onclick = () => go(frameIndex - 1);
    $('next').onclick = () => go(frameIndex + 1);
    $('speed').onchange = () => {
      if (request) play();
    };
    $('live').onclick = () => {
      stop();
      if (manual) go(frameIndex);
      else {
        trial.live(false);
        pan(current);
        setManual(true);
      }
    };
    $('load').onclick = () => $('pick').click();
    $('pick').onchange = (e) => {
      loadLocal(Array.from(e.target.files));
      e.target.value = '';
    };
    $('alpha').oninput = (e) => ($('overlay').style.opacity = Number(e.target.value) / 100);
    $('overlay').style.opacity = Number($('alpha').value) / 100;
    $('unload').onclick = () => release(info.source);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stop();
    });
    window.addEventListener('pagehide', (e) => {
      if (!e.persisted) for (const url of clips.values()) URL.revokeObjectURL(url);
    });
    initScale();
    optics();
    initRims(data);
    zones();
    choose('menu');
    document.body.dataset.ready = '';
  })
  .catch((e) => {
    notice('演示未能载入。请打开构建好的 LiquidGlass-phone.html，或使用项目本地服务器。');
    console.error(e);
  });
