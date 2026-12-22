import { clamp } from './optics.js';
import { trajectory, mix, smooth } from './trajectory.js';

// Portrait Notes capture. Times use presentation timestamps, not frame
// numbers. Each edge follows a separate path. Retreat and fall are CSS
// distances at a nominal 44 px source, the other channels are unitless.
// ms, width, height, retreat, fall, roundness, type scale, visibility,
// blur (CSS px), type refraction, shoulder depth, tear, tail, returning glyph.
const reveal = trajectory([
  [0, 0, 0, 0, 0, 1, 1.47, 0, 6, 0, 0, 0, 0, 0],
  [17, 0.071, 0.123, 15.6, 15.2, 1, 1.47, 0, 6, 0.03, 0.08, 0, 0, 0],
  [35, 0.295, 0.43, 13.3, 20.2, 1, 1.46, 0.06, 5.2, 0.17, 0.14, 0, 0, 0],
  [67, 0.53, 0.712, 9.5, 26.0, 0.98, 1.43, 0.14, 4.5, 0.42, 0.29, 0, 0, 0],
  [85, 0.65, 0.813, 7.9, 28, 0.92, 1.4, 0.24, 4, 0.6, 0.36, 0, 0, 0],
  [117, 0.826, 0.93, 5.7, 26.7, 0.89, 1.36, 0.5, 2.6, 0.92, 0.47, 0, 0, 0],
  [143, 0.9, 0.958, 3.8, 22.6, 0.81, 1.29, 0.77, 1.6, 1, 0.56, 0, 0, 0],
  [170, 0.99, 1.01, 1.3, 13.7, 0.72, 1.2, 0.91, 0.78, 0.87, 0.69, 0, 0, 0],
  [212, 1.025, 1.024, 0.3, 6.7, 0.54, 1.1, 0.99, 0.25, 0.5, 0.87, 0, 0, 0],
  [259, 1.032, 1.01, -0.5, 1.3, 0.2, 1.047, 1, 0, 0.16, 0.97, 0, 0, 0],
  [330, 1.017, 1.003, -0.3, -1, 0.03, 1.014, 1, 0, 0, 1, 0, 0, 0],
  [460, 1, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0],
]);
const retract = trajectory([
  [0, 1, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0],
  [17, 0.974, 0.993, 0.1, 6.5, 0.13, 1.025, 0.95, 0.7, 0.18, 0.95, 0, 0, 0],
  [34, 0.835, 0.929, 1.9, 24.3, 0.36, 1.09, 0.44, 2.2, 0.55, 0.84, 0, 0, 0],
  [63, 0.634, 0.796, 4.5, 24.7, 0.62, 1.22, 0.12, 4.1, 0.72, 0.68, 0, 0, 0],
  [92, 0.432, 0.624, 7.2, 17.5, 0.78, 1.36, 0, 5.5, 0, 0.51, 0.12, 0, 0],
  [117, 0.33, 0.526, 8.4, 12.5, 0.89, 1.45, 0, 6, 0, 0.38, 0.39, 0, 0.02],
  [138, 0.245, 0.422, 9, 8, 0.95, 1.47, 0, 6, 0, 0.29, 0.72, 0, 0.23],
  [168, 0.138, 0.318, 10.3, 0.33, 1, 1.47, 0, 6, 0, 0.16, 1, 0, 0.59],
  [192, 0.051, 0.2, 8.8, -3.33, 1, 1.47, 0, 6, 0, 0.1, 1, 0.48, 0.83],
  [231, 0.003, 0.087, 4.4, -5.33, 1, 1.47, 0, 6, 0, 0.03, 0.88, 1, 0.99],
  [267, -0.009, -0.009, 2.4, -5, 1, 1.47, 0, 6, 0, 0, 0, 1, 1],
  [306, -0.005, -0.006, 1, -4.7, 1, 1.47, 0, 6, 0, 0, 0, 0, 1],
  [365, 0.002, 0.003, -0.4, -2.35, 1, 1.47, 0, 6, 0, 0, 0, 0, 1],
  [466, 0, 0, 0, 0, 1, 1.47, 0, 6, 0, 0, 0, 0, 0],
]);

