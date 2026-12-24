import { autoLens } from './backdrop.js';
import { GlassButton } from './button.js';
import { ContactField } from './contact-field.js';
import { action, element } from './dom.js';
import { handoff } from './menu-handoff.js';
import { scaleOf } from './metrics.js';
import { MorphSurface } from './morph.js';
import { buttonResponse, PressMotion } from './motion.js';
import { glyph, symbols } from './symbols.js';
import { resolveTheme } from './theme.js';

const surfaces = ['menu', 'sheet'];
const veil = 'linear-gradient(transparent, transparent)';

// The three gradient header bands near 30px of scroll exercise different
// separable kernels. Use raster pixels, including a partially blended band.
function header(density, mask) {
  const port = element('div');
  port.style.cssText =
    'position:absolute;inset:0;overflow:hidden;will-change:opacity;background:#31415b';
  // This small gradient also covers a rounded radial fill on first open.
  // Removing it brought the compile back despite different target formats.
  const mark = element('div');
  mark.style.cssText =
    'position:absolute;inset:6px 47% 6px 6px;border-radius:18px;background:radial-gradient(circle at 20% 30%, #fff8, #fff1 65%, transparent)';
  // Keep a rounded thumb and a filled path crossing the same clip. The
  // scrolling sheet can need both solid-colour pipelines after the blur
  // kernels are ready. Draw these in the existing header sample.
  const clip = element('div');
  clip.style.cssText =
    'position:absolute;top:6px;left:79px;overflow:hidden;border-radius:24px;width:122px;height:77px';
  const thumb = element('div');
  thumb.style.cssText = 'position:absolute;inset:2px -6px -3px 28px;border-radius:13px;background:#fab5';
  const icon = glyph('M1 1Q21 5 4 22L24 10Q1 23 22 1L0 10Z');
  icon.style.cssText = 'position:absolute;left:-2px;top:-1px;width:57px;height:48px;fill:#fff8';
  clip.append(thumb, icon);
  if (density >= 2 && mask) {
    // Reuse the button's PNG. High-density touch input can rasterize
    // an image at a non-aligned edge under the same round clip.
    const image = element('img');
    image.style.cssText =
      'position:absolute;left:-2px;top:-1px;width:57.5px;height:48px;transform:rotate(3deg)';
    image.src = mask;
    clip.append(image);
  }
  const bar = element('div');
  bar.style.cssText = 'position:relative;z-index:0;width:160px;height:102px';
  for (const [sigma, height] of [
    [0.71, 100],
    [1.82, 75],
    [3.87, 54],
  ]) {
    const band = element('span');
    band.style.cssText =
      'position:absolute;inset:0 0 auto;z-index:-2;mask-image:linear-gradient(black 60%, transparent)';
    band.style.height = height + '%';
    band.style.backdropFilter = 'blur(' + sigma / density + 'px)';
    if (height === 100) band.style.opacity = '0.98';
    bar.append(band);
  }
  port.append(mark, clip, bar);
  if (density < 2) return [port];

  // A masked header in a moving scrollport also uses PerEdgeAAQuad
  // on dense screens. A flat clip or a translated band alone only
  // warmed CoverBounds. Leave 2px of real overflow in this same pose.
  // At 2x, scaling around the centre missed both masked quad variants.
  const frame = element('div');
  frame.style.cssText = 'position:absolute;inset:0;transform:scale(1.05);transform-origin:75% 75%';
  Object.assign(port.style, { height: '100px', overflow: 'auto', scrollbarWidth: 'none' });
  bar.style.transform = 'translateY(' + 0.5 / density + 'px)';
  frame.append(port);
  // Preserve the flat, partially transparent variant too. A small patch
  // above the scaled frame suffices. Behind it we missed this compile.
  const still = bar.firstElementChild.cloneNode();
  Object.assign(still.style, { inset: '0 auto auto 0', width: '16px', height: '12px', zIndex: '1' });
  return [frame, still];
}

