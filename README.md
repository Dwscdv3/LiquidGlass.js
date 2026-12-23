# LiquidGlass.js

**正在开发中。** 这是一个面向 Chromium 的液态玻璃 DOM 组件库。组件接口和视觉效果仍在调整。

[在线体验](https://www2.dwscdv3.com/LiquidGlass.js/) · [相册](https://www2.dwscdv3.com/LiquidGlass.js/#album) · [实机对照](https://www2.dwscdv3.com/LiquidGlass.js/LiquidGlass-phone.html) · [最小示例](https://www2.dwscdv3.com/LiquidGlass.js/quickstart.html)

拖动标签栏切换风景，按住两侧的按钮滑选菜单。建议用桌面版 Chrome 或 Edge 体验。

## 本地运行

```sh
npm ci
npm run build
npm start
```

访问[本地演示](http://127.0.0.1:4173/#components)，或直接打开 `dist/LiquidGlass.html`。

应用本来就有加载界面时，可以在这段时间调用 [`prewarmGlass()`](GUIDE.md#加载时预热菜单和面板)。打开[预热示例](http://127.0.0.1:4173/?prewarm=1#components)或 `dist/LiquidGlass-loading.html`，可等它完成，也可点「直接进入」。普通入口不会自动预热。

`npm run build:pages` 会在 `dist/pages/` 生成独立静态站点。GitHub Pages 从 `gh-pages` 分支根目录发布。

[接入指南](GUIDE.md) · [组件目录](COMPONENTS.md) · [实机测量](HDR-PHONE.md) · [开发踩坑与浏览器兼容](PITFALLS.md)
