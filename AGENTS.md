# 项目开发约定

开始工作时，若项目根目录有 `AGENTS.local.md`，请一并阅读。它记录本机环境与发布步骤，已在项目的 `.gitignore` 中排除，不提交、不打包。任何文档都不记录密钥值。

## 按任务查阅

| 任务 | 先看哪里 |
| --- | --- |
| 启动服务、打开演示 | [README.md](README.md) |
| 接入组件、增强现有 DOM、查参数与事件 | [接入指南](GUIDE.md) 和 [TypeScript 声明](src/liquid-glass.d.ts) |
| 改动组件示例或公开接口 | [组件目录](COMPONENTS.md) 由 [目录脚本](tools/catalog.mjs) 生成。改 [清单](demo/inventory.js)、[示例](demo/examples.js) 或 [库导出](src/liquid-glass.js) 后运行 `node tools/catalog.mjs` |
| 调整手势、菜单过渡、水滴或连续曲率 | [动效依据与复测](MOTION.md) |
| 调整默认大小、按压放大或像素对齐 | [尺寸实测](DENSITY.md) |
| 对照浅色玻璃的投影、滑块和静止提亮 | [浅色录屏与窗口实测](RESULTS.md#浅色玻璃与公开录屏)、[白底控件采样](tools/capture-light.mjs)、[录屏对照](tools/measure-light.py)、[浅色 HDR 试验](test/light-levels.html)、[照片与白底预览](test/light-review.html)、[交互回归](tools/verify-light-review.mjs)、[滑块像素回归](tools/verify-slider-light.mjs)和[圆钮窗口实测](tools/window-light-review.mjs) |
| 校准亮度、高光、折射颜色 | [手机录屏测量](HDR-PHONE.md)、[浏览器 HDR 对照](RESULTS.md#hdr-与实验开关) 和 [搜索框局部对比度](tools/verify-field-ink.mjs) |
| 排查浏览器兼容和历史回归 | [踩坑记录](PITFALLS.md) 按症状查找，条目中有实现与回归测试入口 |
| 定位掉帧、比较渲染路径 | [Chromium 实测](RESULTS.md)、[面板基准](tools/benchmark-sheets.mjs)及[冷启动对照](RESULTS.md#面板冷启动对照)、[面板滑入、拖动与滚动](tools/benchmark-sheet-scroll.mjs)、[触摸起滚与正文帧时](RESULTS.md#在滑入的面板里触摸滚动)及[面板离线统计](tools/report-sheet-scroll.mjs)、[按压光斑对照](tools/compare-panel-light.mjs)、[位移采样误差](tools/verify-sheet-vectors.mjs)、[浏览器模糊分档](tools/probe-blur.mjs)、[首次展开菜单](tools/benchmark-first-menu.mjs)、[着色器跟踪](RESULTS.md#菜单着色器跟踪)及[菜单离线汇总](tools/report-first-menu.mjs)、[色廊滚动](tools/benchmark-gallery.mjs) |
| 半高面板首次上滑卡顿 | [展开与滚动口径](RESULTS.md#半高面板边展开边滚动)、[封面编译对照](RESULTS.md#编辑相册的首张封面)、[封面像素与焦点](tools/compare-sheet-cover.mjs)、[滚动遮罩编译](RESULTS.md#滚动顶栏的遮罩编译) |
| 调整字体、子集和再分发 | [字体说明](FONTS.md) |
| 调整常驻面板及近色反射 | [接入指南](GUIDE.md#常驻玻璃面板)、[面板光学与生命周期](src/panel.js)、[四边与圆角像素检查](tools/verify-panels.mjs)。组件负责材质与装饰层，业务容器保留原有滚动和子节点 |
| 验证色廊接入 | 默认读取 `.worktrees/PERView`，也可用进程环境变量 `PERVIEW_ROOT` 指向本体仓库的根目录。运行 `npm run verify:gallery`，覆盖[资源回退与账号切换](tools/verify-gallery-resilience.mjs)、[账号菜单收回](tools/verify-gallery-account-return.mjs)、[作者与标签菜单](tools/verify-gallery-context.mjs)、[原图与压缩、切换作品和翻页](tools/verify-gallery-navigation.mjs)、[浮动侧栏](tools/verify-gallery-panes.mjs)、[网格浮动提示](tools/verify-gallery-notices.mjs)、[控件拖动与滚动边界](tools/verify-gallery-overflow.mjs)、[分段选择器折射](tools/verify-gallery-segments.mjs)、[阅读器](tools/verify-gallery-reader.mjs)、[应用接入](tools/verify-perview.mjs)和[离线预览](tools/verify-gallery-preview.mjs)。只用[合成数据](tools/gallery-fixture.mjs)，无需启动后端 |
| 测色廊侧栏与翻页帧时 | [滚动基准](tools/benchmark-gallery.mjs)用 `--rim --jpeg` 隔离双栏取色，用 `--sidebar=authors` 或 `--sidebar=tags` 测长列表。[作品查看器基准](tools/benchmark-gallery-viewer.mjs)检查按键、图片加载、动画提交和实际呈现间隔，用 `--rim` 单独开关反射或 `--layers` 做[分层对照](RESULTS.md#查看器折射与静止按钮)。依次单独运行，避免同时跑其他浏览器回归 |
| 导出色廊接入补丁 | `python tools/pack-perview.py` 在 [固定的文件清单](tools/pack-perview.py)中收录页面、最小服务端账号校验、测试和文档。基线 `b441971`，库本身的发布包不含这份补丁。新增文件需要同步清单后再导出 |
| 调整加载时预热 | [接入示例](GUIDE.md#加载时预热菜单和面板)、[预热序列](src/prewarm.js)、[取消与画面回归](tools/verify-prewarm.mjs)、[加载对照](tools/benchmark-prewarm.mjs)、[撤下加载层](tools/benchmark-reveal.mjs)、[菜单首击](RESULTS.md#从加载入口到首次点击菜单)、[面板起滚](RESULTS.md#从加载入口到面板首次滚动)和[从准备到交互的总等待](RESULTS.md#不额外等待的加载示例) |
| 测试、打包、更新演示 | [开发与验证](GUIDE.md#开发与验证)、[发布静态站点](GUIDE.md#发布静态站点)、[本地打包与测试](GUIDE.md#本地打包与测试) |

## 排查样式冲突

优先用 Chrome DevTools MCP 连接本次测试的隔离 Chrome。用 `take_snapshot` 取得控件 UID，`get_css_styles` 核对生效和被覆盖的声明，`evaluate_script` 检查伪元素及镜片、着色、高光等内部层。无障碍快照未列出的层可用 CDP 的 `CSS.getMatchedStylesForNode` 追查。固定主题、背景和缩放，等动效停稳后逐层开关并截图对照。MCP 未挂载时可在临时目录运行 `chrome-devtools-mcp` 或直接用 Playwright 连接 CDP。

## 维护开发记录

发现新坑、调整规避措施、旧问题复发或确认可以移除规避代码时，在同一批改动里更新 [PITFALLS.md](PITFALLS.md#maintain) 对应条目和回归方法。区分实测结果与推测，保留已解决问题的复现条件。运行 `npm run verify:reports` 核对测量记录、排障链接和本页索引。