// Drive the same geometry, masks and focus filters as a pull-down without
// showing a popover, projecting any page content or taking menu ownership.
function* transition(root, glass, theme, menu) {
  const layer = element('div');
  layer.dataset.theme = theme;
  layer.style.cssText = 'position:absolute;inset:0;overflow:hidden';
  root.append(layer);
  const panel = element('div');
  panel.style.cssText =
    'display:grid;position:relative;width:186px;height:256px;overflow:hidden;font:20px sans-serif';
  for (let i = 0; i < 4; i++) {
    const row = element('span', '', '•••');
    row.style.cssText = 'position:relative;align-content:center;padding-left:16px;border-radius:99px';
    // Stroked icons under the moving clip use a separate tessellation
    // vertex shader. Text alone doesn't exercise it.
    if (menu && i === 0) {
      const icon = glyph(symbols.done);
      icon.style.cssText = 'display:block;width:20px;height:20px';
      row.prepend(icon);
    }
    panel.append(row);
  }
  const surface = new MorphSurface(layer, panel);
  try {
    // Only supply containing blocks and paint, so a closed shadow root works
    // with inline, cross-origin and bundled stylesheets alike.
    surface.frame.style.cssText =
      'position:absolute;inset:0 auto auto 0;isolation:isolate;transform-origin:0 0';
    for (const node of [surface.base, surface.shine, surface.viewport]) {
      Object.assign(node.style, {
        position: 'absolute',
        inset: '0',
        borderRadius: 'inherit',
        cornerShape: 'inherit',
      });
    }
    surface.viewport.style.overflow = 'hidden';
    surface.back.pane.style.background =
      theme === 'dark' ? 'linear-gradient(#0001, transparent), #191919cc' : '#f6f6f894';
    surface.handoff = handoff(glass.host, glass);
    // A transformed loader can be the containing block of our fixed host.
    // Convert the measured lens back to this layer's local coordinates.
    const rect = glass.root.getBoundingClientRect();
    const origin = layer.getBoundingClientRect();
    const sx = layer.offsetWidth / origin.width;
    const sy = layer.offsetHeight / origin.height;
    surface.configure(
      {
        x: (rect.x - origin.x) * sx,
        y: (rect.y - origin.y) * sy,
        width: rect.width * sx,
        height: rect.height * sy,
        radius: (rect.width * sx) / 2,
      },
      { x: 16, y: 42, width: 186, height: 256, radius: 38.5, attached: true, pullDown: true },
      glass.host
    );
    surface.goal = 1;
    // The sheet also uses the expanding surface's cubic image and displaced
    // backdrop pipelines. Only the menu needs the full focus transition.
    for (const t of menu ? [16, 23, 32, 58, 96, 143, 217, 330, 460] : [23, 143]) {
      if (t === 460) panel.style.overflowY = 'auto';
      surface.motion.seek(true, t / 1000);
      surface.draw();
      if (theme === 'light')
        surface.base.style.boxShadow = 'inset 0 1px 1px #fffc,inset 0 0 0 1px #8884';
      yield;
    }
  } finally {
    surface.handoff?.restore();
    surface.destroy();
    layer.remove();
  }
}

function* sample(root, theme, menu, sheet) {
  const half = element('div');
  half.style.cssText = 'position:absolute;inset:0 0 0 47%;background:#e7bd8a';
  const target = action('•••');
  target.style.cssText =
    'margin:44px 24px;border-radius:50%;border:none;width:52px;height:52px;background:#ffffff50';
  root.append(half, target);
  const button = new GlassButton(target, {
    styled: false,
    light: 'sdr',
    theme,
    blur: 2,
    bezel: 13,
    refraction: 21,
  });
  try {
    const { glass } = button;
    if (sheet) {
      const density = devicePixelRatio * (root.host.currentCSSZoom || 1);
      const layers = header(density, glass.maps?.mask);
      root.append(...layers);
      // A sliding sheet also composites a solid quad between device pixels.
      half.style.willChange = 'transform';
      half.style.transform = 'translateX(' + 0.5 / density + 'px)';
      yield;
      for (const layer of layers) layer.remove();
    }
    const unit = scaleOf(target);
    const rect = target.getBoundingClientRect();
    const press = new PressMotion(buttonResponse);
    press.touch(unit, true);
    const field = new ContactField(rect.x + rect.width / 2, rect.y + rect.height / 2, unit, rect, {
      width: target.offsetWidth,
      height: target.offsetHeight,
    });
    field.direct = true;
    field.advance(0);
    for (const t of menu ? [8, 19, 32, 58, 85, 135] : [8, 85]) {
      press.step(true, t / 1000 - press.age, 0, 0, field.layout);
      glass.feedback.present(press, 0.5, 0.5, field);
      yield;
    }
    yield* transition(root, glass, theme, menu);
    if (sheet) {
      field.release(0, 0.88);
      field.advance(170);
      press.step(false, 0.027, 0, 0, field.layout);
      glass.feedback.present(press, 0.5, 0.5, field);
      yield;
    }
  } finally {
    button.destroy();
  }
}

let active;
const done = new Set();
let profile;

