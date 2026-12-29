# LiquidGlass.js 接入指南

面向 Chromium 的原生 DOM 组件库。用 CSS `backdrop-filter` 和 SVG 位移图折射正在滚动的网页，保留页面上的按钮、链接、文字和表单。按下时在触点附近提亮玻璃、单色图标和简单文字，拖动时轮廓、图标和文字一起拉伸，松开后回到原位，原始点击区域不动。支持玻璃融合、菜单双向形变、连续曲率近似、局部主题、HDR 和减少动态效果。

直接打开[在线演示](https://www2.dwscdv3.com/LiquidGlass.js/)即可体验。要在本地使用，运行 `npm ci` 和 `npm run build`，演示文件会写入 `dist/`。

[实机对照](dist/LiquidGlass-phone.html) · [尺寸与按压](DENSITY.md) · [亮度与颜色实测](HDR-PHONE.md) · [打开相册](dist/LiquidGlass-album.html) · [组件页](dist/LiquidGlass-components.html) · [动效与录屏](dist/LiquidGlass-motion.html) · [材质](dist/LiquidGlass.html#lab) · [HDR](dist/LiquidGlass.html#hdr) · [最小接入页](dist/quickstart.html)

## 先试这几个动作

[组件页](dist/LiquidGlass-components.html)打开后直接显示组件目录。在「操作菜单」卡片里，「相册选项」左侧是个人菜单，右侧是更多操作。按住任一按钮，等菜单展开，滑到菜单项上再松手。点卡片标题右侧的代码按钮可查看接入示例。

「动效速度」提供 1×、0.5× 和 0.25× 三档，适用于目录示例和逐帧对照。可以先选速度再切换分类，也可以在动画中途变速。长按判定、输入值和表单事件仍按实际操作响应。

打开[实机对照页](dist/LiquidGlass-phone.html)。十个片段可以按原始帧时间前后步进，点「直接操作」就能亲手试。在「工具栏分合」里比较「短滑松手」与「左侧探出」，可查看[两次返回的参数和误差](MOTION.md#工具栏怎样合并和分开)。选择「收藏气泡」，拖动页底色带上的游标，可以看到蓝色和绿色从什么位置进入边缘。下方的高光对照表将折射底色、中性光和带色光分开比较。在「按下时，哪里变亮了？」中拖动时间滑块，可比较省略号两次点按的光斑位置。点「定位最亮处」可查[按压边缘的峰值和相邻底面](phone-active.csv)。切到蓝色按钮可查看光斑怎样移动和变宽。展开「沿边框查看 9 个控件的实测亮度」，拖动轮廓上的光点可查[每一段静止高光](phone-rim.csv)的亮度和原片坐标。切到「导航栏」观察玻璃水珠越过图标时的散色。可选载入四段原始 MP4，本地叠加原画面。亮度曲线始终来自录屏，与屏幕当前输出分开显示。

在[尺寸实验](dist/LiquidGlass-phone.html#pressScale)里按住圆钮、胶囊或搜索栏，改变长边与短边，观察当前尺寸和三种放大规则的预测。[测量方法](DENSITY.md)说明为什么默认采用长边增加 16 个设计单位，以及哪些高度还只是推算。

演示页的[页头和设置](index.html)与[组件目录](demo/catalog.js)直接使用这套组件。可以拖动页头标签切换视图，在外观菜单里切换深浅色，或在组件目录调整示例大小。目录外的导航和操作按钮会保持原有尺寸。

1. 在相册向上滚动，观察顶部图片穿过按钮、底栏收起。按住收起的标签栏滑选，或点搜索。长按缩略图或点击右键，松手后点预览进入大图。也可以点开一张图片，左右滑动，双指放大或双击，再向下拉回对应缩略图。加号可临时选本机图片，不上传。
2. 点右上角更多，试“排序”的子菜单、返回和“外观与布局”。在组件页按住菜单按钮滑到一行再放开。展开途中按 Escape 会从当前位置收回。点“逐帧对照”可切换菜单开合、拉伸回位和按压提亮。按“上一帧”和“下一帧”观察边缘与行距的先后变化。联网时网页会对齐 Apple 或 MacStories 原片实际显示的帧。
3. 在液态动效页打开折射网格，按住分享按钮向四周拉。停住后观察背景弯曲，松手观察位置和网格恢复。加号可以分开或融合。只有显式的分合把手和实验室的“调整位置”模式允许移动。
4. 在材质实验室选择方形的连续曲线，打开边角对照。再用网格、滚动列表比较各种背景路径。进入 HDR 对照，把浏览器窗口放在已启用 HDR 的屏幕上。静态截图无法展示超白亮度。

双击 `dist/` 中的 `LiquidGlass*.html` 可以离线使用。打开[加载示例](dist/LiquidGlass-loading.html)，等预热完成或点「直接进入」，再点「操作菜单」卡片里的「更多操作」或打开「编辑相册」面板。普通入口直接展示组件，详见[加载时预热](#加载时预热菜单和面板)。

演示包含三幅生成的风景图、程序绘制的图像与界面字体子集。风景图只用于演示，组件运行时无需加载。动效页中的 Apple 和 MacStories 原片对照需要主动点击联网。实机页可离线读取所选文件。离线文件不含任何原始视频。由本地服务器提供时可用 `/#album`、`/#motion`、`/#components`、`/#lab`、`/#hdr` 直达页面，`/?component=auto-toolbar#components` 定位到指定示例。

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

### 圆头光标与清除键

给 `data-lg="search"` 和 `data-lg="tokens"` 加 `data-lg-caret` 可启用圆头光标。普通文本框和多行输入框用 `data-lg="caret"`，另加 `data-lg-clear` 可为单行输入启用清除键。对所在区域调用 `enhance()` 即可。

```html
<section class="lg-ui" style="--lg-caret-color: #007aff; --lg-caret-width: 3px">
  <input type="search" data-lg="search" data-lg-caret aria-label="搜索">
  <input class="lg-text" data-lg="caret" data-lg-clear aria-label="标题">
  <textarea data-lg="caret" aria-label="备注"></textarea>
</section>
```

直接构造时可用 `new GlassSearch(input, { caret: true })`、`new GlassCaret(input, { clear: true })` 或 `new GlassCaret(textarea)`。同一输入框只挂载一次。用脚本改值后，可调用光标实例的 `refresh()`。外层负责挂载时，销毁外层会一并移除光标。

- 光标默认使用随深浅主题切换的蓝色，上下各比字形测量框多 1 CSS px。宽度为两个设计单位，随 `--lg-scale` 取整。上例的颜色与宽度覆盖写在父容器上，省略即可使用默认值。
- 输入和方向键立即定位。在同一行点按新位置时，光标短距离滑到落点。停止输入后渐隐渐现。系统要求减少动态效果时保持静止。
- 文本、选区、输入法和撤销都由原生表单控件处理。选中文字时隐藏圆头光标，输入法组词、强制颜色模式或无法可靠定位时交由浏览器绘制。密码框保持原生。当前只增强横排的文本、搜索、电话、网址输入框及 `textarea`，需要 `createValueRange()` 和 CSS 锚点定位，缺少支持时自动回退。
- 搜索框、标签栏搜索和启用清除键的单行输入都使用实心圆与镂空叉。有内容且可编辑时显示。点按后焦点留在输入框内，可在 `beforeinput` 事件中取消清除。标签栏外侧的关闭按钮只负责退出搜索。
- 拖选、右键和 Shift+F10 保留浏览器行为。旧的 `data-lg="edit"` 不再自动弹出菜单。已有代码仍可显式调用 `GlassEditMenu.show()`。
- 在[文本输入与搜索示例](demo/examples.js)中试试中英混排、点击插入、拖选和连续换行。定位与截图复测见[输入框排障](PITFALLS.md#ink)。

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
- 同组小按钮用一个 `GlassGroup` 绘制时，组件会跟随 CSS 的 `gap` 过渡更新玻璃轮廓。对于只改位置、没有改变尺寸的自定义布局，可以在位置更新后调用 `group.refresh()`。
- 在共同祖先加 `data-lg-tint`，可用 `--lg-tint` 在 0 到 1 间调整色调，默认 0.5。用 `--lg-blur-scale` 单独调节背景模糊倍率，1 为默认，0 关闭模糊。自定义融合区填色可用 `--lg-fusion-fill`。
- 普通 SVG 玻璃与停稳的底部面板会根据 `blur × --lg-blur-scale` 自动调节位移图精度。可以直接更新祖先上的倍率，支持 `calc()`，无需逐个调用 `refresh()`。模糊连续变化，只有跨档才可能重建位移图。原有贴图像素上限仍然有效。详见[模糊与采样](RESULTS.md#模糊与采样)。
- 拖动控件、菜单命令与工具栏时不选择文字。文章、表单输入和可编辑内容保留原生选区。在控件内确实需要复制的值上标记 `data-lg-selectable`。对同时绑定点击操作的标题，松手时检查文字选区，避免误开链接。

### 多个操作共用一块玻璃

将 `LiquidGlass` 挂在外层胶囊上，内层按钮保留各自的点击、键盘和焦点。按住时轮廓和内容一起形变。需要多选时，由应用独立更新每个按钮的 `aria-pressed`。

```html
<div class="lg-ui lg-toolbar">
  <div class="lg-tool" role="group" aria-label="作品类型" data-glass-control>
    <div data-glass-content>
      <button type="button" aria-pressed="true">插画</button>
      <button type="button" aria-pressed="false">动图</button>
      <button type="button" aria-pressed="false">小说</button>
    </div>
  </div>
</div>
```

```js
import { LiquidGlass, buttonMaterial } from './liquid-glass.js';
const group = document.querySelector('.lg-tool[data-glass-control]');
const surface = new LiquidGlass(group, buttonMaterial);
group.addEventListener('click', (event) => {
  const action = event.target.closest('button[aria-pressed]');
  if (action) action.ariaPressed = String(action.ariaPressed !== 'true');
});
```

图标组沿用上面的结构。给每个原生按钮加 `data-lg-icon` 和可访问名称，直接放入 SVG。每格的宽高都等于工具栏高度，悬停或按压保持原来的底色，整块镜片响应按压。选中的 `aria-pressed` 底色和键盘焦点独立显示。

先挂载外层镜片，再将菜单绑定到组内的具体按钮。组件自动复用整块镜片，保留该按钮的键盘操作和焦点。相邻按钮执行各自的操作。收回时只投影当前可见图标的安全几何形状和选中标记。若同时需要右键菜单，可对同一个实例调用 `menu.open({ point: { x, y } })`，从触点展开并保持工具栏可见。

```js
import { GlassMenu } from './liquid-glass.js';
const more = group.querySelector('#more');
const panel = document.querySelector('#commands');
const menu = new GlassMenu(more, panel, {
  width: 'auto', align: 'prefer-start', transition: 'pull-down', slideToSelect: 'trigger',
});
```

### 圆形图标按钮

给空按钮指定 `data-lg-icon="back"`、`"forward"`、`"close"` 或 `"done"`，`GlassButton` 会生成随直径缩放的单色矢量图标。按钮中的文字或自定义 SVG 优先。图标不参与无障碍命名，按钮本身要有可访问名称。

```html
<button type="button" data-lg="button" data-lg-icon="back" aria-label="返回"></button>
<button type="button" data-lg="button" data-lg-icon="close" aria-label="取消" data-lg-dismiss="cancel"></button>
<button type="submit" data-lg="button" data-lg-icon="done" aria-label="完成" data-primary></button>
```

同时使用 `data-lg-icon="done"` 和 `data-primary` 的完成按钮采用不透明主色，保留玻璃边缘反光和按压反馈。调节 `--lg-tint` 时底色保持不变，禁用时用较淡的实色表示。仅设置 `data-primary` 的文字按钮仍随玻璃通透度变化。

### 滚动到顶栏下方的内容

[顶栏渐变示例](dist/LiquidGlass-components.html?component=scroll-edges#components)可以单独调节模糊和变暗。把 `data-lg="scroll"` 放在实际滚动的元素上，用 `data-lg-edge="gradient"` 开启色廊同款渐变。容器需要有受限高度。直接子元素中的第一个 `header` 在原本为静态定位时会自动吸顶。

```html
<div id="feed" data-lg="scroll" data-lg-edge="gradient" style="height:320px">
  <header style="padding:18px">相册</header>
  <!-- 这里放可滚动内容 -->
</div>
```

```js
const ui = enhance(document);
const feed = ui.get(document.querySelector('#feed'));
feed.edge.setGradient({ blur: 8, dim: 0.3 });
```

- `blur` 是顶端的近似模糊半径，默认 4 CSS px。`dim` 是顶端黑色遮罩的不透明度，范围 0 到 1，默认 0.4。省略的参数保留原值。把 `blur` 设为 0 会移除模糊层，两项都为 0 则隐藏效果。标题文字、按钮和点击区域保持独立。
- `distance` 控制渐变达到最大强度所需的滚动距离，默认 46 CSS px。效果向标题下缘外再淡出 14 CSS px，可用 `--lg-edge-extra` 覆盖。构造时可以传 `new GlassScroll(port, { edge: true })` 或 `new GlassScroll(port, { header: bar, edge: { blur: 6, dim: 0.25, distance: 64 } })`。卸载时调用 `destroy()`。
- 如果顶栏在滚动容器外，例如虚拟列表的固定标题，给滚动元素加 `data-lg-header="bar"` 并让 `id="bar"` 的标题覆盖在滚动内容上。也可只在标题上写 `data-lg="edge" data-lg-edge="gradient" data-lg-scroll="feed"`。两种挂载方式选一种。需要页尾效果时用 `new GlassScrollEdge(bar, { scrollTarget: port, style: 'gradient', side: 'bottom' })`。旧的 `soft` 和 `hard` 模式继续可用。
- 列表、可折叠栏、导航容器、带 `.lg-sheet-header` 的底部或居中面板和颜色选择器也支持 `data-lg-edge="gradient"` 或 `edge` 选项，默认关闭。挂载后用实例的 `edge?.setGradient(...)` 调节。已有组件负责选择实际滚动区域，无需在内部重复挂载。
- 顶栏和滚动内容需要处于同一背景采样范围。避免给标题单独设置 `opacity`、`filter` 或 `mask`。面板要保留连续曲率外框裁剪，底色和滚动内容一起参与取样。出现分界线、文字重影或按钮折射消失时，参见[面板与滚动排障](PITFALLS.md#panels)。

## 既有 DOM、动态内容和主题

- 在需要组件默认样式的容器上加 `class="lg-ui"`。`enhance(root)` 挂载显式标记的组件，并在根内为 `.lg-action`、`.lg-text` 等原生表单模板委托局部光照。`ui.scan(subtree)` 可重复调用。`observe: true` 跟踪子树插入、移动和移除。只修改已有元素的标记时，先 `ui.unmount(element)`，再 `ui.scan(element)`。观察中的挂载错误会冒泡为 `glasserror`。
- 标签编辑器需要自己处理分隔符、数量限制或输入法时，可在 `.lg-ui` 内给容器同时加 `lg-control lg-text` 两个类，把标签和原生文本输入框作为直接子节点。容器提供整块表单底色和聚焦反馈，内部输入框不再加一层 `lg-text`。普通的标签搜索仍可使用 `data-lg="tokens"`。
- `ui.get(element)` 和 `controlFor(element)` 返回通过声明式 API 挂载的实例。`glassFor(element)` 返回挂在该宿主上的底层玻璃。应用代码直接改动输入框的 `value`、`checked` 或选项后，调用对应实例的 `refresh()`。原生表单仍用 `input`、`change`、`reset` 和 `FormData`。
- `GlassButton` 自动建立前景层。使用 `LiquidGlass` 时可把需要跟随的前景放进直接子节点 `<span data-glass-content>`。按钮、链接和 `role="button"` 自动采用按钮的放大规则，普通容器可显式标注 `data-glass-control`。单行文字和 `currentColor` 矢量图标可按触点局部提亮，多色矢量图、原生输入框及复杂排版保留浏览器绘制。
- 需要记录选择时，用 `<select data-lg="picker">` 创建选项菜单。例如切换排序方式后，按钮显示新值，菜单内的对号跟随选中项，原生表单保留该值。需要执行命令时，用 `data-lg="menu"` 创建下拉菜单。例如从「新建」选择「新建相册」后，业务代码通过 `glassaction` 接收操作，按钮仍显示「新建」。
- 菜单的触发器和目标面板放在同一文档或 Shadow Root。`aria-controls` 与 `data-lg-target` 都可以指定目标。子菜单是触发项的同级隐藏容器。带表单内容时选择 `data-lg="popover"`。`data-lg="context"` 支持右键、长按和 Shift + F10。选择动作发送可取消的 `glassaction`，可用 `event.preventDefault()` 或 `data-lg-keep-open` 保持菜单展开。
- `data-lg-open="id"` 打开对应的 `<dialog id="id" data-lg="sheet">`。底部面板默认从屏幕下沿升起，前 200 ms 完成约 85% 的行程，全程 800 ms。展开途中可以直接拖动手柄或关闭面板。设 `detent: 'medium'` 可先展开至半高。拖到更高的位置进入 `large`。`data-lg-dismiss` 或原生 `method="dialog"` 可关闭面板。
- 要使用[编辑相册示例](demo/examples.js)的固定标题栏，把 `.lg-sheet-header` 放在 `<dialog>` 或其直接子元素 `<form>` 中。底部面板和居中面板都支持这种结构。正文独立滚动，最外侧按钮与上部圆角同心。表单保持静态定位，让标题栏相对于对话框定位。
- 标题栏中间放 `h2`。两侧各放一枚 `data-lg="button" data-lg-icon` 按钮，或用 `.lg-sheet-actions` 包裹一到两枚按钮。用 `hidden` 切换单个按钮时，标题仍以面板中线为准。两侧可以混用这两种结构。
- 居中编辑用 `<dialog data-lg="panel" data-lg-edge="gradient">`，也可以用 `new GlassDialog(dialog, { kind: 'panel', edge: 'gradient' })` 并分别挂载 `GlassButton`。面板按正文高度居中，宽度可由应用指定。挂载期间表单会置于 `.lg-sheet-scroll` 内，卸载时恢复。见[布局和焦点回归](tools/verify-panel-header.mjs)。
- 普通居中面板与提示对话框共用 350 毫秒进出曲线。首次出现时从 1.2 倍回到原尺寸，关闭时原地淡出，遮罩与正文同步。设置 `transition: 'zoom'` 且来源可用时继续从来源展开。系统开启减少动态效果时直接显示和关闭。
- 在 Shadow Root 中也要加载组件 CSS，并对该根单独调用 `enhance(shadowRoot)`。直接调用构造器时自行保留实例并调用 `destroy()`。`ui.unmount(subtree)` 只解绑对应子树，`ui.destroy()` 断开整个控制器的观察与事件。
- `setTheme(element, 'light' | 'dark' | 'auto')` 设置所属子树。独立镜片默认 `theme: 'inherit'`，按最近的 `data-lg-theme` 及系统偏好解析。弹层延续触发器的主题。库不持久化设置。示例站会保存用户选择的主题。
- 玻璃与滚动边缘默认沿用功能区的主题。滚动时，同一栏内的按钮保持统一的深浅配色。局部背景采样只保留给显式开启 `adaptive: true` 的实验。
- 默认按钮保留单指四向拉伸和浏览器双指缩放。需要从按钮开始滚动列表时，在列表上设 `--lg-touch-action: pan-y pinch-zoom`。页面接管竖向手势会取消这次按压。原生滚动、键盘焦点、RTL 与减少动态效果均有对应示例和测试。
- 菜单和对话框使用局部柔光。`highlightRadius` 和 `dragHighlightRadius` 分别控制按下与移动后的核心半径，默认 80 和 128 CSS px。可在 `GlassMenu` 的 `highlightLabels` 传入选择器，为指定的简单标签启用局部提亮。松手时光斑向整片玻璃扩散并同时淡出，约 300 ms 结束。轻点的余光较弱，拖动后松手会沿用已经散开的光斑。
- 超出可见区的菜单、对话框、底部面板和折叠导航保留 DOM 原生滚动。浮动滚动条避开圆角与标题，出现或消失时不会挤窄内容。系统开启强制颜色时改用原生滚动条。

[组件目录](COMPONENTS.md)展示 24 个可交互的玻璃示例。公共构造器的参数、返回值与事件以 [类型声明](src/liquid-glass.d.ts)为准。可参考[示例标记](demo/examples.js)、[相册](demo/album.js)和 [TypeScript 接入](test/usage.ts)。输入法由浏览器和操作系统提供。

## 常驻玻璃面板

在作者列表、详情检查器或阅读器侧栏上使用 `data-lg="panel"`。应用负责尺寸、位置和滚动，`GlassPanel` 负责折射、深浅底色和边缘的局部反射。内容可以直接滚动或整批替换。面板不会随列表上的按压一起伸缩，内部按钮和分段选择器仍有各自的按压反馈。

```html
<div class="lg-ui" style="position:relative">
  <aside id="details" data-lg="panel" aria-label="作品信息"
         style="width:min(300px,100%);max-height:70vh;overflow:auto;padding:18px">
    <h2>作品信息</h2>
    <button type="button" data-lg="button">收藏</button>
  </aside>
</div>
```

调用 `enhance(document)` 即可挂载。也可对没有声明标记的元素执行 `new GlassPanel(host, { radius: 20, theme: 'inherit' })`，卸载时调用实例的 `destroy()`。半径以 CSS 像素计，连续曲率会延伸圆角两侧的肩部。用 `--lg-panel-color` 覆盖底色，例如给阅读器沿用纸张颜色。提高对比度、减少透明度或强制颜色时，面板改用实色和轮廓线。

`refraction` 指定位移强度，默认 18 CSS 像素。可以用 `enhance(document, { byId: { sidebar: { refraction: 0 } } })` 单独关闭某个面板的折射。这会跳过位移贴图、SVG 滤镜和模糊采样探针，保留连续圆角、高光、近色反射和普通 CSS 磨砂。固定侧栏后面没有内容时，可再对该栏设置 `backdrop-filter: none`。如果窄屏改为覆盖内容的抽屉，将这条样式限制在桌面宽度。

滤镜定义和边框在父容器末尾的独立装饰层上，避免影响 `:empty`、`replaceChildren()` 和内容滚动。该层用 CSS 锚点跟随面板，不接收指针事件。布局选择器应明确指定业务元素，避免假定最后一个子节点始终是面板。在缺少锚点定位的浏览器中保留面板底色和支持的背景滤镜。启用 `enhance(root, { observe: true })` 后可以在同一根内移动面板。直接使用构造器时，改换父节点后调用 `refresh()`。

需要淡入淡出时，优先在共同父容器上设置动画，或为面板和同级的 `.lg-panel-optics` 同时设置透明度动画。位置由锚点跟随，无须在装饰层重复平移。

同名的 `<dialog data-lg="panel">` 继续由 `GlassDialog` 管理。需要可拖出的侧栏导航时用 `GlassSidebar`。三者对应的交互和生命周期不同。

## 滑块、开关和滑动选择

`input[type=range]` 可单独使用。要让滑到尽头后的拉伸带动两侧图标，用 `.lg-slider-row` 把图标和一个范围输入放在同一排。图标可换成 SVG。保持输入的原生名称和数值，监听 `input` 即时预览，监听 `change` 保存设置。

```html
<div class="lg-slider-row">
  <span aria-hidden="true">A</span>
  <input type="range" data-lg="slider" aria-label="控件缩放" min="100" max="150" step="2.5" value="137.5">
  <strong aria-hidden="true">A</strong>
</div>
```

轻点开关松手时，水滴立即向另一端滑动，途中继续展开。到达后短暂停留，再缩回。拖动开关时，底色可以提前切换，松手才提交选择。点按标签栏或分段选择器的另一项，水滴从当前选中项滑到目标项中心。按住滑动即可连续预览，松手时提交选择。快速松开时，水滴缩回后的选中背景沿用水滴的拉伸和速度，逐渐回到胶囊形。分段选择器的普通底板没有按压高光或松手涟漪，标签栏的玻璃底板保留这两种反馈。

水滴内的文字和图标跟随选中项的颜色。可以直接为 `button[aria-pressed="true"]` 设置 `color`。缩放、收回和拖出边界的细节见[动效说明](MOTION.md#水滴与滑轨)。

## 实机菜单、工具栏与带尖角的气泡

普通的 `data-lg="menu"` 默认使用 `transition: 'auto'`。玻璃按钮亮起并放大后，原来的玻璃向上或向下展开为菜单。长文字按钮沿用同一过渡，菜单保留常规行距。把手指从按钮滑到某一行即可松手选择。选中胶囊吸附到菜单项。按下即可看到选中底色，光照单独过渡。使用 `disabled` 或 `aria-disabled="true"` 可跳过一项。设为 `data-destructive` 的操作使用警示色，也可以通过普通 CSS 设置文字和图标颜色。按住后拖出菜单再松开，或点到留白、分隔线与禁用项时，菜单保持展开。重新在外部按下可以收起菜单。收回时图标先出现，玻璃残留的凸起随后收进按钮。选择器与日历使用相同的交接时序，返回时显示最新的值。上下文菜单保留触点或预览图作为起点。高度超过 82 个设计单位的普通菜单触发器保留通用轨迹。可指定 `transition: 'standard'` 使用通用轨迹，或用 `'pull-down'` 让大尺寸按钮也使用下拉轨迹。方向与可用空间仍由视口决定。

在命令菜单的面板上设置 `data-lg-compact`，可以让右键、预览和向上展开的菜单沿用下拉菜单的内边距、图标间距、分隔线和 36 个设计单位的最小行高。选择器可用 `picker.menu.panel.setAttribute('data-lg-compact', '')`。需要给触屏保留较大的点击区时，可在面板上设置 `--lg-compact-row-min: 48px`。多行文字可撑高菜单项。触发点、过渡动画和滑动选择仍由原来的菜单选项决定。

紧凑菜单的默认外半径为 28 个设计单位，内边距为 10，行高亮半径为 18。常规菜单对应 32、8、24。组件按外半径减去实际内边距计算菜单项和按压胶囊的同心圆角，多行说明仍沿用同一半径。指定数字 `radius` 时按 CSS 像素处理。

- 设 `width: 'auto'` 时按可见内容排版，包括图标、标记与间距。菜单与子菜单分别计算，视口不足时换行。可用 CSS `max-width` 限制长标题。替换行后调用 `menu.refresh()`。不指定宽度仍使用原有设计尺寸，数字宽度仍为 CSS 像素。
- 设 `align: 'prefer-start'` 时优先向右，空间不足且左边更宽时向左。位于共享镜片右侧的同排相邻控件会保留自己的位置。垂直方向按 `side` 独立判断。
- 自动宽度为行尾的箭头或选中标记留出位置。没有标记的命令也保留这一列。紧凑布局下为 8 个设计单位加 15 个单位的列间距。
- 在按钮菜单上设 `slideToSelect: 'trigger'`，按住触发器后可以直接滑到命令松开。原地松开保持菜单打开。第二次在命令上按下时，移开即取消。委托式上下文菜单可用 `holdTarget` 指定 `contextTarget` 中支持主键长按的按钮选择器，普通行仍只响应右键或触屏长按。
- `submenu: 'cascade'` 保持父菜单可见，在入口行旁边展开独立镜片。使用与内联页相同的 `data-lg-submenu` 和同级隐藏容器，省去 `data-lg-back`。在入口行悬停、点击、按向右键或按住拖入都能打开它。Esc 或向左键返回一层，RTL 下方向键交换。空间不足时先换侧，再限制宽度和高度。默认 `'page'` 仍在原地切页。
- 级联展开前在入口项上派发可取消的 `glassbeforesubmenu`。可以在此时同步填充 `event.detail.panel`。子面板在展开期间临时移到同一顶层的另一块玻璃上，用触发器的 `glassaction` 或 `onSelect` 处理选择。返回时恢复原 DOM。
- 需要点按确认时设 `slideToSelect: false`。长按打开后滑过命令不会选中。单独按住菜单项仍会点亮，拖到另一行松手会取消。

若面板内的滑杆会调整触发按钮本身的大小或位置，按下时调用 `menu.setAnchorHeld(true)`，松开、取消或丢失指针捕获时调用 `menu.setAnchorHeld(false)`。展开的面板暂时沿用按钮的位置和控件缩放，仍会对视口与内容大小变化作出响应。释放时立即重新测量，收起时自动解除。触点和带预览的菜单仍使用各自的定位方式。

在菜单、气泡、底部面板或对话框内按住并移动时，玻璃从按下点开始响应。回到原触点，拉伸会消退。触摸可滚动的长菜单时，横拖可拉伸，竖滑仍然滚动内容。表单输入框和调整面板高度的把手保留自己的手势。

[工具栏](demo/examples.js)既可嵌入导航栏，也可独立放在页面任意位置。下面的导航示例把两者放在同一行。`data-lg-tools` 和 `data-lg-scene` 按同名匹配。将 `data-lg-toolbar` 交给导航组件创建，不要在同一元素上再挂一个 `data-lg="toolbar"`。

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
- `data-lg="popover"` 和颜色面板默认从触发器展开，内容保持原字号。搭配 `transition: 'callout'` 时，玻璃按钮先展开成面板，再长出指向来源的尖角。收回时尖角融入面板，整片玻璃缩回按钮。在 JS 中直接构造时同时设置 `mode: 'popover'`。箭头方向与位置随可用空间调整。选用 `glass: false` 可保留普通文字触发器的样式，独立气泡沿用相册收藏菜单的侧向入场。
- `pressStyle: 'auto'` 会在适合的深色小图标上应用实机亮度曲线。`'standard'` 保留通用按压，`'symbol'` 用于单色符号，`'accent'` 用于蓝色文字或图标的强光反馈，例如 `new GlassButton(addButton, { pressStyle: 'accent' })`。菜单的触发按钮通过 `glass: { pressStyle: 'symbol' }` 传入。效果会检查尺寸、文字颜色和图像内容。小图标和蓝字曲线限于 200 × 80 个设计单位以内的按钮，同一个控件改变 `--lg-scale` 后仍沿用原来的判断。摄影图片不应套用蓝色字形的增益。
- 更多组合见[示例结构](demo/phone-stage.html)、[初始化代码](demo/phone-stage.js)和[实机测量说明](HDR-PHONE.md)。本次网页验证以深色界面为主。浅色界面保留其材质处理，几何与手势可以共用。

## 从长按预览进入大图

相册或文件列表可以给一组缩略图绑定一个上下文菜单。短按保留图片点击，长按、右键或 Shift + F10 打开预览。节点 `grid` 内有若干 `<button data-lg-photo><img ...></button>`。在 `grid` 外准备隐藏的操作面板 `panel` 和 `<button type="button" hidden><img alt=""></button>` 作为 `preview`。这些节点要各自独立。

```js
import { GlassMenu, GlassPhotoViewer } from './liquid-glass.js'

const viewer = new GlassPhotoViewer(grid)
const context = new GlassMenu(grid, panel, {
  activation: 'context', contextTarget: '[data-lg-photo]', preview, glass: false,
  previewMaxWidth: 640, previewMaxHeight: 680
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

`previewMaxWidth` 和 `previewMaxHeight` 分别限制预览的宽度和高度，单位为 CSS 像素。可单独设置，默认值为 480 和 490。上例把上限提高到 640 × 680。组件先为操作菜单留出空间，再根据图片比例和可用视口缩放预览。宽屏并排显示，窄屏把菜单放在预览下方。

需要菜单和预览图的中线对齐时，传入 `previewAlign: 'center'`。两者从原图中心一起飞出，横排时菜单优先放在右侧，纵排时优先放在下方。触点到边缘的空间不足时，整组会移到更宽的一侧。键盘打开时以原始元素的中心作为触点。省略该选项时保留原有布局。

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

用 `enhance(form)` 挂载，或调用 `new GlassColorWell(input, { opacity: range })`。透明度可省略，提供时范围应为 0–100，和颜色输入框属于同一表单。颜色值使用六位 sRGB，HDR 高光仅用于显示材质。不要给透明度控件重复挂载 `data-lg="slider"`。输入时收到原控件的 `input`，结束手势或编辑时收到 `change`。吸管和完成按钮复用玻璃图标按钮，三个选色页面共享同一高度。滑块在渐变色条内向两端移动，抬起时向内扩张。加号可在当前实例里保留最多五组颜色和透明度。`eyedropper: false` 可以禁用取色入口。支持的安全上下文中，只有显式点击取色按钮才会调用 [EyeDropper](https://developer.chrome.com/docs/capabilities/web-apis/eyedropper)。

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
| `theme`、`adaptive` | `inherit`、`false` | 主题来源和实验性背景采样 |

这些是底层 `LiquidGlass` 的参数。专用组件会根据尺寸覆盖部分值。`lens.state` 含当前 `lens`、`light`、`hdr`、`theme` 和降级原因 `reason`。`hdr` 来自浏览器能力信号，不能当成亮度测量。

### 浅色玻璃的亮度

浅色主题下，`light: 'auto'` 选中 HDR AVIF 时，独立玻璃面默认比标准白亮约 **15%**（[白底窗口实测](RESULTS.md#照片与较高的-hdr-档位)）。底层在文字、图标和静止亮边之下。深色、SDR、主色按钮、显式指定光源或关闭高光时不叠加。组合按钮只调整浅色投影，滑块保留独立的镜片和轨道颜色。

照片暗部的相对增幅更大。对特定区域设 `--lg-hdr-face-opacity: 0` 可以单独关闭这层光，保留按压反馈。该变量控制 4 倍白光源的**不透明度**，默认值 `0.077` 对应白底约 15%，并非直接填写亮度增幅。浅色滑块默认填充为 `#3486f9`，原先通过 `--lg-accent` 定制滑块的页面可设 `--lg-slider-fill: var(--lg-accent)`。独立标签栏可用 `--lg-tab-background` 和 `--lg-tab-selection` 分别定制底板背景与选中底色。

## 浏览器和性能边界

- 首要目标为桌面 Chromium，实测 Windows Chrome 和 Edge 159。完整连续边角需要 `corner-shape`。其他引擎及移动端硬件还需要验证。没有使用系统私有 API 或 Apple 字库。
- 主路径无需网页截图。祖先的透明度、滤镜、遮罩等可能形成新的背景采样边界。避免用不透明背景覆盖镜片，也不要在玻璃外包一层带滤镜的容器。严格 CSP 需要允许本地脚本、字体、相应样式和 `data:` 图片。实验 WebGPU 需要安全上下文。
- 高频交互优先用小型控件。位移图和遮罩按几何参数缓存，融合组和形变菜单有单独的动态开销。不要给整页列表的每张卡片创建多层背板。独立全新浏览器进程首次按压或展开仍可能短暂停顿，详见[实测](RESULTS.md)。
- 调试直线折射时，用 `?probe=vertical#lab` 和 `?probe=horizontal#lab` 检查长边是否出现交叉方向的位移。实测数据和 Windows 窗口采样方式见[结果](RESULTS.md)。
- [动效与参考](MOTION.md)记录可复核的演示时间点、拟合值和差异。[字体说明](FONTS.md)记录本地字形优先级、字库来源和许可。库的源文件与构建产物独立于色廊的业务代码。

### 加载时预热菜单和面板

已有加载界面时，可以用 `prewarmGlass()` 提前绘制一组按压、展开和滚动姿态。在这台 Windows 设备上，这能让 Chromium 把部分昂贵的图形管线编译移到第一下交互之前。预热本身会占用 CPU 和 GPU，也可能让加载动画短暂停顿。普通页面默认不启动，已经能交互的页面不建议再做。

下面的 `loading` 是已经显示的加载层。示例沿用应用自己的两个操作，`loadContent()` 加载资源，`dismissLoading()` 在当前点击或触摸结束后关闭加载层。没有正在进行的手势时可直接关闭。资源加载与预热并行，资源一就绪就停止后续预热。

```js
import { prewarmGlass } from './liquid-glass.js';

const controller = new AbortController();
const warm = prewarmGlass({
  container: loading,
  surfaces: ['menu', 'sheet'],
  signal: controller.signal,
}).catch(() => false);
try {
  await loadContent();
} finally {
  controller.abort();
  await warm;
  await dismissLoading();
}
```

也可以在 `try` 中写 `await Promise.all([loadContent(), warm])`，让进入应用的时机取决于两者中较晚的一项。没有固定等待时间。可在「跳过」操作中调用 `controller.abort()`。

预热会在手指按下时停止。`await warm` 可能在松手前就返回，立即移除加载层会让这次点击落到底下的按钮。可参考[演示入口](demo/main.js)的 `showLoader()`，在启动预热前就监听 `pointerdown`，等抬起或取消后才关闭模态框。把等待手势的监听与预热取消信号分开，避免资源就绪时一并取消等待。[预热测试](tools/verify-prewarm.mjs)覆盖长按、触摸和 Esc。

- `surfaces` 默认包含 `menu` 和 `sheet`。只用菜单可传 `['menu']`。只用底部面板可传 `['sheet']`，覆盖触点、面板采样和渐变顶栏。不会打开实际的菜单或对话框。
- `container` 默认为 `document.body`。预热需要一个已经挂载、可见且位于视口内的容器。用原生模态加载框时，先调用 `showModal()` 再传入这个框。可以给加载层设置 `will-change: transform`，减少 Windows 文字抗锯齿切换。不要将容器设为透明或移到屏幕外。
- `theme` 默认 `'inherit'`，也可指定 `'auto'`、`'light'` 或 `'dark'`。同一配置的重复请求会复用本页已完成的步骤。取消不会据此标记成功，之后可以重试。
- 返回 `Promise<boolean>`。完成绘制序列或命中上述记录时为 `true`。不支持 SVG 折射、页面隐藏、强制颜色、容器不可用或中途取消时为 `false`。预热期间关闭加载框，或结束时主题、缩放、模糊倍率已改变，也会返回 `false`，可以重试。按下指针、键盘输入和滚轮也会中断。已交给浏览器的工作仍可继续，页面拿不到 GPU 的编译完成信号。浏览器也可能跳帧或淘汰缓存。

如果撤下加载层时仍有停顿，可以参考[演示样式](demo/style.css)。示例只在预热节点存在时给不透明加载框加 `filter: opacity(1)`，让 Chromium 提前绘制已经挂载的底层页面。这个技巧增加加载时的绘制量，依赖浏览器实现。库不会修改应用加载层的滤镜。只在独立、静止的加载层上试用，避免覆盖已有滤镜或给整个页面加滤镜。用[撤层对照](tools/benchmark-reveal.mjs)比较关闭后的呈现间隔与加载总时长。

评估接入效果时，从同一加载入口分别检查[首次点击菜单](RESULTS.md#从加载入口到首次点击菜单)和[首次滚动面板](RESULTS.md#从加载入口到面板首次滚动)。两份测试都支持 `GLASS_BENCH_CATALOG=1` 和 `GLASS_BENCH_WARM=1`。报告中的等候预算只用于对照实验，应用无需增加定时器。

要看用户总共等了多久，可另设 `GLASS_BENCH_DIRECT=1`，去掉 `GLASS_BENCH_WARM_MS` 和 `GLASS_BENCH_ABORT_MS`。在[不额外等待的示例](RESULTS.md#不额外等待的加载示例)里，预热缩短了按下后遇到的长帧，单独等待预热完成却会延后首次使用。请结合应用自己的资源加载时间选用。

## 开发与验证

排查兼容性问题时先看[开发踩坑与浏览器兼容记录](PITFALLS.md)。新发现、复发或移除规避代码时，在同一批修改里更新对应条目和复测方法。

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
node tools/benchmark-reveal.mjs chrome edge
node tools/benchmark-sheets.mjs chrome
node tools/benchmark-sheet-scroll.mjs chrome edge
node tools/probe-blur.mjs chrome edge
node tools/verify-sheet-vectors.mjs chrome edge
node tools/verify-prewarm.mjs chrome edge
node tools/benchmark-phone.mjs chrome edge
node tools/catalog.mjs
npm run verify:reports
npm run package:local
```

## 发布静态站点

运行 `npm run build:pages`，将 `dist/pages/` 的内容连同 `.nojekyll` 一起发布到 `gh-pages` 分支根目录。GitHub Pages 的发布源为该分支的 `/(root)`。只需这个目录里的文件，站点可部署在任意子路径下。更新 `main` 后需要重新构建和推送静态站点。

`npm run verify:pages` 会重新构建站点并在本机的 `/LiquidGlass.js/` 子路径下检查各个入口、资源和交互。静态站点只包含演示、组件库、字体及其许可和实机测量数据，不含原始录屏和本地打包文件。

构建后运行 `npm start -- --pages`，打开[本地静态站点](http://127.0.0.1:4174/LiquidGlass.js/)。设置环境变量 `GLASS_PAGES_URL` 为以 `/` 结尾的站点地址，再运行 `node tools/verify-pages.mjs`，可复测已发布的页面。当前公开域名会注入 Cloudflare 访问统计，测试会单独列出这部分网络请求。本地生成的文件不包含统计脚本。

## 本地打包与测试

`npm run package:local` 使用 Python 3 标准库，将独立网页、运行库 ZIP、本地 npm 包和源码 ZIP 写入 `dist`，不发布到注册表。打包使用现有字体，更新字形前请看[字体说明](FONTS.md)。

`npm test` 包括纯函数、渲染场与严格 TypeScript 编译。`npm run verify:reports` 使用仓库中的数据核对实测表格和排障文档的本地链接，无需联网或提供原始录屏。`npm run verify:all` 会构建项目，运行单元测试和报告校验，再用浏览器测试模块和离线入口。单项命令如 `node tools/verify-menu.mjs chrome`。`npm run verify:clips` 需要互联网访问。浮点窗口合成测量和本机显示环境见[复测方法](RESULTS.md#复测方法)。演示的可选快照渲染器内含 html2canvas 和它的许可证。
