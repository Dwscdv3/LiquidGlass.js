import test from 'node:test';
import assert from 'node:assert/strict';
import { hexRGB, parseHex, spectrumPoint, spectrumAt, colorGrid } from '../src/color-space.js';

test('RGB, HEX and the 120 distinct palette colors round-trip', () => {
  assert.equal(hexRGB([0, 122, 255]), '#007aff');
  assert.deepEqual(parseHex('#aBd'), [170, 187, 221]);
  assert.equal(hexRGB(parseHex('Ff005a')), '#ff005a');
  for (const bad of ['xx', 'fffg', 'ggg', 'abcde', '1234567', '#123456ff'])
    assert.equal(parseHex(bad), null);
  const colors = colorGrid();
  assert.equal(colors.length, 120);
  assert.equal(new Set(colors).size, 120);
  assert.equal(colors[0], '#ffffff');
  assert.equal(colors[11], '#000000');
  for (const hex of colors) assert.equal(hexRGB(parseHex(hex)), hex);
});
test('Spectrum maps hue and lightness continuously, including both red edges and grayscale', () => {
  for (const [i, value] of [
    '#ff0000',
    '#ffff00',
    '#00ff00',
    '#00ffff',
    '#0000ff',
    '#ff00ff',
    '#ff0000',
  ].entries())
    assert.equal(hexRGB(spectrumAt(i / 6, 0.5)), value);
  assert.equal(spectrumPoint([0, 0, 0], 0.71)[0], 0.71);
  assert.equal(hexRGB(spectrumAt(0.15, 0)), '#ffffff');
  assert.equal(hexRGB(spectrumAt(0.64, 1)), '#000000');
  for (let i = 0; i <= 60; i++)
    for (let j = 0; j <= 40; j++) {
      const rgb = spectrumAt(i / 60, j / 40);
      const mapped = spectrumAt(...spectrumPoint(rgb, i / 60));
      for (let c = 0; c < 3; c++) assert.ok(Math.abs(mapped[c] - rgb[c]) <= 1);
    }
});
