const albums = [
  '潮间带',
  '山间小路',
  '日落之后',
  '树影',
  '春日来信',
  '海风',
  '晴空',
  '湖畔',
  '暮色',
  '周末',
  '蓝色海岸',
  '雪峰',
];
export function barControls(icon) {
  return `<div data-lg="tabbar">
    <div data-lg-accessory>
      <span class="mini-cover art-1"></span><strong>潮间带</strong>
      <button type="button" aria-label="收藏相册" aria-pressed="false">${icon('heart')}</button>
      <button type="button" aria-label="下一本相册"><svg viewBox="0 0 24 24"><path d="m7 4 9 8-9 8"/></svg></button>
    </div>
    <div data-lg-rail aria-label="选择视图">
      <button type="button">${icon('clock')}<span>最近</span></button>
      <button type="button">${icon('heart')}<span>收藏</span></button>
      <button type="button">${icon('folders')}<span>相册</span></button>
    </div>
    <input type="search" placeholder="搜索相册" aria-label="搜索相册">
  </div>`;
}
export function barMarkup(icon) {
  const covers = albums
    .map(
      (name, i) =>
        `<button type="button" class="art-${[1, 3, 2, 0, 2, 1, 0, 3, 0, 2, 1, 3][i]}" data-cover="${i}" data-lg-tone="${[1, 2, 5, 8, 9].includes(i) ? 'light' : 'dark'}"><span>${name}</span></button>`
    )
    .join('');
  return `<div class="picture-stream" data-lg-scroll-root>
  <div class="picture-grid">${covers}</div>
  <p hidden class="picture-empty">没有找到相册</p>
  ${barControls(icon)}
 </div>`;
}
export function bindBar(root, bar) {
  const feed = root.querySelector('.picture-stream');
  const find = feed.querySelector('input[type=search]');
  const row = feed.querySelector('[data-lg-accessory]');
  const title = row.querySelector('strong');
  const image = row.querySelector('.mini-cover');
  const [favorite, next] = row.querySelectorAll('button');
  const covers = Array.from(feed.querySelectorAll('[data-cover]'));
  const favorites = new Set([1, 3, 7, 9, 10]);
  let current = 0;
  const preview = (index) => {
    current = index;
    title.textContent = albums[current];
    image.className = 'mini-cover ' + covers[current].className;
    favorite.setAttribute('aria-pressed', String(favorites.has(index)));
  };
  const filter = () => {
    const query = bar.searching ? find.value.trim() : '';
    const visible = [];
    covers.forEach((node, i) => {
      node.hidden = !albums[i].includes(query) || (bar.selected === 1 && !favorites.has(i));
      node.style.order = bar.selected === 2 ? -i : i;
      if (!node.hidden) visible.push(i);
    });
    feed.querySelector('.picture-empty').hidden = visible.length > 0;
    feed.scrollTop = 0;
    if (visible.length) {
      if (bar.selected === 2) visible.reverse();
      preview(visible[0]);
    }
  };
  for (const [index, cover] of covers.entries()) cover.onclick = () => preview(index);
  favorite.onclick = () => {
    if (favorites.has(current)) favorites.delete(current);
    else favorites.add(current);
    if (bar.selected === 1) filter();
    preview(current);
  };
  next.onclick = () => {
    for (let offset = 1; offset <= covers.length; offset++) {
      const i = (current + offset * (bar.selected === 2 ? -1 : 1) + covers.length) % covers.length;
      if (!covers[i].hidden) {
        preview(i);
        break;
      }
    }
  };
  feed.addEventListener('glassselect', filter);
  feed.addEventListener('glasssearch', filter);
  find.addEventListener('input', filter);
}
