// Source clock and geometry of the Apple WWDC25 session 219 example.
// Use the presentation time, not the seek request (two requests can
// return the same decoded frame). Positions are in a 229 × 259 crop
// at (274,116) with the whole video displayed at 960 × 540.
export const opens = 305.219,
  closes = 306.569;
export const frameDuration = 1001 / 30000;
export const sourceRect = { x: 36.75, y: 181, width: 45.5, height: 45.5, radius: 22.75 };
export const menuRect = { x: 26.5, y: 43, width: 165.5, height: 191, radius: 33 };
export function sampleMenu(motion, time) {
  const open = time < closes;
  motion.seek(open, time - (open ? opens : closes));
}
