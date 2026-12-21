# 组件目录

在 [离线组件页](dist/LiquidGlass-components.html) 搜索中文名称或英文标识。下表的示例链接需要浏览器允许在本地文件地址中使用查询参数。也可以启动 `npm start`，访问 [本地组件库](http://127.0.0.1:4173/#components)。

目录按 [Apple 人机界面指南的组件分类](https://developer.apple.com/design/human-interface-guidelines/components) 整理了 64 个主题和 11 种常见组合。共有 75 项，其中网页组件 48 项，浏览器控件 2 项，系统接口可选 1 项，跨平台示例 13 项，页内模拟 11 项。这些数字统计演示用例。公共 API 共 28 个构造器，一个控件可以由多种网页元素和行为组合。

“网页组件”包括库提供的行为、原生 HTML 语义结构与样式组合。需要宿主逻辑的地方可以查看 [示例标记](demo/examples.js) 和 [交互代码](demo/catalog.js)。目录中的 `data-lg` 来自实际示例。CSS、HTML 或单独构造的控件无需为每项注册一个新类。

“浏览器控件”沿用浏览器或操作系统提供的界面。分享取决于 Web Share API，缺少支持时仍可在页面操作。“页内模拟”不安装系统小组件、不更改状态栏、不向设备推送通知。“跨平台示例”包含其他 Apple 平台的用法。没有逐个实现全部 UIKit 类、系统服务或原生辅助技术。

## 导出的构造器

`GlassButton`、`GlassCalendar`、`GlassCollapse`、`GlassColorWell`、`GlassDialog`、`GlassEditMenu`、`GlassGroup`、`GlassList`、`GlassMenu`、`GlassNavigation`、`GlassNotice`、`GlassPages`、`GlassPhotoViewer`、`GlassPicker`、`GlassRating`、`GlassRefresh`、`GlassScrollEdge`、`GlassSearch`、`GlassSegment`、`GlassSidebar`、`GlassSlider`、`GlassStepper`、`GlassSwitch`、`GlassTabBar`、`GlassTabs`、`GlassToolbar`、`GlassWheel`、`LiquidGlass`

构造参数、方法和事件见 [TypeScript 声明](src/liquid-glass.d.ts)。[接入示例](GUIDE.md) 中的按钮、二级菜单、表单和主题可以直接用于普通网页。

## 菜单与操作

| 示例 | 英文标识 | 范围 | 使用的 `data-lg` |
| --- | --- | --- | --- |
| [分享面板](dist/LiquidGlass-components.html?component=activity-views#components) | activity-views | 系统接口可选 | `button`、`activity` |
| [按钮](dist/LiquidGlass-components.html?component=buttons#components) | buttons | 网页组件 | `button` |
| [上下文菜单](dist/LiquidGlass-components.html?component=context-menus#components) | context-menus | 网页组件 | `context` |
| [程序坞菜单](dist/LiquidGlass-components.html?component=dock-menus#components) | dock-menus | 跨平台示例 | `menu` |
| [编辑菜单](dist/LiquidGlass-components.html?component=edit-menus#components) | edit-menus | 网页组件 | `edit` |
| [主屏幕快捷操作](dist/LiquidGlass-components.html?component=home-screen-quick-actions#components) | home-screen-quick-actions | 页内模拟 | `context` |
| [菜单](dist/LiquidGlass-components.html?component=menus#components) | menus | 网页组件 | `menu` |
| [悬浮工具](dist/LiquidGlass-components.html?component=ornaments#components) | ornaments | 跨平台示例 | `segment` |
| [弹出式选择按钮](dist/LiquidGlass-components.html?component=pop-up-buttons#components) | pop-up-buttons | 网页组件 | `picker` |
| [下拉操作按钮](dist/LiquidGlass-components.html?component=pull-down-buttons#components) | pull-down-buttons | 网页组件 | `menu` |
| [菜单栏](dist/LiquidGlass-components.html?component=the-menu-bar#components) | the-menu-bar | 跨平台示例 | `menu` |
| [工具栏](dist/LiquidGlass-components.html?component=toolbars#components) | toolbars | 网页组件 | `toolbar`、`menu` |

## 选择与输入

| 示例 | 英文标识 | 范围 | 使用的 `data-lg` |
| --- | --- | --- | --- |
| [颜色选择](dist/LiquidGlass-components.html?component=color-wells#components) | color-wells | 网页组件 | `color` |
| [组合框](dist/LiquidGlass-components.html?component=combo-boxes#components) | combo-boxes | 跨平台示例 | HTML 与样式 |
| [数字输入](dist/LiquidGlass-components.html?component=digit-entry-views#components) | digit-entry-views | 跨平台示例 | HTML 与样式 |
| [图片选择](dist/LiquidGlass-components.html?component=image-wells#components) | image-wells | 跨平台示例 | HTML 与样式 |
| [选择器](dist/LiquidGlass-components.html?component=pickers#components) | pickers | 网页组件 | `wheel` |
| [分段选择](dist/LiquidGlass-components.html?component=segmented-controls#components) | segmented-controls | 网页组件 | `segment` |
| [滑块](dist/LiquidGlass-components.html?component=sliders#components) | sliders | 网页组件 | `slider` |
| [步进器](dist/LiquidGlass-components.html?component=steppers#components) | steppers | 网页组件 | `stepper` |
| [文本框](dist/LiquidGlass-components.html?component=text-fields#components) | text-fields | 网页组件 | HTML 与样式 |
| [开关](dist/LiquidGlass-components.html?component=toggles#components) | toggles | 网页组件 | `switch` |
| [虚拟键盘](dist/LiquidGlass-components.html?component=virtual-keyboards#components) | virtual-keyboards | 浏览器控件 | HTML 与样式 |

## 导航与搜索

| 示例 | 英文标识 | 范围 | 使用的 `data-lg` |
| --- | --- | --- | --- |
| [路径控件](dist/LiquidGlass-components.html?component=path-controls#components) | path-controls | 跨平台示例 | `list` |
| [搜索框](dist/LiquidGlass-components.html?component=search-fields#components) | search-fields | 网页组件 | `search` |
| [侧边栏](dist/LiquidGlass-components.html?component=sidebars#components) | sidebars | 网页组件 | `sidebar`、`list`、`button` |
| [标签栏](dist/LiquidGlass-components.html?component=tab-bars#components) | tab-bars | 网页组件 | `tabs` |
| [词元输入框](dist/LiquidGlass-components.html?component=token-fields#components) | token-fields | 网页组件 | `tokens` |

## 呈现与反馈

| 示例 | 英文标识 | 范围 | 使用的 `data-lg` |
| --- | --- | --- | --- |
| [操作表](dist/LiquidGlass-components.html?component=action-sheets#components) | action-sheets | 网页组件 | `button`、`actions` |
| [提醒框](dist/LiquidGlass-components.html?component=alerts#components) | alerts | 网页组件 | `button`、`alert` |
| [分页控件](dist/LiquidGlass-components.html?component=page-controls#components) | page-controls | 网页组件 | `pages` |
| [工具面板](dist/LiquidGlass-components.html?component=panels#components) | panels | 跨平台示例 | `button`、`panel`、`switch`、`slider` |
| [气泡弹窗](dist/LiquidGlass-components.html?component=popovers#components) | popovers | 网页组件 | `popover` |
| [滚动视图](dist/LiquidGlass-components.html?component=scroll-views#components) | scroll-views | 网页组件 | HTML 与样式 |
| [底部面板](dist/LiquidGlass-components.html?component=sheets#components) | sheets | 网页组件 | `button`、`sheet`、`switch` |
| [窗口](dist/LiquidGlass-components.html?component=windows#components) | windows | 跨平台示例 | `button`、`window` |

## 布局与组织

| 示例 | 英文标识 | 范围 | 使用的 `data-lg` |
| --- | --- | --- | --- |
| [分组框](dist/LiquidGlass-components.html?component=boxes#components) | boxes | 网页组件 | `switch` |
| [集合视图](dist/LiquidGlass-components.html?component=collections#components) | collections | 网页组件 | `list` |
| [分栏浏览](dist/LiquidGlass-components.html?component=column-views#components) | column-views | 跨平台示例 | `list` |
| [展开控件](dist/LiquidGlass-components.html?component=disclosure-controls#components) | disclosure-controls | 网页组件 | HTML 与样式 |
| [文本标签](dist/LiquidGlass-components.html?component=labels#components) | labels | 网页组件 | HTML 与样式 |
| [列表与表格](dist/LiquidGlass-components.html?component=lists-and-tables#components) | lists-and-tables | 网页组件 | HTML 与样式 |
| [内容组合](dist/LiquidGlass-components.html?component=lockups#components) | lockups | 跨平台示例 | HTML 与样式 |
| [层级大纲](dist/LiquidGlass-components.html?component=outline-views#components) | outline-views | 跨平台示例 | HTML 与样式 |
| [分栏视图](dist/LiquidGlass-components.html?component=split-views#components) | split-views | 网页组件 | `list` |
| [标签页](dist/LiquidGlass-components.html?component=tab-views#components) | tab-views | 网页组件 | `segment` |

## 内容

| 示例 | 英文标识 | 范围 | 使用的 `data-lg` |
| --- | --- | --- | --- |
| [图表](dist/LiquidGlass-components.html?component=charts#components) | charts | 网页组件 | `list` |
| [图片视图](dist/LiquidGlass-components.html?component=image-views#components) | image-views | 网页组件 | `photos` |
| [文本视图](dist/LiquidGlass-components.html?component=text-views#components) | text-views | 网页组件 | HTML 与样式 |
| [网页视图](dist/LiquidGlass-components.html?component=web-views#components) | web-views | 浏览器控件 | HTML 与样式 |

## 状态

| 示例 | 英文标识 | 范围 | 使用的 `data-lg` |
| --- | --- | --- | --- |
| [健身圆环](dist/LiquidGlass-components.html?component=activity-rings#components) | activity-rings | 网页组件 | `slider` |
| [仪表](dist/LiquidGlass-components.html?component=gauges#components) | gauges | 网页组件 | `slider` |
| [进度指示器](dist/LiquidGlass-components.html?component=progress-indicators#components) | progress-indicators | 网页组件 | HTML 与样式 |
| [评分](dist/LiquidGlass-components.html?component=rating-indicators#components) | rating-indicators | 跨平台示例 | `rating` |

## 系统体验

| 示例 | 英文标识 | 范围 | 使用的 `data-lg` |
| --- | --- | --- | --- |
| [应用快捷指令](dist/LiquidGlass-components.html?component=app-shortcuts#components) | app-shortcuts | 页内模拟 | HTML 与样式 |
| [复杂功能](dist/LiquidGlass-components.html?component=complications#components) | complications | 页内模拟 | HTML 与样式 |
| [控制中心控件](dist/LiquidGlass-components.html?component=controls#components) | controls | 页内模拟 | `switch` |
| [实时活动](dist/LiquidGlass-components.html?component=live-activities#components) | live-activities | 页内模拟 | HTML 与样式 |
| [通知](dist/LiquidGlass-components.html?component=notifications#components) | notifications | 页内模拟 | `notice` |
| [操作摘要](dist/LiquidGlass-components.html?component=snippets#components) | snippets | 页内模拟 | HTML 与样式 |
| [状态栏](dist/LiquidGlass-components.html?component=status-bars#components) | status-bars | 页内模拟 | HTML 与样式 |
| [主屏幕顶部展示](dist/LiquidGlass-components.html?component=top-shelf#components) | top-shelf | 页内模拟 | `pages` |
| [表盘](dist/LiquidGlass-components.html?component=watch-faces#components) | watch-faces | 页内模拟 | HTML 与样式 |
| [小组件](dist/LiquidGlass-components.html?component=widgets#components) | widgets | 页内模拟 | HTML 与样式 |

## 常用组合

| 示例 | 英文标识 | 范围 | 使用的 `data-lg` |
| --- | --- | --- | --- |
| [导航栏](dist/LiquidGlass-components.html?component=navigation-bar#components) | navigation-bar | 网页组件 | `navigation` |
| [日期选择](dist/LiquidGlass-components.html?component=calendar#components) | calendar | 网页组件 | `date` |
| [时间选择](dist/LiquidGlass-components.html?component=time#components) | time | 网页组件 | `wheel` |
| [下拉刷新](dist/LiquidGlass-components.html?component=refresh-control#components) | refresh-control | 网页组件 | `refresh` |
| [活动指示器](dist/LiquidGlass-components.html?component=activity-indicator#components) | activity-indicator | 网页组件 | HTML 与样式 |
| [空状态](dist/LiquidGlass-components.html?component=empty-view#components) | empty-view | 网页组件 | HTML 与样式 |
| [角标](dist/LiquidGlass-components.html?component=badges#components) | badges | 网页组件 | `stepper` |
| [玻璃组合](dist/LiquidGlass-components.html?component=group#components) | group | 网页组件 | `group` |
| [操作确认](dist/LiquidGlass-components.html?component=confirmation#components) | confirmation | 网页组件 | `button`、`confirmation` |
| [列表编辑](dist/LiquidGlass-components.html?component=edit-list#components) | edit-list | 网页组件 | `list` |
| [滚动收起与搜索](dist/LiquidGlass-components.html?component=auto-toolbar#components) | auto-toolbar | 网页组件 | `tabbar` |

由 `node tools/catalog.mjs` 从 [目录数据](demo/inventory.js) 和演示标记生成。
