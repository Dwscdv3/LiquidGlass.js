# LiquidGlass.js · Chromium 实测

在 Windows 上测试了 Chrome 159.0.8154.108 和 Edge 159.0.4402.72。建议普通网页采用 **SVG 背景折射 + HDR AVIF 遮罩高光**。需要动态控制光源方向时可单独启用 WebGPU 高光。两种方式都保留原有网页结构。

[离线实验页](dist/LiquidGlass.html) · [接入说明](GUIDE.md) · [基础材质与光源读数](measurements.json) · [交互与实际控件读数](motion-measurements.json)

## 背景路径

| 路径 | 本次结果 | 适用范围 |
| --- | --- | --- |
| CSS backdrop-filter | 模糊和饱和度有效，网格保持原来的走向 | 基础降级 |
| SVG feDisplacementMap + backdrop-filter | 曲面边缘折射，中心保持平直，滚动同步 | 已有 DOM 的首选 |
| html2canvas + WebGL2 | 可以折射快照，移动镜片时复用纹理。背景变化后需要重拍 | 静态内容或可控的低频刷新 |
| WebGPU 直接采样画布 | 可以对已有像素源做折射和模糊 | 可控图像、画布和渲染管线。演示的网页列表会回到 DOM 模式 |
| HTML-in-Canvas + WebGPU | 成功渲染真实列表，点按、滚动和镜片更新有效 | 可以把背景子树放入画布的场景，不能随意读取其他 DOM |

**条纹测试。** 关闭模糊，在 12 CSS px 周期的黑白条纹上取样，同一位置对比有无位移的红通道平均绝对差，范围 0–255。Chrome 1× 的中心为 0，侧边为 134.69。Chrome 2× 的中心为 0.02，侧边为 132.56。Edge 的结果接近。普通模糊对照组在中心约为 109。位移图必须显式设置 CSS 像素宽高，零尺寸 SVG 内的百分比可能导致整块背景偏移。

**滚动测试。** 把同一个 DOM 列表滚动 153 CSS px，比较镜片内部区域。Chrome 1× 复测的 SVG 差为 12.737，HTML-in-Canvas 为 12.132，未刷新快照为 0，手动刷新后为 12.315。Edge 和 2× 离线测试也通过了变化与静止断言。这里的差值只能检验内容是否随滚动更新，不代表与 iOS 的相似程度。

**速度。** 初版基础材质的[基准读数](measurements.json)保留在项目中。无头浏览器内，846 × 629 CSS px、DPR 1，html2canvas 预热后测 8 次，Chrome 中位数 160.9 ms，Edge 中位数 168.45 ms。CSS、SVG 和 HTML-in-Canvas 以每帧 4 px 更新列表时，requestAnimationFrame 回调间隔的中位数均为 16.6–16.7 ms。该值不能证明显示器实际提交帧率或 GPU 成本。复杂页面需要单独测量。

### 直线在按压时的横向漂移

[条纹测试](tools/verify-vector.mjs)把竖线和横线投到镜片上，跟踪与边界相切方向的误差。竖线在上、下两端测水平偏移，横线在左、右两端测垂直偏移。下表前四列是按住时的读数，末列含静止、按住、回位及中心线在内的最大绝对偏差，单位为 CSS px。Windows 取样使用 FP16 窗口合成结果。

| 版本 | X上 | X下 | Y左 | Y右 | 最大偏差 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 旧版 Chrome 合成 | -9.000 | 4.001 | -2.000 | 1.000 | 9.000 |
| Chrome 实际合成 | 0.003 | 0.004 | 0.000 | 0.000 | 0.059 |
| Edge 实际合成 | 0.003 | 0.004 | 0.000 | 0.000 | 0.059 |
| Chrome 实验 实际合成 | 0.003 | 0.004 | 0.000 | 0.000 | 0.059 |

原先 SVG 用彩色通道保存两个方向的位移，色彩变换会把纵向变化带到水平方向。现在[位移图](src/optics.js)用透明度通道保存水平分量，用中性灰的绿色通道保存垂直分量。以下是强制不同色彩配置时的最大绝对偏差。它们验证矢量解码，不能用来判断实际屏幕的 HDR 亮度。

