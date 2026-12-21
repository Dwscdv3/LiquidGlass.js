// The ring shows the brightest pixel in each four-pixel arc. The cross
// section is a different statistic (the median over the whole contour).
const labels = {
  more: '省略号',
  return: '返回',
  new: '新建文件夹',
  edit: '编辑',
  sidebar: '横屏侧栏',
  secondary: '应用列表',
  usb: 'USB',
  add: '添加主机',
  help: '帮助',
};
const source = { folders: '11:18:42', menu: '11:17:27', controls: '11:33:29' };
const $ = (id) => document.getElementById(id);
const display = (x) => x.toFixed(2);
const paint = (v) => {
  const t = v / 100;
  const g = Math.round(255 * (t < 0.0031308 ? 12.92 * t : 1.055 * t ** (1 / 2.4) - 0.055));
  return 'rgb(' + g + ' ' + g + ' ' + g + ')';
};
function outline(width, height, count) {
  const r = height / 2,
    a = (width - height) / 2,
    arc = Math.PI * r;
  return (index) => {
    // Start at the top of the left cap and advance clockwise.
    const distance = ((index % count) * (4 * a + 2 * arc)) / count;
    if (distance < 2 * a) return [distance - a, -r];
    if (distance < 2 * a + arc) {
      const t = (distance - 2 * a) / r;
      return [a + r * Math.sin(t), -r * Math.cos(t)];
    }
    if (distance < 4 * a + arc) return [3 * a + arc - distance, r];
    const t = (distance - 4 * a - arc) / r;
    return [-a - r * Math.sin(t), r * Math.cos(t)];
  };
}
// Both views support dragging on the measured outline as well as the
// keyboard range. Use the nearest segment, including at the cap seams.
function scrub(map, step, point, locate) {
  function pick(e) {
    const transform = map.getScreenCTM();
    if (!transform) return;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(transform.inverse());
    let min = Infinity,
      best = 0;
    for (let i = 0; i < Number(step.max); i++) {
      const [x, y] = point(i, 0.5);
      const d = (q.x - x) ** 2 + (q.y - y) ** 2;
      if (d < min) {
        best = i;
        min = d;
      }
    }
    step.value = best + 1;
    locate();
  }
  map.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    map.setPointerCapture(e.pointerId);
    pick(e);
  };
  map.onpointermove = (e) => {
    if (map.hasPointerCapture(e.pointerId)) pick(e);
  };
}
function segment(start, end, stroke) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  el.setAttribute('d', 'M' + start.join(' ') + 'L' + end.join(' '));
  el.setAttribute('stroke', stroke);
  return el;
}

