// Shape-preserving cubic interpolation for independent animation channels.
// Times are in milliseconds. A centered harmonic slope never cuts across
// a local maximum or minimum, so overshoots are intentional.
export function trajectory(rows) {
  const n = rows.length - 1;
  const tangents = rows.map((row, i) =>
    row.map((value, k) => {
      if (!k || !i || i === n) return 0;
      const l = rows[i - 1],
        r = rows[i + 1];
      const a = (value - l[k]) / (row[0] - l[0]);
      const b = (r[k] - value) / (r[0] - row[0]);
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    })
  );
  const duration = rows[n][0];
  function at(time) {
    if (time <= 0) return rows[0].slice(1);
    if (time >= duration) return rows[n].slice(1);
    let i = 0;
    while (time > rows[i + 1][0]) i++;
    const left = rows[i],
      right = rows[i + 1];
    const dt = right[0] - left[0],
      u = (time - left[0]) / dt;
    const s = u * u * (3 - 2 * u),
      a = u * (1 - u) * (1 - u) * dt,
      b = u * u * (u - 1) * dt;
    const result = [];
    for (let k = 1; k < left.length; k++)
      result.push(left[k] + s * (right[k] - left[k]) + a * tangents[i][k] + b * tangents[i + 1][k]);
    return result;
  }
  return { duration, at };
}

export function mix(a, b, p) {
  return a + (b - a) * p;
}
export function smooth(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
