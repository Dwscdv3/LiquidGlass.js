import { drawGPU, draw2D, white4x } from './hdr.js';

const display = document.querySelector('#display');
const monitor = matchMedia('(dynamic-range: high)');
const describe = () =>
  (display.textContent = monitor.matches ? '浏览器报告 HDR 可用' : '浏览器当前报告 SDR');
monitor.addEventListener('change', describe);
describe();

const paths = [
  ['CSS 白色', 'white'],
  ['CSS 亮度滤镜', 'filter'],
  ['CSS HDR 颜色', 'color'],
  ['HDR AVIF', 'image'],
  ['AVIF + 遮罩', 'mask'],
  ['Canvas 2D', '2d'],
  ['WebGPU', 'gpu'],
];
async function patch(el, key, level) {
  const info = document.createElement('div');
  el.append(info);
  if (key === 'white') return '固定参考白';
  if (key === 'filter') {
    info.style.cssText = 'background:white;filter:brightness(' + level + ')';
    return 'brightness';
  }
  if (key === 'color') {
    const css = 'color(rec2100-linear ' + [level, level, level].join(' ') + ')';
    if (!CSS.supports('color', css)) throw Error('不支持');
    info.style.background = css;
    return '实验 · 可能被截断';
  }
  if (key === 'image' || key === 'mask') {
    const image = new Image();
    image.src = white4x;
    await image.decode();
    image.style.cssText = 'display:block;width:100%;height:100%';
    // On a white backdrop the alpha controls the requested incremental light.
    image.style.opacity = (level - 1) / 3;
    if (key === 'mask')
      image.style.maskImage = 'linear-gradient(90deg,transparent,black 42%,black 58%,transparent)';
    info.append(image);
    return key === 'mask' ? '中心为峰值' : 'BT.2020 · PQ';
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 8;
  canvas.style.cssText = 'width:100%;height:100%;display:block';
  info.append(canvas);
  const data = key === 'gpu' ? await drawGPU(canvas, level) : draw2D(canvas, level);
  return (data.mode || '未知模式') + ' · 读回 ' + data.value;
}

export async function showMeter() {
  const strips = document.querySelector('#strips');
  strips.replaceChildren();
  describe();
  for (const [title, key] of paths) {
    const row = document.createElement('div');
    row.className = 'hdr-row';
    row.dataset.path = key;
    const name = document.createElement('div');
    name.textContent = title;
    const summary = document.createElement('small');
    name.append(summary);
    row.append(name);
    strips.append(row);
    for (const level of [1, 2, 4]) {
      const el = document.createElement('div');
      el.className = 'patch';
      row.append(el);
      if (level === 1) continue;
      try {
        const note = await patch(el, key, level);
        if (!row.isConnected) return;
        summary.textContent = note;
      } catch (e) {
        el.classList.add('missing');
        el.textContent = '—';
        summary.textContent = '不可用';
        summary.title = e.message;
      }
    }
  }
}
