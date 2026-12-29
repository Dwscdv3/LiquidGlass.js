// Measured on the two landscape alerts at 10.685 s and 13.008 s.
// Centered panels share the alert timing, not its material. The veil
// and contents dissolve together. Only a fresh presentation zooms.
// A close interrupted by show() returns from its current pose.
export const alertDuration = 350;
const fade = [
  [0, 0],
  [17, 0.072],
  [33, 0.21],
  [50, 0.366],
  [67, 0.506],
  [83, 0.6],
  [100, 0.686],
  [117, 0.761],
  [133, 0.819],
  [150, 0.867],
  [167, 0.899],
  [200, 0.95],
  [217, 0.965],
  [250, 0.98],
  [300, 0.996],
  [350, 1],
];

export function alertFrames(open, pose) {
  const start = pose ?? { opacity: open ? 0 : 1, scale: open ? 1.2 : 1 };
  return fade.map(([ms, f]) => ({
    offset: ms / alertDuration,
    scale: 1 + (start.scale - 1) * (1 - f),
    opacity: start.opacity + (+open - start.opacity) * f,
  }));
}

export function interruptDialog(owner) {
  let pose;
  const previous = owner.animation;
  if (previous) {
    if (owner.host.open && previous.playState !== 'idle') {
      const style = getComputedStyle(owner.host);
      if (owner.sheet) pose = { translate: style.translate };
      else pose = { opacity: Number(style.opacity), scale: parseFloat(style.scale) || 1 };
    }
    previous.onfinish = null;
    previous.cancel();
    owner.animation = null;
  }
  if (owner.veil) {
    owner.veil.cancel();
    owner.veil = null;
    owner.host.removeAttribute('data-lg-veil');
  }
  return pose;
}

export function animateCenteredDialog(owner, open, pose) {
  const frames = alertFrames(open, pose);
  const timing = { duration: alertDuration, fill: open ? 'none' : 'forwards' };
  if (owner.modal) {
    // Animate the actual top-layer backdrop. Applying a filter or opacity
    // to a containing block would alter which pixels the lens can sample.
    // Only sheets and source zooms use the CSS backdrop fade on dismissal.
    owner.host.setAttribute('data-lg-veil', '');
    owner.veil = owner.clock.animate(
      owner.host,
      frames.map(({ opacity, offset }) => ({ opacity, offset })),
      {
        ...timing,
        pseudoElement: '::backdrop',
      }
    );
  }
  owner.animation = owner.clock.animate(owner.host, frames, timing);
}
