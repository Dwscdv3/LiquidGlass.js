import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { Droplet, SwitchTint } from '../src/droplet.js';
import { dropletCurve } from '../demo/phone-droplet.js';

const data = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const cues = data('../demo/phone-cues.json');
const tracks = data('./phone-tracks.json');

for (const name of ['segment', 'slider']) {
  test(name + ' reproduces delayed stretching and recoil from centre positions alone', () => {
    const positions = cues[name];
    const wide = name === 'segment';
    const curve = dropletCurve(positions, wide);
    assert.equal(curve, dropletCurve(positions, wide));
    assert.equal(curve.length, tracks[name].length);
    const lens = new Droplet();
    const segment = name === 'segment';
    const nominal = segment ? 132 : 111;
    let err = 0,
      old = 0,
      count = 0;
    for (const [i, [tick, cx, observed]] of tracks[name].entries()) {
      assert.equal(tick, curve[i][0]);
      assert.equal(cx, positions[i][1]);
      if (tick - curve[0][0] <= 150 || curve.at(-1)[0] - tick <= 102) continue;
      const [t0, x0] = positions[i - 1],
        [t1, x1] = positions[i + 1];
      const v = (Math.abs(x1 - x0) * 200) / (t1 - t0);
      const fast = segment ? 1 - 0.0432 * Math.tanh(v / 860) : 1 / (1 + 0.065 * Math.tanh(v / 880));
      lens.reset(curve[i][1]);
      err += (nominal * (1 - lens.strain) - observed) ** 2;
      old += (nominal * fast - observed) ** 2;
      count++;
    }
    const rms = Math.sqrt(err / count),
      baseline = Math.sqrt(old / count);
    console.log(name, count, 'raw px RMSE', baseline.toFixed(3), '->', rms.toFixed(3));
    assert(count > 160 && rms < 4 && rms < baseline * 0.7);
    const [peak, back] = segment ? [15531, 15661] : [18270, 18410];
    assert(curve.find(([tick]) => tick === peak)[1] > 0.1);
    assert(curve.find(([tick]) => tick === back)[1] < -0.07);
  });
}

test('signed displacement is rate independent, bounded and recovers when dropped', () => {
  for (const rate of [30, 60, 120]) {
    const a = new Droplet(),
      b = new Droplet();
    for (let i = 0; i < rate / 10; i++) {
      a.move((130 / rate) * 10, 1 / rate, true);
      b.move((-130 / rate) * 10, 1 / rate, true);
    }
    assert(Math.abs(a.strain + b.strain) < 1e-8);
    const c = new Droplet();
    c.move(130, 0.1, true);
    assert(Math.abs(a.strain - c.strain) < 1e-8);
    const peak = a.strain;
    a.move(0, 0.05, true);
    assert(a.strain > peak);
    a.move(100000, 0.02, true);
    assert(Math.abs(a.strain) <= 0.1221);
    a.move(0, 2, false);
    assert(!a.moving);
  }
});

test('switch colour latches only at endpoints and the pulse decays with no pointer changes', () => {
  for (const start of [0, 1]) {
    const tint = new SwitchTint(start);
    for (const x of [0.01, 0.45, 0.5, 0.91, 0.98]) {
      tint.preview(x);
      tint.advance(0.02);
      assert.equal(tint.x, start);
      assert.equal(tint.pulse, 0);
    }
    tint.preview(1 - start);
    tint.advance(0.025);
    assert(tint.x > 0 && tint.x < 1 && tint.pulse > 0.6);
    tint.preview(0.5);
    tint.advance(0.5);
    assert.equal(tint.x, 1 - start);
    assert.equal(tint.pulse, 0);
    assert(!tint.moving);
  }
});
