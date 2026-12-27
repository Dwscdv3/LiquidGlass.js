import studio from './studio.glsl';
import panorama from './panorama.glsl';
import { topics } from '../demo/inventory.js';
import codeQR from './demo-qr.svg';
import { MotionClock } from '../src/timeline.js';
import { enhance, glassFor, buttonMaterial, controlFor } from '../src/liquid-glass.js';
import { icon } from './icons.js';

const tall = innerHeight > innerWidth,
  W = tall ? 540 : 960,
  H = tall ? 960 : 540;
let camera;
const $ = (q) => document.querySelector(q);
const clamp = (x) => Math.max(0, Math.min(1, x));
const mix = (a, b, p) => a + (b - a) * p;
const ramp = (t, a, b) => clamp((t - a) / (b - a));
const smooth = (t, a, b) => {
  const x = ramp(t, a, b);
  return x * x * (3 - 2 * x);
};
const ease = (t, a, b) => {
  const x = ramp(t, a, b);
  return x * x * x * (10 + x * (-15 + 6 * x));
};
const out = (t, a, b) => 1 - (1 - ramp(t, a, b)) ** 4;
const px = (x) => x + 'px';
const position = (el, x, y) => {
  el.style.left = px(x / camera);
  el.style.top = px(y / camera);
};
const label = '<div class="name">LiquidGlass<span>.js</span></div>';
const events = [];
const measurements = {};

// Measure the browser's layout before the camera crop, not a screenshot
// scaled back by eye. New library defaults require a review of the framing.
function checkDefaults(index, n) {
  const test = (key, value, expected) => {
    measurements[key] = value;
    if (!Number.isFinite(value) || Math.abs(value - expected) > 0.025)
      throw Error(key + ' measured ' + value + ', expected ' + expected);
  };
  const measure = (key, node, property, expected) =>
    test(key, parseFloat(getComputedStyle(node)[property]), expected);
  const checkButton = (node) => {
    measure('button width', node, 'width', 60);
    measure('button height', node, 'height', 60);
    measure('symbol width', node.querySelector('[data-glass-content] svg'), 'width', 28);
  };
  if (n === 0 && $('.lg-ui')) {
    test('UI scale', parseFloat(getComputedStyle($('.lg-ui')).getPropertyValue('--lg-scale')), 1.375);
  }
  if (n === 14 && index === 1) {
    const button = $('#heart');
    checkButton(button);
    const glass = glassFor(button);
    if (
      glass.state.lens !== 'svg' ||
      Object.entries(buttonMaterial).some(([k, v]) => glass.options[k] !== v)
    )
      throw Error('Expected the default SVG button material');
  }
  if (n === 153 && index === 2) {
    const group = controlFor($('#group'));
    checkButton($('#group button'));
    const [a, b, c] = group.shapes.map(([, shape]) => shape);
    test('left gap', b.x - a.x - a.w, 14);
    test('right gap', c.x - b.x - b.w, 14);
    test('fusion distance', group.spacing, 20);
  }
  if (n === 27 && index === 3) {
    const tabs = $('#tabs'),
      b = tabs.querySelector('button');
    measure('rail height', tabs, 'height', 88);
    measure('label size', b, 'fontSize', 17.875);
    measure('rail gap', b, 'gap', 2.75);
    measure('icon width', b.querySelector('svg'), 'width', 31.625);
  }
  if (n === 82 && index === 4) {
    const panel = $('#panel');
    const menu = controlFor($('#next'));
    checkButton($('#next'));
    if (!menu.opened || menu.compact || !menu.defaultWidth || !menu.defaultRadius)
      throw Error('Expected a standard upward menu');
    measure('menu width', panel, 'width', 313.5);
    measure('menu height', panel, 'height', 220);
    measure('menu inset', panel, 'paddingTop', 11);
    measure('row gap', panel, 'rowGap', 0);
    for (const row of panel.querySelectorAll('button')) {
      measure('row height', row, 'height', 66);
      measure('label size', row, 'fontSize', 22);
      measure('label weight', row, 'fontWeight', 400);
      measure('label line height', row, 'lineHeight', 28.6);
      measure('row inset', row, 'paddingLeft', 17.875);
      measure('row vertical inset', row, 'paddingTop', 12.375);
      measure('icon gap', row, 'gap', 17.875);
      measure('icon width', row.querySelector('svg'), 'width', 27.5);
    }
    test('outer radius', menu.surface.to.radius, 44);
  }
  if (n === 37 && index === 5) {
    measure('rail height', $('#light .lg-range'), 'height', 52);
    measure('track height', $('#light .lg-track'), 'height', 8.25);
    measure('icon gap', $('#light'), 'gap', 4.125);
    measure('icon width', $('#light svg'), 'width', 24.75);
  }
  if ((n === 132 && index === 6) || (n === 136 && index === 7)) {
    measure('switch width', $('.lg-switch'), 'width', 88);
    measure('switch height', $('.lg-switch'), 'height', 52);
    measure('switch track', $('.lg-switch .lg-track'), 'height', 38.25);
  }
}
function appear(el, k, amount = 20, blur = 6) {
  el.style.opacity = k;
  el.style.transform = 'translateY(' + px((1 - k) * amount) + ')';
  el.style.filter = k > 0.998 ? 'none' : 'blur(' + px(blur * (1 - k)) + ')';
}

