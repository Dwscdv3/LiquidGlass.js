import samples from '../test/phone-scale.json' with { type: 'json' };
import { GlassButton, GlassSearch } from '../src/liquid-glass.js';
import { heldCaption, pressCandidates } from './scale-models.js';

const num = (n) => String(+n.toFixed(2));
const size = (w, h) => num(w) + ' × ' + num(h);
export function initScale() {
  const $ = (id) => document.getElementById(id);
  const dots = samples.dots.find((row) => row[0] === 3000)[2] / samples.dots[0][2];
  const caption = heldCaption(samples.text);
  $('roundGain').textContent = num(44 * (dots - 1));
  $('captionGain').textContent = caption.median.toFixed(2);
  $('captionRange').textContent = caption.lo.toFixed(2) + '–' + caption.hi.toFixed(2);
  $('captionCount').textContent = caption.count;
  const rail = $('liftStage'),
    rack = $('liftRack'),
    long = $('liftLong'),
    short = $('liftShort');
  const choice = Array.from($('liftExamples').querySelectorAll('button'));
  const button = new GlassButton($('liftButton'), { theme: 'dark', styled: false });
  const search = new GlassSearch($('liftSearch'), { theme: 'dark' });
  const glyph = button.label.firstElementChild;
  const label = document.createTextNode('编辑菜单');
  let w, h, current;
  const now = () => {
    const m = current?.glass.face;
    const reading = size(w * (m?.[0] ?? 1), h * (m?.[3] ?? 1));
    if ($('liftNow').textContent !== reading) $('liftNow').textContent = reading;
  };
  function fit() {
    const ratio = Math.min(1, (rail.clientWidth - 40) / (w + 16));
    rack.style.transform = ratio < 1 ? 'scale(' + ratio + ')' : '';
    $('liftZoom').textContent = ratio < 1 ? '预览 ' + Math.round(ratio * 100) + '%' : '原尺寸';
  }
  function render() {
    w = long.valueAsNumber;
    short.max = Math.min(w, 80);
    h = short.valueAsNumber;
    const field = w >= 180;
    current = field ? search : button;
    button.host.hidden = field;
    search.shell.hidden = !field;
    const content = w < 102 ? glyph : label;
    if (button.label.firstChild !== content) button.label.replaceChildren(content);
    const measured = choice.some((el) => +el.dataset.width === w && w < 180 && h === 44);
    for (const b of choice) b.setAttribute('aria-pressed', String(+b.dataset.width === w && h === 44));
    rack.style.width = w + 'px';
    rack.style.height = h + 'px';
    $('liftWidth').textContent = w + ' pt';
    $('liftHeight').textContent = h + ' pt';
    $('liftOrigin').textContent = measured ? '录屏参照' : '模型推算';
    for (const [row, scale] of Object.entries(pressCandidates(w, h))) {
      $(row + 'Factor').textContent = '+' + num((scale - 1) * 100) + '%';
      $(row + 'Size').textContent = size(w * scale, h * scale);
    }
    fit();
    now();
  }
  for (const b of choice)
    b.onclick = () => {
      long.value = b.dataset.width;
      short.value = 44;
      render();
    };
  long.oninput = short.oninput = render;
  render();
  for (const control of [button, search]) control.glass.onMotion = now;
  new ResizeObserver(fit).observe(rail);
}