| 浏览器 | sRGB | Display-P3 | HDR10 | Rec.2020 |
| --- | ---: | ---: | ---: | ---: |
| Chrome 强制色域 | 0.046 | 0.046 | 0.032 | 0.046 |
| Edge 强制色域 | 0.046 | 0.046 | 0.034 | 0.046 |
| Chrome 实验 强制色域 | 0.046 | 0.046 | 0.034 | 0.046 |

[边缘测试](tools/verify-edges.mjs)在 100%、125%、150%、175% 和 200% 下核对上下左右四条边，以及搜索框重复聚焦前后的反射。标准控件高 60 CSS px。另有一组故意设置为 60.5 px，并改变起点的小数部分，检查 SVG 采样尺寸是否跟随浏览器实际绘制的物理像素。

## 动效与连续轮廓

[采样数据](motion-measurements.json)给出三个环境的结果。尺寸依据与手工拟合误差见[动效依据](MOTION.md)。下列对比检验网页实现内部是否一致。只有使用视频的那部分拟合能回答与原片的差异。

### 对照四段手机录屏

[实机对照页](dist/LiquidGlass-phone.html)提供十段回放和可直接操作的网页组件。Chrome、Edge 及开启实验性平台功能的 Chrome 均以离线方式解码原始 MP4。用 `requestVideoFrameCallback` 读取 64 个跳转位置，帧时间与目标时间相差均小于 0.001 毫秒。这里检验的是跳转精度。页面实时播放仍可能丢帧。

