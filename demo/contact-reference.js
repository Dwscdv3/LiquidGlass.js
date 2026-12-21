import { PressMotion } from '../src/motion.js';
import { GlassGroup } from '../src/group.js';
import { GlassButton } from '../src/button.js';

export const liftOff = 233.95;
// The 3x recording contains a 308 px-wide control. The comparison
// stage enlarges that control, so its 16pt lift needs the same zoom.
export const noteWidth = 308 / 3;
export const noteDown = 0.779,
  noteUp = 0.926;

// Both fixtures use the same integrator and actual paints as a live gesture.
// Only the contact times and the starting pose are supplied by the demo.
// The recordings contain a measured centre, not a pointer position.
// The ellipse was fitted after correcting for the separate radial lift.
export function recordedFace(x = 0, y = 0, aspect = 44 / 116) {
  const depth = Math.hypot(x, y);
  if (!depth) return [0, 0, 0, 0];
  const mean = -0.0225 * depth,
    axis = (0.0825 * (x * x - y * y)) / depth;
  const travel = 0.18 + 0.08 * aspect;
  return [x * travel, y * travel, mean + axis, mean - axis];
}
export function returnPose(time) {
  const state = new PressMotion();
  state.touch();
  // The first reference frame is already pulled. Start from its measured
  // centre offset and independent longitudinal and transverse strains.
  state.advance(true, 1, recordedFace(1, 0, 1));
  if (time > liftOff) state.step(false, time - liftOff);
  return state;
}
export function tapPose(time, width = noteWidth) {
  const state = new PressMotion();
  if (time >= noteDown) {
    state.touch(width / noteWidth);
    state.step(true, Math.min(time, noteUp) - noteDown);
    if (time > noteUp) state.step(false, time - noteUp);
  }
  return state;
}

export function contactStages(root, icon) {
  const release = document.createElement('div');
  release.className = 'compare-frame return-stage';
  release.innerHTML = `<button class="return-source" tabindex="-1">${icon('share')}</button>`;
  const tap = document.createElement('div');
  tap.className = 'compare-frame tap-stage';
  tap.innerHTML = `<div class="tap-pair">
    <button class="tap-source"><span data-glass-content>${icon('share')}</span></button>
    <button class="tap-neighbor"><span data-glass-content>${icon('more')}</span></button>
  </div>`;
  for (const stage of [release, tap]) {
    stage.inert = true;
    stage.hidden = true;
    root.append(stage);
  }
  let button, group;
  const target = tap.querySelector('.tap-source');
  return {
    release: {
      stage: release,
      render(time) {
        button ??= new GlassButton(release.firstElementChild, {
          styled: false,
          interactive: false,
          bezel: 21,
          refraction: 32,
          blur: 1.2,
        });
        button.glass.feedback.present(returnPose(time), 0.96, 0.58);
      },
      refresh() {
        button?.refresh();
      },
    },
    tap: {
      stage: tap,
      render(time) {
        group ??= new GlassGroup(tap.firstElementChild, { spacing: 10, theme: 'light', blur: 2 });
        group.members.get(target).present(tapPose(time, target.offsetWidth), 0.77, 0.5);
      },
      refresh() {
        group?.refresh();
      },
    },
  };
}
