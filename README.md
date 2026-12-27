# LiquidGlass.js

LiquidGlass.js 是一个面向 Chromium 的原生 DOM 组件库，给现有网页加上 iOS 风格的液态玻璃。按住按钮，触点附近会亮起来。向外拖动，玻璃和文字一起拉伸，松手后弹回原位。滚动页面时，玻璃边缘会实时折射下方的图片和文字。

[在线体验](https://www2.dwscdv3.com/LiquidGlass.js/) · [组件目录](COMPONENTS.md) · [接入指南](GUIDE.md)

**项目正在开发中**，接口和视觉细节仍会调整。建议用桌面版 Chrome 或 Edge 体验。

## 本地运行

安装 Node.js 20 或更高版本和 npm 后，在仓库根目录运行以下命令。

```sh
npm ci
npm run build
npm start
```

打开[本地组件库](http://127.0.0.1:4173/#components)，或双击 `dist/LiquidGlass.html` 离线使用。按名称搜索组件，点击卡片右上角的 `</>` 即可查看接入代码。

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

在 Chromium 中，组件默认用 CSS `backdrop-filter` 和 SVG 位移图实时折射背景，无需截屏。自动模式检测不到 SVG 背景折射支持时会回退到 CSS 模糊。高光根据显示环境选择 HDR 或 SDR。其他浏览器引擎和移动设备仍需实测。

首次展开菜单或面板时可能短暂停顿。如果应用已有加载界面，可以在加载期间调用 [`prewarmGlass()`](GUIDE.md#加载时预热菜单和面板)。预热会占用渲染时间，默认关闭。

## 开发与验证

| 命令 | 用途 |
| --- | --- |
| `npm test` | 运行单元测试和严格 TypeScript 类型检查 |
| `npm run verify:reports` | 用仓库中的数据复核测量记录和排障文档链接 |
| `npm run verify:all` | 构建并执行上述检查，再用本机安装的 Chrome 和 Edge 验证交互与离线入口 |
| `npm run build:pages` | 在 `dist/pages/` 生成独立静态站点，GitHub Pages 从 `gh-pages` 分支根目录发布 |
| `npm run package:local` | 用 Python 3 生成运行库 ZIP、本地 npm 包和源码 ZIP |
