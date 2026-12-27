import { barMarkup } from './bar.js';
import { landscapes } from './landscapes.js';
// All example strings are static, trusted HTML. User input is only ever
// written to form values or textContent.
const buttons = (names, attrs = '') =>
  names.map((label) => `<button type="button" ${attrs}>${label}</button>`).join('');
const action = (label, attrs = '') =>
  `<button type="button" class="lg-action" ${attrs}>${label}</button>`;
const text = (label, attrs = '') =>
  `<input data-lg="caret" class="lg-text" aria-label="${label}" placeholder="${label}" ${attrs}>`;
const reply = (msg = '') => `<output class="case-report" aria-live="polite">${msg}</output>`;
const row = (...items) => `<div class="case-row">${items.join('')}</div>`;
const select = (values, attrs) =>
  `<select ${attrs}>${values.map((name) => `<option>${name}</option>`).join('')}</select>`;
const segment = (values, attrs = '') => `<div data-lg="segment" ${attrs}>${buttons(values)}</div>`;
const dateTitles = ['周六相册', '海边散步', '山间小路', '六月来信'];
const sw = (name, attrs = '') =>
  `<label class="case-row"><span>${name}</span><input type="checkbox" data-lg="switch" ${attrs}></label>`;
const speaker = (loud) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h3l5-4c.6-.5 1.5-.1 1.5.7v14.6c0 .8-.9 1.2-1.5.7l-5-4H3a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 3 8Z"/>${loud ? '<path d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>' : ''}</svg>`;
const slider = (name, attrs = '') =>
  `<input type="range" data-lg="slider" aria-label="${name}" ${attrs}>`;
const menu = (key, title, content, attrs = '', type = 'menu') =>
  `<button id="launch-${key}" data-lg="${type}" aria-controls="options-${key}" ${attrs}>${title}</button><div hidden id="options-${key}">${content}</div>`;
const dismiss = (label = '完成', value = 'done', attrs = '') =>
  `<button type="button" data-lg-dismiss="${value}" ${attrs}>${label}</button>`;
const surface = (key, title, body, kind, heading = title) =>
  `<button type="button" data-lg="button" data-lg-open="sheet-${key}">${title}</button><dialog data-lg="${kind}"${kind === 'sheet' ? ' data-lg-edge="gradient"' : ''} id="sheet-${key}" aria-labelledby="heading-${key}">${heading ? `<h2 id="heading-${key}">${heading}</h2>` : ''}${body}</dialog>`;
const thumb = (index, label = '') => `<span class="case-thumb art-${index % 4}">${label}</span>`;
const albumRows = () => dateTitles.map((n, i) => `<li>${thumb(i)}<span>${n}</span></li>`).join('');