function shader(source, images = [], canvas = $('#stage')) {
  const gl = canvas.getContext('webgl2', {
    preserveDrawingBuffer: true,
    alpha: canvas.id !== 'stage',
    antialias: false,
  });
  if (!gl) throw Error('WebGL 2 is unavailable');
  const program = gl.createProgram();
  function compile(type, code) {
    const s = gl.createShader(type);
    gl.shaderSource(s, code);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
  }
  compile(
    gl.VERTEX_SHADER,
    `#version 300 es
    void main() {
      vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
      gl_Position=vec4(p,0.,1.);
    }`
  );
  compile(gl.FRAGMENT_SHADER, source);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  for (const [i, image] of images.entries()) {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.uniform1i(gl.getUniformLocation(program, 'picture' + i), i);
  }
  gl.uniform2f(gl.getUniformLocation(program, 'pixels'), canvas.width, canvas.height);
  const vars = new Map();
  return (data) => {
    for (const [k, v] of Object.entries(data)) {
      if (!vars.has(k)) vars.set(k, gl.getUniformLocation(program, k));
      const addr = vars.get(k);
      if (Array.isArray(v)) gl['uniform' + v.length + 'fv'](addr, v);
      else gl.uniform1f(addr, v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (gl.isContextLost()) throw Error('Lost the WebGL context');
  };
}

function screen(id) {
  return `<canvas id="${id}" width="${Math.round(innerWidth * devicePixelRatio)}" height="${Math.round(innerHeight * devicePixelRatio)}"></canvas>`;
}
function markup(content) {
  document.body.innerHTML = screen('stage') + content;
}

function intro() {
  markup(`<div class="place" id="intro">${label}<div class="sub">让网页有触感</div></div>`);
  const draw = shader(studio);
  const title = $('#intro');
  return (n, capture) => {
    const t = n / 60;
    if (!capture) return;
    const push = out(t, 0.035, 1.64);
    const drift = smooth(t, 0, 3.65);
    const meet = ease(t, 3.18, 4.0);
    const x = tall ? 0 : mix(0.01, -0.45, push) + 0.012 * Math.sin(t * 2.2);
    const y = tall
      ? mix(-0.06, 0.23, push) + 0.018 * Math.cos(2.2 * t)
      : 0.016 * Math.cos(t * 2.3) + 0.018;
    const r = mix(0.85, 0.263, push) + 0.019 * drift;
    draw({
      time: t,
      orb: [x * (1 - meet), y * (1 - meet), mix(r, 90 / 540, meet)],
      swarm: 1 - smooth(t, 3, 3.69),
    });
    const end = smooth(t, 3.05, 3.68);
    title.style.top = px(tall ? H * 0.695 : H * 0.49);
    title.style.translate = tall ? '-50% -50%' : '0 -50%';
    title.style.transform = 'scale(' + mix(0.975, 1.025, drift) + ')';
    appear($('.name'), out(t, 0.51, 1.68) * (1 - end), 29, 12);
    appear($('.sub'), out(t, 0.92, 2.04) * (1 - end), 16, 7);
  };
}

function touch() {
  markup(`<div class="lg-ui" data-lg-theme="dark">
    <button class="place" id="heart" data-lg="button" data-lg-icon aria-label="收藏">${icon('heart')}</button>
  </div>
  <div class="place" id="press"><div class="copy">按下，亮起</div><div class="copy">松手，回弹</div></div>`);
  const draw = shader(studio);
  const heart = $('#heart');
  const [a, b] = document.querySelectorAll('#press .copy');
  enhance();
  let frame = 0,
    likedAt = Infinity;
  heart.addEventListener('pointerdown', () => events.push('press'));
  heart.addEventListener('click', () => {
    events.push('like');
    likedAt = frame;
    heart.setAttribute('aria-pressed', 'true');
  });
  position($('#press'), tall ? W / 2 : W * 0.127, tall ? H * 0.275 : H * 0.5);
  const glyph = $('#heart svg');
  const X = tall ? W / 2 : W * 0.718,
    Y = tall ? H * 0.588 : H * 0.5;
  return (n, capture) => {
    frame = n;
    const t = n / 60;
    if (capture) draw({ time: 4 + t });
    const enter = ease(t, 0, 0.61) * (1 - ease(t, 3.16, 4));
    position(heart, mix(W / 2, X, enter), mix(H / 2, Y, enter));
    const fills = smooth(n - likedAt, 0, 11);
    glyph.style.fill = 'currentColor';
    glyph.style.fillOpacity = fills;
    glyph.style.opacity = smooth(t, 0, 0.32);
    glyph.style.scale = out(t, 0, 0.45);
    appear(a, out(t, 0.32, 0.95) * (1 - smooth(t, 1.92, 2.28)));
    appear(b, out(t, 2.29, 2.83) * (1 - smooth(t, 3.23, 3.7)));
    if (n >= 32 && n <= 146) {
      const pull = smooth(t, 0.73, 1.41);
      const reverse = ease(t, 1.37, 2.34);
      // Return into the unchanged hit target to commit a real click.
      const back = smooth(n, 132, 146);
      const dx = -32 + 190 * pull - 285 * reverse + 80 * back;
      const dy = -48 - 32 * pull + 182 * reverse - 78 * Math.sin(Math.PI * reverse) - 85 * back;
      return [(X + dx) / camera, (Y + dy) / camera, n === 32 ? 'down' : n === 146 ? 'up' : 'move'];
    }
  };
}

const places = [
  { label: '海岸', icon: 'waves', src: '/demo/coast.webp' },
  { label: '沙丘', icon: 'dune', src: '/demo/dunes.webp' },
  { label: '山湖', icon: 'mountain', src: '/demo/alpine.webp' },
];
const railY = tall ? H * 0.665 : H * 0.677;

async function landscape({ src }) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

async function fusion() {
  const controls = ['share', 'heart', 'more'];
  markup(`${screen('reveal')}
    <div id="group" data-lg-theme="dark" class="place lg-ui lg-toolbar" data-lg="group">
      ${controls.map((k) => `<button class="lg-button" data-lg-icon><span class="lg-button-label" data-glass-content>${icon(k)}</span></button>`).join('')}
    </div>
    <div id="merge" class="place copy">靠近，就融为一体</div>`);
  const draw = shader(studio);
  const group = $('#group');
  const buttons = [...group.children];
  const panel = enhance().get(group);
  const words = $('#merge');
  position(words, W / 2, tall ? H * 0.295 : H * 0.228);
  const reveal = shader(panorama, [await landscape(places[0])], $('#reveal'));
  return (n, capture) => {
    // Still previews can skip this frame visually, but the geometry
    // assertion below needs the settled row, not an earlier sampled gap.
    if (!capture && n !== 153) return;
    const t = n / 60;
    if (capture) draw({ time: 8 + t });
    const enter = ease(t, 0, 0.82);
    const end = ease(t, 3.07, 3.84);
    const centre = mix(H / 2 + (tall ? 42 : 39) * enter, railY, end);
    position(group, W / 2, centre);
    group.style.scale = mix(3 / camera, 1, enter);
    // Only translate the outer buttons. At rest the toolbar's own gap
    // determines where their optical fields join, without any overlap.
    const separation = mix(160, tall ? 22 : 37, out(t, 0.05, 1.05)) * (1 - ease(t, 1.13, 2.29));
    buttons[0].style.marginRight = buttons[2].style.marginLeft = px(separation);
    panel.refresh();
    appear(words, out(t, 0.75, 1.58) * (1 - smooth(t, 2.85, 3.44)));
    // Keep the opening centred on the moving heart. Only the incoming
    // photograph zooms. Its last frame shares the next shot's camera.
    if (t > 3.29) reveal({ time: t - 4, aperture: [centre / H, 1.43 * ease(t, 3.29, 4)] });
  };
}

async function backdrop() {
  const images = await Promise.all(places.map(landscape));
  return shader(panorama, images);
}

const anchorX = tall ? 420 : 838,
  anchorY = tall ? 605 : 388;
async function tabs() {
  markup(`<div class="lg-ui" data-lg-theme="dark">
    <div id="tabs" class="place lg-tabs" data-lg="tabs">${places.map(({ icon: k, label }) => `<button>${icon(k)}${label}</button>`).join('')}</div>
    <button id="next" class="place" data-lg="button" data-lg-icon>${icon('more')}</button>
  </div>`);
  const draw = await backdrop();
  const bar = $('#tabs');
  const next = $('#next');
  bar.style.width = '384px';
  position(bar, W / 2, railY);
  const ui = enhance();
  const rail = ui.get(bar);
  let latest = -100,
    selection = 0;
  let frame = 0;
  bar.addEventListener('glassselect', ({ detail }) => {
    latest = frame;
    selection = detail.index;
  });
  return (n, capture) => {
    frame = n;
    const t = n / 60;
    const pan = smooth(n - latest, 0, 26);
    const leave = ease(t, 3.24, 4.02);
    if (capture) draw({ time: t, change: selection === 0 ? 0 : selection - 1 + pan });
    position(
      bar,
      W / 2 - (tall ? 0 : 830) * leave,
      railY + (tall ? 450 : 38) * leave + (H + 120 - railY) * (1 - out(t, 0, 0.47))
    );
    position(next, mix(W + 120, anchorX, leave), mix(railY, anchorY, leave));
    for (const [idx, start, end] of [
      [0, 28, 75],
      [1, 117, 163],
    ]) {
      if (n < start || n > end) continue;
      const p = ramp(n, start, end);
      const x = W / 2 / camera + (idx - 1 + smooth(p, 0.15, 1) * 1.04) * rail.pitch;
      const y = (railY - 33 * Math.sin(Math.PI * p)) / camera;
      return [x, y, n === start ? 'down' : n === end ? 'up' : 'move'];
    }
  };
}

const sun = `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" fill="none">
  <circle cx="12" cy="12" r="4.6"/><path d="M12 1v2.5 M12 20.5V23 M1 12h2.5 M20.5 12H23 M4.22 4.22l1.8 1.8 M17.98 17.98l1.8 1.8 M4.22 19.78l1.8-1.8 M17.98 6.02l1.8-1.8"/></svg>`;
const moon =
  '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.75" fill="none"><path d="M20.7 14.4A9 9 0 0 1 9.6 3.3a9 9 0 1 0 11.1 11.1z"/></svg>';

async function menu() {
  markup(`<div class="lg-ui" data-lg-theme="dark">
    <button class="place lg-button" data-lg="menu" id="next" data-lg-icon aria-controls="panel">${icon('more')}</button>
    <div id="panel" hidden>
      <button value="light">${sun}调节光线</button>
      <button value="like">${icon('heart')}加入收藏</button>
      <button value="share">${icon('share')}分享照片</button>
    </div>
  </div>
  <div id="command" class="place copy"><span>按住</span><span>滑选</span><span>松手</span></div>`);
  const draw = await backdrop();
  const tap = $('#next');
  const x = anchorX,
    y = anchorY;
  position(tap, x, y);
  const command = $('#command');
  position(command, tall ? W / 2 : 221, tall ? H * 0.227 : H * 0.53);
  const verbs = [...command.children];
  // Use an upward handoff on both screens. Let the library choose
  // width, row density, alignment, optical material and corner radius.
  const ui = enhance(document, { menu: { side: 'top' } });
  const menu = ui.get(tap);
  return (n, capture) => {
    const t = n / 60;
    if (capture)
      draw({ time: 4 + t, change: 2, shade: smooth(t, 0, 0.62) * (1 - smooth(t, 3.1, 3.95)) });
    for (const [i, word] of verbs.entries()) {
      const a = [0.12, 1.43, 2.69][i];
      const b = [1.43, 2.69, 3.64][i];
      const p = out(t, a, a + 0.43) * (1 - smooth(t, b - 0.25, b + 0.02));
      appear(word, p, 19, 4);
      word.style.opacity = p * (0.42 + 0.58 * smooth(t, a - 0.08, a + 0.29));
    }
    if (n === 26) return [x / camera, y / camera, 'down'];
    if (n >= 85 && n <= 171) {
      const rect = menu.panel.querySelector('button').getBoundingClientRect();
      const p = smooth(n, 85, 146);
      return [
        mix(x / camera, rect.x + rect.width * 0.56, p),
        mix(y / camera, rect.y + rect.height / 2, p),
        n === 171 ? 'up' : 'move',
      ];
    }
    if (n > 206) {
      const close = ease(n, 206, 240);
      position(tap, mix(x, W / 2, close), mix(y, H + 0.14 * H, close));
    }
  };
}

async function slider() {
  markup(`<div class="lg-ui" data-lg-theme="dark"><div class="place lg-slider-row" id="light">
  ${sun}<input type="range" value="14" data-lg="slider">${moon}</div></div>
  <div class="place" id="hour"></div>`);
  const draw = await backdrop();
  const hour = $('#hour');
  const light = $('#light');
  const input = light.querySelector('input');
  enhance();
  const y = tall ? H * 0.712 : H * 0.798;
  position(hour, W / 2, tall ? H * 0.34 : H * 0.415);
  position(light, W / 2, y);
  return (n, capture) => {
    const t = n / 60;
    // Use the middle of the day/night range. At the physical stops the
    // raised lens can refract the neighbouring sun or moon into the grip.
    const level = clamp((input.valueAsNumber - 14) / 72);
    const minutes = Math.round(18 * 60 + 8 + level * 223);
    const visible = out(t, 0.08, 0.9) * (1 - smooth(t, 3.35, 3.83));
    hour.textContent = Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0');
    appear(hour, visible, 20);
    position(light, W / 2, y + (H + 80 - y) * (1 - out(t, 0, 0.63) + ease(t, 3.39, 4)));
    if (capture) draw({ time: 8 + t, change: 2, night: level, blackout: smooth(t, 3.47, 4) });
    if (n >= 39 && n <= 178) {
      const p = mix(0.14, 0.86, smooth(n, 46, 111) * 0.58 + smooth(n, 117, 165) * 0.42);
      const r = input.getBoundingClientRect();
      const inset = 18 * Number(getComputedStyle(input).getPropertyValue('--lg-scale'));
      return [
        r.x + inset + (r.width - 2 * inset) * p,
        r.y + r.height / 2,
        n === 39 ? 'down' : n === 178 ? 'up' : 'move',
      ];
    }
  };
}

function native() {
  markup(`<div id="source" class="place">
    <div class="copy">保留原生 DOM</div>
    <pre><span id="line">&lt;<b>input</b> <i>type</i>=<em>"checkbox"</em></span>
       <span id="attribute"><i>data-lg</i>=<em>"switch"</em>&gt;</span>
<span id="call"><strong>enhance</strong>(document)</span></pre>
    </div>
    <div id="native" class="lg-ui place" data-lg-theme="dark">
      <input type="checkbox" aria-label="切换外观">
    </div>`);
  const draw = shader(studio);
  const source = $('#source'),
    host = $('#native'),
    checkbox = host.querySelector('input');
  const line = $('#line'),
    attr = $('#attribute'),
    call = $('#call');
  position(source, tall ? W / 2 : 278, tall ? H * 0.324 : H / 2);
  const X = tall ? W / 2 : 715,
    Y = tall ? H * 0.65 : H / 2;
  checkbox.checked = true;
  let toggled = Infinity;
  host.addEventListener('change', () => {
    if (checkbox.checked) toggled = frame;
  });
  let frame = 0;
  return (n, capture) => {
    frame = n;
    const t = n / 60;
    const slide = ease(t, 3.08, 4);
    const light = smooth(n - toggled, 14, 70);
    if (capture) draw({ time: t + 24, ink: 0.001 + 0.999 * smooth(t, 0, 0.75), day: light });
    position(host, mix(X, W / 2, slide), mix(Y, H / 2, slide));
    host.style.scale = out(t, 0.03, 0.52);
    appear(source, out(t, 0.03, 0.61) * (1 - smooth(t, 3, 3.42)), 23);
    line.style.opacity = smooth(t, 0.21, 0.52);
    for (const [node, a, b] of [
      [attr, 0.47, 1.08],
      [call, 1.18, 1.7],
    ]) {
      const f = Math.ceil(node.textContent.length * ramp(t, a, b)) / node.textContent.length;
      node.style.clipPath = 'inset(0 ' + (1 - f) * 100 + '% 0 0)';
    }
    if (n === 56 || n === 62) return [X / camera, Y / camera, n === 56 ? 'down' : 'up'];
    if (n === 105) {
      checkbox.dataset.lg = 'switch';
      enhance(document);
      if (host.querySelector('input') !== checkbox) throw Error('Lost the original input');
    }
    if (n >= 105) {
      const d = t - 1.75;
      host.style.scale = 1 - 0.56 * Math.exp(-7.9 * d) * Math.cos(13 * d);
    }
    if (n === 139 || n === 148) return [(X - 34) / camera, Y / camera, n === 139 ? 'down' : 'up'];
  };
}

function collection() {
  const glyph = (key, blue = false) =>
    `<button data-lg="button" data-lg-icon ${blue ? 'data-primary' : ''}>${icon(key)}</button>`;
  const confirm = '<button data-lg="button" data-lg-icon="done" data-primary></button>';
  const search = '<input type="search" data-lg="search" placeholder="搜索照片">';
  const stepper = '<input type="number" data-lg="stepper" value="3">';
  const slider = '<input type="range" data-lg="slider" value="68">';
  const picker = '<select data-lg="picker"><option>相册</option></select>';
  const segment =
    '<div data-lg="segment"><button>年</button><button>月</button><button>日</button></div>';
  const fav = `<button data-lg="button">${icon('heart')}收藏</button>`;
  const toggle = '<input type="checkbox" data-lg="switch" checked>';
  // Each layout has its own loose ellipse of controls. Left and right
  // are staggered so a passing component never clips another's label.
  const items = tall
    ? [
        [toggle, 117, 294],
        [glyph('waves', true), 89, 113],
        [search, 307, 144, 264],
        [glyph('folders'), 453, 274],
        [segment, 292, 248],
        [glyph('more'), 440, 423],
        [glyph('share'), 73, 427],
        [glyph('user'), 85, 552],
        [confirm, 448, 552],
        [fav, 149, 665],
        [stepper, 375, 703],
        [slider, 224, 808, 251],
        [glyph('mountain'), 415, 837],
        [picker, 93, 875],
      ]
    : [
        [toggle, 780, 160],
        [glyph('waves', true), 117, 94],
        [search, 362, 82, 282],
        [glyph('folders'), 564, 111],
        [segment, 611, 437],
        [glyph('more'), 882, 260],
        [glyph('share'), 216, 219],
        [glyph('user'), 83, 287],
        [confirm, 796, 360],
        [fav, 200, 374],
        [stepper, 376, 454],
        [slider, 748, 69, 242],
        [glyph('mountain'), 882, 451],
        [picker, 112, 466],
      ];
  markup(`<div class="lg-ui" id="collection" data-lg-theme="light">
    ${items.map(([html, , , width]) => `<div class="place item" style="width:${width ? px(width) : 'max-content'}">${html}</div>`).join('')}
    </div>
    <div class="place" id="count"><div id="number">${topics.length}</div><div>个交互示例</div></div>`);
  const draw = shader(studio);
  const nodes = [...document.querySelectorAll('.item')];
  const count = $('#count');
  const number = $('#number');
  enhance();
  return (n, capture) => {
    if (!capture) return;
    const t = n / 60;
    draw({ time: 28 + t, day: 1, closeup: smooth(t, 3.1, 4) });
    for (const [i, node] of nodes.entries()) {
      const [, x, y] = items[i];
      const approach = out(t, 0.025 * (i % 5), 0.94 + 0.13 * (i % 5));
      const exit = ease(t, 2.97 + 0.05 * (i % 5), 3.92);
      const drift = 6 * Math.sin(t * 1.8 + i * 2.5);
      let px = x + drift,
        py = y + 8 * Math.cos(t * 1.4 + i * 1.3);
      if (i) {
        px += (x - W / 2) * (1 - approach) * 1.49;
        py += (y - H / 2) * (1 - approach) * 1.49;
      } else {
        px = mix(W / 2, px, approach);
        py = mix(H / 2, py, approach);
      }
      position(node, px + (x - W / 2) * exit * 3.5, py + (y - H / 2) * exit * 3.5);
      node.style.scale = (i ? 0.79 + 0.21 * approach : mix(3, 1, approach)) * (1 + 0.65 * exit);
      node.style.rotate =
        ((i % 2 ? 1 : -1) * (2 + (i % 3) * 2) + 2 * Math.sin(1.3 * t + i)) * approach + 'deg';
    }
    appear(count, out(t, 0.38, 1.12) * (1 - smooth(t, 3.25, 3.76)), 22, 7);
    number.textContent = Math.round(topics.length * out(t, 0.4, 1.59));
  };
}

function endCard(clock, logo) {
  markup(`<div id="lock" class="place">
    <div id="signature">${logo}${label}</div>
    <div id="tagline">面向 Chromium 的液态玻璃 DOM 组件库</div></div>
    <div id="demo" class="place">${codeQR}<div>www2.dwscdv3.com/LiquidGlass.js/</div></div>`);
  const draw = shader(studio);
  const lock = $('#lock'),
    drop = $('#brand-drop'),
    demo = $('#demo');
  position(lock, W / 2, H * (tall ? 0.364 : 0.33));
  position(demo, W / 2, H * (tall ? 0.676 : 0.72));
  return (n, capture) => {
    if (!capture) return;
    const t = n / 60;
    draw({ time: 32 + t, day: 1, closeup: 1 });
    appear($('#signature .name'), out(t, 0.06, 0.67), 20);
    appear($('#tagline'), out(t, 0.22, 0.84), 13);
    const s = Math.max(0.01, 1 - Math.exp(-6.4 * t) * Math.cos(9 * t));
    drop.style.transform = 'scale(' + s + ')';
    demo.style.opacity = smooth(t, 0.39, 0.79);
  };
}

window.prepare = async (index, logo, zoom) => {
  camera = zoom;
  document.body.style.setProperty('--type-camera', 1 / camera);
  // Load text before measuring controls, including Chinese glyphs missing
  // from the demo's UI subset. No fonts are fetched from a remote service.
  await Promise.all([450, 540, 650, 730].map((w) => document.fonts.load(w + ' 48px Film', '玻璃')));
  if ([3, 4, 7].includes(index)) {
    // The menu starts hidden. Load its glyphs before the first open,
    // otherwise a fallback face can flash for one frame on a cold start.
    await Promise.all(
      ['LiquidGlass SC', 'LiquidGlass SC Extended'].map((family) =>
        document.fonts.load('400 22px "' + family + '"', '调节光线')
      )
    );
  }
  const clock = new MotionClock(document.body);
  // Playwright gives rAF a fixed 16ms step. Preserve real-time spring
  // durations at the 60fps delivery rate, including menu handoff.
  clock.setRate(1000 / (60 * 16));
  const scene = [intro, touch, fusion, tabs, menu, slider, native, collection, endCard][index];
  if (!scene) throw Error('Unimplemented shot ' + index);
  document.addEventListener('glassselect', (e) => events.push('select ' + e.detail.index));
  document.addEventListener('glassaction', (e) => events.push('action ' + e.detail.value));
  document.addEventListener('change', (e) =>
    events.push('change ' + (e.target.type === 'checkbox' ? e.target.checked : e.target.value))
  );
  const update = await scene(clock, logo);
  window.frame = (n, capture) => {
    const gesture = update(n, capture);
    checkDefaults(index, n);
    return gesture;
  };
  await document.fonts.ready;
};
window.report = () => ({ events, measurements });
