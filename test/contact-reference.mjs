// A 960 × 540 view of WWDC25 / 219. Manual estimates of the returning
// share button, relative to its original horizontal center. D ≈ 218 px.
// [presentation time in seconds, center offset, width, height].
export const releaseFrames = [
  [233.967067, 61.5, 271, 233],
  [234.000433, 52.5, 259, 226],
  [234.0338, 40, 242, 216],
  [234.067167, 26.5, 225, 208],
  [234.100533, 16, 216, 206],
  [234.1339, 7.5, 211, 207],
  [234.167267, 1.5, 211, 211],
  [234.200633, -2.5, 213, 216],
  [234.234, -4.5, 215, 221],
  [234.267367, -5.5, 217, 222],
  [234.300733, -5.5, 217, 223],
  [234.3341, -4.5, 217, 221],
  [234.367467, -3.5, 217, 220],
  [234.4342, -1, 218, 218],
];

// MacStories, iOS and iPadOS 26 review, part 3, Notes share example.
// On the 1320 × 1800 recording use a white-to-shadow boundary on a vertical
// scan through x=785 and the 156th darkest red sample in an 80 × 100 area
// at (820,203) around the icon. Omit duplicated presentation timestamps.
// [presentation time, apparent control height, encoded red channel].
export const notesFrames = [
  [0.766667, 131, 24],
  [0.783333, 131, 203],
  [0.8, 133, 211],
  [0.816667, 135, 225],
  [0.833333, 139, 238],
  [0.85, 143, 245],
  [0.866667, 143, 246],
  [0.933333, 153, 239],
  [0.95, 152, 225],
  [0.966667, 149, 210],
  [0.983333, 145, 191],
  [1, 141, 171],
  [1.016667, 139, 151],
  [1.033333, 135, 134],
  [1.05, 133, 115],
  [1.066667, 129, 102],
  [1.083333, 128, 89],
  [1.1, 127, 77],
  [1.116667, 127, 67],
  [1.133333, 127, 61],
  [1.15, 127, 55],
  [1.166667, 127, 48],
  [1.183333, 127, 45],
  [1.2, 127, 42],
];
