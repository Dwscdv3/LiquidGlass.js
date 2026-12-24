import { clockFor } from './timeline.js';
import { buttonResponse, capsulePull, capsuleWeight } from './button-pull.js';
import { mix, smooth } from './trajectory.js';

export { buttonResponse };
import { scaleOf, pressLength, controlDiameter } from './metrics.js';
import { ContactField, buttonField, materialMask, pressWash } from './contact-field.js';
import { clamp } from './optics.js';
import { white4x } from './white.js';
import { contactRim } from './contact-rim.js';
import { PanelLight } from './panel-light.js';
import {
  pressProfile,
  pressEnvelope,
  pressLamp,
  accentSpot,
  lightSymbol,
  symbolGain,
} from './contact-light.js';

// A press outlives :active. The current contact always paints above a
// neighbouring spring that is still returning. Idle hosts keep their own stack.
export function liftLayer(host, held, returning = false) {
  const phase = held ? 'held' : returning ? 'return' : '';
  if (phase) {
    if (host.dataset.lgLifted !== phase) host.dataset.lgLifted = phase;
  } else if (host.hasAttribute('data-lg-lifted')) host.removeAttribute('data-lg-lifted');
}

// Exact damped oscillator, with position and velocity preserved on retarget.
// Seconds, angular frequency (rad/s) and damping ratio (0 < zeta <= 1).
export class Spring {
  constructor(value = 0) {
    this.reset(value);
  }
  reset(value = 0) {
    this.x = value;
    this.v = 0;
  }
  settled(target) {
    return Math.abs(this.x - target) < 0.0005 && Math.abs(this.v) < 0.01;
  }
  step(target, dt, omega, zeta, settle = true) {
    if (dt <= 0) return this.x;
    const y = this.x - target,
      v = this.v;
    const a = omega * zeta,
      b = omega * Math.sqrt(1 - zeta * zeta);
    const envelope = Math.exp(-a * dt);
    const s = b > 1e-5 ? Math.sin(b * dt) / b : dt,
      c = Math.cos(b * dt);
    this.x = target + envelope * (y * c + (v + a * y) * s);
    this.v = envelope * (v * c - (omega * omega * y + a * v) * s);
    if (settle && this.settled(target)) this.reset(target);
    return this.x;
  }
}

// Distance is measured from the initial contact, in short sides. The
// logarithm keeps yielding with diminishing slope even many widths away.
export function pullVector(dx, dy, shortSide) {
  const distance = Math.hypot(dx, dy);
  if (!distance) return [0, 0];
  const falloff = Math.log1p((3 * distance) / Math.max(shortSide, 1)) / (Math.LN2 * 2 * distance);
  return [dx * falloff, dy * falloff];
}

// Measure against the original contact in viewport coordinates. The
// moving outline and the row under the pointer never redefine the origin.
export function contactPull(origin, x, y, box, beam) {
  // A full-height sheet shouldn't need a screen-length gesture. Limit the
  // reference length for panels, never the travel or the spring response.
  const { width, height } = beam?.layout ?? box;
  const span = Math.min(width, height, beam ? Infinity : 150);
  return pullVector((x - origin.x) / (beam?.zoomX ?? 1), (y - origin.y) / (beam?.zoomY ?? 1), span);
}

// Targets from WWDC25 / 219 at 03:53 and MacStories' Notes share button.
// Radial lift, center travel, stretch and light have distinct return times.
export const contactTiming = Object.freeze({
  down: [25, 0.78],
  buttonDown: [24.3, 0.633],
  up: [19, 0.48],
  follow: [53, 0.9],
  return: [13, 0.61],
  relax: [12.25, 0.51],
  heldCapsule: [15.8, 0.38],
  lightIn: [34, 0.85],
  lightOut: [14.25, 0.96],
});

