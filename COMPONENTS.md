# 组件目录

点击下方的组件名打开[在线演示](https://www2.dwscdv3.com/LiquidGlass.js/)。离线时，在构建生成的 `dist/LiquidGlass-components.html` 中搜索中文名称或英文标识。也可以启动 `npm start`，访问[本地组件库](http://127.0.0.1:4173/#components)。

这里的 24 个实例按交互分组，涵盖水滴滑动、按钮融合、菜单变形、导航和面板。页面使用库中的真实控件，可以按住、拖动和切换外观。

每个示例都能打开接入代码。[示例标记](demo/examples.js) 与[事件处理](demo/catalog.js)分开存放。表格中的 `data-lg` 是 `enhance()` 识别的属性值。

## 导出的构造器

`GlassButton`、`GlassCalendar`、`GlassCaret`、`GlassCollapse`、`GlassColorWell`、`GlassDialog`、`GlassEditMenu`、`GlassGroup`、`GlassList`、`GlassMenu`、`GlassNavigation`、`GlassPanel`、`GlassPhotoViewer`、`GlassPicker`、`GlassScroll`、`GlassScrollEdge`、`GlassSearch`、`GlassSegment`、`GlassSidebar`、`GlassSlider`、`GlassStepper`、`GlassSwitch`、`GlassTabBar`、`GlassTabs`、`GlassToolbar`、`GlassWheel`、`LiquidGlass`

构造参数、方法和事件见 [TypeScript 声明](src/liquid-glass.d.ts)。[接入示例](GUIDE.md) 中的按钮、二级菜单、表单和主题可以直接用于普通网页。

## 按钮与菜单

| 示例 | 英文标识 | 使用的 `data-lg` |
| --- | --- | --- |
| [按钮](https://www2.dwscdv3.com/LiquidGlass.js/?component=buttons#components) | buttons | `button` |
| [操作菜单](https://www2.dwscdv3.com/LiquidGlass.js/?component=menus#components) | menus | `menu` |
| [按钮融合](https://www2.dwscdv3.com/LiquidGlass.js/?component=group#components) | group | `group` |
| [上下文菜单](https://www2.dwscdv3.com/LiquidGlass.js/?component=context-menus#components) | context-menus | `context` |
| [选项菜单](https://www2.dwscdv3.com/LiquidGlass.js/?component=pop-up-buttons#components) | pop-up-buttons | `picker` |
| [下拉菜单](https://www2.dwscdv3.com/LiquidGlass.js/?component=pull-down-buttons#components) | pull-down-buttons | `menu` |

## 滑动与选择

| 示例 | 英文标识 | 使用的 `data-lg` |
| --- | --- | --- |
| [滑动条](https://www2.dwscdv3.com/LiquidGlass.js/?component=sliders#components) | sliders | `slider` |
| [开关](https://www2.dwscdv3.com/LiquidGlass.js/?component=toggles#components) | toggles | `switch` |
| [分段选择器](https://www2.dwscdv3.com/LiquidGlass.js/?component=segmented-controls#components) | segmented-controls | `segment` |
| [日期选择器](https://www2.dwscdv3.com/LiquidGlass.js/?component=calendar#components) | calendar | `date` |
| [颜色选择器](https://www2.dwscdv3.com/LiquidGlass.js/?component=color-wells#components) | color-wells | `color` |

## 导航与搜索

| 示例 | 英文标识 | 使用的 `data-lg` |
| --- | --- | --- |
| [标签栏](https://www2.dwscdv3.com/LiquidGlass.js/?component=tab-bars#components) | tab-bars | `tabs` |
| [搜索框](https://www2.dwscdv3.com/LiquidGlass.js/?component=search-fields#components) | search-fields | `search` |
| [文本输入](https://www2.dwscdv3.com/LiquidGlass.js/?component=text-fields#components) | text-fields | `caret` |
| [导航栏](https://www2.dwscdv3.com/LiquidGlass.js/?component=navigation-bar#components) | navigation-bar | `navigation` |
| [工具栏](https://www2.dwscdv3.com/LiquidGlass.js/?component=toolbars#components) | toolbars | `toolbar`、`menu` |
| [顶栏渐变](https://www2.dwscdv3.com/LiquidGlass.js/?component=scroll-edges#components) | scroll-edges | `scroll`、`button`、`slider` |
| [收起与搜索](https://www2.dwscdv3.com/LiquidGlass.js/?component=auto-toolbar#components) | auto-toolbar | `tabbar`、`caret` |

## 弹窗与面板

| 示例 | 英文标识 | 使用的 `data-lg` |
| --- | --- | --- |
| [玻璃面板](https://www2.dwscdv3.com/LiquidGlass.js/?component=panels#components) | panels | `panel`、`switch` |
| [底部面板](https://www2.dwscdv3.com/LiquidGlass.js/?component=sheets#components) | sheets | `button`、`sheet`、`caret`、`switch` |
| [提醒弹窗](https://www2.dwscdv3.com/LiquidGlass.js/?component=alerts#components) | alerts | `button`、`alert` |
| [气泡弹窗](https://www2.dwscdv3.com/LiquidGlass.js/?component=popovers#components) | popovers | `popover` |
| [操作确认](https://www2.dwscdv3.com/LiquidGlass.js/?component=confirmation#components) | confirmation | `button`、`confirmation` |
| [照片查看器](https://www2.dwscdv3.com/LiquidGlass.js/?component=image-views#components) | image-views | `photos` |

由 `node tools/catalog.mjs` 从 [目录数据](demo/inventory.js) 和演示标记生成。