// Displacement of the ellipsis relative to the resting button, independent
// of the departing lower lobe. The second recorded close is held out.
const returnInk = trajectory([
  [0, 6.2, -8, 0],
  [133, 6.2, -8, 0],
  [168, 5.6, -8.1, 0.4],
  [185, 4.62, -8.24, 0.55],
  [202, 3.55, -8.17, 0.68],
  [235, 2.7, -7.78, 0.8],
  [252, 1.94, -7.18, 0.85],
  [268, 0.92, -5.63, 0.9],
  [302, 0.61, -4.83, 0.955],
  [335, 0.04, -3.3, 0.98],
  [368, -0.195, -2.075, 0.99],
  [402, -0.207, -1.145, 1],
  [435, -0.207, -0.5, 1],
  [466, 0, 0, 1],
]);

function sample(open, ms) {
  const pose = (open ? reveal : retract).at(ms);
  // Transfer actual DOM ownership at the ends. A contact can be let go
  // before the visual lift has finished, even on a slow touch device.
  const visible = open ? smooth(0, 21, ms) : 1 - smooth(354, 466, ms);
  // Let the contact spread into the opening shoulder. Ownership passes
  // quickly, but the glow continues fading during the expansion.
  const linger = open ? (1 - smooth(8, 134, ms)) * visible : 0;
  pose.push(visible, linger, ...(open ? [0, 0, 0] : returnInk.at(ms)));
  return pose;
}

// At full viewport height, a 2.4% overshoot plus the downward swing
// hits the lower, then the upper boundary. Blend to a zero-velocity
// landing when the two 10px gutters are all the room that remains.
// Leave short menus and the independent horizontal motion untouched.
export function verticalRoom(to) {
  if (!to.view) return 1;
  const spare = to.view.height - 20 - to.height;
  return smooth(0, 2 * (28 + 0.024 * to.height), spare);
}
export function verticalGrowth(value, room) {
  if (room === 1 || value <= 0.75) return value;
  const t = Math.min(1, (value - 0.75) * 4);
  const eased = 0.75 + 0.25 * (t + t * t * (1 - t));
  return mix(eased, value, room);
}

