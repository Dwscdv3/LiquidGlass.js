import { cornerGeometry, radiusOf } from '../src/contour.js';
import { defaults } from '../src/liquid-glass.js';

// Plot in nominal-radius units so the 45 degree intercept stays fixed.
function arc({ span, power }) {
  let d = 'M99 0';
  for (let i = 0; i <= 200; i++) {
    const theta = (i * Math.PI) / 400;
    const x = span * (1 - Math.sin(theta) ** (2 / power));
    const y = span * (1 - Math.cos(theta) ** (2 / power));
    d += ' L' + x.toFixed(3) + ' ' + y.toFixed(3);
  }
  return d + ' L0 99';
}
export function relativeCurvature(x, { power: p, span: s }, radius) {
  if (x > s) return 0;
  const a = (s - x) / s,
    b = Math.max(0, 1 - a ** p) ** (1 / p);
  const k = ((p - 1) * (a * b) ** (p - 2)) / (s * (a ** (2 * p - 2) + b ** (2 * p - 2)) ** 1.5);
  return k * radius;
}
function plot(shape) {
  let d = 'M0 96';
  for (let i = 0; i <= 400; i++) {
    const x = 96 - ((96 - 42 * (1 - Math.SQRT1_2)) * i) / 400;
    d += ' L' + i / 4 + ' ' + (96 - 42 * relativeCurvature(x, shape, 42)).toFixed(3);
  }
  return d;
}
export function cornerInspector(glass) {
  const $ = (s) => document.querySelector(s);
  const slider = $('#cornerSmoothing'),
    zoom = $('#curve-mix'),
    dialog = $('#curve-dialog');
  const baseline = cornerGeometry(200, 200, 42, 0);
  $('#curve-baseline').setAttribute('d', arc(baseline));
  $('#curve-step').setAttribute('d', plot(baseline));
  const render = () => {
    const [w, h] = glass.size;
    const nominal = radiusOf(glass.host, w, h);
    const { span, power } = glass.contour;
    const shape = { span: (span * 42) / nominal, power };
    $('#curve-focus').setAttribute('d', arc(shape));
    $('#curve-slope').setAttribute('d', plot(shape));
    $('#curve-first').setAttribute('cx', shape.span);
    $('#curve-last').setAttribute('cy', shape.span);
    $('#curve-stat').textContent =
      '名义半径 ' + nominal + ' px · 过渡宽度 ' + span.toFixed(1) + ' px · 指数 ' + power.toFixed(2);
    zoom.value = slider.value;
    const value = Math.round(+zoom.value * 100) + '%';
    zoom.style.setProperty('--pct', value);
    $('#curve-value').value = value;
  };
  const set = (value) => {
    slider.value = value;
    slider.dispatchEvent(new Event('input'));
    render();
  };
  zoom.addEventListener('input', () => set(zoom.value));
  $('#curve-zero').onclick = () => set(0);
  $('#curve-default').onclick = () => set(defaults.cornerSmoothing);
  $('#inspect-corner').onclick = () => {
    render();
    dialog.showModal();
  };
  $('#curve-close').onclick = () => dialog.close();
}
