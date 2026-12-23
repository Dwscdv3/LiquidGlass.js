// Measured on the two landscape alerts at 10.685 s and 13.008 s.
// The veil and text dissolve together. Only a newly presented alert zooms.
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
      if (owner.alert) pose = { opacity: Number(style.opacity), scale: parseFloat(style.scale) || 1 };
      else if (owner.sheet) pose = { translate: style.translate };
    }
    previous.onfinish = null;
    previous.cancel();
    owner.animation = null;
  }
  owner.veil?.cancel();
  owner.veil = null;
  return pose;
}

export function animateAlert(owner, open, pose) {
  const frames = alertFrames(open, pose);
  const timing = { duration: alertDuration, fill: open ? 'none' : 'forwards' };
  if (owner.modal) {
    // Animate the actual top-layer backdrop. Applying a filter or opacity
    // to a containing block would alter which pixels the lens can sample.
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
