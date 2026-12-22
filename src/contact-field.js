import { controlDiameter } from './metrics.js';
import { clamp } from './optics.js';
import { mix, smooth } from './trajectory.js';

// Measure travel from the original down point, even when the target is
// moving. A circuit of small motions must not accumulate into a long drag.
export class ContactField {
  constructor(x, y, unit, box, layout = box) {
    this.box = box;
    // A parent's CSS transform is already in client coordinates, while
    // the displacement field, radii and the 16pt lift use local lengths.
    // Compare the two spaces once, before the child layers begin to move.
    this.layout = layout;
    this.zoomX = layout?.width ? box.width / layout.width : 1;
    this.zoomY = layout?.height ? box.height / layout.height : 1;
    this.startX = x;
    this.startY = y;
    this.diameter = controlDiameter(unit);
    this.elapsed = 0;
    this.diffuseAt = null;
  }
  // Release and elastic return have independent clocks. A partly diffused
  // beam starts expanding from exactly the last contact radius.
  release(now) {
    this.up = now;
    this.mix = this.spread(now);
  }
  advance(now) {
    if (this.up === undefined) {
      this.mix = this.spread(now);
      return false;
    }
    this.elapsed = Math.max(0, now - this.up);
    return this.elapsed < releaseTime;
  }
  move(x, y, now, samples) {
    if (this.diffuseAt !== null) return;
    const crossed = (x, y) =>
      Math.hypot((x - this.startX) / this.zoomX, (y - this.startY) / this.zoomY) >= this.diameter;
    if (crossed(x, y) || samples?.some((e) => crossed(e.clientX, e.clientY))) this.diffuseAt = now;
  }
  spread(now, reduced = false) {
    return this.diffuseAt === null ? 0 : reduced ? 1 : smooth(0, 180, now - this.diffuseAt);
  }
}

// One screen-space field for the glass, wash and glyphs. Undo the local
// stretch of each plane so even a very long label sees a circular beam.
export function lightPosition(r, x, y, sx = 1, sy = 1) {
  return (
    'ellipse ' +
    (r / sx).toFixed(2) +
    'px ' +
    (r / sy).toFixed(2) +
    'px at ' +
    x.toFixed(2) +
    'px ' +
    y.toFixed(2) +
    'px'
  );
}
export function buttonField(contact, spread, fx, fy, width, height, face, contour) {
  const [sx, , , sy, tx, ty] = face || [1, 0, 0, 1, 0, 0];
  const initial = contact.diameter * mix(1.5, 3, spread);
  let r = initial,
    strength = mix(1, 0.59, spread);
  if (contact.elapsed) {
    // Use the resting outline for the destination so a spring overshoot
    // cannot pull the light back in. A small button is already wholly
    // inside the initial beam, but the falloff must still move outward.
    const reach = lightReach(
      width,
      height,
      clamp(fx, 0, 1) * width,
      clamp(fy, 0, 1) * height,
      contour?.span ?? Math.min(width, height) / 2,
      contour?.power
    );
    // The outer stop of a compact button mask is transparent. Carry the
    // 64% intensity stop (3/8 of its radius) to the far edge of the glass.
    const wave = releaseField(initial, Math.max(initial * 1.5, reach / 0.375), contact.elapsed);
    r = wave.width;
    strength *= wave.fade * wave.density;
  }
  const { zoomX, zoomY, layout } = contact;
  const x = clamp(((fx - 0.5) * layout.width - tx) / sx, -width * 0.5, width * 0.5);
  const y = clamp(((fy - 0.5) * layout.height - ty) / sy, -height * 0.5, height * 0.5);
  const dx = x * sx + tx,
    dy = y * sy + ty;
  const surface = lightPosition(r, width / 2 + x, height / 2 + y, sx, sy);
  const mask = radial(surface);
  const cx = contact.box.left + contact.box.width / 2 + dx * zoomX;
  const cy = contact.box.top + contact.box.height / 2 + dy * zoomY;
  return { r, strength, spread, cx, cy, zoomX, zoomY, surface, mask };
}

// Compact support. In particular there is no residual HDR wash outside
// the outer stop, even on a button much wider than the beam.
const ramp = [1, 0.96, 0.83, 0.64, 0.44, 0.25, 0.11, 0.032, 0];
export function radial(position, power = 1, floor = false) {
  const stops = ramp.map(
    (v) => 'rgb(255 255 255 / ' + (floor ? 1 - v * power : v * power).toFixed(4) + ')'
  );
  return 'radial-gradient(' + position + ',' + stops.join(',') + ')';
}

// Furthest point of a symmetric continuous-corner outline. The far
// corner alone can contain the maximum. Include both shoulder endpoints.
export function lightReach(w, h, x, y, span = 0, power = 2) {
  const r = clamp(span, 0, Math.min(w, h) / 2);
  const a = Math.abs(x - w / 2) + w / 2 - r,
    b = Math.abs(y - h / 2) + h / 2 - r;
  if (!r || power === 2) return Math.hypot(a, b) + r;
  let maximum = 0;
  for (let i = 0; i <= 32; i++) {
    const u = i / 32,
      v = 1 - u;
    const radius = r / Math.pow(u ** power + v ** power, 1 / power);
    maximum = Math.max(maximum, (a + radius * u) ** 2 + (b + radius * v) ** 2);
  }
  return Math.sqrt(maximum);
}

export const releaseTime = 300;
// Allow about 120 ms to travel one standard control diameter on short surfaces.
// A radius is free to continue beyond the clipped glass as the light fades.
const minimumSpreadSpeed = 0.5;
export function releaseField(initial, reach, elapsed) {
  // Expand and attenuate on the same clock. Front-load the travel so
  // even the far corner of a wide field catches the light by half time.
  const t = clamp(elapsed / releaseTime, 0, 1);
  const distance = Math.max(0, reach - initial);
  const minimum = reach > 0 ? minimumSpreadSpeed * releaseTime : 0;
  // Continue at the tangent where the easing reaches the speed floor.
  // Taking max(radius, speed * time) would still stall before the crossover.
  const power = 3.25;
  const until = distance > 0 ? Math.max(0, 1 - (minimum / (power * distance)) ** (1 / (power - 1))) : 0;
  const u = Math.min(t, until);
  const width = initial + distance * (1 - (1 - u) ** power) + minimum * (t - u);
  const fade = 1 - smooth(0, 1, t);
  // Limit dilution on wide fields. Their far edge used to be effectively
  // dark long before the release radius reached it.
  return { width, fade, density: 0.64 + 0.36 * Math.sqrt(initial / width) };
}
