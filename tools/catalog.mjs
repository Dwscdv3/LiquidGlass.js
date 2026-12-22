import { writeFile } from 'node:fs/promises';
import { topics, sections } from '../demo/inventory.js';
import { examples } from '../demo/examples.js';
import * as lib from '../src/liquid-glass.js';

const cards = examples(() => '');
if (new Set(topics.map(({ slug }) => slug)).size !== topics.length) throw Error('Duplicate component');
if (Object.keys(cards).some((slug) => !topics.some((item) => item.slug === slug)))
  throw Error('Orphaned example');
const controls = Object.keys(lib).filter((name) => /^[A-Z]/.test(name));
const output = [
  '# 组件目录',
  '',
  '点击下方的组件名打开[在线演示](https://www2.dwscdv3.com/LiquidGlass.js/)。离线时，在构建生成的 `dist/LiquidGlass-components.html` 中搜索中文名称或英文标识。也可以启动 `npm start`，访问[本地组件库](http://127.0.0.1:4173/#components)。',
  '',
  '这里的 ' +
    topics.length +
    ' 个实例按交互分组，涵盖水滴滑动、按钮融合、菜单变形、导航和面板。页面使用库中的真实控件，可以按住、拖动和切换外观。',
  '',
  '每个示例都能打开接入代码。[示例标记](demo/examples.js) 与[事件处理](demo/catalog.js)分开存放。表格中的 `data-lg` 是 `enhance()` 识别的属性值。',
  '',
  '## 导出的构造器',
  '',
  controls.map((c) => '`' + c + '`').join('、'),
  '',
  '构造参数、方法和事件见 [TypeScript 声明](src/liquid-glass.d.ts)。[接入示例](GUIDE.md) 中的按钮、二级菜单、表单和主题可以直接用于普通网页。',
  '',
];
for (const section of sections) {
  output.push(
    '## ' + section.title,
    '',
    '| 示例 | 英文标识 | 使用的 `data-lg` |',
    '| --- | --- | --- |'
  );
  for (const [slug, title] of section.items) {
    const card = cards[slug];
    if (!card) throw Error('Missing example ' + slug);
    const ids = Array.from(new Set([...card.matchAll(/data-lg="([^"]+)"/g)].map((m) => m[1])));
    const behaviors = ids.map((s) => '`' + s + '`').join('、') || 'HTML 与样式';
    output.push(
      '| [' +
        title +
        '](https://www2.dwscdv3.com/LiquidGlass.js/?component=' +
        slug +
        '#components) | ' +
        slug +
        ' | ' +
        behaviors +
        ' |'
    );
  }
  output.push('');
}
output.push('由 `node tools/catalog.mjs` 从 [目录数据](demo/inventory.js) 和演示标记生成。', '');
await writeFile('COMPONENTS.md', output.join('\n'));
console.log('Components', topics.length, 'constructors', controls.length);
