import { sample } from './phone-toolbar.js';
import { selectorCurve } from './phone-droplet.js';
import { smooth } from '../src/trajectory.js';
import { clamp } from '../src/optics.js';

const topics = [
  ['晚风电台', '随时收听自然和人声', '#ae73c7'],
  ['旅途剪辑', '为沿途风景配上声音', '#ed1436'],
  ['浮光相机', '捕捉今天的光影', '#ff892c'],
  ['拼贴画报', '设计海报与相册', '#f21b3d'],
  ['骑行路线', '发现沿途的故事', '#3c9b72'],
  ['日日天气', '山间的云和雨', '#3275d9'],
  ['微光笔记', '随手记下灵感', '#c67744'],
  ['山海之间', '收集旅途中的颜色', '#4283c4'],
];
export function appExample(root, bar) {
  const rail = bar.tabs,
    feed = root.querySelector('.appFeed'),
    list = feed.querySelector('ul');
  const h = root.querySelector('h1');
  const field = bar.field;
  topics.forEach(([name, text, color]) => {
    const row = document.createElement('li');
    row.style.setProperty('--art', color);
    const icon = document.createElement('i');
    icon.textContent = name[0];
    const label = document.createElement('span');
    const subtitle = document.createElement('em');
    subtitle.textContent = text;
    label.append(name, subtitle);
    const get = document.createElement('button');
    get.type = 'button';
    get.textContent = '获取';
    get.onclick = () => {
      get.textContent = get.textContent === '获取' ? '已添加' : '获取';
    };
    row.append(icon, label, get);
    list.append(row);
  });
  function filter() {
    const query = field.value.trim();
    for (const row of list.children) row.hidden = !row.textContent.includes(query);
    if (query) feed.scrollTop = list.offsetTop;
    else feed.scrollTop = 0;
  }
  field.oninput = filter;
  bar.host.addEventListener('glassselect', (e) => {
    const i = e.detail.index;
    h.textContent = ['Today', '游戏', 'App'][i];
    root.querySelector('h2').textContent = [
      '打开今天的灵感',
      '一起开始海岛冒险',
      '沿着海岸，记录每一刻',
    ][i];
    feed.scrollTop = 0;
  });
  function stop() {
    cancelAnimationFrame(rail.frame);
    rail.frame = 0;
    rail.holdUntil = 0;
    rail.needsLift = false;
    rail.pressure.reset();
    rail.flex.state.reset();
    rail.droplet.reset();
    rail.position.reset(rail.selected);
    rail.mark(rail.selected);
    rail.paint();
  }
  function prepare() {
    if (bar.searching) bar.search(false);
    stop();
    h.textContent = 'App';
    root.querySelector('h2').textContent = '沿着海岸，记录每一刻';
    field.value = '';
    filter();
    bar.setCompact(false);
    bar.refresh();
  }
  function seek(t, trace) {
    const tick = t * 600;
    const down = smooth(3580, 3658, tick) * (1 - smooth(11418, 11520, tick));
    const center = sample(trace, tick) / 3;
    // Original bounding box of the dark rail, with a 3x backing scale.
    // Drive the selector from measured positions, including endpoint give.
    rail.flex.state.pressure.reset(down);
    // Use the observed centre on both axes. Only the centre is input:
    // the spring predicts the height and refraction supplies both edges.
    const centerY = (sample(trace, tick, 2) + sample(trace, tick, 3) + 1) / 2;
    const travel = rail.flex.amount * rail.flex.size.height;
    rail.flex.state.y.reset(((centerY - 120) * down) / (3 * travel));
    rail.pressure.reset(down);
    const a = rail.flex.matrix[0];
    const raw = 1 + (center - 458 / 3) / (a * rail.pitch);
    const x = down * raw + (1 - down) * 2;
    rail.position.reset(x);
    const curve = selectorCurve(trace);
    rail.droplet.reset(sample(curve, tick), sample(curve, tick, 2));
    rail.mark((rail.selected = clamp(Math.round(x), 0, 2)));
    rail.paint();
  }
  return { stop, prepare, seek };
}
