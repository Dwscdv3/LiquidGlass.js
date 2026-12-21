// Use projected boxes to test the composed transforms, including rotation-free
// anisotropic drags and text runs whose centres differ from the face centre.
export function projectedErrors({ rest, frames }) {
  const errors = {};
  for (const [name, origin] of Object.entries(rest)) {
    const a = origin.face;
    const error = { scale: 0, center: 0, held: 0, stretched: 0 };
    for (const { stage, data } of frames) {
      const b = data[name].face;
      const scale = [b[2] / a[2], b[3] / a[3]];
      if (stage === 'down') error.held = scale[0];
      if (stage === 'pull') error.stretched = scale[0];
      for (const tag of ['ink', 'label']) {
        const initial = origin[tag],
          now = data[name][tag];
        for (let i = 0; i < 2; i++) {
          const s = scale[i];
          error.scale = Math.max(error.scale, Math.abs(s - now[i + 2] / initial[i + 2]));
          error.center = Math.max(error.center, Math.abs(now[i] - b[i] - (initial[i] - a[i]) * s));
        }
      }
    }
    errors[name] = error;
  }
  return errors;
}

export function dotErrors(rows) {
  const error = (fn) => Math.sqrt(rows.slice(1).reduce((s, r) => s + fn(r) ** 2, 0) / (rows.length - 1));
  const observed = error((r) => r.spacing - (rows[0].spacing * r.diameter) / rows[0].diameter);
  const projected = error((r) => r.ink - (rows[0].ink * r.web) / rows[0].web);
  const compared = error((r) => r.spacing - r.ink);
  return { observed, projected, compared };
}