// The whole face first lifts symmetrically. As the pull deepens the
// rear edge returns to its pre-press position. Absorb part of the initial
// lift into the strain instead of translating the entire enlarged face.
export function anchoredAxis(component, extension, lift, response = 1) {
  const settle = -Math.expm1(-1.4 * component * component);
  const positive = Math.max(0, extension);
  // Blend both contributions smoothly instead of switching slopes at
  // the point where the initial lift has been absorbed. Neither this
  // correction nor the small inward bias limits the logarithmic travel.
  const take = 0.4 * settle * lift,
    budget = 0.64 * positive;
  const absorbed = take && budget ? (take * budget) / (take ** 4 + budget ** 4) ** 0.25 : 0;
  // Sensitivity applies only to incremental strain. Keeping "settle" tied
  // to finger travel preserves the rear edge even on very long pulls.
  const strain = response * (extension - absorbed);
  const remaining = lift + Math.min(strain, 0);
  // A perpendicular squeeze can use up the lift. Approach zero smoothly
  // so the centre doesn't catch as the direction changes.
  const follow = (Math.max(strain, 0) + settle * 0.5 * (remaining + Math.hypot(remaining, 0.001))) / 2;
  const bias = (response * 0.007 * component) / (1 + 0.5 * Math.abs(component));
  return [Math.sign(component) * follow + bias, strain];
}
// The 44pt menu trigger approaches a 16pt gain before handoff. The
// 116pt capsule holds there. Use the 44pt target as a lower reference
// for smaller custom targets. This affects lift only, never finger travel.
export function buttonGrowth(w, h, unit = 1) {
  return (16 * unit) / Math.max(controlDiameter(unit), w, h);
}
function liftFraction(w, h, unit) {
  const short = Math.min(w, h);
  if (unit) return buttonGrowth(w, h, unit) / Math.min(1, 136 / short);
  // Surface springs and the independent WWDC reference are relative.
  return 0.14 + (0.06 * short) / Math.max(w, h);
}
function pullPose(u, v, w = 1, h = 1, unit = 0, response = 1) {
  const q = Math.hypot(u, v);
  if (!q || !w || !h) return [0, 0, 0, 0];
  const short = Math.min(w, h);
  const shape = unit ? capsuleWeight(w, h) : 0;
  const capsule = shape ? capsulePull(u, v, w, h, buttonGrowth(w, h, unit), response) : null;
  if (shape === 1) return capsule;
  const lift = liftFraction(w, h, unit) / short;
  const grow = 0.185 * q,
    narrow = (-0.16 * q) / (1 + 0.56 * q);
  const along = (grow - narrow) * (u / q) ** 2;
  const [x, sx] = anchoredAxis(u, narrow + along, lift * w, response);
  const [y, sy] = anchoredAxis(v, grow - along, lift * h, response);
  const round = [x, y, sx, sy];
  return capsule ? round.map((v, i) => mix(v, capsule[i], shape)) : round;
}

// The long blue button relaxes more slowly than the brief menu tap.
// Keep the measured tap, round button and general surface responses.
function rebound(pair, weight) {
  return weight ? pair.map((v, i) => mix(v, contactTiming.heldCapsule[i], weight)) : pair;
}

export class PressMotion {
  constructor(response = 1) {
    this.response = response;
    this.pressure = new Spring();
    this.x = new Spring();
    this.y = new Spring();
    this.light = new Spring();
    this.symbol = new Spring();
    this.stretch = [new Spring(), new Spring()];
    this.all = [this.pressure, this.x, this.y, this.light, this.symbol, ...this.stretch];
    this.age = 0;
  }
  reset() {
    this.active = false;
    this.age = 0;
    this.menuStart = undefined;
    for (const s of this.all) s.reset();
  }
  touch(buttonUnit = 0, menu = false) {
    this.buttonUnit = buttonUnit;
    this.capsule = 0;
    this.delay = buttonUnit ? (menu ? 0.009 : 0.002) : 0;
    this.active = true;
    this.age = 0;
    this.menuStart = undefined;
    // The touched glyph flashes before the enclosure starts to grow.
    if (this.symbol.x < 0.76) this.symbol.reset(0.76);
  }
  // The illuminated source contracts for 1–2 display frames before its
  // outline is handed to the expanding menu. A held button can already
  // be at full lift when that handoff starts.
  get handoff() {
    if (this.menuStart === undefined) return 0;
    return clamp((this.age - this.menuStart) / 0.018, 0, 1);
  }
  step(active, dt, u = 0, v = 0, bounds) {
    return this.advance(
      active,
      dt,
      pullPose(u, v, bounds?.width, bounds?.height, this.buttonUnit, this.response),
      this.buttonUnit && bounds ? capsuleWeight(bounds.width, bounds.height) : 0
    );
  }
  // A recording supplies observed centre and dimensions, with no finger
  // coordinates. It uses the same springs from that initial geometry.
  advance(active, dt, [u, v, sx, sy], shape = 0) {
    this.active = active;
    if (active) this.capsule = shape;
    const release = active ? 0 : (this.capsule || 0) * smooth(0.18, 0.36, this.age);
    const t = contactTiming;
    // The ellipsis flashes about half a 60Hz frame before it starts
    // moving. Split that first interval without delaying pointer events.
    const elapsed = active && this.delay ? dt - clamp(this.delay - this.age, 0, dt) : dt;
    const down = this.buttonUnit ? t.buttonDown : t.down;
    const p = this.pressure.step(+active, elapsed, ...(active ? down : rebound(t.up, release)));
    const tracking = active ? t.follow : rebound(t.return, release);
    this.x.step(active ? u : 0, dt, ...tracking);
    this.y.step(active ? v : 0, dt, ...tracking);
    const gain = active ? clamp(p * 2, 0, 1) : 0;
    const target = [sx * gain, sy * gain];
    const strain = active ? t.follow : rebound(t.relax, release);
    // A long control trades width for height. Settling one spring
    // before the other produces a tiny change in mean scale on reversal.
    const pair = this.capsule === 1;
    for (let i = 0; i < this.stretch.length; i++) this.stretch[i].step(target[i], dt, ...strain, !pair);
    if (pair && this.stretch.every((s, i) => s.settled(target[i])))
      this.stretch.forEach((s, i) => s.reset(target[i]));
    this.light.step(+active, dt, ...(active ? t.lightIn : t.lightOut));
    // Split the frame at the flash boundary to keep the timing independent
    // of the refresh rate. Leave the symbol visible during a sustained touch.
    if (active) {
      const flashTime = clamp(0.17 - this.age, 0, dt);
      this.symbol.step(0.94, flashTime, ...t.lightIn);
      this.symbol.step(0.57, dt - flashTime, ...t.lightIn);
      this.age += dt;
    } else this.symbol.step(0, dt, ...t.lightOut);
    if (!active) {
      // Stop redrawing the dynamic maps when the remaining displacement is
      // a fraction of a pixel, rather than following the mathematical tail.
      // On a sustained capsule the pressure channel is a fraction of the
      // 16-unit increment. Its final oscillation is below 1/32 design
      // unit well before the full-width translation could be discarded.
      const pressureLimit = release ? 1 / 512 : 0.001;
      if (
        this.all.every(
          (s) => Math.abs(s.x) < (s === this.pressure ? pressureLimit : 0.001) && Math.abs(s.v) < 0.024
        )
      )
        this.reset();
      return this.all.some((s) => s.x || s.v);
    }
    return (
      this.age <= 0.17 ||
      this.pressure.x !== 1 ||
      this.light.x !== 1 ||
      this.symbol.x !== 0.57 ||
      this.x.x !== u ||
      this.y.x !== v ||
      this.stretch.some((s, i) => s.x !== target[i]) ||
      this.all.some((s) => s.v)
    );
  }
  matrix(w, h, amount = 1) {
    return deformation(
      this.pressure.x * (1 - 0.27 * this.handoff),
      this.x.x,
      this.y.x,
      w,
      h,
      amount,
      this.stretch.map((s) => s.x),
      this.buttonUnit
    );
  }
}

