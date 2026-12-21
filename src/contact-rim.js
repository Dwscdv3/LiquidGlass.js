import { sampleField, clamp } from './optics.js';
import { lightSymbol } from './contact-light.js';
import { mix } from './trajectory.js';
import { white8x } from './white.js';

// The activated crest is much brighter than the adjacent surface and
// has its own angular distribution. The upper-left lobe of a menu source
// is stronger than the opposite one, especially just before handoff.
// Reuse the lens normals and keep just the narrow alpha band. Stretch it
// with the glass, never with the label or its hit target.
const cache = new Map();
function edgeMap([w, h, r], power, accent, scale) {
  // A one-pixel-wide crest straddles device pixels at low DPI. Keep
  // more of its shoulder just inside the clipped outline.
  const thin = clamp((2.5 - devicePixelRatio) / 1.5, 0, 1);
  const key = [w, h, r, power, accent, thin, scale].join('/');
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  // Large user-authored surfaces should have the same allocation bound
  // as the primary optical maps. Button-sized bands retain the 3x profile.
  const resolution = Math.min(3, Math.sqrt(600000 / (w * h)), 4096 / w, 4096 / h);
  const width = (c.width = Math.max(1, Math.round(w * resolution))),
    height = (c.height = Math.max(1, Math.round(h * resolution)));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const image = ctx.createImageData(width, height);
  const normal = {};
  for (let y = 0; y < height; y++) {
    const v = ((y + 0.5) * h) / height;
    for (let x = 0; x < width; x++) {
      const u = ((x + 0.5) * w) / width;
      if (
        v > 2 * scale &&
        h - v > 2 * scale &&
        u > Math.max(r, 2 * scale) &&
        w - u > Math.max(r, 2 * scale)
      )
        continue;
      const { d, nx, ny } = sampleField(normal, u, v, w, h, r, power);
      if (d > 2 * scale || d < -0.5) continue;
      const facing = (nx + ny) * Math.SQRT1_2;
      const light = accent || facing < 0 ? 1 : 0.965;
      const alpha = (0.024 + 0.976 * Math.abs(facing) ** (accent ? 1.03 : 0.96)) * light;
      const centre = 0.4 * scale + 0.125 * thin;
      const t = (d - centre) / ((d < centre ? 0.43 : 0.56) * scale + 0.21 * thin);
      image.data[(y * width + x) * 4 + 3] = 255 * alpha * Math.exp(-t * t);
    }
  }
  ctx.putImageData(image, 0, 0);
  const value = 'url("' + c.toDataURL() + '")';
  if (cache.size >= 12) cache.delete(cache.keys().next().value);
  cache.set(key, value);
  return value;
}

export function contactRim(glass) {
  let band, source, geometry, mode;
  return (accent, level, hdr, fx, fy, gradient, bias) => {
    if (!level || (!glass.dark && !gradient) || !glass.size) {
      if (band) band.style.display = 'none';
      return;
    }
    if (!band) {
      band = document.createElement('span');
      glass.crest = band;
      band.dataset.glassCrest = '';
      band.style.cssText =
        'position:absolute;inset:0;pointer-events:none;border-radius:inherit;corner-shape:inherit;mask-size:100% 100%;mask-repeat:no-repeat';
      source = document.createElement('span');
      source.style.cssText =
        'position:absolute;inset:0;border-radius:inherit;corner-shape:inherit;mask-size:100% 100%;mask-repeat:no-repeat';
      band.append(source);
      glass.root.append(band);
    }
    const next = accent + ':' + hdr + ':' + !!gradient;
    if (geometry !== glass.mapKey || mode !== next) {
      geometry = glass.mapKey;
      mode = next;
      band.style.setProperty(
        '--lg-crest',
        edgeMap(glass.size, glass.contour.power, accent, glass.rimStyle.rimScale)
      );
      if (!band.style.maskImage) band.style.maskImage = 'var(--lg-crest)';
      source.style.maskComposite = accent ? 'intersect' : 'add';
      source.style.maskSize = gradient ? '100% 100%' : '200% 200%';
      source.style.maskPosition = '0 0';
      source.style.background = hdr ? 'white url("' + white8x + '") center/cover' : 'white';
    }
    band.style.display = 'block';
    // Reuse the material's spatial falloff, independently of the much
    // brighter foreground glyphs. SDR has only diffuse white available.
    // At high density the accent flash resolves more of the lower crest.
    // Calibrate its peak and the sustained contact separately.
    const assist = clamp((2.5 - devicePixelRatio) / 1.5, 0, 1);
    const dense = hdr ? 1 - assist : 0;
    if (accent) {
      const upper = 1 - mix(0.178, 0.15, dense) * bias,
        lower = 1 - mix(0.14, 0.28, dense) * (1 - bias);
      source.style.maskImage =
        gradient + ',linear-gradient(rgba(0,0,0,' + upper + '),rgba(0,0,0,' + lower + '))';
    } else if (gradient) source.style.maskImage = gradient;
    else lightSymbol(source, fx, fy, true);
    const gain = hdr
      ? accent
        ? mix(0.57 + 0.3 * bias, 0.62 + 0.19 * bias, dense) * (1 + (0.67 - 0.16 * bias) * assist)
        : (0.793 - 0.071 * bias) * (1 + 0.4 * assist)
      : accent
        ? 1.91
        : 2.1;
    band.style.opacity = clamp(level * gain, 0, 1);
  };
}
