// Two small original still lifes. Use a reproducible mix of fine stems,
// high-contrast leaves and soft shadows to judge the two optical layers.
// This is ordinary page content behind the controls. No reference pixels.
export function paintPlanters(root) {
  let seed = 72;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (const [index, canvas] of [...root.querySelectorAll('canvas')].entries()) {
    const c = canvas.getContext('2d');
    if (!c) continue;
    c.scale(2, 2);
    const shade = (from, to, ...colors) => {
      const g = c.createLinearGradient(...from, ...to);
      colors.forEach((s, i) => g.addColorStop(i / (colors.length - 1), s));
      return g;
    };
    const oval = (x, y, w, h, color, angle = 0) => {
      c.beginPath();
      c.ellipse(x, y, w, h, angle, 0, 2 * Math.PI);
      c.fillStyle = color;
      c.fill();
    };
    const stroke = (x, y, X, Y, color, width) => {
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(X, Y);
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
    };
    c.fillStyle = shade([0, 0], [103, 162], index ? '#bcbfbe' : '#dadbd9', '#e3e3e1', '#b2b1b0');
    c.fillRect(0, 0, 122, 178);
    c.fillStyle = shade([0, 120], [18, 182], '#c1c2c000', '#9a9a96aa');
    c.fillRect(0, 116, 122, 64);
    c.save();
    c.filter = 'blur(8px)';
    oval(74, 144, 48, 6, '#25273860', -0.12);
    oval(61, 144, 26, 3, '#141721ad');
    c.restore();
    if (index) {
      // Dried flowers, with the stems narrowing toward each tip.
      const petals = ['#242242', '#383064', '#76689e', '#49406f', '#4e4260', '#8e80ae'];
      for (let i = 0; i < 56; i++) {
        const a = (rand() - 0.5) * 1.46,
          len = (1 - 0.33 * Math.abs(a)) * (42 + rand() * 51);
        const x = 64 - Math.sin(a) * len,
          y = 113 - Math.cos(a) * len;
        stroke(58 + rand() * 15, 114, x, y, '#323c32cb', 0.66);
        for (let k = 0; k < 22; k++) {
          const d = rand() * len * 0.55;
          oval(
            x + Math.sin(a) * d + (rand() - 0.5) * 6,
            y + Math.cos(a) * d + rand() * 1.8,
            0.48 + rand() * 0.91,
            0.68 + rand() * 1.22,
            petals[Math.floor(rand() * petals.length)],
            a + (rand() - 0.5) * 2.1
          );
        }
      }
    } else {
      for (const [x, y, angle] of [
        [59, 65, -1.35],
        [61, 89, -0.66],
        [48, 87, -2.78],
        [57, 71, -0.86],
        [68, 71, -0.35],
        [54, 98, -2.62],
        [65, 94, 0.12],
        [48, 68, -2.2],
        [45, 91, -2.04],
        [69, 101, -0.76],
      ]) {
        c.save();
        stroke(60, 116, x, y, '#343d2e', 1.45);
        c.translate(x, y);
        c.rotate(angle);
        c.scale(0.65 + rand() * 0.43, 0.79 + rand() * 0.5);
        const leaf = new Path2D('M 0 0 C 3 -13 18 -14 27 -5 Q 24 5 13 7 C 8 8 3 5 0 0 Z');
        c.fillStyle = shade([9, -10], [12, 8], '#718062', '#324436', '#172722', '#314035');
        c.fill(leaf);
        stroke(0, 0, 24, -4.5, '#9ca46e89', 0.6);
        for (let j = 3; j < 21; j += 3) stroke(j, -j * 0.17, j + 5, 3 - 3 * rand(), '#aab88835', 0.43);
        c.restore();
      }
    }
    const x = index ? 43 : 37,
      w = index ? 46 : 50,
      y = index ? 100 : 108;
    oval(x + w / 2, y, w / 2, 4, '#494945');
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + w / 2, y + 5, x + w, y);
    c.lineTo(x + w - 2, 141);
    c.bezierCurveTo(x + w - 2, 147, x + 2, 147, x + 2, 141);
    c.closePath();
    c.fillStyle = shade(
      [x, y],
      [x + w, y - 2],
      '#cececc',
      '#f6f6f0',
      '#d5d5d2',
      '#969693',
      '#5d5d5b',
      '#797a79'
    );
    c.fill();
    c.clip();
    if (index) for (let i = 0; i < w; i += 2.4) stroke(x + i, y, x + i, 147, '#ffffff32', 0.8);
    // Fine diffuse texture helps distinguish a frozen blur from a live lens.
    const pixels = c.getImageData(0, 0, canvas.width, canvas.height);
    for (let j = 0; j < pixels.data.length; j += 4) {
      const n = (rand() - 0.5) * 12;
      for (let k = 0; k < 3; k++) pixels.data[j + k] += n;
    }
    c.putImageData(pixels, 0, 0);
  }
}