export function contactEdge() {
  const map = $('edgeMap'),
    step = $('edgeStep');
  let sections = [],
    disc;
  function locate() {
    const j = +step.value - 1;
    const { name, i, n, group, point } = sections[j];
    const [x, y] = point(0.5);
    $('edgeSpot').setAttribute('cx', x);
    $('edgeSpot').setAttribute('cy', y);
    $('edgeCount').textContent = name + ' ' + (i + 1) + ' / ' + n;
    const peak = group.peaks[i],
      ref = group.adjacent[i];
    $('edgeNit').textContent = display(peak);
    $('edgeLocation').textContent =
      '原始像素 (' +
      group.pixels[i].join(', ') +
      ') · 边缘 ' +
      display(peak) +
      ' nit，内侧 ' +
      display(ref) +
      ' nit，比值 ' +
      display(peak / ref) +
      '×';
    step.setAttribute(
      'aria-valuetext',
      $('edgeCount').textContent + '，' + $('edgeLocation').textContent
    );
  }
  function brightest() {
    const values = sections.map(({ i, group }) => group.peaks[i]);
    step.value = values.indexOf(Math.max(...values)) + 1;
    locate();
  }
  step.oninput = locate;
  scrub(map, step, (i, f) => sections[i].point(f), locate);
  $('edgePeak').onclick = brightest;
  return (rest, current) => {
    const reset = disc !== !!current.ring;
    disc = !!current.ring;
    $('edgeA').textContent = disc ? '整圈高光中位数' : '上边高光中位数';
    $('edgeB').textContent = disc ? '整圈高光 P95' : '下边高光中位数';
    for (const [prefix, edge] of [
      ['rest', rest],
      ['press', current],
    ]) {
      const { ring, top, bottom } = edge;
      $(prefix + 'A').textContent = display((ring ?? top).levels[0]);
      $(prefix + 'B').textContent = display(ring ? ring.levels[1] : bottom.levels[0]);
      $(prefix + 'Peak').textContent = display(
        ring ? ring.levels[2] : Math.max(top.levels[2], bottom.levels[2])
      );
    }
    const frame = $('edgeFace');
    const h = disc ? 140 : 114,
      w = disc ? h : 324;
    for (const [k, v] of Object.entries({ x: -w / 2, y: -h / 2, width: w, height: h, rx: h / 2 }))
      frame.setAttribute(k, v);
    const arc = outline(w, h, 104);
    sections = [];
    for (const [side, group] of Object.entries(current)) {
      const n = group.peaks.length;
      const name = side === 'ring' ? '整圈' : side === 'top' ? '上边' : '下边';
      for (let i = 0; i < n; i++)
        sections.push({
          i,
          n,
          name,
          group,
          point: disc
            ? (f) => arc(i + f)
            : (f) => [(i + f - n / 2) * 1.65, side === 'top' ? -h / 2 : h / 2],
        });
    }
    const over = Object.values(current).reduce((sum, s) => sum + s.above203, 0);
    $('edgeScope').textContent =
      (disc ? '整圈从正上方起，顺时针分成 104 段。' : '上下边各取中间 110 列，虚线区域未采样。') +
      '从外缘向内 4 像素内逐' +
      (disc ? '段' : '列') +
      '取峰值，所选帧有 ' +
      over +
      ' / ' +
      sections.length +
      ' 处超过 203 nit。';
    $('edgePoints').replaceChildren(
      ...sections.map(({ point, i, group }) => {
        const v = group.peaks[i];
        const color = v > 203 ? '#ffd181' : v > 100 ? '#6cf1df' : '#83c7ff';
        return segment(
          point(0),
          point(1),
          'color-mix(in srgb,' +
            color +
            ' ' +
            (30 + 70 * Math.sqrt(v / (v > 203 ? 320 : v > 100 ? 203 : 100))) +
            '%,#0e0f13)'
        );
      })
    );
    step.max = sections.length;
    if (reset) brightest();
    else locate();
  };
}

