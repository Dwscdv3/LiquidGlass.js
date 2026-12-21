import { barMarkup } from './bar.js';
// All example strings are static, trusted HTML. User input is only ever
// written to form values or textContent, including uploaded file names.
const buttons = (names, attrs = '') =>
  names.map((label) => `<button type="button" ${attrs}>${label}</button>`).join('');
const action = (label, attrs = '') =>
  `<button type="button" class="lg-action" ${attrs}>${label}</button>`;
const text = (label, attrs = '') =>
  `<input class="lg-text" aria-label="${label}" placeholder="${label}" ${attrs}>`;
const reply = (msg = '') => `<output class="case-report" aria-live="polite">${msg}</output>`;
const row = (...items) => `<div class="case-row">${items.join('')}</div>`;
const select = (values, attrs) =>
  `<select ${attrs}>${values.map((name) => `<option>${name}</option>`).join('')}</select>`;
const grid = (values, attrs = '') =>
  `<div class="lg-rows" data-lg="list" ${attrs}>${buttons(values)}</div>`;
const segment = (values, attrs = '') => `<div data-lg="segment" ${attrs}>${buttons(values)}</div>`;
const dateTitles = ['周六相册', '海边散步', '山间小路', '六月来信'];
const sw = (name, attrs = '') =>
  `<label class="case-row"><span>${name}</span><input type="checkbox" data-lg="switch" ${attrs}></label>`;
const slider = (name, attrs = '') =>
  `<input type="range" data-lg="slider" aria-label="${name}" ${attrs}>`;
const menu = (key, title, content, attrs = '', type = 'menu') =>
  `<button id="launch-${key}" data-lg="${type}" aria-controls="options-${key}" ${attrs}>${title}</button><div hidden id="options-${key}">${content}</div>`;
const dismiss = (label = '完成', value = 'done', attrs = '') =>
  `<button type="button" data-lg-dismiss="${value}" ${attrs}>${label}</button>`;
const surface = (key, title, body, kind, heading = title) =>
  `<button type="button" data-lg="button" data-lg-open="sheet-${key}">${title}</button><dialog data-lg="${kind}" id="sheet-${key}" aria-labelledby="heading-${key}"><h2 id="heading-${key}">${heading}</h2>${body}</dialog>`;
const categoryNames = ['相册', '收藏', '标签'];
const thumb = (index, label = '') => `<span class="case-thumb art-${index % 4}">${label}</span>`;
const albumRows = () => dateTitles.map((n, i) => `<li>${thumb(i)}<span>${n}</span></li>`).join('');
const pick = (title, n, x) =>
  `<div class="case-ring" role="meter" aria-label="${title}" aria-valuenow="${n}" aria-valuemin="0" aria-valuemax="100"><span class="lg-ring" aria-hidden="true" style="--value:${n / 100};--color:${x}"></span></div>`;
const statusButton = (label, code) => action(label, `data-demo="${code}"`);
const stepper = (attrs = '') =>
  `<input aria-label="数量" type="number" data-lg="stepper" min="1" max="9" step="1" value="3" ${attrs}>`;