// Based on the circular share control at 03:53 in Meet Liquid Glass.
// The visible face flexes around its fixed layout box. Scale the two
// axes independently so a diagonal pull never tilts the sides or glyphs.
export function deformation(pressure, u, v, w, h, amount = 1, strain, unit = 0) {
  const short = Math.min(w, h);
  const m = amount * Math.min(1, 136 / short);
  const lift = 1 + m * pressure * liftFraction(w, h, unit);
  if (!strain) {
    const [dx, dy, sx, sy] = pullPose(u, v, w, h, unit);
    const gain = clamp(pressure, 0, 1);
    u = dx;
    v = dy;
    strain = [sx * gain, sy * gain];
  }
  const x = (short / w) * m,
    y = (short / h) * m;
  const travel = m * short;
  return [lift + x * strain[0], 0, 0, lift + y * strain[1], u * travel, v * travel];
}

// Inline text has no transform box. Promote tagged wrappers only, so
// the host, its layout and any unrelated interactive children are untouched.
export function contentBox(label, signal) {
  if (!label) return;
  const { transform, display } = label.style;
  const style = getComputedStyle(label);
  const authored = transform || style.transform;
  if (style.display === 'inline' && label instanceof HTMLElement) {
    label.style.display = 'inline-block';
    signal.addEventListener(
      'abort',
      () => {
        label.style.display = display;
      },
      { once: true }
    );
  }
  // Transforms are local to their own origin. A leading label, for
  // example, must move away from the button centre by the same factor as
  // the glass. Keep that pivot stable through overshoot and release.
  let pivot;
  return (matrix, w, h) => {
    if (!matrix) {
      pivot = null;
      return transform;
    }
    if (!pivot || pivot.w !== w || pivot.h !== h) {
      const host = label.parentElement;
      let x = 0,
        y = 0;
      if (host && label.offsetParent === host) {
        const css = getComputedStyle(label);
        const [ox, oy] = css.transformOrigin.split(' ').map(parseFloat);
        const base = host.getBoundingClientRect();
        const own =
          css.transform === 'none' ? new DOMMatrixReadOnly() : new DOMMatrixReadOnly(css.transform);
        // offsetLeft rounds flex alignment to whole pixels. Recover the
        // untransformed origin from the projected box where axes agree.
        if (
          own.is2D &&
          !own.b &&
          !own.c &&
          own.a > 0 &&
          own.d > 0 &&
          css.translate === 'none' &&
          css.rotate === 'none' &&
          css.scale === 'none' &&
          Math.abs(base.width - host.offsetWidth) <= 0.5 &&
          Math.abs(base.height - host.offsetHeight) <= 0.5
        ) {
          const ink = label.getBoundingClientRect();
          x = ink.x + own.a * ox - own.e - base.x - base.width / 2;
          y = ink.y + own.d * oy - own.f - base.y - base.height / 2;
        } else {
          x = label.offsetLeft + ox - host.clientWidth / 2;
          y = label.offsetTop + oy - host.clientHeight / 2;
        }
      }
      pivot = { x, y, w, h };
    }
    const m = matrix.slice();
    m[4] += (m[0] - 1) * pivot.x;
    m[5] += (m[3] - 1) * pivot.y;
    return 'matrix(' + m.join(',') + ')' + (authored && authored !== 'none' ? ' ' + authored : '');
  };
}

