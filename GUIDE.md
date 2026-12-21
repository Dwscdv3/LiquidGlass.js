# LiquidGlass.js 接入指南

面向 Chromium 的原生 DOM 组件库。用 CSS `backdrop-filter` 和 SVG 位移图折射正在滚动的网页，保留页面上的按钮、链接、文字和表单。按下时在触点附近提亮玻璃、单色图标和简单文字，拖动时轮廓、图标和文字一起拉伸，松开后回到原位，原始点击区域不动。支持玻璃融合、菜单双向形变、连续曲率近似、局部主题、HDR 和减少动态效果。

运行 `npm ci` 和 `npm run build` 生成下列本地演示。仓库保留源码，演示文件在构建后写入 `dist/`。

[实机对照](dist/LiquidGlass-phone.html) · [尺寸与按压](DENSITY.md) · [亮度与颜色实测](HDR-PHONE.md) · [打开相册](dist/LiquidGlass-album.html) · [组件页](dist/LiquidGlass-components.html) · [动效与录屏](dist/LiquidGlass-motion.html) · [材质与 HDR](dist/LiquidGlass.html) · [最小接入页](dist/quickstart.html)

## 先试这几个动作

先打开[实机对照页](dist/LiquidGlass-phone.html)。十个片段可以按原始帧时间前后步进，点「直接操作」就能亲手试。在「工具栏分合」里比较「短滑松手」与「左侧探出」，可查看[两次返回的参数和误差](MOTION.md#工具栏怎样合并和分开)。选择「收藏气泡」，拖动页底色带上的游标，可以看到蓝色和绿色从什么位置进入边缘。下方的高光对照表将折射底色、中性光和带色光分开比较。在「按下时，哪里变亮了？」中拖动时间滑块，可比较省略号两次点按的光斑位置。点「定位最亮处」可查[按压边缘的峰值和相邻底面](phone-active.csv)。切到蓝色按钮可查看光斑怎样移动和变宽。展开「沿边框查看 9 个控件的实测亮度」，拖动轮廓上的光点可查[每一段静止高光](phone-rim.csv)的亮度和原片坐标。切到「导航栏」观察玻璃水珠越过图标时的散色。可选载入四段原始 MP4，本地叠加原画面。亮度曲线始终来自录屏，与屏幕当前输出分开显示。

在[尺寸实验](dist/LiquidGlass-phone.html#pressScale)里按住圆钮、胶囊或搜索栏，改变长边与短边，观察当前尺寸和三种放大规则的预测。[测量方法](DENSITY.md)说明为什么默认采用长边增加 16 个设计单位，以及哪些高度还只是推算。

1. 在相册向上滚动，观察顶部图片穿过按钮、底栏收起。按住收起的标签栏滑选，或点搜索。长按缩略图或点击右键，松手后点预览进入大图。也可以点开一张图片，左右滑动，双指放大或双击，再向下拉回对应缩略图。加号可临时选本机图片，不上传。
2. 点右上角更多，试“排序”的子菜单、返回和“外观与布局”。在组件页按住菜单按钮滑到一行再放开。展开途中按 Escape 会从当前位置收回。点“逐帧对照”可切换菜单开合、拉伸回位和按压提亮。按“上一帧”和“下一帧”观察边缘与行距的先后变化。联网时网页会对齐 Apple 或 MacStories 原片实际显示的帧。
3. 在液态动效页打开折射网格，按住分享按钮向四周拉。停住后观察背景弯曲，松手观察位置和网格恢复。加号可以分开或融合。只有显式的分合把手和实验室的“调整位置”模式允许移动。
4. 在材质实验室选择方形的连续曲线，打开边角对照。再用网格、滚动列表比较各种背景路径。进入 HDR 对照，把浏览器窗口放在已启用 HDR 的屏幕上。静态截图无法展示超白亮度。

五个 `LiquidGlass*.html` 是独立离线文件，双击即可用。演示包含程序绘制的图像与界面字体子集。动效页中的 Apple 和 MacStories 原片对照需要主动点击联网。实机页可离线读取所选文件。离线文件不含任何原始视频。由本地服务器提供时可用 `/#album`、`/#motion`、`/#components`、`/#lab`、`/#hdr` 直达页面，`/?component=auto-toolbar#components` 定位到指定示例。

## 普通 HTML 接入

使用 `dist` 中的 CSS、两个 WOFF2 文件、字体许可证和任一 JS 入口。`liquid-glass.js` 是 ES 模块，`liquid-glass.global.js` 提供全局对象 `LiquidGlassJS`，`liquid-glass.d.ts` 提供类型。两种脚本选一种。浏览器运行时没有第三方 JavaScript 依赖。

[quickstart.html](dist/quickstart.html) 使用普通脚本，和上述文件放在同一目录即可运行。ES 模块建议使用 localhost 或 HTTPS。

```html
<link rel="stylesheet" href="./liquid-glass.css">
<section id="tools" class="lg-ui" data-lg-theme="auto">
  <button type="button" id="like" data-lg="button">收藏</button>
  <button type="button" id="more" data-lg="menu" aria-controls="actions">更多</button>
  <div id="actions" hidden>
    <button type="button" value="copy">复制</button>
    <button type="button" data-lg-submenu="order">排序</button>
    <div id="order" hidden>
      <button type="button" data-lg-back>排序</button>
      <button type="button" value="recent">最近加入</button>
      <button type="button" value="name">按名称</button>
    </div>
  </div>
  <label>显示标题 <input type="checkbox" name="captions" data-lg="switch" checked></label>
  <input type="range" aria-label="大小" min="1" max="5" value="3" data-lg="slider">
</section>
<script type="module">
  import { enhance, setTheme, glassFor } from './liquid-glass.js'
  const root = document.querySelector('#tools')
  const ui = enhance(root, {
    observe: true,
    button: { variant: 'regular' },
    byId: { more: { width: 226, side: 'auto', align: 'end' } }
  })
  root.addEventListener('glassaction', event => {
    console.log(event.detail.value)
  })
  const favorite = root.querySelector('#like')
  favorite.addEventListener('click', () => { favorite.textContent = '已收藏' })
  glassFor(favorite).set({ peak: 2.6 })
  setTheme(root, 'auto')
  // 页面卸载时调用 ui.destroy()
</script>
```

如果已有打包工具，可以安装本地 `liquid-glass-dom-lab-0.3.0.tgz`。包中含 ESM、类型和相对路径字体。构建器应支持 CSS 导入和 WOFF2 资源。

```js
import { enhance } from 'liquid-glass-dom-lab'
import 'liquid-glass-dom-lab/liquid-glass.css'

const ui = enhance(document.querySelector('.lg-ui'))
```

## 尺寸与搜索栏

默认设计比例为 137.5%，标准圆钮直径为 60 CSS px，按住后为 82 CSS px。设置 `--lg-scale: 1` 对齐原片的逻辑点，或在工具栏外层单独设置 `--lg-scale: 1.25`。比例沿 DOM 继承，不缩放页面坐标和业务代码指定的像素值。普通按钮按住时按长边计算统一倍率，宽高和内容一起放大。菜单、导航栏与提醒框分别响应。默认光照在移动一个标准圆钮直径后扩散，移回原处仍保持扩散，直到松手。

```html
<label for="query">搜索作品</label>
<input id="query" type="search" data-lg="search" placeholder="输入标题或标签">
```

调用 `enhance(document.body)` 或 `new GlassSearch(input, { theme: "dark" })`。保留原输入框，自动加入放大镜和清除键。可用 `data-lg="tokens"` 或 `{ tokens: true }` 启用标签。自动完成面板放在输入框的外层，使建议列表在按下时保持原位。直接改值后调用 `refresh()` 同步清除键。

## 同排工具栏与自动融合

```html
<nav class="lg-ui lg-toolbar" data-lg="group" aria-label="浏览工具">
  <button type="button" data-lg="button">上一项</button>
  <input type="search" data-lg="search" aria-label="搜索">
  <button type="button" data-lg="button">下一项</button>
</nav>
```

调用 `enhance(document)` 后，同排按钮、搜索和菜单触发器共用标准材质。默认控件高 60 CSS px，文字按钮两侧各留 22 px，控件间隔 14 px。纯图标按钮可加 `data-lg-icon` 和可访问名称。已有的复合控件可用 `new LiquidGlass(host, buttonMaterial)` 复用按钮材质。

- `data-lg="group"` 遇到里面已有增强标记的控件时，自动在相邻镜片靠近时融合。手动挂载可用 `GlassGroup.connect(row, { contactOnly: true })`，销毁时调用返回对象的 `destroy()`。按压和回位期间，组件用 `data-lg-lifted` 提高叠放顺序。如果页面为祖先设置了独立的层叠上下文，也需要让该祖先跟随提升。
- 在共同祖先加 `data-lg-tint`，可用 `--lg-tint` 在 0 到 1 间调整色调，默认 0.5。用 `--lg-blur-scale` 单独调节背景模糊倍率，1 为默认，0 关闭模糊。自定义融合区填色可用 `--lg-fusion-fill`。
- 拖动控件、菜单命令与工具栏时不选择文字。文章、表单输入和可编辑内容保留原生选区。在控件内确实需要复制的值上标记 `data-lg-selectable`。对同时绑定点击操作的标题，松手时检查文字选区，避免误开链接。

## 既有 DOM、动态内容和主题

- 在需要组件默认样式的容器上加 `class="lg-ui"`。`enhance(root)` 挂载显式标记的组件，并在根内为 `.lg-action`、`.lg-text` 等原生表单模板委托局部光照。`ui.scan(subtree)` 可重复调用。`observe: true` 跟踪子树插入、移动和移除。只修改已有元素的标记时，先 `ui.unmount(element)`，再 `ui.scan(element)`。观察中的挂载错误会冒泡为 `glasserror`。
- `ui.get(element)` 和 `controlFor(element)` 返回通过声明式 API 挂载的实例。`glassFor(element)` 返回挂在该宿主上的底层玻璃。应用代码直接改动输入框的 `value`、`checked` 或选项后，调用对应实例的 `refresh()`。原生表单仍用 `input`、`change`、`reset` 和 `FormData`。
- `GlassButton` 自动建立前景层。使用 `LiquidGlass` 时可把需要跟随的前景放进直接子节点 `<span data-glass-content>`。按钮、链接和 `role="button"` 自动采用按钮的放大规则，普通容器可显式标注 `data-glass-control`。单行文字和 `currentColor` 矢量图标可按触点局部提亮，多色矢量图、原生输入框及复杂排版保留浏览器绘制。
- 菜单的触发器和目标面板放在同一文档或 Shadow Root。`aria-controls` 与 `data-lg-target` 都可以指定目标。子菜单是触发项的同级隐藏容器。带表单内容时选择 `data-lg="popover"`。`data-lg="context"` 支持右键、长按和 Shift + F10。选择动作发送可取消的 `glassaction`，可用 `event.preventDefault()` 或 `data-lg-keep-open` 保持菜单展开。
- `data-lg-open="id"` 打开对应的 `<dialog id="id" data-lg="sheet">` 或通知。底部面板和操作表默认从屏幕下沿升起。设 `detent: 'medium'` 可先展开至半高。拖到更高的位置进入 `large`。`data-lg-dismiss` 或原生 `method="dialog"` 可关闭面板。
- 在 Shadow Root 中也要加载组件 CSS，并对该根单独调用 `enhance(shadowRoot)`。直接调用构造器时自行保留实例并调用 `destroy()`。`ui.unmount(subtree)` 只解绑对应子树，`ui.destroy()` 断开整个控制器的观察与事件。
- `setTheme(element, 'light' | 'dark' | 'auto')` 设置所属子树。独立镜片默认 `theme: 'inherit'`，按最近的 `data-lg-theme` 及系统偏好解析。弹层延续触发器的主题。库不持久化设置。示例站会保存用户选择的主题。
- 常规材质可以根据背景明暗调整对比度，`data-lg-contrast` 是当前输出。可在背景标注 `data-lg-tone="light"`、`data-lg-tone="dark"` 或 `data-lg-busy`。只有作者标记 `data-lg-sample` 的同源图片或画布才会参与 16 × 16 亮度估算。改变该属性值后调用 `refresh()` 更新同一画布的采样。图片估算与实时折射互相独立。`adaptive: false` 可关闭估算。
- 默认按钮保留单指四向拉伸和浏览器双指缩放。需要从按钮开始滚动列表时，在列表上设 `--lg-touch-action: pan-y pinch-zoom`。页面接管竖向手势会取消这次按压。原生滚动、键盘焦点、RTL 与减少动态效果均有对应示例和测试。
- 菜单和对话框使用局部柔光。`highlightRadius` 和 `dragHighlightRadius` 分别控制按下与移动后的核心半径，默认 80 和 128 CSS px。可在 `GlassMenu` 的 `highlightLabels` 传入选择器，为指定的简单标签启用局部提亮。按钮、搜索框、分段控件、开关和滑块等也使用松手扩散，约 420 ms 内消退。
- 超出可见区的菜单、对话框、底部面板和折叠导航保留 DOM 原生滚动。浮动滚动条避开圆角与标题，出现或消失时不会挤窄内容。系统开启强制颜色时改用原生滚动条。

[组件目录](COMPONENTS.md)按能力标注了 75 个示例。28 个公共构造器的参数、返回值与事件以 [类型声明](src/liquid-glass.d.ts)为准。可参考[示例标记](demo/examples.js)、[相册](demo/album.js)、[TypeScript 接入](test/usage.ts)。网页可以实现主要的交互和形态。涉及系统状态栏、小组件、实时活动等平台服务时只提供页内模拟。浏览器输入法、系统分享等仍由宿主决定。

## 实机菜单、工具栏与带尖角的气泡

普通的 `data-lg="menu"` 默认使用 `transition: 'auto'`。靠近顶部的小按钮在下方有足够空间时，会先亮起和放大，再变成菜单。把手指从按钮滑到某一行即可松手选择。选中胶囊吸附到菜单项。按住后拖出菜单再松开，或点到留白、分隔线与禁用项时，菜单保持展开。重新在外部按下可以收起菜单。收回时图标先出现，玻璃残留的凸起随后收进按钮。向上展开、上下文菜单和大面积触发器保留通用轨迹。可指定 `transition: 'standard'`，或以 `'pull-down'` 允许较宽按钮下拉。方向与可用空间仍由视口决定。

下面是可独立使用的导航示例。`data-lg-tools` 和 `data-lg-scene` 按同名匹配。将 `data-lg-toolbar` 交给导航组件创建，不要在同一元素上再挂一个 `data-lg="toolbar"`。

```html
<main class="lg-ui" data-lg="navigation" id="notes" data-lg-theme="dark">
  <div data-lg-toolbar>
    <div data-lg-tools="folders">
      <button type="button" aria-label="新建">＋</button>
      <button type="button">编辑</button>
    </div>
    <div data-lg-tools="list" hidden>
      <button type="button" data-lg="menu" aria-controls="commands" aria-label="更多">•••</button>
    </div>
  </div>
  <section data-lg-scene="folders" data-title="文件夹">
    <button type="button" data-lg-push="list">所有笔记</button>
  </section>
  <section data-lg-scene="list" data-title="所有笔记" hidden>
    <button id="rate" type="button" data-lg="popover" aria-controls="rates">帧率</button>
    <div id="rates" hidden><button type="button" data-lg-dismiss>收藏</button></div>
  </section>
  <div id="commands" hidden>
    <button type="button" value="gallery">画廊视图</button>
    <hr>
    <button type="button" value="select">选择笔记</button>
    <button type="button" value="attachments">查看附件</button>
  </div>
</main>
<script type="module">
  import { enhance } from './liquid-glass.js'
  const root = document.getElementById('notes')
  const ui = enhance(root, {
    byId: { rate: { transition: 'callout', side: 'top', glass: false } }
  })
  // 需要手动切换时调用 ui.get(root).push('list') 与 ui.get(root).pop()
</script>
```

- 独立的工具栏用 `data-lg="toolbar"`。调用 `show(name)` 切换实际按钮组。`pull(name, fraction)` 预览从一个按钮到多个按钮的返回手势，`cancelPull()` 取消。按住、分合和菜单交接均保留各按钮的原有事件。按钮直接放在相应的 `data-lg-tools` 内。
- 侧栏用 `data-lg="sidebar"`，需要 `data-lg-side` 和 `data-lg-main` 两个直接子元素。在内部按钮上标记 `data-lg-sidebar-toggle`。`mode: 'split'` 会调整可用宽度，`'push'` 让主画面整体让开。可设 CSS 变量 `--lg-sidebar-width`。
- `data-lg="popover"` 搭配 `transition: 'callout'` 启用带尖角的气泡。在 JS 中直接构造时同时设置 `mode: 'popover'`。箭头方向与位置随可用空间调整。选用 `glass: false` 可保留普通文字触发器的样式。
- `pressStyle: 'auto'` 会在适合的深色小图标上应用实机亮度曲线。`'standard'` 保留通用按压，`'symbol'` 用于单色符号，`'accent'` 用于蓝色文字或图标的强光反馈，例如 `new GlassButton(addButton, { pressStyle: 'accent' })`。菜单的触发按钮通过 `glass: { pressStyle: 'symbol' }` 传入。效果会检查尺寸、文字颜色和图像内容。小图标和蓝字曲线限于 200 × 80 个设计单位以内的按钮，同一个控件改变 `--lg-scale` 后仍沿用原来的判断。摄影图片不应套用蓝色字形的增益。
- 更多组合见[示例结构](demo/phone-stage.html)、[初始化代码](demo/phone-stage.js)和[实机测量说明](HDR-PHONE.md)。本次网页验证以深色界面为主。浅色界面保留其材质处理，几何与手势可以共用。

## 从长按预览进入大图

相册或文件列表可以给一组缩略图绑定一个上下文菜单。短按保留图片点击，长按、右键或 Shift + F10 打开预览。节点 `grid` 内有若干 `<button data-lg-photo><img ...></button>`。在 `grid` 外准备隐藏的操作面板 `panel` 和 `<button type="button" hidden><img alt=""></button>` 作为 `preview`。这些节点要各自独立。

```js
import { GlassMenu, GlassPhotoViewer } from './liquid-glass.js'

const viewer = new GlassPhotoViewer(grid)
const context = new GlassMenu(grid, panel, {
  activation: 'context', contextTarget: '[data-lg-photo]', preview, glass: false
})
grid.addEventListener('glassbeforeopen', e => {
  if (e.detail.panel !== panel) return
  const thumb = e.detail.source.querySelector('img')
  const image = preview.querySelector('img')
  image.src = thumb.currentSrc || thumb.src
  image.alt = thumb.alt
})
grid.addEventListener('glasspreview', e => {
  if (e.detail.preview !== preview) return
  viewer.open(e.detail.source, preview)
  context.close({ immediate: true, restore: false })
})
```

先让大图读取预览在屏幕上的位置，再收起菜单。单个目标可用 `data-lg="context" data-lg-preview="预览节点的ID" aria-controls="菜单ID"` 和 `enhance` 挂载。`slideToSelect: false` 允许长按打开后松手停在菜单，适合含发送等需要单独确认动作的菜单。默认可以按住滑选。预览可以是静态元素，使用按钮可以用 Tab 切换焦点并激活它。卸载时调用 `context.destroy()` 和 `viewer.destroy()`。完整的图片选择、切换和焦点处理见[相册源码](demo/album.js)。

### 既有大图查看器

如果已有自己的缩放、下载和翻页逻辑，可以只用 `transitionPhoto` 做视觉过渡。设置目标图片地址、显示查看器后，在同一帧调用下列函数。

```js
import { transitionPhoto } from './liquid-glass.js'

const transition = transitionPhoto(thumbnailImage, fullImage, {
  from: croppedThumbnail,
  bounds: viewerStage
})
// 中断时调用 transition?.cancel()
// 关闭时在隐藏查看器之前调用以下函数
// transitionPhoto(fullImage, croppedThumbnail, { closing: true, shade: true })
```

第一个参数接受可绘制的 `<img>` 或 `<canvas>`。只借用已解码的一帧，最长边限制到 1536 像素。`from` 可传入源节点或其视口坐标 `{ x, y, width, height, radius, shape }`。图片未就绪时先按 `bounds` 等比适配，再跟随目标的实际尺寸。`finished` 在成功交接时返回 `true`，在新手势、加载失败、目标移除、替换地址或等待超过 900 ms 时返回 `false`。减少动态效果或起点不可见时直接返回 `null`。查看器负责实际的导航、图片请求和权限。

## 颜色选择

```html
<label for="ink">标记颜色</label>
<input id="ink" name="ink" type="color" value="#007aff" data-lg="color" data-lg-opacity="opacity">
<input id="opacity" name="strength" type="range" min="0" max="100" value="100" aria-label="不透明度">
```

用 `enhance(form)` 挂载，或调用 `new GlassColorWell(input, { opacity: range })`。透明度可省略，提供时范围应为 0–100，和颜色输入框属于同一表单。颜色值使用六位 sRGB，HDR 高光仅用于显示材质。不要给透明度控件重复挂载 `data-lg="slider"`。输入时收到原控件的 `input`，结束手势或编辑时收到 `change`。常用色和透明度最多保留五组，留在当前实例内。`eyedropper: false` 可以禁用取色入口。支持的安全上下文中，只有显式点击取色按钮才会调用 [EyeDropper](https://developer.chrome.com/docs/capabilities/web-apis/eyedropper)。

## 只给现有容器增加材质

```js
import { LiquidGlass } from './liquid-glass.js'

const element = document.querySelector('.my-toolbar')
const lens = new LiquidGlass(element, {
  variant: 'regular',
  interactive: false,
  refraction: 23,
  bezel: 17,
  peak: 2.4
})
element.addEventListener('glasschange', e => console.log(e.detail))
lens.set({ cornerSmoothing: 0.55 })
// 只修改 CSS 圆角时调用 lens.refresh()
// 卸载时调用 lens.destroy()
```

背景应透明或半透明，宿主需有实际尺寸。`LiquidGlass` 接受普通容器或按钮。图片、画布、视频、输入框等应加外层容器，或使用专用组件。普通按钮建议用 `GlassButton`，它也能适应 `textContent` 替换。自己组织内容时直接子节点上的 `data-glass-content` 让前景跟随按压。

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `lens` | `auto` | Chromium 优先 `svg`，可选 `css`、`external`。外部渲染器可向 `lens.external` 放入画布 |
| `light` | `auto` | HDR 优先 `avif`，解码失败尝试 `gpu`，普通显示器使用 `sdr`。`css` 供实验 |
| `variant` | `clear` | 切换为 `regular` 时采用模糊 7.5、折射 43、边宽 24、饱和度 1.4。同次调用的显式值优先 |
| `refraction`、`bezel` | 38、22 | 单位为 CSS px，分别限制到 0–96 和 1–128。边宽还受短边限制 |
| `blur`、`saturation` | 1.2、1.18 | 取值 0–64 px 和 0–4 |
| `shine`、`peak` | 1、2.4 | 强度 0–1，通用光源目标倍率 1–4。深色静态玻璃默认从折射的背景取色，高光停留在 SDR 范围。实机按压样式的图标另有峰值曲线，设 `peak: 1` 可关闭按钮的超白输出 |
| `pressStyle` | `auto` | `standard` 通用、`symbol` 单色符号、`accent` 蓝色字形。强度和持续时间参考[实测](HDR-PHONE.md) |
| `interactive`、`motionStrength` | `true`、1 | 是否响应按压，形变系数 0–1.5 |
| `cornerSmoothing` | 0.55 | 取值 0–1，0 为圆弧，胶囊和正圆保持圆端 |
| `theme`、`adaptive` | `inherit`、`true` | 主题来源和常规材质的局部对比度 |

这些是底层 `LiquidGlass` 的参数。专用组件会根据尺寸覆盖部分值。`lens.state` 含当前 `lens`、`light`、`hdr`、`theme` 和降级原因 `reason`。`hdr` 来自浏览器能力信号，不能当成亮度测量。

## 浏览器和性能边界

- 首要目标为桌面 Chromium，实测 Windows Chrome 和 Edge 159。完整连续边角需要 `corner-shape`。其他引擎及移动端硬件还需要验证。没有使用系统私有 API 或 Apple 字库。
- 主路径无需网页截图。祖先的透明度、滤镜、遮罩等可能形成新的背景采样边界。避免用不透明背景覆盖镜片，也不要在玻璃外包一层带滤镜的容器。严格 CSP 需要允许本地脚本、字体、相应样式和 `data:` 图片。实验 WebGPU 需要安全上下文。
- 高频交互优先用小型控件。位移图和遮罩按几何参数缓存，融合组和形变菜单有单独的动态开销。不要给整页列表的每张卡片创建多层背板。独立全新浏览器进程首次按压或展开仍可能短暂停顿，详见[实测](RESULTS.md)。
- 调试直线折射时，用 `?probe=vertical#lab` 和 `?probe=horizontal#lab` 检查长边是否出现交叉方向的位移。实测数据和 Windows 窗口采样方式见[结果](RESULTS.md)。
- [动效与参考](MOTION.md)记录可复核的演示时间点、拟合值和差异。[字体说明](FONTS.md)记录本地字形优先级、字库来源和许可。库的源文件与构建产物独立于色廊的业务代码。

## 开发与验证

```powershell
npm ci
npm run build
npm start
```

开发服务器仅监听 [127.0.0.1:4173](http://127.0.0.1:4173/)。另开终端执行以下命令。默认使用已安装的 Chrome 和 Edge，测试配置与日常浏览器分开，截图和数值写入 `.test-output`。

```powershell
npm test
npm run verify:all
node tools/verify-all.mjs chrome-experimental
node tools/benchmark-motion.mjs chrome
node tools/benchmark-first-menu.mjs chrome
node tools/benchmark-phone.mjs chrome edge
node tools/catalog.mjs
node tools/check-report.mjs
node tools/check-phone.mjs
npm run package:local
```

`npm run package:local` 使用 Python 3 标准库，将独立网页、运行库 ZIP、本地 npm 包和源码 ZIP 写入 `dist`，不发布到注册表。打包使用现有字体，更新字形前请看[字体说明](FONTS.md)。

`npm test` 包括纯函数、渲染场与严格 TypeScript 编译。`npm run verify:all` 先构建，再测试模块和离线入口。单项命令如 `node tools/verify-menu.mjs chrome`。`npm run verify:clips` 需要互联网访问。浮点窗口合成测量和本机显示环境见[复测方法](RESULTS.md#复测方法)。演示的可选快照渲染器内含 html2canvas 和它的许可证。
