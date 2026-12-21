// An original, deterministic wallpaper. Render once per resize so the different
// renderers sample the same pixels. Each stop follows a separate curved fold.
function ramp(stops, t) {
  let end = 1;
  while (end < stops.length - 1 && t > stops[end][0]) end++;
  const [a, r, g, b] = stops[end - 1],
    [z, R, G, B] = stops[end];
  const k = Math.min(1, Math.max(0, (t - a) / (z - a)));
  return [r + k * (R - r), g + k * (G - g), b + k * (B - b)];
}
const sky = [
  [-1, 65, 62, 225],
  [-0.45, 133, 146, 255],
  [-0.3, 249, 172, 204],
  [-0.18, 255, 180, 122],
  [-0.085, 255, 89, 58],
  [-0.02, 248, 44, 76],
  [0, 255, 118, 116],
  [0.008, 255, 195, 169],
  [0.025, 255, 224, 194],
  [0.09, 255, 154, 133],
  [0.19, 222, 74, 171],
  [0.36, 80, 38, 172],
];
const silk = [
  [0, 255, 208, 228],
  [0.012, 251, 176, 225],
  [0.045, 216, 139, 236],
  [0.09, 169, 106, 245],
  [0.17, 96, 67, 221],
  [0.25, 47, 36, 166],
  [0.38, 17, 23, 105],
];
const sea = [
  [0, 165, 207, 255],
  [0.016, 108, 167, 255],
  [0.08, 60, 108, 254],
  [0.16, 35, 59, 240],
  [0.27, 32, 21, 194],
  [0.38, 22, 12, 119],
  [0.53, 11, 10, 93],
  [0.9, 7, 14, 90],
];
const cyan = [
  [0, 195, 249, 252],
  [0.012, 138, 225, 254],
  [0.06, 99, 207, 253],
  [0.18, 43, 151, 250],
  [0.27, 32, 87, 246],
  [0.5, 38, 31, 189],
  [0.85, 11, 14, 72],
];
function mix(a, b, p) {
  return a.map((v, i) => v + (b[i] - v) * p);
}
export function wallpaper(c, motion = false) {
  const ctx = c.getContext('2d', { alpha: false }),
    w = c.width,
    h = c.height;
  const image = ctx.createImageData(w, h),
    data = image.data;
  let seed = 1177;
  for (let i = 0; i < w; i++) {
    const x = i / w;
    // Cross the controls with a narrow fold so refraction remains visible
    // even when their layout is fixed and the grid is turned off.
    const f1 = motion
      ? 0.18 + 0.065 * Math.sin(4 * x - 1.95) + 0.017 * Math.sin(10 * x)
      : 0.17 + 0.34 * x + 0.115 * Math.sin(x * 4.9 + 0.4);
    const f2 = 0.34 + 0.24 * x + 0.1 * Math.sin(4.8 * x + 0.15);
    const f3 = 0.73 - 0.54 * x + 0.044 * Math.sin(x * 5.6 - 1.28);
    const f4 = 0.84 - 0.41 * x + 0.108 * Math.sin(4.25 * x - 1.1);
    const f5 = 1.15 - 0.37 * x + 0.05 * Math.sin(x * 8);
    for (let j = 0; j < h; j++) {
      const y = j / h;
      const u = y - f1,
        v = y - f2,
        q = y - f3,
        t = y - f4;
      let color = ramp(sky, u);
      const glow = Math.min(1, Math.max(0, (0.6 - x) * 1.9));
      if (u < 0) color = mix(color, [255, 236, 146], glow * Math.exp(-Math.abs(u + 0.165) * 4));
      if (v >= 0)
        color = mix(
          color,
          mix(ramp(silk, v), [255, 77, 65], 0.92 * Math.pow(1 - x, 3)),
          Math.min(1, v * h * 0.7)
        );
      if (q >= 0) {
        color = mix(
          color,
          mix(ramp(sea, q), [239, 108, 241], 0.6 * (1 - x) * (1 - x) * Math.exp(-q * 6)),
          Math.min(1, q * h * 0.7)
        );
      }
      if (t >= 0) {
        const k = Math.min(1, Math.max(0, (x - 0.16) * 1.3));
        color = mix(color, mix(ramp(sea, t * 1.18), ramp(cyan, t), k), Math.min(1, t * h * 0.7));
      }
      if (y > f5)
        color = mix(
          color,
          mix(ramp(sea, y - f5 + 0.09), [60, 25, 189], x * 0.4),
          Math.min(1, (y - f5) * h * 0.7)
        );
      const noise = ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296 - 0.5) * 6;
      const offset = (j * w + i) * 4;
      data[offset] = color[0] + noise;
      data[offset + 1] = color[1] + noise;
      data[offset + 2] = color[2] + noise;
      data[offset + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

export const scenes = ['流光', '坐标网格', '网页列表', '纯白', '深色', '竖向条纹', '横向条纹'];
const rows = [
  ['折射', 'Refraction', '#fb6453'],
  ['透镜', 'Lensing', '#5257ef'],
  ['高光', 'Highlights', '#ed8f30'],
  ['色散', 'Dispersion', '#02a18a'],
  ['散射', 'Scattering', '#ac6bdf'],
  ['阴影', 'Shadows', '#526378'],
  ['对比度', 'Contrast', '#3a70f4'],
  ['亮度', 'Luminance', '#ed5e99'],
  ['光照', 'Lighting', '#4e4ed3'],
  ['表面', 'Surface', '#299cbb'],
  ['法线', 'Normals', '#ee6a44'],
  ['曲率', 'Curvature', '#786eee'],
];
export function setupScenes(surface) {
  const list = surface.querySelector('.feed');
  list.innerHTML =
    '<h2>材质笔记</h2>' +
    rows
      .map(
        ([cn, en, c], i) =>
          '<button style="--swatch:' +
          c +
          '"><i>' +
          String(i + 1).padStart(2, '0') +
          '</i><strong>' +
          cn +
          '</strong><span>' +
          en +
          '</span><b>＋</b></button>'
      )
      .join('');
  list.addEventListener('click', (e) => {
    const item = e.target.closest('button');
    if (item) {
      const selected = item.getAttribute('aria-pressed') === 'true';
      item.setAttribute('aria-pressed', String(!selected));
      item.querySelector('b').textContent = selected ? '＋' : '✓';
    }
  });
}

// The standalone GPU route accepts a known image source. The HTML list is
// deliberately excluded: it is a real scrollable DOM subtree.
export function renderScene(surface, index) {
  surface.dataset.scene = index;
  const canvas = surface.querySelector('.art');
  const w = surface.clientWidth,
    h = surface.clientHeight;
  if (!w || !h || index === 2) return null;
  const dpr = Math.min(2, window.devicePixelRatio, Math.sqrt(1900000 / (w * h)));
  const width = Math.round(w * dpr),
    height = Math.round(h * dpr);
  const key = index + '/' + width + '/' + height;
  if (canvas.dataset.key === key) return canvas;
  canvas.dataset.lgSample = key;
  canvas.width = width;
  canvas.height = height;
  canvas.dataset.key = key;
  if (index === 0) wallpaper(canvas);
  else {
    const ctx = canvas.getContext('2d');
    ctx.scale(width / w, height / h);
    ctx.fillStyle = index === 4 ? '#16171d' : '#fff';
    ctx.fillRect(0, 0, w, h);
    if (index === 5 || index === 6) {
      ctx.fillStyle = '#ccc';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#262629';
      const vertical = index === 5;
      for (let t = 0; t < (vertical ? w : h); t += 24) {
        if (vertical) ctx.fillRect(t, 0, 12, h);
        else ctx.fillRect(0, h - t - 12, w, 12);
      }
    } else if (index === 1) {
      ctx.fillStyle = '#edf4ff';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < Math.max(w, h) / 20; ++i) {
        ctx.fillStyle = i % 5 === 0 ? '#3866c0' : '#a3bee4';
        ctx.fillRect(20 * i, 0, i % 5 === 0 ? 2 : 1, h);
        ctx.fillRect(0, 20 * i, w, i % 5 === 0 ? 2 : 1);
      }
      ctx.font = '13px Consolas,monospace';
      for (let x = 0; x < w; x += 100)
        for (let y = 0; y < h; y += 100) {
          ctx.fillStyle = '#f94b4b';
          ctx.fillRect(x - 3, y - 3, 8, 8);
          ctx.fillStyle = '#395990';
          ctx.fillText(x + '·' + y, x + 8, y + 17);
        }
    }
  }
  return canvas;
}