function profileKey(container, appearance) {
  return [
    appearance,
    devicePixelRatio,
    container.currentCSSZoom,
    scaleOf(container),
    getComputedStyle(container).getPropertyValue('--lg-blur-scale'),
  ].join('/');
}

// Closing a dialog can leave it connected. Recheck between poses, before
// measuring the transition or remembering work that Chromium could cull.
function visible(node) {
  const bounds = node.getBoundingClientRect();
  const style = getComputedStyle(node);
  return (
    bounds.width > 0 &&
    bounds.height > 0 &&
    bounds.right > 0 &&
    bounds.bottom > 0 &&
    bounds.top < innerHeight &&
    bounds.left < innerWidth &&
    style.visibility === 'visible' &&
    style.maskImage !== 'none' &&
    node.checkVisibility?.({ opacityProperty: true, contentVisibilityAuto: true }) !== false
  );
}

// Chromium culls opacity:0 and offscreen surfaces. A transparent mask lets
// it draw an isolated, in-viewport backdrop even over an opaque loader.
// This is only a hint. The compositor can skip frames or evict pipelines.
export async function prewarmGlass({
  surfaces: wanted = surfaces,
  container = globalThis.document?.body,
  theme = 'inherit',
  signal,
} = {}) {
  if (!Array.isArray(wanted) || !wanted.length || wanted.some((s) => !surfaces.includes(s)))
    throw RangeError('Expected menu or sheet surfaces');
  if (!['light', 'dark', 'auto', 'inherit'].includes(theme)) throw RangeError('Invalid theme');
  if (
    signal?.aborted ||
    !container?.isConnected ||
    container.ownerDocument !== document ||
    document.hidden ||
    autoLens() !== 'svg' ||
    !CSS.supports('mask-image', veil) ||
    matchMedia('print, (forced-colors: active)').matches
  )
    return false;

  const events = new AbortController();
  let stop, raf;
  const cancelled = new Promise((resolve) => (stop = () => resolve(false)));
  const listen = { signal: events.signal, capture: true, passive: true };
  signal?.addEventListener('abort', stop, listen);
  document.addEventListener('visibilitychange', stop, listen);
  for (const event of ['pagehide', 'pointerdown', 'keydown', 'wheel'])
    window.addEventListener(event, stop, listen);
  let finish, node;
  const paint = async () => {
    const painted = await Promise.race([
      cancelled,
      new Promise((resolve) => {
        const next = () => {
          raf = requestAnimationFrame(() => resolve(true));
        };
        raf = requestAnimationFrame(next);
      }),
    ]);
    return (
      painted && container.isConnected && (!node || (node.parentNode === container && visible(node)))
    );
  };
  try {
    // Share completed work and serialize simultaneous callers. Each caller
    // can still stop waiting immediately using its own signal.
    while (active) if (!(await Promise.race([cancelled, active]))) return false;
    const appearance = resolveTheme(container, theme);
    const key = profileKey(container, appearance);
    const missing = wanted.filter((s) => key !== profile || !done.has(s));
    if (!missing.length) return true;
    active = new Promise((resolve) => (finish = () => resolve(true)));
    // Give the application a chance to paint the loading screen first.
    if (!(await paint())) return false;
    node = element('div');
    node.inert = true;
    node.setAttribute('aria-hidden', 'true');
    // A transformed loader becomes the fixed containing block. Clip our
    // sample to its padding box so a small dialog never acquires overflow.
    node.style.cssText =
      'all:initial;visibility:inherit;direction:ltr;position:fixed;z-index:2147483647;left:0;top:0;width:288px;height:354px;max-width:100%;max-height:100%;contain:strict;isolation:isolate;pointer-events:none;overflow:hidden;background:#12345b';
    node.style.setProperty('mask-image', veil, 'important');
    const root = node.attachShadow({ mode: 'closed' });
    container.append(node);
    if (!visible(node)) return false;
    for (const _ of sample(root, appearance, missing.includes('menu'), missing.includes('sheet'))) {
      if (!(await paint())) return false;
    }
    // Allow one more paint after teardown. In particular, the release
    // gradient can still be queued when its two callbacks have run.
    if (!(await paint()) || key !== profileKey(container, resolveTheme(container, theme))) return false;
    if (key !== profile) {
      profile = key;
      done.clear();
    }
    for (const name of missing) done.add(name);
    return true;
  } finally {
    events.abort();
    if (raf != null) cancelAnimationFrame(raf);
    node?.remove();
    if (finish) {
      active = null;
      finish();
    }
  }
}
