# LiquidGlass.js 宣传片《让网页有触感》

36 秒，60 fps。横版 16∶9，竖版 9∶16。每个画幅单独取景、排字、录入手势。成片为 H.264 High、BT.709 SDR、AAC 立体声，输出到 `dist/film/`。本目录独立于演示页与组件发布包。

## 在本地制作

从仓库根目录运行。需要项目已有的 npm 开发依赖、支持 WebGL 2 的 Chrome 或 Edge，以及含 libx264 和 AAC 编码器的 FFmpeg。没有安装开发依赖时先运行 `npm ci`。使用 Edge 时加 `--channel=msedge`。拍摄时只请求本机项目服务器。

```sh
node film/render.mjs
node film/render.mjs --portrait
node film/render.mjs --size=2160
```

默认短边为 1080 像素。逐个运行可以降低内存压力。先用少量帧确认字幕、图标、控件动作和取景，再渲染整片。`--stills` 接收从片头起算的秒数，按最近的帧采样，写入 `.test-output/film/`。未截图的中间帧也推进手势和弹簧。`--shots` 接收下表的镜头编号。单独重拍后，使用相同的画幅和短边参数加 `--assemble` 合成，所有镜头都需要已存在。

```sh
node film/render.mjs --size=540 --stills=1.9,5.2,10.4,14.2,17.4,18.65,22.9,26.5,30,34
node film/render.mjs --portrait --shots=4
node film/render.mjs --portrait --assemble
```

封面取自第 110 帧（从 0 计数），可在合成后独立导出。横竖版的封面各用一个文件名，建议在各自最高分辨率的成片上执行。

```sh
node film/render.mjs --size=2160 --cover
node film/render.mjs --portrait --cover
```

| 镜头 | 时间（秒） | 画面与交互 |
| --- | --- | --- |
| 0 | 0–4 | 玻璃球微距，镜头拉远露出字标 |
| 1 | 4–8 | 按住收藏，拉动并回到原点击区松手 |
| 2 | 8–12 | 两侧圆钮靠近收藏按钮，三者融合，海浪从爱心中央展开 |
| 3 | 12–16 | 玻璃标签栏切换海岸、沙丘和山湖 |
| 4 | 16–20 | 按住省略号，上滑选择「调节光线」 |
| 5 | 20–24 | 拖动原生滑块，用它的值控制山湖入夜 |
| 6 | 24–28 | 给同一个复选框加 `data-lg="switch"`，调用 `enhance(document)` 后轻点开关 |
| 7 | 28–32 | 展开组件，显示[组件清单](../demo/inventory.js)中的交互示例总数 |
| 8 | 32–36 | 项目标志、演示地址和二维码 |

## 真实组件与摄影

[舞台](stage.js)直接导入 [LiquidGlass.js](../src/liquid-glass.js)，使用[库样式](../src/liquid-glass.css)和 Playwright 鼠标输入。菜单只指定向上展开。菜单宽度、圆角、字重、图标、内边距、行距与高光随组件默认值。工具栏只改变外侧按钮的位置，停止后使用默认间隙。滑动条和标签栏的可用宽度由各自的业务容器决定。

以下是当前库在默认比例 1.375 下的拍摄检查，单位为 CSS px。数值用于校验浏览器布局，舞台不把它们写回控件。

| 元素 | 实测值 |
| --- | --- |
| 圆形按钮与工具栏 | 静止直径 60，图标宽 28，融合后相邻按钮间隔 14 |
| 向上展开的三行操作菜单 | 宽 313.5，高 220，外圆角 44，内边距 11 |
| 菜单项 | 高 66，行间无额外间隔，图文间距 17.875，字号 22，图标宽 27.5 |
| 标签栏 | 高 88，图文间距 2.75，字号 17.875，图标宽 31.625 |
| 滑动条 | 高 52，轨道高 8.25，左右图标与控件相距 4.125 |
| 开关 | 宽 88，高 52，轨道高 38.25 |

在[渲染脚本](render.mjs)的 `cameras` 中设置每个镜头的视野。改变 CSS 视口及每 CSS 像素对应的输出像素数来拍特写。保留组件的默认 `--lg-scale`，避免单独放大字、图标和行高，又让菜单保持固定宽度。不要给控件祖先加半透明滤镜做转场，Chromium 可能因此无法折射控件后面的场景。

每个输出帧推进一次 Playwright 的 16 ms 动画帧。组件的 `MotionClock` 只补偿 16 ms 与 1/60 秒的差值。长按检测仍由组件和浏览器的输入事件驱动。`checkDefaults` 核对菜单、工具栏等元素的实际 CSS 尺寸。完整拍摄还检查点击、两次标签切换、菜单选择和表单值事件。组件库调整默认值时，应先检查新画面，再同步断言。

## 素材

- 片头的玻璃球由 [WebGL 着色器](studio.glsl)计算前后两次折射、色散、内部反射和灯光。流光、场景过渡、山湖延时与星空是为宣传片编排的背景效果，见[风景着色器](panorama.glsl)。
- 风景使用项目自带的 [海岸](../demo/coast.webp)、[沙丘](../demo/dunes.webp)和[山湖](../demo/alpine.webp)。[图标](icons.js)保留原风景演示的线稿。水滴标志读取 [index.html](../index.html) 的 `#brand-drop`。中文使用仓库的 Noto Sans SC，见[字体说明](../FONTS.md)。西文优先调用本机 Segoe UI Variable。
- `flow.flac` 是为本片用 Sound 生成的原创器乐配乐，48 kHz 立体声，无损转存。乐曲 120 BPM，按 4 秒为一组编排画面。合成时只在末尾 0.35 秒做淡出。
- [二维码](demo-qr.svg)指向[在线演示](https://www2.dwscdv3.com/LiquidGlass.js/)。地址变更时同步替换图案、片尾网址和校验地址。

## 检查成片

[校验脚本](check.py)使用 Python、PyAV、NumPy、OpenCV，逐帧检查时长、帧时间、音频采样数和电平，从编码后的第 33、34 秒和最后一帧分别读取二维码。一次提供多个版本时还会比对解码后的音频。校验依赖与网页和拍摄流程相互独立。

```sh
python film/check.py dist/film/LiquidGlass-1080p60.mp4 dist/film/LiquidGlass-vertical-1080p60.mp4 dist/film/LiquidGlass-2160p60.mp4
```
