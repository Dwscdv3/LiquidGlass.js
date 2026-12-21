// Manual readings of WWDC25 / 219, in the crop described in demo/menu-reference.js.
// [presentation seconds, left, top, right, bottom, row 2 center y,
//  row 3 center y, left of lettering]. Skip cropped or invisible details.
export const referenceFrames = [
  [
    [305.238267, 38, 170, 87, 224],
    [305.271633, 31, 109, 127, 222, null, 169, 66],
    [305.305, 28, 69, 162, 223, 96, 162, 72],
    [305.338367, 30, 42, 185, 222, 98, 157, 78],
    [305.371733, 31, 33, 199, 223, 100, 154, 82],
    [305.4051, 31, 27, 203, 224, 104, 153, 84],
    [305.438467, 31, 29, 202, 228, 108, 155, 83],
    [305.5052, 28, 38, 196, 232, 115, 157, 82],
    [305.672, 26.5, 43, 192, 234, 118, 159, 82],
  ],
  [
    [306.539567, 26.5, 43, 192, 234, 118, 159, 82],
    [306.572933, 27, 46, 190, 235, 118, 160, 81],
    [306.6063, 28, 65, 174, 237, 117, 166, 76],
    [306.639667, 31, 99, 147, 237, 117, 174, 70],
    [306.673033, 34, 129, 121, 235, null, 180, 62],
    [306.7064, 39, 154, 102, 229, null, 181, 57],
    [306.739767, 39, 174, 88, 228],
    [306.773133, 38, 184, 78, 227],
    [306.8065, 37, 184, 80, 227],
    [306.839867, 37, 181, 82, 226],
  ],
];

// Chromium before the second fit. The time slider rounds to one ms.
// [left,top,right,bottom,row2center,row3center], inferred row3 from the
// identical row height. Measurements use the DOM boxes before ink filters.
export const previousFrames = [
  [37.7, 185, 82.6, 229.9, 171.2, 243.6],
  [36.5, 164.3, 99.2, 229.9, 161.5, 232.6],
  [34.1, 120.7, 134.3, 229.9, 141.6, 209.1],
  [31.7, 79.6, 167.3, 229.9, 124.2, 185.3],
  [30.1, 50.7, 190.6, 229.9, 113.4, 167.1],
  [29.3, 36.4, 202.1, 229.9, 109.1, 157.2],
  [29, 32.1, 205.5, 229.9, 108.7, 153.3],
  [29.3, 36.8, 201.8, 229.9, 111.8, 154.9],
  [29.7, 43.9, 196.1, 229.9, 115.3, 158.4],
  [29.6, 43.1, 196.6, 229.9, 114.9, 158],
  [29.6, 43.1, 196.6, 229.9, 114.9, 158],
  [30.5, 58.1, 184.7, 229.9, 119.3, 168.6],
  [32.5, 93.2, 156.4, 229.9, 130.8, 192.4],
  [34.3, 125.5, 130.4, 229.9, 143.7, 211.7],
  [35.7, 149.6, 111.1, 229.9, 154.5, 225.1],
  [36.6, 165.9, 97.9, 229.9, 162.1, 233.8],
  [37.2, 175.3, 90.4, 229.8, 166.5, 238.7],
  [37.5, 180.7, 86.1, 229.9, 169.1, 241.5],
  [37.6, 183.4, 83.9, 229.9, 170.4, 242.8],
];

export function menuErrors(frames) {
  const reference = referenceFrames.flat();
  if (reference.length !== frames.length) throw Error('Incomplete menu trajectory');
  const outline = [],
    rows = [],
    labels = [];
  for (const [i, [time, ...expected]] of reference.entries()) {
    for (const [j, v] of expected.entries()) {
      if (v == null || (j === 6 && frames[i].length === 6)) continue;
      const actual = frames[i][j];
      if (!Number.isFinite(actual)) throw Error('Invalid menu geometry at ' + time);
      (j < 4 ? outline : j < 6 ? rows : labels).push(Math.abs(actual - v));
    }
  }
  const stats = (list) => ({
    count: list.length,
    mae: +(list.reduce((a, b) => a + b, 0) / list.length).toFixed(3),
    max: +Math.max(...list).toFixed(3),
  });
  const result = { outline: stats(outline), rows: stats(rows) };
  if (labels.length) result.labels = stats(labels);
  return result;
}
