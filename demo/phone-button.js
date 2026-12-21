import track from '../test/phone-pull.json' with { type: 'json' };
import { capsuleOffset } from '../src/button-pull.js';
import { PressMotion } from '../src/motion.js';
import { sample } from './phone-toolbar.js';

// Replay uses only the measured centre. The press scale, directional
// stretch and release come from the same code that handles live input.
const centres = [[2347, 0, 0], ...track.rows.map(([tick, , , , , dx, dy]) => [tick, dx, dy])];
const down = 1936,
  up = 6370;
export function accentPose(tick) {
  const p = new PressMotion();
  if (tick < down) return p;
  const x = sample(centres, tick) / 3,
    y = sample(centres, tick, 2) / 3;
  p.touch(1);
  p.advance(true, (Math.min(tick, up) - down) / 600, capsuleOffset(x, y, 116, 44), 1);
  if (tick > up) p.step(false, (tick - up) / 600);
  return p;
}
