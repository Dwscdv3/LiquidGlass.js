// Each entry maps a live example to its primary control.
export const sections = [
  {
    key: 'menus',
    title: '按钮与菜单',
    items: [
      ['buttons', '按钮', 'button'],
      ['menus', '操作菜单', 'menu'],
      ['group', '按钮融合', 'group'],
      ['context-menus', '上下文菜单', 'context'],
      ['pop-up-buttons', '选项菜单', 'picker'],
      ['pull-down-buttons', '下拉菜单', 'menu'],
    ],
  },
  {
    key: 'selection',
    title: '滑动与选择',
    items: [
      ['sliders', '滑动条', 'slider'],
      ['toggles', '开关', 'switch'],
      ['segmented-controls', '分段选择器', 'segment'],
      ['calendar', '日期选择器', 'date'],
      ['color-wells', '颜色选择器', 'color'],
    ],
  },
  {
    key: 'navigation',
    title: '导航与搜索',
    items: [
      ['tab-bars', '标签栏', 'tabs'],
      ['search-fields', '搜索框', 'search'],
      ['text-fields', '文本输入', 'caret'],
      ['navigation-bar', '导航栏', 'navigation'],
      ['toolbars', '工具栏', 'toolbar'],
      ['scroll-edges', '顶栏渐变', 'edge'],
      ['auto-toolbar', '收起与搜索', 'tabbar'],
    ],
  },
  {
    key: 'presentation',
    title: '弹窗与面板',
    items: [
      ['panels', '玻璃面板', 'panel'],
      ['sheets', '底部面板', 'sheet'],
      ['alerts', '提醒弹窗', 'alert'],
      ['popovers', '气泡弹窗', 'popover'],
      ['confirmation', '操作确认', 'confirmation'],
      ['image-views', '照片查看器', 'photos'],
    ],
  },
];
export const topics = sections.flatMap((section) =>
  section.items.map(([slug, name, control]) => ({
    slug,
    name,
    control,
    category: section.key,
  }))
);
