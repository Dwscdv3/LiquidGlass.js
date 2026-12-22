import { Spring, contactTiming, pullVector } from './motion.js';
import { clamp } from './optics.js';

// Lengthen only the transition between a solid thumb and a glass lens.
// Travel, tint, recoil and pointer tracking keep their own clocks.
export const liftTimeScale = 1.5;

// In the middle the tint ends on the optical axis. Near either stop the
// tip catches up to the centre of the raised capsule's corresponding arc.
export function sliderFill(position, travel, cap) {
  const t = clamp(position, 0, 1);
  const span = Math.min(travel / 2, 3 * cap);
  if (!span || t === 0 || t === 1) return t;
  const edge = Math.max(0, 1 - (Math.min(t, 1 - t) * travel) / span);
  const shift = Math.sign(t - 0.5) * cap * edge ** 2;
  return (cap + t * travel + shift) / (travel + 2 * cap);
}

// Resist dragging past a stop, including the optional end symbols. Measure
// only on contact so the stretched bounds never feed back into the gesture.
export class SliderPull {
  spring = new Spring();
  target = 0;
  start(clientX, shell, travel, position, direction) {
    this.clear();
    this.node = shell.parentElement?.matches('.lg-slider-row') ? shell.parentElement : shell;
    const r = shell.getBoundingClientRect();
    this.width = this.node.offsetWidth || 1;
    this.height = shell.offsetHeight || 1;
    this.scale = r.width / shell.offsetWidth || 1;
    const half = (r.width - travel * this.scale) / 2;
    const center = r.left + r.width / 2 + (position - 0.5) * travel * direction * this.scale;
    const grab = Math.abs(clientX - center) <= half ? clientX - center : 0;
    this.left = Math.min(clientX, r.left + half + grab);
    this.right = Math.max(clientX, r.right - half + grab);
  }
  move(clientX) {
    const dx = (clientX - clamp(clientX, this.left, this.right)) / this.scale;
    this.target = 0.29 * this.height * pullVector(dx, 0, this.height)[0];
  }
  step(held, dt) {
    if (!held) this.target = 0;
    if (!this.target && !this.animation) return false;
    const extra = this.spring.step(this.target, dt, ...(held ? contactTiming.follow : [19, 0.68]));
    if (!this.target && extra === 0 && !this.spring.v) {
      this.clear();
      return false;
    }
    // A single pointer sample can cross both stops. Change the anchor
    // when the spring crosses zero rather than flipping it mid-stretch.
    const side = Math.sign(this.target ? extra || this.target : this.side || extra);
    this.side = side;
    // The far end stays put even during the slight rebound on release.
    const stretch = extra * side;
    const sx = 1 + stretch / this.width;
    const sy = 1 - 0.12 * Math.tanh(stretch / this.height);
    const frame = { transform: 'matrix(' + [sx, 0, 0, sy, extra / 2, 0].join(',') + ')' };
    if (!this.animation) {
      this.animation = this.node.animate([frame, frame], {
        duration: 1,
        fill: 'both',
        composite: 'add',
      });
      this.animation.pause();
    } else this.animation.effect.setKeyframes([frame, frame]);
    return extra !== this.target || !!this.spring.v;
  }
  clear() {
    this.animation?.cancel();
    this.animation = null;
    this.target = this.side = 0;
    this.spring.reset();
  }
}

// As the lens moves, the fast deformation runs ahead of the slower return.
// Integrate its two modes exactly over each interval of signed travel.
// The constants use measured centre and rim motion at 3 pixels per point.
export class Droplet {
  constructor(wide = false, gain = 1) {
    this.gain = gain;
    this.fast = new Spring();
    this.slow = new Spring();
    this.wide = wide;
  }
  reset(strain = 0, velocity = 0) {
    this.fast.reset(strain);
    this.fast.v = velocity;
    this.slow.reset();
  }
  move(delta, dt, held) {
    if (dt <= 0) return;
    const speed = delta / dt;
    if (!held) {
      // Keep both positions and their signed velocities through hand-off.
      // The solid selector relaxes more freely than a switch or slider.
      const omega = this.wide ? 17.5 : 25;
      const damping = this.wide ? 0.41 : 0.76;
      this.fast.step(this.wide ? 0.000045 * speed : 0, dt, omega, damping);
      this.slow.step(0, dt, omega, damping);
    } else if (this.wide) {
      this.fast.step(0.000259 * speed, dt, 12.45, 0.405);
      this.slow.step(-0.000283 * speed, dt, 5.68, 0.755);
    } else {
      this.fast.step(0.00017 * speed, dt, 12.78, 0.386);
      this.slow.step(-0.00013 * speed, dt, 5.54, 0.663);
    }
  }

  get x() {
    return this.fast.x + this.slow.x;
  }
  get velocity() {
    return this.fast.v + this.slow.v;
  }
  get moving() {
    return !!(this.fast.x || this.fast.v || this.slow.x || this.slow.v);
  }

  get strain() {
    const x = this.x * this.gain;
    // Scale the oscillation, not just its displacement. Near a fast peak
    // the spring's velocity falls to zero and then changes sign. Carrying
    // that phase through the soft limit keeps the turning point round.
    // Use the same reference frequency through lift and release.
    const speed = this.velocity * this.gain;
    const amplitude = Math.hypot(x, speed / (this.wide ? 12.45 : 12.78));
    const extra = amplitude - 0.05;
    if (extra <= 0) return x;
    return (x / amplitude) * (0.05 + extra / (1 + extra / 0.072));
  }
}

// A switch previews one of two colours at the ends of its travel. The
// value belongs to the native checkbox and is committed separately on up.
export class SwitchTint extends Spring {
  constructor(on) {
    super(+on);
    this.target = +on;
  }
  preview(position) {
    if (position <= 0 || position >= 1) this.target = +(position >= 1);
  }
  advance(dt) {
    this.step(this.target, dt, 44, 0.84);
  }
  get pulse() {
    return Math.min(1, Math.abs(this.v) / 17);
  }
  get moving() {
    return this.x !== this.target || this.v !== 0;
  }
}