// Keep image data out of sample code, including in the single-file build.
const photo = (i) => `<img class="lg-figure" data-landscape="${i}" alt="${landscapes[i].alt}">`;
const shore = `<span class="case-cover">${photo(1)}<span>海边散步</span></span>`;
function navigation(icon) {
  const next = icon('next');
  const rows = landscapes.map(
    ({ title }, i) => `<button data-lg-push="photo-${i}">${photo(i)}${title}${next}</button>`
  );
  const detail = landscapes.map(
    ({ title }, i) =>
      `<section hidden data-lg-scene="photo-${i}" data-title="${title}">${photo(i)}</section>`
  );
  const favorite = (name, label) =>
    `<div data-lg-tools="${name}" hidden><button type="button" data-demo="favorite" aria-pressed="false" aria-label="收藏${label}">${icon('heart')}</button></div>`;
  return `<div data-lg="navigation" data-lg-edge="gradient">
    <div data-lg-toolbar role="toolbar" aria-label="图库操作">
      <div data-lg-tools="root"><button type="button" data-lg-push="photo-0" aria-label="最近的照片">${icon('clock')}</button></div>
      ${favorite('album', '相册')}
      ${landscapes.map(({ title }, i) => favorite('photo-' + i, title)).join('')}
    </div>
    <section data-lg-scene="root" data-title="图库">
      <button class="case-cover" data-lg-push="album">${photo(0)}<span>旅途剪影 ${next}</span></button>
    </section>
    <section hidden data-lg-scene="album" data-title="旅途剪影">
      <div class="lg-rows">${rows.join('')}</div>
    </section>
    ${detail.join('')}
  </div>`;
}
export function examples(icon) {
  const heart = icon('heart'),
    clock = icon('clock'),
    folders = icon('folders');
  const tabs = `<div class="lg-tabs" data-lg="tabs" aria-label="浏览"><button>${clock}最近</button><button>${heart}收藏</button><button>${folders}相册</button></div>`;
  const date = '2026-06-11';
  return {
    buttons:
      row(
        '<button data-lg="button" data-primary data-demo="save">保存</button>',
        `<button data-lg="button" data-demo="favorite" aria-pressed="false">${heart} 喜欢</button>`
      ) + reply('按住后向四周拉伸，松开复原。'),
    'context-menus':
      menu(
        'context',
        shore,
        buttons(['收藏', '打开相册', '显示信息']),
        'class="case-context" data-lg-preview="case-preview"',
        'context'
      ) +
      `<div hidden id="case-preview">${shore}</div>` +
      reply('右键、长按或按 Shift + F10 预览。'),
    menus:
      row(
        `<button type="button" class="lg-button" data-lg="menu" data-lg-icon id="menu-source" aria-controls="profile-actions" aria-label="个人菜单">${icon('user')}</button>
        <div id="profile-actions" hidden>
          <button>${clock}最近查看</button>
          <button>${folders}我的相册</button>
          <button>${heart}个人收藏</button>
          <button>${icon('downloads')}离线下载</button>
        </div>`,
        menu(
          'actions',
          '相册选项',
          `<button>${folders}移到相册</button><button>${heart}收藏</button><hr><button disabled>已同步</button><button data-destructive>移除</button>`
        ),
        `<button type="button" class="lg-button" data-lg="menu" data-lg-icon id="menu-more" aria-controls="extra-actions" aria-label="更多操作">${icon('more')}</button>
        <div id="extra-actions" hidden>
          <button>${heart}加入收藏</button>
          <button data-lg-submenu="choose-album">${folders}移入相册</button>
          <div id="choose-album" hidden>
            <button data-lg-back>相册</button>
            <button>${folders}海边散步</button>
            <button>${folders}山间小路</button>
            <button>${folders}六月来信</button>
            <button>${folders}日常</button>
          </div>
          <hr><button data-destructive>移出列表</button>
        </div>`
      ) + reply('按住滑向菜单项，松开选择。'),
    'pop-up-buttons':
      select(['原始时间', '最近修改', '按名称'], 'data-lg="picker" aria-label="排序方式"') +
      reply('选择排序方式，按钮显示当前选项。'),
    'pull-down-buttons':
      menu('pull', '新建 ' + icon('down'), buttons(['新建相册', '新建文件夹', '新建笔记'])) +
      reply('选择一项操作，按钮保留「新建」。'),
    toolbars:
      `<div class="case-scene art-1"><div role="toolbar" data-lg="toolbar" aria-label="相片操作">
        <div data-lg-tools="album"><button data-demo="favorite" aria-label="收藏" aria-pressed="false">${heart}</button><button data-demo="tools">编辑</button></div>
        <div data-lg-tools="edit" hidden><button id="launch-tools" data-lg="menu" class="lg-button" aria-controls="options-tools" aria-label="更多">${icon('more')}</button></div>
      </div><div hidden id="options-tools">${buttons(['分享', '复制', '移到相册'])}</div></div>` +
      row(action('切换工具栏', 'data-demo="tools"')) +
      reply('点「编辑」合并按钮。工具栏也可放在导航栏内。'),

    'color-wells':
      row(
        '<label for="demo-ink">标记颜色</label>',
        '<input id="demo-ink" type="color" data-lg="color" data-lg-edge="gradient" data-lg-opacity="demo-opacity" aria-label="标记颜色" value="#007aff"><input type="range" id="demo-opacity" aria-label="不透明度" value="100" min="0" max="100">'
      ) + reply('#007aff'),
    'segmented-controls':
      segment(['天', '月', '年'], 'aria-label="时间刻度"') +
      reply('按住左右滑动，观察文字经过水滴边缘。'),
    sliders:
      row('音量', '<output data-value>65%</output>') +
      `<div class="lg-slider-row">${speaker(false)}${slider('音量', 'value="65"')}${speaker(true)}</div>` +
      reply('拖到两端后继续拉伸，松开回弹。'),
    toggles: sw('自动播放', 'checked') + sw('按日期分组') + reply('轻点或拖到另一端，松开切换。'),
    'search-fields':
      '<input data-lg="search" data-lg-caret type="search" placeholder="搜索相册" aria-label="搜索相册">' +
      `<ul class="lg-rows">${albumRows()}</ul>` +
      reply('4 个相册'),
    'text-fields':
      text('日记标题', 'data-lg-clear value="湖畔夜色"') +
      '<textarea data-lg="caret" rows="3" aria-label="编辑日记">湖面映着今夜的月光。</textarea>' +
      reply('点按移动光标，拖动选取文字。'),
    'tab-bars': tabs + reply('切换标签，或拖动水滴经过图标。'),

    panels:
      `<div class="case-panel-scene">
        <aside data-lg="panel" aria-labelledby="panel-scene-title">
          <strong id="panel-scene-title">山湖光影</strong>
          ${sw('夜景')}
        </aside>
      </div>` + reply('切换夜景，观察面板边缘映出的颜色。'),
    alerts:
      surface(
        'delete',
        '移除相册',
        `<p>照片会保留在图库中。</p><div class="lg-actions">${dismiss('取消', 'cancel')}${dismiss('移除', 'remove', 'data-destructive')}</div>`,
        'alert',
        '移除这个相册？'
      ) + reply('按住面板并移动，观察光照变化。'),
    popovers:
      menu(
        'info',
        '照片信息',
        `<div class="case-popover"><strong>海边散步</strong><p>2026 年 6 月 11 日<br>4032 × 3024</p>${action('完成', 'data-lg-dismiss')}</div>`,
        '',
        'popover'
      ) + reply('轻点按钮查看照片信息。'),
    sheets:
      surface(
        'edit',
        '编辑相册',
        `<form method="dialog" class="lg-ui case-album">
    <div class="lg-sheet-header">
      <button type="button" aria-label="取消" data-lg="button" data-lg-icon="close" data-lg-dismiss="cancel"></button>
      <h2 id="heading-edit">编辑相册</h2>
      <button value="save" aria-label="保存" data-lg="button" data-lg-icon="done" data-primary></button>
    </div>
    <fieldset><legend>封面</legend><div class="case-covers">${dateTitles.map((title, i) => `<label><input type="radio" name="cover" value="${title}" ${i === 2 ? 'checked' : ''} aria-label="${title}">${thumb(i)}</label>`).join('')}</div></fieldset>
    <label>相册名称${text('相册名', 'data-lg-clear required value="山间小路"')}</label>
    <label>备注<textarea data-lg="caret" rows="3" placeholder="补充说明"></textarea></label>
    <h3>显示选项</h3>
    ${sw('显示拍摄地点', 'checked')}${sw('自动播放视频')}${sw('显示日期', 'checked')}
    <p>上拉手柄展开面板，向下拖动收起。</p>
    </form>`,
        'sheet',
        ''
      ) + reply('拖动手柄调整高度，向下滑动关闭。'),
    calendar:
      `<input type="date" data-lg="date" aria-label="拍摄日期" value="${date}">` +
      reply('点按日期，或用方向键切换。'),
    'image-views':
      `<div class="case-photos" data-lg="photos">${landscapes.map(({ title }, i) => `<button data-lg-photo aria-label="查看${title}">${photo(i)}</button>`).join('')}</div>` +
      reply('点开照片，左右切换，双击缩放。向下滑动回到原图。'),
    'scroll-edges':
      `<div class="case-edge" data-lg-theme="dark">
        <div id="edge-feed" data-lg="scroll" data-lg-header="edge-bar" data-lg-edge="gradient" tabindex="0" role="region" aria-label="风景照片">${landscapes.map((_, i) => photo(i)).join('')}</div>
        <header id="edge-bar">
          <button type="button" data-lg="button" data-lg-icon="back" aria-label="上一张" data-step="-1"></button>
          <strong>${landscapes[0].title}</strong>
          <button type="button" data-lg="button" data-lg-icon="forward" aria-label="下一张" data-step="1"></button>
        </header>
      </div>
      <div class="case-edge-options">
        <label for="edge-blur">模糊</label>${slider('顶栏模糊', 'id="edge-blur" min="0" max="48" value="4"')}<output for="edge-blur">4 px</output>
        <label for="edge-dim">变暗</label>${slider('顶栏变暗', 'id="edge-dim" min="0" max="100" value="40"')}<output for="edge-dim">40%</output>
      </div>` + reply('滚动照片观察渐变。滑到最左可单独关闭。'),
    'navigation-bar': navigation(icon) + reply('进入相册，右侧工具随页面切换。向右滑动或按 Esc 返回。'),
    group:
      `<div data-lg="group" id="demo-merge"><button aria-pressed="true"><span data-glass-content>工具栏</span></button><button aria-label="切换融合"><span data-glass-content>＋</span></button></div>` +
      reply('点按加号，让两枚按钮分开或融合。'),
    confirmation:
      surface(
        'confirm',
        '应用修改',
        `<p>新设置会应用到所有相册。</p><div class="lg-actions">${dismiss('取消', 'cancel')}${dismiss('确认', 'confirm', 'data-primary')}</div>`,
        'confirmation',
        '确认修改？'
      ) + reply('打开确认框，试试按压两侧按钮。'),
    'auto-toolbar': barMarkup(icon) + reply('向下滚动收起。按住左侧图标滑选，或点右侧搜索。'),
  };
}