export class PullDownMotion {
  constructor() {
    this.progress = {};
    this.reset(0);
  }
  reset(value) {
    this.goal = !!value;
    this.clock = this.goal ? reveal.duration : retract.duration;
    this.pose = sample(this.goal, this.clock);
    this.velocity = this.pose.map(() => 0);
    this.correction = null;
    this.progress.x = +this.goal;
    this.progress.v = 0;
  }
  retarget(open) {
    this.goal = open;
    const curve = open ? reveal : retract;
    const w = this.pose[0];
    let start = 0;
    // Resume near the same width. A velocity-matched residual decays
    // before the endpoint, so rapid open/close/open never resets a face.
    if (this.progress.v) {
      let lo = 0,
        hi = open ? 185 : 252;
      for (let i = 0; i < 11; i++) {
        const mid = (lo + hi) / 2;
        if (curve.at(mid)[0] < w === open) lo = mid;
        else hi = mid;
      }
      start = (lo + hi) / 2;
    }
    this.clock = start;
    this.correction = null;
    if (this.progress.v) {
      const a = sample(open, start),
        b = sample(open, start + 0.25);
      const duration = Math.min(110, curve.duration - start);
      this.correction = {
        start,
        duration,
        offset: this.pose.map((v, i) => v - a[i]),
        speed: this.velocity.map((v, i) =>
          clamp(
            v - 4 * (b[i] - a[i]),
            -Math.max(0.006, Math.abs(a[i]) * 0.08),
            Math.max(0.006, Math.abs(a[i]) * 0.08)
          )
        ),
      };
    }
  }
  evaluate(ms) {
    const p = sample(this.goal, ms),
      c = this.correction;
    if (c && ms < c.start + c.duration) {
      const t = (ms - c.start) / c.duration;
      for (let i = 0; i < p.length; i++) {
        p[i] += (1 - t) ** 2 * ((1 + 2 * t) * c.offset[i] + (ms - c.start) * c.speed[i]);
      }
    }
    return p;
  }
  step(goal, dt) {
    const open = !!goal;
    if (!(dt > 0)) return;
    if (open !== this.goal) this.retarget(open);
    if (!this.progress.v && this.progress.x === +open) return;
    this.clock += dt * 1000;
    if (this.clock >= (open ? reveal : retract).duration) {
      this.reset(+open);
      return;
    }
    this.pose = this.evaluate(this.clock);
    const next = this.evaluate(this.clock + 0.125);
    this.velocity = next.map((v, i) => (v - this.pose[i]) * 8);
    this.progress.x = clamp(this.pose[0], 0.001, 0.999);
    this.progress.v = this.velocity[0] * 1000 || (open ? 0.0001 : -0.0001);
  }
  seek(open, seconds) {
    this.reset(+!open);
    this.step(open, Math.max(0, seconds));
  }
  frame(from, to) {
    const [
      width,
      height,
      retreat,
      fall,
      round,
      scale,
      ink,
      blur,
      warp,
      depth,
      tear,
      tail,
      dots,
      visible,
      linger,
      iconX,
      iconY,
      iconLight,
    ] = this.pose;
    const dx = to.x - from.x + (to.width - from.width) / 2;
    const room = verticalRoom(to);
    const growX = clamp(width, -0.013, 1.055),
      growY = verticalGrowth(clamp(height, -0.016, 1.06), room);
    let w = Math.max(1, mix(from.width, to.width, growX));
    let h = Math.max(1, mix(from.height, to.height, growY));
    const size = clamp(Math.min(from.height / 44, to.height / 135), 0.32, 1);
    let x = mix(from.x, to.x, growX) + clamp(dx / 72, -1, 1) * retreat * size;
    let y = mix(from.y, to.y, growY) + room * fall * size * (to.up ? -1 : 1);
    if (to.view) {
      const v = to.view;
      const left = Math.min(v.x, from.x),
        top = Math.min(v.y, from.y);
      const right = Math.max(v.x + v.width, from.x + from.width);
      const bottom = Math.max(v.y + v.height, from.y + from.height);
      w = Math.min(w, right - left);
      h = Math.min(h, bottom - top);
      x = clamp(x, left, right - w);
      y = clamp(y, top, bottom - h);
    }
    const radius = mix(from.radius, to.radius, clamp(width, 0, 1));
    const r = mix(radius, Math.min(w, h) * 0.5, clamp(round, 0, 1) * smooth(0, 0.22, width + height));
    // Keep the label plane at reading size for text pickers, calendars,
    // popovers and menus appearing at a point.
    // Only an unanchored reveal fades with the width. A real trigger
    // retains its material until the closing lobe reaches the button.
    const reveal = !!to.reveal;
    const floating = reveal && !to.attached;
    const surface = floating ? smooth(0, 0.25, width) : clamp(visible, 0, 1);
    return {
      x,
      y,
      w,
      h,
      r: clamp(r, 0, Math.min(w, h) * 0.5),
      surface,
      source: 1 - surface,
      content: clamp(ink, 0, 1),
      blur: Math.max(0, blur),
      zoom: reveal ? 1 : clamp(scale, 0.95, 1.6),
      warp: clamp(warp, 0, 1),
      depth: clamp(depth, 0, 1),
      inkX: 0,
      inkY: 0,
      dots: reveal ? 0 : clamp(dots, 0, 1),
      iconX: iconX * size * (dx > 0 ? 1 : -1),
      iconY: iconY * size * (to.up ? -1 : 1),
      iconLight: clamp(iconLight, 0, 1),
      drop: floating ? 0 : clamp(tear, 0, 1),
      linger: floating ? 0 : clamp(linger, 0, 1),
      tail: clamp(tail, 0, 1),
      flip: dx > 0,
      up: !!to.up,
    };
  }
}
