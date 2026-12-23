import assert from 'node:assert/strict';

// For opaque screenshots, take the largest RGB error per pixel.
// A histogram gives exact quantiles without sorting millions of samples.
export function difference(a, b) {
  assert.equal(a.length, b.length);
  assert(a.length > 0 && a.length % 4 === 0);
  const histogram = new Uint32Array(256);
  let sum = 0,
    max = 0;
  for (let i = 0; i < a.length; i += 4) {
    const d = Math.max(
      Math.abs(a[i] - b[i]),
      Math.abs(a[i + 1] - b[i + 1]),
      Math.abs(a[i + 2] - b[i + 2])
    );
    histogram[d]++;
    max = Math.max(max, d);
    sum += d;
  }
  const count = a.length / 4;
  let n = 0;
  const p99 = histogram.findIndex((v) => (n += v) > Math.floor(count * 0.99));
  return { mean: +(sum / count).toFixed(4), p99, max };
}