export function examples(icon) {
  const heart = icon('heart'),
    clock = icon('clock'),
    folders = icon('folders');
  const tabs = `<div class="lg-tabs" data-lg="tabs" aria-label="浏览"><button>${clock}最近</button><button>${heart}收藏</button><button>${folders}相册</button></div>`;
  const date = '2026-06-11';
  return {
    'activity-views':
      surface(
        'share',
        '分享相册',
        `<p>海边散步 · 8 张照片</p><div class="lg-actions">${dismiss('复制标题', 'copy')}${dismiss('系统分享', 'share', 'data-primary')}</div>${dismiss('取消', 'cancel')}`,
        'activity',
        '分享'
      ) + reply('主动选择后才会调用系统分享。'),
    buttons:
      row(
        '<button data-lg="button" data-primary data-demo="save">保存</button>',
        `<button data-lg="button" data-demo="favorite" aria-pressed="false">${heart} 喜欢</button>`
      ) + reply('按住后向四周拉伸，松开复原。'),
    'context-menus':
      menu(
        'context',
        thumb(1, '海边散步'),
        buttons(['收藏', '打开相册', '显示信息']),
        'class="case-context" data-lg-preview="case-preview"',
        'context'
      ) +
      '<div hidden id="case-preview"><span class="case-thumb art-1">海边散步</span></div>' +
      reply('右键、长按或按 Shift + F10 预览。'),
    'dock-menus':
      menu(
        'dock',
        folders,
        `<small>最近打开</small>${buttons(['山间小路', '六月来信'])}<hr>${buttons(['新建窗口'])}`,
        'class="case-app" aria-label="文稿"'
      ) + reply('点图标查看最近打开的文稿。'),
    'edit-menus':
      '<textarea data-lg="edit" rows="3" aria-label="编辑日记">湖面映着今夜的月光。</textarea>' +
      reply('选中文字，或右键打开编辑菜单。'),
    'home-screen-quick-actions':
      menu(
        'home',
        clock,
        buttons(['查看今日', '添加日程', '搜索日历']),
        'class="case-app" aria-label="日历"',
        'context'
      ) + reply('右键或长按日历图标。'),
    menus:
      menu(
        'actions',
        '相册选项',
        `<button>${folders}移到相册</button><button>${heart}收藏</button><hr><button disabled>已同步</button><button data-destructive>移除</button>`
      ) + reply('方向键移动，Esc 收回。'),
    ornaments:
      `<div class="case-scene art-0"><div class="case-orbiter">${segment(['2D', '3D', '全景'])}</div></div>` +
      reply('切换浮动工具的视图模式。'),
    'pop-up-buttons':
      select(['原始时间', '最近修改', '按名称'], 'data-lg="picker" aria-label="排序方式"') +
      reply('当前选择显示在按钮里。'),
    'pull-down-buttons':
      menu('pull', '新建 ⌄', buttons(['新建相册', '新建文件夹', '新建笔记'])) +
      reply('选择操作后保留按钮原来的标题。'),
    'the-menu-bar':
      row(
        menu('file', '文件', buttons(['新建', '打开', '关闭'])),
        menu('view', '显示', buttons(['缩小', '放大', '实际大小']))
      ) + reply('在两个菜单间选择操作。'),
    toolbars:
      `<div class="case-scene art-1"><div role="toolbar" data-lg="toolbar" aria-label="相片操作">
        <div data-lg-tools="album"><button data-demo="favorite" aria-label="收藏" aria-pressed="false">${heart}</button><button data-demo="tools">编辑</button></div>
        <div data-lg-tools="edit" hidden><button id="launch-tools" data-lg="menu" class="lg-button" aria-controls="options-tools" aria-label="更多">${icon('more')}</button></div>
      </div><div hidden id="options-tools">${buttons(['分享', '复制', '移到相册'])}</div></div>` +
      row(statusButton('切换工具栏', 'tools')) +
      reply('点「编辑」合并按钮，打开更多菜单。再切换工具栏看它们分开。'),

    'color-wells':
      row(
        '<label for="demo-ink">标记颜色</label>',
        '<input id="demo-ink" type="color" data-lg="color" data-lg-opacity="demo-opacity" aria-label="标记颜色" value="#007aff"><input type="range" id="demo-opacity" aria-label="不透明度" value="100" min="0" max="100">'
      ) + reply('#007aff'),
    'combo-boxes':
      text('目的地', 'list="city-suggestions" value="上海"') +
      '<datalist id="city-suggestions"><option>上海</option><option>大阪</option><option>广州</option></datalist>' +
      reply('输入新地点或选择建议。'),
    'digit-entry-views':
      text('输入四位编号', 'inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="off"') +
      reply('支持粘贴和退格。'),
    'image-wells':
      '<label class="case-uploader"><span>选取一张本地图片</span><input aria-label="选取本地图片" type="file" accept="image/png,image/jpeg,image/webp,image/avif"><img hidden alt="本地预览"></label>' +
      reply('图片仅在本页显示。'),
    pickers:
      select(
        ['原片', '晨光', '胶片', '暖调', '冷调', '夜景', '黑白'],
        'id="filter-wheel" data-lg="wheel" aria-label="滤镜"'
      ) + reply('上下滚动选择滤镜。'),
    'segmented-controls':
      segment(['天', '月', '年'], 'aria-label="时间刻度"') + reply('按住镜片可以左右滑动。'),
    sliders: row('音量', '<output data-value>65%</output>') + slider('音量', 'value="65"'),
    steppers: row('相片份数', stepper()) + reply('最少 1 份，最多 9 份。'),
    'text-fields':
      `<label class="lg-label">相册名称</label>${text('输入名称', 'maxlength="24"')}` + reply('0 / 24'),
    toggles: sw('自动播放', 'checked') + sw('按日期分组') + reply('点按或拖动开关。'),
    'virtual-keyboards':
      text('页码', 'id="key-display" inputmode="numeric" maxlength="5"') +
      `<div class="lg-keypad">${buttons(['1', '2', '3', '4', '5', '6', '7', '8', '9', '清空', '0', '退格'])}</div>`,

    'path-controls':
      `<div class="case-path" data-lg="list" aria-label="文件路径">${buttons(['图库', '旅行', '六月'])}</div>` +
      reply('点路径跳转到上级。'),
    'search-fields':
      '<input data-lg="search" type="search" placeholder="搜索相册" aria-label="搜索相册">' +
      `<ul class="lg-rows">${albumRows()}</ul>` +
      reply('4 个相册'),
    sidebars:
      `<div data-lg="sidebar" class="case-sidebar" id="photo-side">
        <aside data-lg-side aria-label="照片分类">${grid(categoryNames, 'aria-label="侧边导航"')}</aside>
        <div data-lg-main class="case-scene art-1">
          <button data-lg-sidebar-toggle data-lg="button" aria-label="切换侧边栏"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="4" width="20" height="16" rx="4"/><path d="M9 4V20M5 8H6M5 11H6M5 14H6"/></svg></button>
        </div>
      </div>` + reply('切换侧栏，在相册、收藏和标签之间选择。'),
    'tab-bars': tabs + reply('这里保留正在查看的标签。'),
    'token-fields':
      '<input data-lg="tokens" aria-label="筛选标签" type="search" placeholder="输入后按回车">' +
      reply('退格键可移除上一个标签。'),

    'action-sheets':
      surface(
        'operations',
        '照片操作',
        `<div class="lg-actions">${dismiss('添加到相册', 'add')}${dismiss('设为封面', 'cover')}${dismiss('删除照片', 'delete', 'data-destructive')}${dismiss('取消', 'cancel')}</div>`,
        'actions',
        '海边散步 · 1 张照片'
      ) + reply('操作表从屏幕底部升起。'),
    alerts:
      surface(
        'delete',
        '移除相册',
        `<p>照片会保留在图库中。</p><div class="lg-actions">${dismiss('取消', 'cancel')}${dismiss('移除', 'remove', 'data-destructive')}</div>`,
        'alert',
        '移除这个相册？'
      ) + reply(),
    'page-controls':
      `<div data-lg="pages">${dateTitles.map((name, i) => thumb(i, name)).join('')}</div>` +
      reply('左右滑动或点页码。'),
    panels:
      surface(
        'panel',
        '打开检查器',
        `<p>照片信息</p><div class="lg-ui">${sw('保留拍摄地点', 'checked')}${slider('曝光', 'value="45"')}</div>${dismiss()}`,
        'panel',
        '检查器'
      ) + reply(),
    popovers: menu(
      'info',
      '照片信息',
      `<div class="case-popover"><strong>海边散步</strong><p>2026 年 6 月 11 日<br>4032 × 3024</p>${action('完成', 'data-lg-dismiss')}</div>`,
      '',
      'popover'
    ),
    'scroll-views':
      `<ol class="lg-rows lg-scroll">${albumRows()}${albumRows()}</ol>` +
      reply('纵向滚动，滚到边缘不会带动外层。'),
    sheets:
      surface(
        'edit',
        '编辑相册',
        `<form method="dialog" class="lg-ui case-album">
    <div class="album-ops">
      <button type="button" aria-label="取消" data-lg-dismiss="cancel"><svg viewBox="0 0 24 24"><path d="M5 5l14 14M5 19 19 5"/></svg></button>
      <button value="save" aria-label="保存" data-primary><svg viewBox="0 0 24 24"><path d="m4 12 5 5L20 6"/></svg></button>
    </div>
    <fieldset><legend>封面</legend><div class="case-covers">${dateTitles.map((title, i) => `<label><input type="radio" name="cover" value="${title}" ${i === 2 ? 'checked' : ''} aria-label="${title}">${thumb(i)}</label>`).join('')}</div></fieldset>
    <label>相册名称${text('相册名', 'required value="山间小路"')}</label>
    <label>备注<textarea rows="3" placeholder="补充说明"></textarea></label>
    <h3>显示选项</h3>
    ${sw('显示拍摄地点', 'checked')}${sw('自动播放视频')}${sw('显示日期', 'checked')}
    <p>上拉手柄展开面板，向下拖动收起。</p>
    </form>`,
        'sheet'
      ) + reply('拖动手柄调整高度，或下甩关闭。'),
    windows:
      surface(
        'preview',
        '预览窗口',
        `<div class="case-scene art-2"></div><p>这是页面内部的独立窗口。</p>${dismiss('关闭')}`,
        'window',
        '六月来信'
      ) + reply(),
    calendar:
      `<input type="date" data-lg="date" aria-label="拍摄日期" value="${date}">` +
      reply('按方向键切换日期。'),
    time:
      row(
        select(
          Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')),
          'data-lg="wheel" aria-label="小时"'
        ),
        '<strong>∶</strong>',
        select(
          Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0')),
          'data-lg="wheel" aria-label="分钟"'
        )
      ) + reply('分别滚动小时和分钟。'),
    boxes: `<fieldset class="lg-tile"><legend class="lg-label">播放</legend>${sw('循环播放')}${sw('自动切换', 'checked')}</fieldset>`,
    collections:
      `<div class="lg-grid case-collection" data-lg="list" id="thumb-grid">${dateTitles.map((name, i) => `<button aria-label="${name}">${thumb(i)}</button>`).join('')}</div>` +
      reply('选择一张封面。'),
    'column-views':
      `<div class="case-split">${grid(['街景', '自然'], 'aria-label="分类"')}<div class="lg-rows" data-lg="list" aria-label="地点">${buttons(['雨天', '夜光'])}</div></div>` +
      reply('选择类别查看下一列。'),
    'disclosure-controls':
      '<details class="lg-disclosure"><summary>拍摄信息</summary><p>广角镜头 · 26 mm · ƒ/1.8</p></details><details class="lg-disclosure"><summary>文件信息</summary><p>4032 × 3024 · 4.6 MB</p></details>',
    labels: `<div class="case-labels">${folders}<span><strong>我的相册</strong><small class="lg-caption">最近更新于周六</small></span><span class="lg-badge">8</span></div>`,
    'lists-and-tables':
      '<table class="lg-table"><thead><tr><th>文件</th><th><button data-sort>大小 ↕</button></th></tr></thead><tbody><tr><td>相片</td><td>4 MB</td></tr><tr><td>速写</td><td>1 MB</td></tr><tr><td>录屏</td><td>8 MB</td></tr></tbody></table>' +
      reply('点列名排序。'),
    lockups:
      `<button class="case-lockup" data-demo="expand" aria-expanded="false">${thumb(0)}<span>六月来信<small class="lg-caption">12 张照片 · 周日</small></span></button>` +
      reply('点封面查看详细信息。'),
    'outline-views':
      '<details open class="lg-disclosure"><summary>所有相册</summary><details class="lg-disclosure"><summary>旅行</summary><p>街角，日落，山间小路</p></details><details class="lg-disclosure"><summary>家人</summary><p>冬至，团圆</p></details></details>',
    'split-views': `<div class="case-split">${grid(['日落', '海滩', '晚霞'], 'aria-label="风景"')}${thumb(0)}</div>`,
    'tab-views':
      '<div data-lg="segment" aria-label="内容类型"><button aria-controls="pane-a">照片</button><button aria-controls="pane-b">文稿</button></div><div id="pane-a" class="case-scene art-2"></div><div id="pane-b" hidden><p>夏日随笔</p><p class="lg-caption">日落以后，海面像一块温润的玻璃。</p></div>',

    charts:
      `<div class="case-chart" data-lg="list" aria-label="七日新增作品">${[12, 5, 17, 23, 14, 20, 18].map((n, i) => `<button data-count="${n}" aria-label="周${'一二三四五六日'[i]} ${n} 件"><i style="height:${n * 4}px"></i>${'一二三四五六日'[i]}</button>`).join('')}</div>` +
      reply('点选柱形查看数量。'),
    'image-views':
      `<button data-lg="photos" data-lg-photo aria-label="放大图像"><img class="lg-figure" alt="彩色流光"></button>` +
      reply('轻点打开，双击缩放，上下滑动返回。'),
    'text-views':
      '<textarea aria-label="日记" rows="4" maxlength="120">今天的天空很干净。沿河散步的时候，看见晚霞倒映在水里。</textarea>' +
      reply('可编辑，也可以选择文字。'),
    'web-views':
      '<iframe class="lg-figure" title="内嵌诗笺" sandbox srcdoc="<!doctype html><meta charset=utf-8><style>body{color-scheme:light dark;background:light-dark(#e9f1fd,#151c2a);color:light-dark(#223657,#e2efff);padding:19px;font:15px/1.6 sans-serif}summary{cursor:pointer}</style><details><summary>打开今日短笺</summary>海风吹来，玻璃上映着云。</details>"></iframe>' +
      reply('使用受限的本地 iframe。'),

    'activity-rings':
      `<div class="case-rings">${pick('活动', 83, '#ff315e')}${pick('锻炼', 64, '#98c920')}${pick('站立', 46, '#08bade')}</div>` +
      slider('活动目标', 'value="83"') +
      reply('拖动滑块调整外圈。'),
    gauges:
      row(pick('存储用量', 58, '#09b9a2'), '<output data-value>58%</output>') +
      slider('存储用量', 'value="58"'),
    'progress-indicators':
      row(
        '<span class="lg-spinner" role="status" aria-label="正在处理"></span>',
        '<output data-value>40%</output>'
      ) +
      '<progress max="100" value="40" aria-label="进度"></progress>' +
      action('继续', 'data-demo="progress"'),
    'rating-indicators':
      '<input type="range" data-lg="rating" value="3" min="0" max="5" aria-label="星级">' +
      reply('点选星级或使用方向键。'),

    'app-shortcuts':
      statusButton('新建备忘', 'shortcut') +
      '<textarea hidden aria-label="新建备忘" placeholder="记下想法"></textarea>' +
      reply('仅在当前页面创建草稿。'),
    complications: row(pick('专注', 70, '#faab21'), statusButton('调整目标', 'goal')) + reply('70%'),
    controls: sw('阅读模式') + reply('仅改变本卡片的外观。'),
    'live-activities':
      `<div class="lg-tile case-live">${row('取件进度', '<output>打包</output>')}<progress aria-label="取件进度" max="3" value="1"></progress></div>` +
      statusButton('更新状态', 'live'),
    notifications: `<div data-lg="notice" id="inline-notice"><span data-lg-message>已整理 8 张照片</span><button data-lg-dismiss aria-label="关闭">×</button></div>${action('显示通知', 'data-lg-open="inline-notice"')}`,
    snippets:
      `<div class="lg-tile case-snippet"><strong>返回工作室</strong><p>预计 18 分钟</p>${statusButton('查看路线', 'route')}</div>` +
      reply(),
    'status-bars': `<div class="case-status" aria-label="模拟状态栏"><time>9:41</time><span>▂▄▆ 　5G　▰</span></div>${statusButton('切换飞行模式示例', 'air')}`,
    'top-shelf':
      `<div class="case-shelf" data-lg="pages">${dateTitles.map((name, i) => thumb(i, name)).join('')}</div>` +
      reply('切换推荐内容。'),
    'watch-faces': `<div class="case-clock"><time>09:41</time><small>周六 20 日</small></div>${statusButton('更换表盘色彩', 'face')}`,
    widgets:
      `<div class="case-widget art-1"><strong>旅行清单</strong><label><input type="checkbox"> 充电线</label><label><input type="checkbox"> 钥匙</label></div>` +
      reply('完成 0 / 2 项'),

    'navigation-bar':
      `<div data-lg="navigation"><section data-lg-scene="root" data-title="图库">${action('查看相册', 'data-lg-push="album"')}</section><section hidden data-lg-scene="album" data-title="相册">${action('查看照片', 'data-lg-push="photo"')}</section><section hidden data-lg-scene="photo" data-title="照片">${thumb(0, '海边散步')}</section></div>` +
      reply('逐级进入，从内容区向右滑动、点左上角或按 Esc 返回。'),
    'refresh-control':
      `<ul data-lg="refresh" class="lg-rows lg-scroll" id="pull-list">${albumRows()}</ul>${statusButton('刷新', 'refresh')}` +
      reply('在顶部向下拉动列表。'),
    'activity-indicator': row(
      '<span class="lg-spinner" role="status" aria-label="正在加载"></span>',
      statusButton('暂停', 'pause')
    ),
    'empty-view':
      `<div class="lg-empty">${folders}<strong>这里还没有照片</strong><p>创建相册，开始整理照片。</p>${statusButton('新建相册', 'empty')}</div>` +
      reply(),
    badges: row('<span>未读消息 <span class="lg-badge">3</span></span>', stepper()),
    group:
      `<div class="case-scene art-2"><div data-lg="group" id="demo-merge"><button aria-pressed="true"><span data-glass-content>工具栏</span></button><button aria-label="切换融合"><span data-glass-content>＋</span></button></div></div>` +
      reply('点加号分开或合并。'),
    confirmation:
      surface(
        'confirm',
        '应用修改',
        `<p>新设置会应用到所有相册。</p><div class="lg-actions">${dismiss('取消', 'cancel')}${dismiss('确认', 'confirm', 'data-primary')}</div>`,
        'confirmation',
        '确认修改？'
      ) + reply(),
    'edit-list':
      grid(['生活', '人像', '旅行'], 'id="check-selection" aria-label="多选相册"') +
      reply('可同时选择多个项目。'),
    'auto-toolbar': barMarkup(icon) + reply('向下滚动收起。按住左侧图标滑选，或点右侧搜索。'),
  };
}
