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
  release(now, level = 1) {
    this.up = now;
    this.mix = this.spread(now);
    this.startLight = this.light = clamp(level, 0, 1);
    this.flash = 1;
  }
  advance(now) {
    if (this.up === undefined) {
      this.mix = this.spread(now);
      return false;
    }
    this.elapsed = Math.max(0, now - this.up);
    // A tap may finish between frames. Give it a softer pulse, without
    // driving a held light back to full power as the spring keeps lifting.
    const t = clamp(this.elapsed / 72, 0, 1);
    const target = Math.max(this.startLight, 0.76);
    // Start gently from black. If the light was already rising, carry
    // that rise through the first frame of dilution on a wide surface.
    const attack = mix(smooth(0, 1, t), 1 - (1 - t) ** 3, this.startLight / target);
    this.light = mix(this.startLight, target, attack);
    // Calibrated icon pulses already have their own attack.
    this.flash = mix(1, target, attack);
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
// Measure travel at half brightness (46.25% of the finite gradient below).
// Move faster while the light is still visible, settling to 0.3 CSS px/ms.
// A long field and a round button travel the same distance.
export function controlRelease(radius, elapsed, spread = 0, halfWidth = 0.4625) {
  const t = clamp(elapsed / releaseTime, 0, 1);
  const travel = 0.3 * releaseTime * (t + 0.6 * (1 - (1 - t) ** 3));
  return releaseProfile(radius, radius + travel / halfWidth, t, mix(0.2, 0.12, spread));
}

export function buttonField(contact, spread, fx, fy, width, height, face) {
  const [sx, , , sy, tx, ty] = face || [1, 0, 0, 1, 0, 0];
  // Scale the light independently of the gesture threshold. Buttons
  // and search fields have a broader beam than a passive glass surface.
  const focused = contact.diameter * (contact.direct ? 3 : 1.5);
  const initial = focused * (1 + spread);
  let r = initial,
    strength = mix(1, 0.59, spread);
  if (contact.elapsed) {
    const wave = controlRelease(initial, contact.elapsed, spread);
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

// Only the material gets a soft floor. Keep the contact peak, ink,
// and rim on the original finite gradient. A tap that ends before the
// first paint has no held light to carry into its release.
export function pressWash(beam, amount, dark) {
  if (!beam?.direct) return 0;
  const held = beam.up === undefined ? amount : beam.startLight;
  return (dark ? 0.052 : 0.04) * held * (1 - smooth(0, 150, beam.elapsed));
}

export function materialMask(field, wash, opacity) {
  if (!wash || !opacity) return field.mask;
  // Compose beneath the existing white gradient. The bright core stays
  // at full coverage, regardless of the backing plane's opacity.
  const base = Math.min(1, wash / opacity).toFixed(4);
  return field.mask + ',linear-gradient(rgb(255 255 255 / ' + base + ') 0 100%)';
}

// Merge the nearly collinear 25/37.5/50% stops. The adjusted endpoints
// preserve the 46.25% half-width to four decimals and keep coverage within
// one 8-bit step. A ninth stop switches Graphite to a buffer gradient.
const ramp = [1, 0.96, 0.8332, 0.4412, 0.25, 0.11, 0.032, 0];
function whiteStops(power, floor) {
  return ramp
    .map((v, i) => {
      const a = floor ? 1 - v * power : v * power;
      const pos = i === 2 ? ' 25%' : i === 3 ? ' 50%' : '';
      return 'rgb(255 255 255 / ' + a.toFixed(4) + ')' + pos;
    })
    .join(',');
}
const contactStops = whiteStops(1, false);
export function radial(position, power = 1, floor = false) {
  const stops = power === 1 && !floor ? contactStops : whiteStops(power, floor);
  return 'radial-gradient(' + position + ',' + stops + ')';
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
// Menus and dialogs keep the measured panel timing.
export function releaseField(initial, reach, elapsed, spread = 0) {
  const t = clamp(elapsed / releaseTime, 0, 1);
  const minimum = reach > 0 ? 0.1 * releaseTime : 0;
  const extra = Math.max(0, reach - initial - minimum);
  // Start at the average speed, gain speed gently, then settle back to
  // the minimum. Panels may still request a full sweep.
  const travel = 1 - (1 - t) ** 3 * (1 + 2 * t);
  const width = initial + minimum * t + extra * travel;
  return releaseProfile(initial, width, t, mix(0.26, 0.12, spread));
}

function releaseProfile(initial, width, t, loss) {
  // Soften the bright core first. A dragged contact has already lost
  // 41% of its intensity, so it needs less extra attenuation on release.
  const core = 1 - loss * smooth(0, 80, t * releaseTime);
  const fade = (1 - smooth(0, 1, t)) * core;
  return { width, fade, density: 0.64 + 0.36 * Math.sqrt(initial / width) };
}
