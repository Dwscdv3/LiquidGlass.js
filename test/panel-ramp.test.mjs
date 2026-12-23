import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PanelLight, panelProfile } from '../src/panel-light.js';

const original = [0, 18, 36, 55, 75, 100, 125, 150, 175, 200, 230, 265, 310, 360, 420];

// Exercise the actual gradient selection and serialization. An already
// mounted glyph lets us sample its field without a DOM or an HDR display.
function fixture(kind, dark, hdr = false) {
  const css = new Map();
  const node = {
    dataset: { theme: dark ? 'dark' : 'light' },
    style: { setProperty: css.set.bind(css), removeProperty: css.delete.bind(css) },
    offsetWidth: 160,
    offsetHeight: 60,
    clientLeft: 0,
    clientTop: 0,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 160, height: 60 }),
    closest: () => node,
    matches: (selector) => (selector === 'button' ? kind === 'button' : kind === 'rail'),
  };
  const light = Object.assign(Object.create(PanelLight.prototype), {
    node,
    control: kind !== 'panel',
    radius: 90,
    spreadRadius: 180,
    hdr: { matches: hdr },
    wide: true,
    reduced: { matches: false },
    contrast: { matches: false },
    rows: () => [],
    ink: hdr && dark ? [{ el: node, undo() {} }] : [],
  });
  return { light, css };
}

function parse(css, width, shade = false) {
  // Parse every stop, including a potential unwanted ninth transparent end.
  const [position, ...stops] = css.slice(0, -1).split(',');
  assert.equal(position, 'radial-gradient(circle ' + width.toFixed(2) + 'px at 12.00px 18.00px');
  return stops.map((stop) => {
    const match = stop.match(/^rgb\(([\d ]+) \/ ([\d.]+)\) (\d+)%$/);
    assert(match, stop);
    assert.equal(match[1], shade ? '0 0 0' : '255 255 255');
    return [+match[3], +match[2]];
  });
}

function at(stops, x) {
  let i = 1;
  while (stops[i][0] < x) i++;
  const [a, left] = stops[i - 1],
    [b, right] = stops[i];
  return left + ((right - left) * (x - a)) / (b - a);
}

test('SDR panels and controls keep eight stops and track the original press and release', (t) => {
  // For a square-cornered panel pressed at (12,18) the wave travels to
  // (160,60). Controls use their own release law regardless of reach.
  globalThis.getComputedStyle = () => ({ borderTopLeftRadius: '0px' });
  t.after(() => delete globalThis.getComputedStyle);
  for (const dark of [false, true])
    for (const kind of ['panel', 'rail', 'fill', 'button']) {
      const { light, css } = fixture(kind, dark);
      const fill = kind === 'fill' || kind === 'button';
      const gain = fill ? (dark ? 0.15 : 0.32) : 1;
      const opacity = fill ? 1 : dark ? 0.087 : 0.32;
      for (const spread of [0, 0.2, 0.5, 0.75, 0.903, 1])
        for (const ms of [0, 16, 80, 144, 192, 240, 288]) {
          light.paint(12, 18, spread, ms, 1);
          const p = panelProfile(90, 180, spread, ms, 1, Math.hypot(148, 42), kind !== 'panel');
          const actual = parse(css.get('--lg-spot-mask'), p.width, kind === 'button');
          const before = original.map((x) => [x, +(gain * p.at((x / 100) * p.width)).toFixed(4)]);
          assert.equal(actual.length, 8);
          assert.deepEqual(actual[0], before[0]);
          assert.deepEqual(actual.at(-1), [420, 0]);
          // A difference of linear ramps peaks at one of their breakpoints.
          for (const [x] of [...actual, ...before]) {
            const delta = Math.abs(at(actual, x) - at(before, x));
            assert(delta * opacity * 255 < 0.64, kind + ' at ' + x + '%');
          }
        }
    }
});

test('HDR panels, controls and extended ink retain the full gradient', () => {
  for (const [kind, dark] of [
    ['panel', false],
    ['panel', true],
    ['rail', false],
    ['button', true],
  ]) {
    const { light, css } = fixture(kind, dark, true);
    light.paint(12, 18, 0.5, 0, 1);
    const material = parse(css.get('--lg-spot-mask'), 135, kind === 'button');
    assert.deepEqual(
      material.map(([x]) => x),
      original
    );
    if (dark) {
      const ink = parse(css.get('--lg-ink-field'), 135);
      assert.deepEqual(
        ink.map(([x]) => x),
        original
      );
      assert.deepEqual(ink.at(-1), [420, 1]);
    }
  }
});
