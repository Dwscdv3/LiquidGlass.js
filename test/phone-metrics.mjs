import { readFileSync } from 'node:fs';
import { PullDownMotion } from '../src/pull-down.js';
import { MenuMotion } from '../src/morph.js';
export const sessions = JSON.parse(readFileSync(new URL('./phone-edges.json', import.meta.url)));
const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;
const quantile = (arr, t) => arr.slice().sort((a, b) => a - b)[Math.round(t * (arr.length - 1))];
const rect = ([l, t, r, b], radius) => ({
  x: l / 3,
  y: t / 3,
  width: (r - l) / 3,
  height: (b - t) / 3,
  radius: radius ?? Math.min(r - l, b - t) / 6,
});

export function measurements(Motion = PullDownMotion, withFrames = false) {
  const all = [];
  for (const [i, run] of sessions.entries()) {
    const { open, samples, t0 } = run;
    const from = rect(run.fromBox);
    const to = {
      ...rect(run.end, 28),
      fromRight: true,
      view: { x: 0, y: 0, width: 1126 / 3, height: 812 },
    };
    const m = new Motion();
    for (const [dt, ...measured] of samples) {
      m.seek(open, dt / 600);
      const f = m.frame(from, to);
      const predicted = [f.x, f.y, f.x + f.w, f.y + f.h];
      const error = predicted.map((p, i) => p - measured[i] / 3);
      all.push({ id: i, t0, open, ms: (dt * 1000) / 600, error });
    }
  }
  if (withFrames) return all;
  const metrics = {};
  for (const [name, which] of [
    ['open', (v) => v.open],
    ['close', (v) => !v.open],
    ['all', () => true],
  ]) {
    const selected = all.filter(which);
    const abs = selected.flatMap((s) => s.error.map(Math.abs));
    metrics[name] = {
      count: selected.length,
      mae: mean(abs),
      median: quantile(abs, 0.5),
      p95: quantile(abs, 0.95),
      max: Math.max(...abs),
      sides: [0, 1, 2, 3].map((i) => mean(selected.map((v) => Math.abs(v.error[i])))),
    };
  }
  return metrics;
}
export const baseline = () => measurements(MenuMotion);