// Keep the wash in normal source-over mode. A blending sibling isolates
// the backdrop on HDR Chromium, including its SVG rim, even while fading
// through near-zero alpha. Dedicated glyph carriers blend within the ink.
export function illumination(host) {
  const el = document.createElement('span');
  el.setAttribute('aria-hidden', 'true');
  el.dataset.glassLight = '';
  el.style.cssText =
    'position:absolute;inset:0;display:block;pointer-events:none;border-radius:inherit;z-index:2147483646;opacity:0';
  host.append(el);
  let last = '';
  return {
    el,
    invalidate() {
      last = '';
    },
    paint(strength, hdr, peak, x = 0.5, y = 0.5, field, behind = false, wash = 0) {
      const power = clamp(strength, 0, 1);
      if (!power) {
        el.style.opacity = 0;
        return;
      }
      // Keep accessible foreground colours intact, even under the contact.
      el.style.zIndex = behind ? '-1' : '2147483646';
      const useHDR = hdr && peak > 1;
      const key = String(useHDR);
      if (key !== last) {
        el.style.background = useHDR ? 'url("' + white4x + '") center/cover' : 'white';
        last = key;
      }
      // More of the live pulse goes through the masked 4x source.
      // Switch its share back for the older, non-spatial film fixtures.
      const opacity = power * (useHDR ? (peak - 1) * (field ? 0.2 : 0.16) : 0.145);
      el.style.opacity = opacity;
      // Groups share one light plane. Account for its 4x source when
      // matching the neutral backing used on independent buttons.
      el.style.maskImage = field
        ? materialMask(field, wash, opacity * (useHDR ? 4 ** (1 / 2.4) : 1))
        : 'radial-gradient(ellipse at ' +
          x * 100 +
          '% ' +
          y * 100 +
          '%,#fff 0%,rgba(0,0,0,.74) ' +
          Math.round(12 + power * 65) +
          '%,rgba(0,0,0,.64) 100%)';
    },
  };
}

// Only a monochrome symbol gets the localized contact flash. The enclosing
// face (including text and photos) still uses the measured HDR light layer.
// An implicit starting keyframe follows the authored color across themes.
// Cancelling the effect also preserves inline styles and future CSS updates.
export function symbolLight(label, signal) {
  if (!label) return () => {};
  const contrast = matchMedia('(prefers-contrast: more), (forced-colors: active)');
  let active, effect, darkInk;
  const clear = () => {
    effect?.cancel();
    effect = active = null;
  };
  signal.addEventListener('abort', clear, { once: true });
  contrast.addEventListener('change', clear, { signal });
  return (level) => {
    const svg = label.firstElementChild;
    if (
      level <= 0 ||
      contrast.matches ||
      !svg ||
      svg.localName !== 'svg' ||
      label.childElementCount !== 1 ||
      [...label.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
    ) {
      if (effect) clear();
      return;
    }
    if (svg !== active) {
      clear();
      if (!svg.animate || svg.querySelector('text,image,foreignObject')) return;
      active = svg;
      const color = getComputedStyle(svg).color;
      // Wide-gamut functional colors can have fractional channels. Only
      // use the SDR boost when the computed color really is 8-bit sRGB.
      const rgb = color.startsWith('rgb') ? color.match(/[\d.]+/g)?.map(Number) : null;
      darkInk = rgb?.length >= 3 && 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] < 115;
      effect = svg.animate([{ offset: 1, color: '#fff' }], { duration: 1000, fill: 'both' });
      effect.pause();
    }
    effect.currentTime = 1000 * clamp(level, 0, 1);
    return darkInk;
  };
}

