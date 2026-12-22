import { clamp } from './optics.js';
export const defaults = Object.freeze({
  lens: 'auto',
  light: 'auto',
  variant: 'clear',
  theme: 'inherit',
  refraction: 38,
  bezel: 22,
  blur: 1.2,
  saturation: 1.18,
  shine: 1,
  peak: 2.4,
  interactive: true,
  pressStyle: 'auto',
  adaptive: false,
  motionStrength: 1,
  cornerSmoothing: 0.55,
});
// The default GlassButton material can also be used for neighbouring
// controls (a search field, picker trigger or an unlabelled surface).
export const buttonMaterial = Object.freeze({
  variant: defaults.variant,
  bezel: 12,
  blur: 2,
  refraction: 20,
  saturation: defaults.saturation,
  shine: defaults.shine,
  peak: defaults.peak,
});
// The moving and the single-control lens see the same clear surface.
export const clearWash = 'linear-gradient(125deg,#ffffff19,#ffffff07 48%,#ffffff11)';
const bounds = {
  refraction: [0, 96],
  bezel: [1, 128],
  blur: [0, 64],
  saturation: [0, 4],
  shine: [0, 1],
  peak: [1, 4],
  motionStrength: [0, 1.5],
  cornerSmoothing: [0, 1],
};
const modes = {
  pressStyle: ['auto', 'standard', 'symbol', 'accent'],
  lens: ['auto', 'css', 'svg', 'external'],
  light: ['auto', 'sdr', 'avif', 'gpu', 'css'],
  variant: ['clear', 'regular'],
  theme: ['inherit', 'auto', 'light', 'dark'],
};
export function settings(existing, changes) {
  const result = { ...existing };
  if (changes.variant && changes.variant !== existing.variant) {
    const { blur, refraction, bezel, saturation } =
      changes.variant === 'regular'
        ? { blur: 7.5, refraction: 43, bezel: 24, saturation: 1.4 }
        : defaults;
    Object.assign(result, { blur, refraction, bezel, saturation });
  }
  for (const [key, v] of Object.entries(changes)) {
    if (!Object.hasOwn(defaults, key)) throw TypeError('Unknown liquid glass option: ' + key);
    if (Object.hasOwn(bounds, key)) {
      if (!Number.isFinite(v)) throw TypeError('Invalid number: ' + key);
      result[key] = clamp(v, ...bounds[key]);
    } else if (
      key === 'interactive' || key === 'adaptive' ? typeof v === 'boolean' : modes[key].includes(v)
    ) {
      result[key] = v;
    } else throw TypeError('Invalid option: ' + key);
  }
  return result;
}