- [下拉菜单](tools/verify-pull-down.mjs)按录屏的起点和终点定位，比较 165 帧的四条边。660 个样本的平均绝对偏差为 1.21 CSS px，P95 为 5.10，单条边最大偏差为 24.73。最大值出现在快速展开时。同一素材也用于拟合，结果只适用于这组样本。
- [工具栏](tools/verify-toolbar.mjs)在展开、融合、交互式返回和取消后检查轮廓。[两轮实测](MOTION.md#工具栏怎样合并和分开)比较了 260 帧内的 1,040 个边界位置和 1,820 条横线。浏览器的四边平均偏差为 0.32 CSS px，P95 为 0.67，最大为 75。原片的三帧中线轮廓数与连续动画不符。
- [亮度与颜色测量](HDR-PHONE.md)包含 4,432 个显示帧的 PQ 亮度、4,087 个静止边缘取样点、3,044 个按压对照点、字形和底面分区、彩色气泡前后的真实取样。普通截图只校验白点以内的明暗与色差，HDR 用 FP16 窗口采样复测。用 `node tools/check-phone.mjs` 可离线核对这些数值。
- [导航栏](tools/verify-tab-reference.mjs)以录屏中水珠的横坐标驱动网页。在 684 个可量出下沿的位置，水珠高度的均方根误差为 1.91 原片像素。只平移不变形的对照为 3.97。这里没有用输入轨迹预测横坐标。第四段右侧的辅助触控已从标准按钮的放大模型和导航区域亮度统计中排除。

### 按下和四向拉伸

按住 78 CSS px 宽的[分享按钮](tools/verify-motion.mjs)，Chrome 1× 的横纵比例都是 1.205，长边增至 94 CSS px。再向右拉，长轴为 1.318，短轴为 1.119，中心向右偏移 11.63 CSS px。松手后恢复，布局未移动。两颗相邻镜片在连接处的覆盖值分别为融合时 255、分离后 0。

[按压尺寸](DENSITY.md)对比了固定长边增量、固定面积增量与随短边变化的增量。44 pt 圆钮与 116 × 44 pt 胶囊，在实录中的内部笔画分别对应长边增加 15.92 和 15.97 pt。[几何回归](tools/verify-geometry.mjs)跟踪五个控件、23 个时刻的文字、图标与玻璃外轮廓，另在五种搜索栏尺寸下检查文字拖选。长边 320 CSS px、比例 1 的搜索栏，初始高度为 36、44、60 CSS px 时，按住目标都是 336 CSS px 宽，高度分别为 37.8、46.2、63 CSS px。这部分是网页实现的预测。

同一胶囊按稳后的连续 16 帧，折合长边增加的中位数为 16.02 pt。相对「增加 16 pt」的均方根误差为 0.04 pt，固定面积的误差为 0.84 pt。[斜拉和回位](MOTION.md#长条按钮如何变形)另核对了 351 帧拖动和 33 帧回位，区分底面位置、字形倍率与网页实际排版。

[回位和提亮对照](tools/verify-replay.mjs)分别在桌面页面及 352 像素宽的离线页面回放。Apple 演示的 14 帧覆盖 42 个几何读数，包含水平位移、宽度和高度。以相同的松手时刻与初始姿势重算，旧模型平均绝对误差为 6.39 像素，新模型为 1.39。浏览器实际样式矩阵换算回原片的结果也为 1.39，最大差约 6.08。片段从已经向右拉住的状态开始，实际手指运动和设备输入延迟未测。

[MacStories 录屏](https://www.macstories.net/stories/ios-and-ipados-26-the-macstories-review/3/#buttons-toolbars-and-tab-bars)另取 24 帧，组合按钮高度平均差约 0.88 像素。视频里图标深色区域的红通道和网页图标的 `currentColor` 平均差为 6，量程 0–255。该值反映提亮时序，经过压缩的视频采样和滤镜之前的 CSS 色值不是同一种物理光度测量。录屏中的相邻省略号在网页中使用独立按钮。白底下组合玻璃的投影只覆盖轮廓外部，内部和融合中心的红通道均测到 255。数值与外推限制见[采样说明](MOTION.md#按钮为什么需要多条时间曲线)。

[触摸测试](tools/verify-contact.mjs)在同一个图案上保持按压或拖动，每个姿势分别启停折射，统计红通道差大于 60 的像素。Chrome 的一组样本如下。取消后再次得到初始值。统计量受图案和裁剪位置影响，不能直接衡量折射强弱。

| 静止 | 按住 | 上 | 下 | 左 | 右 | 斜向 | 取消后 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5518 | 9024 | 8748 | 8862 | 8874 | 9330 | 9366 | 5518 |

[边角验证](tools/verify-contour.mjs)在 16 组形状和像素密度下比对 CSS 剪裁和光学场。Chrome 采样点中，半透明边界的最大距离误差为 0.33 CSS px。连续边角通过延伸肩部和改变超椭圆指数近似。正圆和胶囊的圆端保留。另一个[放大镜测试](tools/verify-lenses.mjs)中，原本 10 像素的图案在 1×、2× 样本里分别量到 18 和 19。

### 控件的松手光照

[光斑测试](tools/verify-ripple.mjs)记录了 13 类控件，下面列出 Chrome 的部分样本。前三个数是按住、松手后 80 ms 和 208 ms 的遮罩半径，单位为 CSS px。末列是松手后 448 ms 的透明度。它反映了动画进度，实际发光亮度见下方的窗口取样。

| 控件 | 按住半径 | 80ms半径 | 208ms半径 | 448ms透明度 |
| --- | ---: | ---: | ---: | ---: |
| 长条按钮 光场 | 90.0 | 112.3 | 223.1 | 0.00 |
| 独立圆钮 光场 | 90.0 | 93.8 | 114.4 | 0.00 |
| 宽搜索框 光场 | 90.0 | 117.3 | 230.9 | 0.00 |
| 融球分组 光场 | 90.0 | 94.7 | 115.9 | 0.00 |
| 开关轨道 光场 | 90.0 | 93.8 | 114.4 | 0.00 |
| 连续滑块 光场 | 90.0 | 114.5 | 216.5 | 0.00 |
| 分段选择 光场 | 90.0 | 108.8 | 194.0 | 0.00 |
| 标签栏 光场 | 90.0 | 112.3 | 223.2 | 0.00 |

### 按钮展开为菜单，再返回

[交接测试](tools/verify-handoff.mjs)让按钮保持拉伸并展开菜单，在 18、45、89、138、250 ms 时反向收回并立即重开。修复前，18 ms 案例在按压交给菜单时最大位置或尺寸差为 15.02 CSS px，回收起点差为 14.19 px。修复后上述五个时刻，同一时刻交接前后的矩形差均为 0，按压光强连续。测试只衡量瞬间跳动，时间曲线另与[Apple 05:05 演示](https://developer.apple.com/videos/play/wwdc2025/219/?time=305)比对。

在同一片段的 19 个时刻，按 960 × 540 参考画面的像素计算平均绝对误差。上一次拟合只按缩略图里的宽度驱动整个外框，还把请求的播放位置当作了帧时间。这次用解码帧时间重新量取四条边与菜单行，分别拟合。Chrome 中的结果如下。

| 对照量 | 样本数 | 上次平均误差 | 本次平均误差 | 本次最大误差 |
| --- | ---: | ---: | ---: | ---: |
| 四边位置 | 76 | 7.23 | 1.30 | 4.65 |
| 第二、三行中心 | 25 | 15.19 | 1.01 | 2.81 |
| 文字左端 | 14 | — | 0.96 | 2.71 |

[原始读数](test/menu-reference.mjs)包含判断边缘和文字位置的人工误差。网页侧取 CSS 变换后的 DOM 矩形，文字测量发生在折射与模糊之前。只统计原片可辨认的位置。数据用于衡量同一段视频的拟合效果，不能外推为其他系统版本、其他控件或材质的精度。

[菜单像素对照](tools/verify-menu.mjs)逐层关闭指定效果并统计红通道差至少 32 的像素。下表使用 Chrome 默认配置、相同的局部范围和程序绘制的背景。前景折射只参与形变过程，稳定后移除，保留 DOM 文字和背景透镜。

| 关闭的效果 | DPR 1 | DPR 2 |
| --- | ---: | ---: |
| 过渡过程中文字折射 | 2222 | 9338 |
| 默认毛玻璃下的背景折射 | 127 | 499 |
| 中央磨砂 | 674 | 2667 |
| 背景滤镜整体 | 1923 | 8522 |
| 无模糊条纹上的折射 | 6412 | 25496 |

[菜单的键盘测试](tools/verify-dom.mjs)覆盖链接、按钮、带勾选标记的嵌套文字和无空格长文件名。在 320 × 480 的 Chromium 模拟窗口中，原先溢出菜单 175 CSS px 的内容换行后完整留在菜单内。模拟系统强制颜色时，按方向键移动会显示 2 px 的系统高亮色焦点框。

[上下文菜单测试](tools/verify-preview.mjs)用浏览器触摸注入、键盘和右键试相册长按。预览交给大图时，位置、宽高、圆角五个量在模块页和离线页都连续。交接前后的五项差值均须小于 0.05 CSS px。还覆盖横屏换位、翻页后回到新缩略图、焦点恢复和卸载。

### 收回时有没有丢帧或闪白

[连续窗口取样](tools/window-menu.mjs)在每种浏览器配置中各做十次交接，包括点外侧、选项执行、触摸、长按、快速反向、拖出松手和点空白。对收回的末段，逐帧测量按钮的覆盖率、玻璃亮度、边缘和图标。快速反向时仍可能保留按压光，单独检查最终一帧。对其中三次保持菜单打开的松手，从松开后 140 ms 起到点菜单外侧为止，额外检查各行的空白区域。末列是这些区域的峰值，CSS 白为 100。

| 窗口 | 捕获帧总数 | 其中松手后检查行底的帧数 | 行底峰值 |
| --- | ---: | ---: | ---: |
| Chrome 默认收回 | 584 | 53 | 4.88 |
| Chrome 实验收回 | 618 | 59 | 4.87 |
| Edge 默认收回 | 615 | 60 | 4.87 |

连续取样能发现合成层交接时的短暂异常。没有捕获到的帧无法据此判定。

### 首次展开的停顿

[首次展开测试](tools/benchmark-first-menu.mjs)在 412 × 812、DPR 2 下运行。每轮启动独立 Chrome 进程，统计菜单从调用打开方法到展开结束时，两次动画回调的最长间隔。下表的单位是毫秒。

| 默认菜单 | 第 1 轮 | 第 2 轮 | 第 3 轮 | 中位数 |
| --- | ---: | ---: | ---: | ---: |
| 初始版本 | 212.4 | 195.9 | 213.8 | 212.4 |
| 字形子集、分层磨砂和直边复用 | 71.4 | 69.1 | 106.7 | 71.4 |
| 重新拟合轨迹和文字清晰度后 | 177.5 | 194.4 | 72.0 | 177.5 |
| 独立计算文字失焦与边缘柔化后 | 71.6 | 88.2 | 71.3 | 71.6 |
| 实机下拉菜单与对称采样 | 233.5 | 216.6 | 283.4 | 233.5 |

实机下拉菜单会随着边界更新折射场，并在收起时改变轮廓和光学覆盖范围。前四组使用较早的菜单形变路径。最后一组使用实机下拉菜单和对称采样，包含的视觉效果不同。三轮样本不足以把变化归因于单一因素。该表从直接调用 `menu.open()` 开始计时。实际触摸还会经过按钮按下阶段，见下一组。

另一组[重复展开测试](tools/benchmark-motion.mjs)中，Chrome 和 Edge 再次展开的回调间隔第 95 百分位分别为 115.9、33.2 ms。第一次展开时，绘制函数单次执行最长分别为 253.9、26.4 ms。首次运行仍可能卡顿，未验证实体 iPhone 的 120 Hz 流畅度。

### 从按压到菜单收回

[触摸回放基准](tools/benchmark-phone.mjs)打开实机对照页，切换到「直接操作」。从触摸省略号的 `pointerdown` 开始计算，等菜单稳定后按 Escape 收回，连续运行三轮。它包含触发按钮先亮起、抬升和回落的时间。这里使用离线页面和全新浏览器进程。下面列出各阶段最大的动画回调间隔，单位为毫秒。

| 浏览器 | 首次展开 | 首次收回 | 第二次展开 | 第二次收回 | 第三次展开 | 第三次收回 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome 触摸 | 433.9 | 66.5 | 100.0 | 34.0 | 183.2 | 33.3 |
| Edge 触摸 | 466.8 | 50.6 | 100.1 | 34.3 | 183.5 | 33.0 |

第三轮中，Chrome 从按下到菜单稳定用时 751.6 ms，收回用时 463.0 ms。Edge 分别用时 755.8、454.8 ms。这里以组件的完成事件为终点，回调顺序和显示刷新的相位会影响测得的总时长。

省略号的光斑随触点偏移，菜单接替按钮时短暂保留逐渐消退的余光。两张透明度纹理由代码生成，背景仍取自网页。在 3 倍设备像素比下，[多位置测试](tools/verify-phone-light.mjs)比较八个触点上的光斑及余光与解析渐变的 RGB 码值差异。平均差 0.13，最大差 2。另在两次点按的 16 帧里取 256 个底面样本，网页相对录屏的均方根误差由 4.566 降至 0.673。详见[亮度对照](HDR-PHONE.md#同一枚省略号的两次点按)。

首次按压仍有可察觉的卡顿。各组都是局部样本，启动时的缓存和浏览器调度会影响结果。`requestAnimationFrame` 回调间隔无法测出屏幕实际提交帧率。

## HDR 与实验开关

主屏开启 HDR，Windows 报告 SDR 白设置为 100 尼特。用隔离的有界面浏览器窗口，去掉 Playwright 的强制 sRGB 配置。Chrome 的两次对照分别以 `--no-experiments` 和 `--enable-experimental-web-platform-features` 启动，并核对运行参数。仅采样随机标题标识的测试窗口。Windows Graphics Capture 使用 FP16，读取同一水平线上的 scRGB 绿色通道，同窗口 CSS 白色归一为 1。

| 项目 | Chrome 关闭实验 | Chrome 开启实验 | Edge 默认或关闭实验 |
| --- | ---: | ---: | ---: |
| CSS 白色加 brightness(4) | 1.00× | 1.00× | 1.00× |
| 4× AVIF 整块 | 4.01× | 4.01× | 4.01× |
| 4× AVIF 加完全不透明的 CSS 遮罩 | 4.01× | 4.01× | 4.01× |
| WebGPU 线性画布写入 2 | 2.00× | 2.00× | 2.00× |
| WebGPU 线性画布写入 4 | 4.00× | 4.00× | 4.00× |
| Canvas 2D 线性 Float16 写入 4 | 4.00× | 4.00× | 4.00× |
| CSS rec2100-linear 颜色语法 | 无效 | 有效，受合成影响 | 无效 |
| 4× 光源，实际镜片自动模式峰值¹ | 2.61× | 2.61× | 2.61× |

¹ 实际镜片测试在白底上旋转胶囊，沿固定水平线取相应区域最大值。透明度和高光方向都会影响数值。这里测量到的是操作系统窗口捕获链路的数值。它能验证高光跨越 SDR 白，无法测量面板物理亮度或完整屏幕色调映射。

### 实际按压时哪些内容变亮

[控件测试](test/press-live.html)在同一控件上从左至右布置白色图标、灰色图标和空白玻璃。分别按住三处，另从灰色图标向右拉 65 CSS px。下表给出 Chrome 关闭实验平台功能时的窗口 FP16 绿色通道，保留原始 scRGB 数值。悬停、松手和相邻控件作为对照。

| 位置 | 静止 | 按白色 | 按灰色 | 由灰向右拉 | 按玻璃 | 松手后 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 白色图标 | 1.24805 | 1.98184 | 1.24805 | 1.24805 | 1.24805 | 1.24805 |
| 灰色图标 | 0.30762 | 0.30762 | 0.94395 | 0.44282 | 0.30762 | 0.30762 |
| 玻璃表面 | 0.44981 | 0.44819 | 0.44819 | 0.64082 | 1.15645 | 0.44981 |
| 邻近按钮白色 | 1.24805 | 1.24805 | 1.24805 | 1.24805 | 1.24805 | 1.24805 |
| 邻近按钮灰色 | 0.30762 | 0.30762 | 0.30762 | 0.30762 | 0.30762 | 0.30762 |
| 页面对照点 | 0.39746 | 0.39746 | 0.39746 | 0.39746 | 0.39746 | 0.39746 |

这组测试使用通用样式，前景是实色块。调整前，直接按白色时读数为 1.81875，直接按玻璃时为 1.15664。把部分柔光换成局部 HDR 光源后，白色的亮度增幅从约 46% 提到 59%，玻璃读数的变化小于 0.001。单色文字的遮罩和亮度曲线另测。

按住灰色时两端基本不变。向右超过一枚标准按钮的距离后，照明半径从 66 扩到 132 CSS px，灰色处的亮度降低，右侧玻璃开始变亮，左端仍暗。三个窗口都使用独立测试配置，**本机的 HDR AVIF 路径无需开启实验平台功能**。没有调整日常浏览器的设置。

### 文字与底面

[局部文字测试](test/ink-live.html)用两组三个实心蓝色字形作为取样靶，避开抗锯齿的边缘。在同一位置隐藏文字，单独量取底面。下表按线性 RGB 的亮度 Y 计算，以同一窗口的 CSS 白为 100。按住左边的字形，向右移动 53 CSS px，再回到起点。此时已切换到扩散模式，直到松手。右端字形是同一控件内的远端对照。

| 取样 | 静止 | 初按峰值 | 按稳 | 按稳底面 | 移回 | 移回底面 | 移回时远端 | 松手后 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome 默认字形 | 24.82 | 1476.45 | 402.50 | 40.53 | 265.19 | 16.33 | 24.81 | 24.82 |
| Chrome 实验字形 | 24.82 | 1476.45 | 402.50 | 40.53 | 265.19 | 16.33 | 24.81 | 24.82 |
| Edge 默认字形 | 24.82 | 431.83 | 402.18 | 40.53 | 264.94 | 16.33 | 24.79 | 24.82 |

从按下事件到窗口采样线出现亮度变化的时长如下，单位为毫秒。起亮阈值为静止亮度的 110%。第二次在同一窗口和位置按下，浏览器可复用已编译的着色器和字形。每列只有一次采样。窗口采样的时刻还会受捕获频率与系统调度影响。

| 取样 | 首按起亮 | 首按峰值 | 再按起亮 | 再按峰值 |
| --- | ---: | ---: | ---: | ---: |
| Chrome 默认时序 | 489.0 | 672.0 | 76.0 | 159.0 |
| Chrome 实验时序 | 580.0 | 613.0 | 77.0 | 160.0 |
| Edge 默认时序 | 1197.0 | 1247.0 | 54.0 | 438.0 |

窗口合成值不能推算物理屏幕的峰值亮度，也不能从 SDR 截图反推。原片的压缩像素、亮边及 [HDR 材质样本](HDR-PHONE.md)另列。

### 色廊的控件和面板

[窗口取样](tools/window-gallery.mjs)只打开离线模拟数据和程序生成的插图。每个样本来自带唯一标记的浏览器测试窗口。按线性亮度加权，并把该窗口的 CSS 白色设为 100。以下数值用于比较 Windows 合成输出，没有测量显示器的物理峰值。Chrome 和 Edge 常规组禁用实验，Chrome 实验组打开实验性网页平台功能。

工具栏“视图设置”分别测浅色和深色的边缘峰值，以及深色按压时内部的峰值。后两列是“只看关注”的深色边缘。通透度和模糊均保持默认，按下时同时检查相邻的玻璃是否进入融合。

| 浏览器 | 浅色静止 | 浅色按压 | 深色静止 | 深色按压 | 深色内部 | 关注静止 | 关注按压 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome 色廊按钮 | 211.22 | 319.46 | 5.09 | 124.28 | 683.53 | 5.11 | 49.69 |
| Edge 色廊按钮 | 211.22 | 319.02 | 5.09 | 121.58 | 682.23 | 5.11 | 49.69 |
| Chrome 实验 色廊按钮 | 211.22 | 318.66 | 5.09 | 120.44 | 682.23 | 5.11 | 49.69 |

深色菜单在触点周围取 44 × 44 px 区域的均值，松手后 192 ms 记录扩散中的亮度。文字另按“外观”字形的包围框取峰值。

| 浏览器 | 底面静止 | 底面按压 | 底面扩散 | 底面复位 | 文字静止 | 文字按压 | 文字复位 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome 色廊菜单 | 0.96 | 2.37 | 1.05 | 0.96 | 46.86 | 180.87 | 46.86 |
| Edge 色廊菜单 | 0.96 | 2.36 | 1.05 | 0.96 | 46.86 | 180.87 | 46.86 |
| Chrome 实验 色廊菜单 | 0.96 | 2.37 | 1.05 | 0.96 | 46.86 | 180.87 | 46.86 |

深色搜索框在上边缘正中取 52 × 12 px 的峰值。后四列是距触点 127 px、24 × 16 px 空白区的均值，用来检查涟漪在松手后何时经过初始光斑之外的区域。

| 浏览器 | 边缘静止 | 边缘按压 | 边缘复位 | 远处静止 | 远处按压 | 远处扩散 | 远处复位 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Chrome 色廊搜索 | 3.59 | 54.16 | 3.59 | 1.11 | 1.10 | 1.93 | 1.11 |
| Edge 色廊搜索 | 3.59 | 53.64 | 3.59 | 1.11 | 1.11 | 1.91 | 1.11 |
| Chrome 实验 色廊搜索 | 3.59 | 54.08 | 3.59 | 1.11 | 1.10 | 1.90 | 1.11 |

### 三个容易误判的地方

1. **CSS 语法通过不等于会超白。** Chrome 开启实验功能后，混合测试页的 `color(rec2100-linear 4 4 4)` 曾达到 4×。独立的纯 CSS 页上，包含圆角、遮罩和升层在内的样本全部为 1×。在同页加入 HDR AVIF 后，部分 CSS 样本达到 4×，其他仍为 1×。实际镜片的纯 CSS 选项在该测试位置仍为 1×。这些结果提示合成分层会影响输出，尚未定位浏览器内部原因。自动模式优先 AVIF。
2. **WebGPU 要控制颜色空间。** `rgba16float`、`srgb-linear` 和 `toneMapping.mode = "extended"` 的组合给出了可预期的线性倍率。在默认 sRGB 编码中，写入 2 测得约 4.96×，因此不应把通道值直接当倍率。Canvas 2D 在关闭实验时报告 standard，开启时报告 extended，色块都测到了超白。这是本机结果，库未依赖这一行为。
3. **媒体查询可能晚到。** 一次 Chrome 测试里，`(dynamic-range: high)` 从 false 变为 true。库监听了 change。对照页明确区分 API 读回和显示能力，读回 4 本身无法证明输出了 HDR。

## 复测方法

先运行 `npm ci`。常规验证见 [接入指南](GUIDE.md#开发与验证)。Windows 专用测量脚本应从项目根目录运行，每个命令会短暂打开独立的测试窗口并自动关闭。测试时将目标 HDR 屏设为主屏，保持窗口可见。脚本不会改变显示设置。

```powershell
python tools/displays.py
.\tools\compile-levels.cmd
node tools/window-hdr.mjs chrome
node tools/window-hdr.mjs chrome experimental
node tools/window-hdr.mjs chrome experimental colors
node tools/window-hdr.mjs chrome experimental colors mixed
node tools/window-hdr.mjs chrome rim
node tools/window-hdr.mjs chrome experimental rim
node tools/window-hdr.mjs msedge
node tools/window-hdr.mjs msedge rim
node tools/window-hdr.mjs chrome press-live
node tools/window-hdr.mjs chrome experimental press-live
node tools/window-hdr.mjs msedge press-live
node tools/window-hdr.mjs chrome ink-live
node tools/window-hdr.mjs chrome experimental ink-live
node tools/window-hdr.mjs msedge ink-live
node tools/verify-edges.mjs chrome edge chrome-experimental
node tools/verify-ripple.mjs chrome edge chrome-experimental
node tools/verify-scrollbar.mjs chrome edge chrome-experimental
node tools/verify-vector.mjs chrome edge chrome-experimental
$env:GLASS_VECTOR_WGC='1'
node tools/verify-vector.mjs chrome edge chrome-experimental
Remove-Item Env:GLASS_VECTOR_WGC
node tools/window-menu.mjs chrome normal
node tools/window-menu.mjs chrome experimental
node tools/window-menu.mjs msedge normal
node tools/window-hdr.mjs chrome phone-levels
node tools/window-hdr.mjs chrome phone-panel
node tools/window-hdr.mjs chrome experimental phone-levels
node tools/window-hdr.mjs chrome experimental phone-panel
node tools/window-hdr.mjs msedge phone-levels
node tools/window-hdr.mjs msedge phone-panel
node tools/window-hdr.mjs chrome phone-edge
node tools/window-hdr.mjs chrome phone-edge 3x
node tools/window-hdr.mjs chrome experimental phone-edge
node tools/window-hdr.mjs chrome experimental phone-edge 3x
node tools/window-hdr.mjs msedge phone-edge
node tools/window-hdr.mjs msedge phone-edge 3x
```

色廊演示还需要单独检出[实验分支](https://github.com/Dwscdv3/pixiv-PERView/tree/experiment/liquid-glass-ui)到 `.worktrees/PERView`。运行 `node tools/build-gallery.mjs`，随后可用 `node tools/window-gallery.mjs chrome normal` 重测，另两组参数为 `chrome experimental`、`msedge normal`。使用内存接口和合成图片，不启动应用后端。

`tools/measurements.mjs` 校验并合并已保存的测试数据，需要同一机器上保留的优化前后两组样本。从源码包解压后，可直接运行 `node tools/check-report.mjs`。它会重新计算轨迹误差，核对按压对照、菜单像素、回调间隔与 HDR 表格，不会启动浏览器或打开网络。常规打包直接使用仓库中的 JSON。复测当前版本请分别运行 `npm run verify:all`、`node tools/verify-all.mjs chrome-experimental` 和三项基准命令（`tools/benchmark-motion.mjs`、`tools/benchmark-first-menu.mjs`、`tools/benchmark-phone.mjs`），查看本地 `.test-output` 下的分项结果。

[313 字节测试图](assets/white-4x.avif) 由 [make-avif.py](tools/make-avif.py) 直接生成，32 × 32、10 bit、BT.2020/PQ、标称 812 cd/m²，按 203 cd/m² 参考白计算为 4×。生成脚本需要 PyAV 12 与 NumPy。已内嵌在库中，运行时无需 Python。

### 参考资料

- [Apple · Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/) 介绍原生材质的光学和交互行为。
- [Chrome · WebGPU HDR](https://developer.chrome.com/blog/new-in-webgpu-129) 介绍 extended tone mapping。[HTML-in-Canvas 开发指南](https://developer.chrome.com/docs/modern-web-guidance/guides/visual-design/expose-canvas-content-to-browser-features) 介绍 drawable 子树和命中测试。实测 159 的快照尺寸通过 canvas.getElementImageDefaultSize 获取。
- [W3C · CSS Color HDR](https://www.w3.org/TR/css-color-hdr-1/) 给出参考白和线性颜色的定义。
- [Microsoft · Screen capture](https://learn.microsoft.com/en-us/windows/apps/develop/media-authoring-processing/screen-capture) 说明 HDR 场景中的 FP16 捕获格式。
