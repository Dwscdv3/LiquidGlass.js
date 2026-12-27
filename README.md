# LiquidGlass.js

LiquidGlass.js 是一个面向 Chromium 的原生 DOM 组件库，给现有网页加上 iOS 风格的液态玻璃。按住按钮，触点附近会亮起来。向外拖动，玻璃和文字一起拉伸，松手后弹回原位。滚动页面时，玻璃边缘会实时折射下方的图片和文字。

[在线体验](https://www2.dwscdv3.com/LiquidGlass.js/) · [相册](https://www2.dwscdv3.com/LiquidGlass.js/#album) · [实机对照](https://www2.dwscdv3.com/LiquidGlass.js/LiquidGlass-phone.html) · [最小示例](https://www2.dwscdv3.com/LiquidGlass.js/quickstart.html) · [组件目录](COMPONENTS.md) · [接入指南](GUIDE.md)

[![山湖晨光演示，底部是可拖动的玻璃标签栏，右侧菜单正滑选「加入收藏」](demo/readme-preview.webp)](https://www2.dwscdv3.com/LiquidGlass.js/)

**项目正在开发中**，接口和视觉细节仍会调整。建议用桌面版 Chrome 或 Edge 体验。

## 试试这些交互

- 在[组件库](https://www2.dwscdv3.com/LiquidGlass.js/#components)拖动标签栏切换风景。按住右下角的「…」，滑到「加入收藏」再松手。把动效速度调到 0.25×，可以看清按钮怎样展开成菜单，又收回原位。
- 在[相册](https://www2.dwscdv3.com/LiquidGlass.js/#album)向上滚动，看底栏收起。点开照片，左右滑动切换，再向下拖回对应的缩略图。
- 在[液态动效](https://www2.dwscdv3.com/LiquidGlass.js/#motion)里打开折射网格，拉住分享按钮观察网格弯曲。拖动「+」让两枚按钮分开、融合。想调整折射强度、模糊和圆角，可以去[材质实验室](https://www2.dwscdv3.com/LiquidGlass.js/#lab)。

[组件目录](COMPONENTS.md)收录了 24 个交互示例，涵盖按钮与菜单、滑动与选择、导航与搜索、弹窗与面板。在演示页点击示例标题右侧的 `</>` 即可查看接入代码。

## 本地运行

安装 Node.js 20 或更高版本和 npm 后，在仓库根目录运行以下命令。

```sh
npm ci
npm run build
npm start
```

打开[本地组件库](http://127.0.0.1:4173/#components)。也可以直接双击构建生成的 `dist/LiquidGlass.html` 离线体验，或打开 `dist/quickstart.html` 查看[普通网页示例](demo/quickstart.html)。

## 在普通网页里使用

给元素加上 `data-lg`，再调用 `enhance()`。组件库运行时没有第三方 JavaScript 依赖。下面的例子把原生 `<select>` 变成玻璃菜单，仍然通过 `change` 事件读取选项并切换外观。

构建后，将以下内容保存为 `dist/example.html`，直接用浏览器打开。

```html
<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>切换外观</title>
<link rel="stylesheet" href="./liquid-glass.css">
<style>
  body {
    margin: 0;
    min-height: 100dvh;
    display: grid;
    place-items: center;
    background: linear-gradient(120deg, light-dark(#9ddcff, #153967) 50%, light-dark(#ffcfad, #642955) 50%);
  }
</style>
<body class="lg-ui" data-lg-theme="auto">
  <select data-lg="picker" aria-label="外观">
    <option value="auto">跟随系统</option>
    <option value="light">浅色</option>
    <option value="dark">深色</option>
  </select>
  <script src="./liquid-glass.global.js"></script>
  <script>
    const { enhance, setTheme } = LiquidGlassJS
    const ui = enhance(document.body)
    const picker = document.querySelector('select')
    picker.addEventListener('change', () => setTheme(document.body, picker.value))
  </script>
</body>
</html>
```

接入自己的项目时，从 `dist/` 复制 `liquid-glass.css`、两个 `.woff2` 文件、[字体许可](assets/NotoSansSC-OFL.txt)和一个脚本入口，放在同一目录。普通脚本使用上例的 `liquid-glass.global.js`。使用 ES 模块时，通过 HTTP 或 HTTPS 加载 `liquid-glass.js`，从中导入 `enhance` 和 `setTheme`。

页面会动态添加或移除控件时，可以用 `enhance(root, { observe: true })`。卸载整个区域时调用 `ui.destroy()`。更多用法见[动态内容和主题](GUIDE.md#既有-dom动态内容和主题)、[常驻玻璃面板](GUIDE.md#常驻玻璃面板)和 [TypeScript 声明](src/liquid-glass.d.ts)。

## 渲染与兼容性

在 Chromium 中，组件默认用 CSS `backdrop-filter` 和 SVG 位移图实时折射背景，无需截屏。自动模式检测不到 SVG 背景折射支持时会回退到 CSS 模糊。其他浏览器引擎和移动设备仍需实测。支持 HDR 的设备可以打开 [HDR 对照](https://www2.dwscdv3.com/LiquidGlass.js/#hdr)，普通屏幕使用 SDR 高光。

全新浏览器进程首次展开菜单或面板时可能短暂停顿。如果应用已有加载界面，可以在加载期间调用 [`prewarmGlass()`](GUIDE.md#加载时预热菜单和面板)。预热会占用渲染时间，默认关闭。可在[本地预热示例](http://127.0.0.1:4173/?prewarm=1#components)或 `dist/LiquidGlass-loading.html` 中等待完成或点「直接进入」。

## 开发与验证

| 命令 | 用途 |
| --- | --- |
| `npm test` | 运行单元测试和严格 TypeScript 类型检查 |
| `npm run verify:reports` | 用仓库中的数据复核测量记录和排障文档链接 |
| `npm run verify:all` | 构建并执行上述检查，再用本机安装的 Chrome 和 Edge 验证交互与离线入口 |
| `npm run build:pages` | 在 `dist/pages/` 生成独立静态站点，GitHub Pages 从 `gh-pages` 分支根目录发布 |
| `npm run package:local` | 用 Python 3 生成运行库 ZIP、本地 npm 包和源码 ZIP |

想了解手感和高光如何校准，可以打开[实机对照](https://www2.dwscdv3.com/LiquidGlass.js/LiquidGlass-phone.html)逐帧查看，配合[动效依据](MOTION.md)、[尺寸与按压](DENSITY.md)和[亮度测量](HDR-PHONE.md)阅读。排查性能或兼容性问题时，参考 [Chromium 实测](RESULTS.md)和[踩坑记录](PITFALLS.md)。
