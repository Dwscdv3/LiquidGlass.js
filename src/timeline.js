// Only animations use this clock. Pointer thresholds, native events, keyboard
// sequences and long-press detection keep real time, even in slow motion.
const scopes = new WeakMap();

export function clockFor(node) {
  for (let el = node; el; el = el.parentNode || el.host) {
    const clock = scopes.get(el);
    if (clock) return clock;
  }
  return realtime;
}

export class MotionClock {
  constructor(...roots) {
    this.orig = 0;
    this.start = 0;
    this.rate = 1;
    this.running = new Set();
    for (const root of roots) this.attach(root);
  }
  now(stamp = performance.now()) {
    return this.orig + (stamp - this.start) * this.rate;
  }
  frame(tick) {
    if (this === realtime) return requestAnimationFrame(tick);
    return requestAnimationFrame((t) => tick(this.now(t)));
  }
  setRate(value) {
    if (!Number.isFinite(value) || value <= 0) throw RangeError('Invalid motion rate');
    if (value === this.rate) return;
    // Rebase at the current pose, including when the user changes speed
    // between the press and the first animation frame.
    const real = performance.now();
    this.orig = this.now(real);
    this.start = real;
    this.rate = value;
    for (const effect of this.running) effect.updatePlaybackRate(value);
  }
  attach(root) {
    if (clockFor(root) === this) return () => {};
    scopes.set(root, this);
    const start = (event) => {
      for (const effect of event.target.getAnimations()) {
        if (effect.transitionProperty === event.propertyName && event.type === 'transitionrun')
          this.track(effect);
        if (effect.animationName === event.animationName && event.type === 'animationstart')
          this.track(effect);
      }
    };
    root.addEventListener('transitionrun', start);
    root.addEventListener('animationstart', start);
    return () => {
      root.removeEventListener('transitionrun', start);
      root.removeEventListener('animationstart', start);
      scopes.delete(root);
    };
  }
  track(effect) {
    if (this === realtime || this.running.has(effect)) return effect;
    this.running.add(effect);
    if (this.rate !== 1) effect.playbackRate = this.rate;
    const release = () => this.running.delete(effect);
    effect.finished.then(release, release);
    return effect;
  }
  animate(target, frames, timing) {
    return this.track(target.animate(frames, timing));
  }
}

const realtime = new MotionClock();
