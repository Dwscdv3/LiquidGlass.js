# 字体与再分发

组件优先使用系统界面字体，中文优先使用已安装的苹方。非苹果平台随包提供 Noto Sans SC 可变字重网页字体。`src/liquid-glass.css` 用 `unicode-range` 限定中文字符范围，西文和数字仍可使用系统字体。开发者能在容器覆盖 `--lg-font`。

## 为什么没有打包苹方

[macOS Tahoe 许可第 2.E 节](https://www.apple.com/legal/sla/docs/macOSTahoe.pdf#page=3)要求遵守各字体的嵌入限制。[Apple 的字体清单](https://support.apple.com/en-gb/122869)说明系统可用字族。没有确认可向公众提供重新编码的苹方 WOFF / WOFF2 文件的单独授权，本项目仅通过 CSS 名称调用本地字形。没有从系统中提取或随库分发 Apple 字体。

## 开放字库

- 源文件为 Google Fonts [Noto Sans SC 可变 TTF](https://github.com/google/fonts/blob/a85815a42757630ce188fdad368c2dfc444d4773/ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf)。上游修订 `a85815a42757630ce188fdad368c2dfc444d4773`。TTF 的 SHA-256 为 `a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da`。
- Copyright 2014–2021 Adobe，保留字体名称 “Source”。[上游 OFL](https://github.com/google/fonts/blob/a85815a42757630ce188fdad368c2dfc444d4773/ofl/notosanssc/OFL.txt) 与[随包的许可全文](assets/NotoSansSC-OFL.txt)适用于字体。按 [SIL OFL 1.1](https://openfontlicense.org/open-font-license-official-text/) 再分发时保留版权与许可，字体不得单独销售。字体许可不授予其他代码的权利。
- `assets/NotoSansSC.woff2` 由原始可变字库转码，保留 30,890 个 Unicode 映射。发布库复制完整文件，应与 `NotoSansSC-OFL.txt` 一起保留。组件样式中称为 `LiquidGlass SC Extended`，仅在字形缺失时作为后备。
- `assets/NotoSansSC-UI.woff2` 与色廊的界面子集均使用内部字族名 `LG UI Sans SC`，收录静态源文本、常见网页操作和基本 ASCII 所需的可用字形。普通 CSS 先使用 `LiquidGlass SC` 对应的界面子集，再按需加载上述完整字库。离线演示与色廊的内嵌样式一并携带字体许可。这些独立文件不向外部请求字体，动态输入或作品标题中未收录的字形交给本地后备字体。普通网页发布时请带上两个 WOFF2 文件。

## 重新生成

日常 `npm run build` 只需已有的两个 WOFF2 文件。以下工具需要 Python、FontTools 和 Brotli。`python tools/fonts.py` 可以离线从随包的完整 WOFF2 创建演示子集。要从官方 TTF 重建，先将[固定版本的原文件](https://raw.githubusercontent.com/google/fonts/a85815a42757630ce188fdad368c2dfc444d4773/ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf)保存为 `.cache/NotoSansSC.ttf`。工具会验证哈希值后再进行完整转码。

```powershell
python tools/fonts.py --full
python tools/fonts.py
npm run build
```

色廊集成使用 `python tools/fonts.py --ui .worktrees/PERView/web`。该步骤从两个项目的静态网页内容生成 `.test-output/NotoSansSC-app.woff2`，不读取数据库或用户媒体。
