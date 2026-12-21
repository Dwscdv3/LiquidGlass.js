import { Spring } from './motion.js';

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
  reset(strain = 0) {
    this.fast.reset(strain);
    this.slow.reset();
  }
  move(delta, dt, held) {
    if (dt <= 0) return;
    const speed = delta / dt;
    if (!held) {
      this.fast.step(0, dt, 25, 0.76);
      this.slow.step(0, dt, 25, 0.76);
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
  get moving() {
    return !!(this.fast.x || this.fast.v || this.slow.x || this.slow.v);
  }

  get strain() {
    const r = Math.abs(this.x) * this.gain;
    // Keep the gentle App Store swipe unchanged. Very fast throws
    // used to reverse the aspect ratio by as much as 22% twice.
    if (r <= 0.05) return this.x * this.gain;
    return Math.sign(this.x) * (0.05 + 0.072 * Math.tanh((r - 0.05) / 0.072));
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