export function initRims(data) {
  const parts = $('rimPart'),
    frames = $('rimFrame'),
    step = $('rimStep'),
    depth = $('rimSlice');
  const map = $('rimMap'),
    bars = $('rimBars');
  const controls = new Map();
  for (const [kind, clip] of Object.entries(data)) {
    for (const [key, rows] of Object.entries(clip.profiles || {}))
      controls.set(key, { time: source[kind], rows });
  }
  for (const [key, name] of Object.entries(labels)) parts.add(new Option(name, key));
  let row, point;
  function locate() {
    const i = Number(step.value) - 1;
    const [x, y] = point(i + 0.5);
    $('rimSpot').setAttribute('cx', x);
    $('rimSpot').setAttribute('cy', y);
    $('rimCount').textContent = i + 1 + ' / ' + row.peaks.length + ' 段';
    $('rimNit').textContent = display(row.peaks[i]);
    const [u, v] = row.pixels[i];
    $('rimLocation').textContent =
      '原始像素 (' + u + ', ' + v + ') · 峰值 ' + row.peaks[i].toFixed(3) + ' nit';
    step.setAttribute('aria-valuetext', $('rimCount').textContent + '，' + $('rimLocation').textContent);
  }
  function slice() {
    const i = Number(depth.value);
    for (const [k, bar] of Array.from(bars.children).entries())
      bar.toggleAttribute('data-now', k === i + 2);
    $('rimDepth').textContent =
      (i < 0 ? '外 ' : '内 ') + (i < 0 ? -i - 1 : i) + '–' + (i < 0 ? -i : i + 1) + ' px';
    $('rimSliceValue').textContent = row.across[i + 2].toFixed(3) + ' nit';
    depth.setAttribute(
      'aria-valuetext',
      $('rimDepth').textContent + '，' + $('rimSliceValue').textContent
    );
  }
  function brightest() {
    step.value = 1 + row.peaks.indexOf(Math.max(...row.peaks));
    locate();
  }
  function selectFrame(reset = false) {
    const index = (Number(step.value) - 0.5) / Number(step.max);
    const { time, rows } = controls.get(parts.value);
    row = rows[frames.selectedIndex];
    $('rimReadout').textContent =
      '录屏 ' +
      time +
      '　内部 ' +
      display(row.fill) +
      ' · 边框 P50 ' +
      display(row.crest[1]) +
      ' · P95 ' +
      display(row.crest[2]) +
      '\u00a0nit';
    const [, , w, h] = row.box;
    const face = $('rimFace');
    for (const [k, v] of Object.entries({
      x: -w / 2,
      y: -h / 2,
      width: w,
      height: h,
      rx: h / 2,
      fill: paint(row.fill),
    }))
      face.setAttribute(k, v);
    const n = row.peaks.length;
    point = outline(w, h, n);
    step.max = n;
    const seg = row.peaks.map((l, i) => segment(point(i), point(i + 1), paint(l)));
    $('rimPoints').replaceChildren(...seg);
    bars.replaceChildren(
      ...row.across.map((v) => {
        const el = document.createElement('i');
        el.style.height = 25 * v + '%';
        return el;
      })
    );
    if (reset) brightest();
    else {
      step.value = Math.floor(n * index) + 1;
      locate();
    }
    slice();
  }
  function selectPart() {
    const { rows } = controls.get(parts.value);
    frames.replaceChildren(
      ...rows.map(
        ({ pts, gray }) => new Option((pts / 600).toFixed(3) + ' s · ' + (gray ? '深灰' : '纯黑'), pts)
      )
    );
    selectFrame(true);
  }
  scrub(map, step, (i, f) => point(i + f), locate);
  bars.onclick = (e) => {
    const b = bars.getBoundingClientRect();
    depth.value = Math.floor((12 * (e.clientX - b.left)) / b.width) - 2;
    slice();
  };
  step.oninput = locate;
  depth.oninput = slice;
  parts.onchange = selectPart;
  frames.onchange = () => selectFrame();
  $('rimPeak').onclick = brightest;
  selectPart();
}

export function compareCrest(edge, row, { off, base, neutral, on }) {
  const blue = edge === 'left';
  const diff = ([r, g, b]) => (blue ? b - r : g - (r + b) / 2);
  const modes = [
    ['原片背景', row.background],
    ['关闭折射', off],
    ['折射底色', base],
    ['加中性光', neutral],
    ['加带色光', on],
    ['原片高光', row.crest],
  ];
  const body = $('crestTable').tBodies[0];
  body.replaceChildren();
  for (const [title, rgb] of modes) {
    const tr = body.insertRow();
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = title;
    tr.append(th);
    const cell = tr.insertCell();
    const swatch = document.createElement('span');
    swatch.style.backgroundColor = 'rgb(' + rgb.join(' ') + ')';
    cell.append(swatch);
    tr.insertCell().textContent = rgb.map(Math.round).join('  ');
    tr.insertCell().textContent = diff(rgb).toFixed(1);
  }
  $('opponentHeading').textContent = blue ? '蓝差' : '绿差';
  $('compareEdge').textContent = blue
    ? '气泡左沿覆盖灰色，蓝色选项在右侧。开启折射后，即使只加中性光也能看到蓝。让高光也带上蓝色，结果更接近原片。'
    : '气泡下沿盖住绿色开关。关掉折射时高光偏绿，开启后绿意几乎消失。这里两种高光结果很接近，都比录屏少一点蓝。';
  $('crestFootnote').textContent =
    '18.242 秒，' +
    (blue ? '左沿 ' : '下沿 ') +
    row.count +
    ' 条扫描线的平均颜色。' +
    (blue ? '蓝差 = B − R' : '绿差 = G − (R + B) / 2') +
    '，按取整前的通道值计算。';
}
