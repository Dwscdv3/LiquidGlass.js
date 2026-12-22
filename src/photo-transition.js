import { clockFor } from './timeline.js';
import { Spring } from './motion.js';
import { element, reduceMotion, restoreAttr } from './dom.js';
import { radiusOf } from './contour.js';
import { clamp } from './optics.js';
import { contained } from './photos.js';

const active = new WeakMap();
const keys = ['x', 'y', 'width', 'height', 'radius'];

function bounds(node) {
  const rect = node instanceof Element ? node.getBoundingClientRect() : node;
  if (!rect || ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)) return;
  const { x, y, width, height } = rect;
  if (
    width < 1 ||
    height < 1 ||
    x + width <= 0 ||
    y + height <= 0 ||
    x >= innerWidth ||
    y >= innerHeight
  )
    return;
  const radius = node instanceof Element ? radiusOf(node, width, height) : Number(rect.radius) || 0;
  const shape = node instanceof Element ? getComputedStyle(node).cornerTopLeftShape : rect.shape;
  return { x, y, width, height, radius, shape: shape || 'round' };
}

// Borrow one decoded frame. No readback, external URLs or copies of interactive
// subtrees. The viewer remains responsible for loading its own full-size image.
export function transitionPhoto(image, target, options = {}) {
  const { from = image, closing = false, container = document.body } = options;
  if (
    !(image instanceof HTMLImageElement || image instanceof HTMLCanvasElement) ||
    !(target instanceof HTMLElement)
  )
    throw TypeError('Use an image or canvas and a target element');
  active.get(target)?.cancel();
  const clock = clockFor(image);
  const motion = reduceMotion();
  if (motion.matches || !target.isConnected || !container?.isConnected) return null;
  const source = bounds(from);
  const width = image instanceof HTMLImageElement ? image.naturalWidth : image.width;
  const height = image instanceof HTMLImageElement ? image.naturalHeight : image.height;
  if (!source || !width || !height || (image instanceof HTMLImageElement && !image.complete))
    return null;

  const stage = element('div', 'lg-photo-transfer');
  stage.inert = true;
  stage.setAttribute('aria-hidden', 'true');
  const frame = element('canvas', 'lg-photo-transfer-frame');
  const scale = Math.min(1, 1536 / Math.max(width, height));
  frame.width = Math.max(1, Math.round(width * scale));
  frame.height = Math.max(1, Math.round(height * scale));
  const ctx = frame.getContext('2d');
  if (!ctx) return null;
  try {
    ctx.drawImage(image, 0, 0, frame.width, frame.height);
  } catch {
    return null;
  }
  const shade = closing && options.shade ? element('div', 'lg-photo-transfer-shade') : null;
  if (shade) stage.append(shade);
  stage.append(frame);

  const pending = () => target instanceof HTMLImageElement && !target.complete;
  const fit = bounds(options.bounds);
  let fallback = source;
  if (fit) {
    const rect = contained(fit.width, fit.height, width, height);
    fallback = {
      x: fit.x + rect.x,
      y: fit.y + rect.y,
      width: rect.w,
      height: rect.h,
      radius: 0,
      shape: 'round',
    };
  }
  const destination = () =>
    pending()
      ? fallback
      : target instanceof HTMLImageElement && !target.naturalWidth
        ? null
        : bounds(target);
  if (!destination()) return null;

  let settle, raf, timer;
  const finished = new Promise((resolve) => {
    settle = resolve;
  });
  const abort = new AbortController();
  const undo = restoreAttr(target, 'data-lg-transfer-covered');
  const src = target.getAttribute('src');
  const stop = (completed) => {
    if (abort.signal.aborted) return;
    abort.abort();
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    stage.remove();
    frame.width = frame.height = 0;
    undo();
    active.delete(target);
    settle(completed);
  };
  const cancel = () => stop(false);
  const handle = { cancel, finished, frame };
  active.set(target, handle);
  target.setAttribute('data-lg-transfer-covered', '');
  container.append(stage);
  const opts = { signal: abort.signal, passive: true, capture: true };
  for (const type of ['resize', 'pagehide', 'pointerdown', 'keydown', 'wheel'])
    window.addEventListener(type, cancel, opts);
  document.addEventListener('visibilitychange', cancel, opts);
  target.addEventListener('error', cancel, opts);
  motion.addEventListener('change', cancel, opts);
  const values = Object.fromEntries(keys.map((k) => [k, new Spring(source[k])]));
  const lift = new Spring();
  const paint = (to, dt) => {
    const omega = closing ? 27 : 23;
    const p = clamp(lift.step(1, dt, omega, 0.87), 0, 1);
    let done = true;
    for (const key of keys) {
      const point = values[key];
      point.step(to[key], dt, omega, 0.87);
      if (Math.abs(point.x - to[key]) > 0.12 || Math.abs(point.v) > 2) done = false;
    }
    const { x, y, width, height, radius } = values;
    const style = frame.style;
    style.transform = `translate3d(${x.x}px,${y.x}px,0)`;
    style.width = Math.max(1, width.x) + 'px';
    style.height = Math.max(1, height.x) + 'px';
    style.borderRadius = Math.max(0, radius.x) + 'px';
    style.cornerShape = (closing ? to : source).shape;
    if (shade) shade.style.opacity = 1 - p;
    return done;
  };
  paint(source, 0);
  let last = clock.now();
  function tick(now) {
    if (!target.isConnected || !stage.isConnected || src !== target.getAttribute('src')) return cancel();
    const to = destination();
    if (!to) return cancel();
    const done = paint(to, clamp((now - last) / 1000, 0, 0.064));
    last = now;
    if (done && !pending()) stop(true);
    else raf = clock.frame(tick);
  }
  // A stalled network request must never block an existing viewer.
  timer = setTimeout(cancel, 900 / clock.rate);
  raf = clock.frame(tick);
  return handle;
}