// One active contact per control. Do not capture a descendant's pointer or
// alter its click target. Window tracking continues outside the visual face.
export function bindPress(
  host,
  { motion, signal, draw, enabled = () => true, canPull = true, keepAlive, spot }
) {
  const clock = clockFor(host);
  const live = new PressMotion(spot ? 1 : buttonResponse);
  let state = live;
  let frame = 0,
    last = 0,
    holdUntil = 0,
    source = null,
    origin,
    bounds;
  let targetX = 0,
    targetY = 0,
    focusX = 0.5,
    focusY = 0.5;
  let tracking,
    beam,
    needsLift = false;
  function paint() {
    draw(state, focusX, focusY, beam);
  }
  // Static, inert comparison controls can adopt a sampled oscillator state.
  // Subsequent resize, theme or HDR refreshes must repaint the same pose.
  function present(snapshot, fx, fy, contact = null) {
    state = snapshot;
    beam = contact;
    focusX = fx;
    focusY = fy;
    paint();
  }
  function tick(now) {
    frame = 0;
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    const active = source !== null || now < holdUntil || needsLift;
    const moving = state.step(active, dt, targetX, targetY, beam?.layout ?? bounds);
    if (state.pressure.x >= 0.9) needsLift = false;
    const radiating = beam?.advance(now);
    if (!moving && !active) {
      if (!radiating) beam = null;
      if (!spot) liftLayer(host, false);
    }
    paint();
    if (
      moving ||
      radiating ||
      (active &&
        (source === null || (beam && beam.diffuseAt !== null && beam.mix < 1) || keepAlive?.(state)))
    )
      frame = clock.frame(tick);
  }
  function wake() {
    if (frame) return;
    last = clock.now();
    frame = clock.frame(tick);
  }
  function begin(id, px, py, target) {
    if (source !== null || host.matches(':disabled,[aria-disabled=true]') || host.closest('[inert]'))
      return;
    bounds = host.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    // Seeking a reference clip can lend us a measured pose. It must
    // never replace the live drag response on returning to interaction.
    if (state !== live) {
      state = live;
      live.reset();
    }
    source = id;
    if (!spot) liftLayer(host, true);
    const unit = spot ? 0 : scaleOf(host);
    const button =
      !spot && host.matches('button,a,[role=button],.lg-button,[data-lg=button],[data-glass-control]');
    if (spot) spot.press(px, py);
    else {
      beam = new ContactField(px, py, unit, bounds, {
        width: pressLength(host.offsetWidth, bounds.width) || bounds.width,
        height: pressLength(host.offsetHeight, bounds.height) || bounds.height,
      });
      beam.target = target;
      beam.direct = button || host.matches('.lg-search');
      beam.mix = 0;
    }
    origin = { x: px, y: py };
    targetX = targetY = 0;
    holdUntil = clock.now() + 70;
    needsLift = true;
    focusX = clamp((px - bounds.left) / bounds.width, 0, 1);
    focusY = clamp((py - bounds.top) / bounds.height, 0, 1);
    if (motion.matches) {
      state.pressure.reset(0.65);
      state.light.reset(0.65);
      paint();
    } else {
      state.touch(button ? unit : 0, button && host.getAttribute('aria-haspopup') === 'menu');
      paint();
      wake();
    }
  }
  function move(e) {
    if (e.pointerId !== source) return;
    if (e.buttons === 0) {
      end();
      return;
    }
    const samples = e.getCoalescedEvents?.();
    spot?.move(e.clientX, e.clientY, samples);
    if (beam && canPull) {
      beam.move(e.clientX, e.clientY, clock.now(), samples);
      focusX = (e.clientX - bounds.left) / bounds.width;
      focusY = (e.clientY - bounds.top) / bounds.height;
      if (motion.matches) {
        beam.mix = beam.spread(clock.now(), true);
        paint();
      }
    }
    if (motion.matches || !canPull) return;
    [targetX, targetY] = contactPull(origin, e.clientX, e.clientY, bounds, beam);
    wake();
  }
  function end(cancel = false) {
    if (source === null) return;
    tracking?.abort();
    spot?.release(cancel);
    if (beam && !cancel && !motion.matches && state.menuStart === undefined) {
      beam.release(clock.now(), state.light.x);
      beam.symbol = state.symbol.x;
    }
    if (!spot) liftLayer(host, false, true);
    source = null;
    targetX = targetY = 0;
    if (cancel) {
      holdUntil = 0;
      needsLift = false;
    }
    if (motion.matches) reset();
    else wake();
  }
  function reset() {
    spot?.clear();
    if (!spot) liftLayer(host, false);
    tracking?.abort();
    source = null;
    holdUntil = 0;
    needsLift = false;
    cancelAnimationFrame(frame);
    frame = 0;
    state = live;
    state.reset();
    beam = null;
    targetX = targetY = 0;
    focusX = focusY = 0.5;
    paint();
  }
  const on = (el, name, fn) => el.addEventListener(name, fn, { signal });
  let cancelledId;
  host.addEventListener(
    'click',
    (e) => {
      // Pointer capture across a frame would otherwise manufacture a click
      // when the mouse is released over the parent document.
      if (cancelledId !== undefined && e.detail && (!e.pointerId || e.pointerId === cancelledId)) {
        cancelledId = undefined;
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    { capture: true, signal }
  );
  function down(e, bridge = false) {
    if (!e.isPrimary || e.button !== 0 || source !== null || !enabled(e, bridge)) return;
    cancelledId = undefined;
    begin(e.pointerId, e.clientX, e.clientY, e.target);
    if (source !== e.pointerId) return;
    // Mouse moves and releases can leave the iframe entirely. Capture
    // plain buttons only. Native descendants keep their own pointer stream.
    const framedButton =
      window !== window.parent &&
      e.pointerType === 'mouse' &&
      host.matches('button') &&
      !host.hasAttribute('data-glass-handle') &&
      host.contains(e.target);
    if (framedButton) {
      try {
        host.setPointerCapture(e.pointerId);
      } catch {
        /* detached mid-dispatch */
      }
    }
    tracking = new AbortController();
    const listen = { capture: true, passive: true, signal: tracking.signal };
    window.addEventListener('pointermove', move, listen);
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
      window.addEventListener(
        name,
        (event) => {
          if (event.pointerId !== source) return;
          if (framedButton && name === 'pointerup' && host.hasPointerCapture(source)) {
            const hit = host.getRootNode().elementFromPoint?.(event.clientX, event.clientY);
            if (!hit || !host.contains(hit)) cancelledId = source;
          }
          end(name !== 'pointerup');
        },
        listen
      );
  }
  on(host, 'pointerdown', down);
  on(host, 'keydown', (e) => {
    if (
      !e.repeat &&
      [' ', 'Enter'].includes(e.key) &&
      e.target === host &&
      host.matches('button,[role=button]') &&
      enabled(e)
    ) {
      const r = host.getBoundingClientRect();
      begin(e.key, r.left + r.width / 2, r.top + r.height / 2);
    }
  });
  on(host, 'keyup', (e) => {
    if (e.key === source) end();
  });
  on(host, 'blur', () => {
    if (typeof source === 'string') end(true);
  });
  on(window, 'blur', reset);
  on(document, 'visibilitychange', () => {
    if (document.hidden) reset();
  });
  on(motion, 'change', reset);
  const dispose = () => {
    if (!spot) liftLayer(host, false);
    tracking?.abort();
    cancelAnimationFrame(frame);
  };
  signal.addEventListener('abort', dispose, { once: true });
  // A menu takes over a live button. Let the existing pressure and
  // translation decay without erasing the last rendered contact frame.
  // Pointer clicks can arrive in the same update as the first down.
  // Keep the source alive until the menu can take its measured face.
  function completeLift() {
    if (motion.matches || !state.active) return 0;
    // The opening menu borrows the lit source and owns its next release.
    if (beam) {
      beam.up = undefined;
      beam.elapsed = 0;
      beam.light = beam.flash = beam.symbol = undefined;
    }
    state.menuStart = Math.max(0.115, state.age);
    const until = clock.now() + (state.menuStart + 0.018 - state.age) * 1000;
    holdUntil = Math.max(holdUntil, until + 29);
    wake();
    return until;
  }
  return { reset, down, release: () => end(), completeLift, paint, present, dispose };
}

// Chromium floors the transformed SVG backdrop's device origin. Even a
// one-part-per-million expansion could move the entire reflection left/up
// one pixel until the spring stopped. Centre the filter's sample in the
// same device pixel as at rest. Keep the glass, label and hit area intact.
function alignBackdrop(pane, face, box) {
  if (!face) {
    pane.style.transform = '';
    return;
  }
  const dpr = devicePixelRatio;
  function bias(pos, scale) {
    const origin = Math.round(pos) * dpr;
    return (Math.floor(origin) + 0.5 - origin) / (scale * dpr);
  }
  pane.style.transform =
    'translate(' + bias(box?.left || 0, face[0]) + 'px,' + bias(box?.top || 0, face[3]) + 'px)';
}

export function bindMotion(glass, mounted) {
  const {
    host,
    root,
    glow,
    motion,
    events: { signal },
  } = glass;
  const light = illumination(host);
  const content = host.querySelector(':scope > [data-glass-content]');
  const editable = content?.classList.contains('lg-search-content');
  const initial = content?.style.transform;
  const styled = content?.hasAttribute('style');
  const project = contentBox(content, signal);
  const flash = symbolLight(content, signal);
  const lamp = pressLamp(light.el, content);
  const crest = contactRim(glass);
  let profile = 'standard',
    special = false;
  const contrast = matchMedia('(prefers-contrast:more),(forced-colors:active)');
  let sampleBox;
  let lastAge = -1,
    lastStyle,
    lastDark,
    lastSize;
  function draw(state, fx, fy, beam) {
    const power = state.pressure.x;
    const { motionStrength, shine, peak } = glass.options;
    const size = glass.size;
    const strength = motion.matches ? 0 : motionStrength;
    const amount = clamp(beam?.light ?? state.light.x, 0, 1);
    const symbol = beam?.symbol ?? state.symbol.x;
    if (
      state.age <= 0 ||
      lastAge < 0 ||
      state.age < lastAge ||
      lastStyle !== glass.options ||
      lastDark !== glass.dark ||
      lastSize !== size
    ) {
      profile = pressProfile(glass, content, state.buttonUnit || 1);
      lastStyle = glass.options;
      lastDark = glass.dark;
      lastSize = size;
    }
    lastAge = state.age;
    special = profile !== 'standard' && !motion.matches && !contrast.matches;
    const accent = profile === 'accent';
    let transform = '';
    const w = pressLength(size?.[0], beam?.layout.width),
      h = pressLength(size?.[1], beam?.layout.height);
    glass.face = null;
    if (strength && size && (power || state.x.x || state.y.x || state.stretch.some((s) => s.x))) {
      const m = state.matrix(w, h, strength);
      glass.face = m;
      transform = 'matrix(' + m.join(',') + ')';
    }
    const lens = glass.state.lens === 'svg' && glass.face;
    if (!lens) sampleBox = null;
    else if (beam) sampleBox = beam.box;
    else if (!Number.isInteger(devicePixelRatio)) sampleBox ??= host.getBoundingClientRect();
    alignBackdrop(glass.backdrop.pane, lens, sampleBox);
    root.style.transform = transform;
    if (project) content.style.transform = project(glass.face, w, h);
    if (editable) {
      // Chromium restarts drag selection at the caret if the initial
      // glyph moves out from under the pointer before the first move.
      // Keep that point fixed through the uniform lift only. Leave the
      // native drag, scroll, composition and selection entirely intact.
      if (glass.face && beam?.target?.value && beam.target.matches('input')) {
        const origin = (beam.startX - beam.box.left) / beam.box.width - 0.5;
        const lift = strength * power * buttonGrowth(w, h, state.buttonUnit);
        content.style.setProperty('--lg-caret-x', (-origin * w * lift) / glass.face[0] + 'px');
      } else content.style.removeProperty('--lg-caret-x');
    }
    const field = beam && size ? buttonField(beam, beam.mix, fx, fy, w, h, glass.face) : null;
    const intensity = shine * (field?.strength ?? 1);
    // Native editing and selection need a real input. A white contact field
    // behind light text can erase the glyphs even at peak SDR white. Attenuate
    // only the two interior planes, preserving the rim and the press motion.
    const inkBacking = editable && glass.dark ? 0.4 : 1;
    const darkSymbol = flash(field || motion.matches || accent ? 0 : state.symbol.x * shine);
    light.el.style.transform = transform;
    const extended = glass.state.hdr && glass.state.light !== 'sdr' && peak > 1;
    const flashGain = beam?.flash ?? (state.active ? 1 : amount);
    const signal = special
      ? Math.max(pressEnvelope(profile, state.age), state.handoff) * flashGain * intensity
      : 0;
    if (special && signal > 0) {
      lamp.paint(profile, signal, amount * intensity, extended && glass.state.light === 'avif', field);
      light.invalidate();
    } else {
      // A calibrated pulse starts at zero. Do not briefly paint the
      // standard white ramp and discard its glyph on the following tick.
      if (
        !special &&
        field &&
        !editable &&
        !motion.matches &&
        !contrast.matches &&
        symbol * intensity > 0
      ) {
        lamp.paint('standard', symbol * intensity, amount, false, field);
      } else lamp.disable();
      light.paint(
        amount * intensity * inkBacking,
        extended,
        peak,
        fx,
        fy,
        field,
        editable || motion.matches || contrast.matches
      );
    }
    glass.focus = [clamp(fx, 0, 1), clamp(fy, 0, 1), amount * (field?.strength ?? 1)];
    // Give black symbols an illuminated backing on SDR displays. The
    // HDR path already lights the control with its own extended-range plane.
    const bloom = darkSymbol && (!glass.state.hdr || glass.state.light === 'sdr');
    let edgeLevel = 0,
      edgeGradient,
      edgeBias = 0;
    if (!amount) glow.style.opacity = 0;
    else if (field) {
      // Live presses use one finite field, independent of the width of
      // the button. Recorded poses below have their own measured falloffs.
      if (special) {
        const gain = accent
          ? accentSpot(Math.min(0.738, state.age), size[0], size[1], 'center')[0]
          : symbolGain(state.age, state.handoff);
        edgeLevel = clamp(gain * intensity * flashGain, 0, 1);
        edgeBias = accent ? clamp((gain - 0.32) / 0.305, 0, 1) : state.handoff ** 2;
        edgeGradient = field.mask;
      } else if (!motion.matches && !contrast.matches) {
        edgeLevel = clamp(amount * intensity * 0.32, 0, 1);
        edgeGradient = field.mask;
      }
      // Compensate on the diffuse backing. At the default HDR peak this
      // keeps the sampled glass level stable while lifting foreground ink.
      const wash = extended ? 0.27 - 0.23 * clamp((peak - 1) / 1.4, 0, 1) : 0.27;
      const base = contrast.matches || motion.matches ? 0 : pressWash(beam, amount, glass.dark) * shine;
      // The neutral HDR backing alone can be weaker than the held wash.
      // Leave the separate 4x contact and glyph planes at their original gain.
      const opacity = Math.max(base, special ? edgeLevel : amount * wash * intensity);
      glow.style.background = materialMask(field, base, opacity);
      glow.style.opacity = opacity * inkBacking;
    } else if (!special) {
      glow.style.opacity = amount * (bloom ? 1 : 0.57) * shine * inkBacking;
      const center = fx * 100 + '% ' + fy * 100 + '%';
      glow.style.background =
        'radial-gradient(circle at ' +
        center +
        ',#ffffff78,transparent ' +
        Math.round(25 + amount * 52) +
        '%)' +
        (bloom ? ',radial-gradient(ellipse at 28% 44%, #ffffffba, #ffffff29 89%)' : '');
    } else {
      // Reconstruct the measured material and ink profiles independently.
      if (accent) {
        const center = fx * 100 + '% ' + fy * 100 + '%';
        const [gain, gradient] = accentSpot(state.age, size[0], size[1], center);
        edgeLevel = clamp(gain * shine * (state.active ? 1 : amount), 0, 1);
        edgeGradient = gradient;
        edgeBias = clamp((gain - 0.32) / 0.305, 0, 1);
        glow.style.opacity = edgeLevel;
        glow.style.background = gradient;
      } else {
        // The last frame lights the body faster than the very edge.
        const gain = symbolGain(state.age, state.handoff);
        edgeBias = state.handoff * state.handoff;
        edgeLevel = clamp(gain * shine * (state.active ? 1 : amount), 0, 1);
        glow.style.opacity = edgeLevel;
        lightSymbol(glow, fx, fy);
      }
    }
    crest(accent, edgeLevel, extended && glass.state.light === 'avif', fx, fy, edgeGradient, edgeBias);
    glass.refractionGain = 1 + strength * clamp(power, 0, 1) * 0.18;
    glass.backdrop.gain(glass.refractionGain);
    glass.drawGPU();
    glass.onMotion?.();
  }
  const contact = bindPress(host, {
    motion,
    signal,
    draw,
    keepAlive: (state) => special && state.age < (profile === 'accent' ? 1.46 : 0.79),
    enabled: (e, bridge) =>
      glass.options.interactive &&
      !(editable && content.querySelector('input:disabled')) &&
      (bridge || e.composedPath().find((node) => mounted.has(node)) === host),
  });
  contrast.addEventListener('change', contact.paint, { signal });
  return {
    ...contact,
    menuLift: contact.completeLift,
    light: light.el,
    dispose() {
      contact.dispose();
      lamp.remove();
      light.el.remove();
      if (content) {
        content.style.transform = initial;
        if (editable) content.style.removeProperty('--lg-caret-x');
        if (!styled && !content.style.length && content.hasAttribute('style'))
          content.removeAttribute('style');
      }
    },
  };
}

// Add a modest contact transform to a native top-layer surface. Browser
// animation composition preserves the open/close scale and sheet offset,
// including the authored transform. Never synthesize a click or take focus.
export function bindSurface(host, motion, signal, strength, enabled, options = {}, viewport = host) {
  // Resolve authored captions on every contact. A popover may rebuild its
  // account list or scroll between presses. Leave native controls untouched.
  const captions = ':scope > :is(h1,h2,h3,p):not(:has(*))';
  const selector = options.highlightLabels ? captions + ',' + options.highlightLabels : captions;
  const spot = new PanelLight(viewport, signal, motion, options, () =>
    Array.from(viewport.querySelectorAll(selector))
  );
  let effect;
  const clear = () => {
    effect?.cancel();
    effect = undefined;
  };
  signal.addEventListener('abort', clear, { once: true });
  return bindPress(host, {
    motion,
    signal,
    spot,
    enabled(e) {
      if (e.type !== 'pointerdown' || !enabled(e) || e.defaultPrevented) return false;
      if (
        e.target.closest(
          'input,textarea,select,[contenteditable=true],:disabled,[aria-disabled=true],.lg-control,.lg-button,.lg-tabs,.lg-segment,[data-glass-ignore]'
        )
      )
        return false;
      const r = host.getBoundingClientRect();
      return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    },
    draw(state) {
      const w = host.offsetWidth,
        h = host.offsetHeight;
      if (!w || !h || motion.matches || !state.all.some((s) => s.x || s.v)) {
        clear();
        return;
      }
      const m = state.matrix(w, h, strength);
      // Menu frames morph from (0, 0). Centre only the additive pressure
      // transform, leaving the opening trajectory and arrow pivot intact.
      if (viewport !== host) {
        m[4] += (w * (1 - m[0])) / 2;
        m[5] += (h * (1 - m[3])) / 2;
      }
      const frame = { transform: 'matrix(' + m.join(',') + ')' };
      if (!effect) {
        effect = host.animate([frame, frame], { duration: 1, fill: 'both', composite: 'add' });
        effect.pause();
      } else effect.effect.setKeyframes([frame, frame]);
    },
  });
}
