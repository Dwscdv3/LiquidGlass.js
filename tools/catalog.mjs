import { writeFile } from 'node:fs/promises';
import { topics, scopes, sections } from '../demo/inventory.js';
import { examples } from '../demo/examples.js';
import * as lib from '../src/liquid-glass.js';

const cards = examples(() => '');
const controls = Object.keys(lib).filter((name) => /^[A-Z]/.test(name));
const combinations = sections.find((s) => s.key === 'ios').items.length;
const summary = Object.entries(scopes).map(
  ([key, title]) => title + ' ' + topics.filter((t) => t.scope === key).length + ' 项'
);
const output = [
  '# 组件目录',
  '',
  '在 [离线组件页](dist/LiquidGlass-components.html) 搜索中文名称或英文标识。下表的示例链接需要浏览器允许在本地文件地址中使用查询参数。也可以启动 `npm start`，访问 [本地组件库](http://127.0.0.1:4173/#components)。',
  '',
  '目录按 [Apple 人机界面指南的组件分类](https://developer.apple.com/design/human-interface-guidelines/components) 整理了 ' +
    (topics.length - combinations) +
    ' 个主题和 ' +
    combinations +
    ' 种常见组合。共有 ' +
    topics.length +
    ' 项，其中' +
    summary.join('，') +
    '。这些数字统计演示用例。公共 API 共 ' +
    controls.length +
    ' 个构造器，一个控件可以由多种网页元素和行为组合。',
  '',
  '“网页组件”包括库提供的行为、原生 HTML 语义结构与样式组合。需要宿主逻辑的地方可以查看 [示例标记](demo/examples.js) 和 [交互代码](demo/catalog.js)。目录中的 `data-lg` 来自实际示例。CSS、HTML 或单独构造的控件无需为每项注册一个新类。',
  '',
  '“浏览器控件”沿用浏览器或操作系统提供的界面。分享取决于 Web Share API，缺少支持时仍可在页面操作。“页内模拟”不安装系统小组件、不更改状态栏、不向设备推送通知。“跨平台示例”包含其他 Apple 平台的用法。没有逐个实现全部 UIKit 类、系统服务或原生辅助技术。',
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
    '| 示例 | 英文标识 | 范围 | 使用的 `data-lg` |',
    '| --- | --- | --- | --- |'
  );
  for (const [slug, title, , scope] of section.items) {
    const card = cards[slug];
    if (!card || !scopes[scope]) throw Error('Missing example ' + slug);
    const ids = Array.from(new Set([...card.matchAll(/data-lg="([^"]+)"/g)].map((m) => m[1])));
    const behaviors = ids.map((s) => '`' + s + '`').join('、') || 'HTML 与样式';
    output.push(
      '| [' +
        title +
        '](dist/LiquidGlass-components.html?component=' +
        slug +
        '#components) | ' +
        slug +
        ' | ' +
        scopes[scope] +
        ' | ' +
        behaviors +
        ' |'
    );
  }
  output.push('');
}
output.push('由 `node tools/catalog.mjs` 从 [目录数据](demo/inventory.js) 和演示标记生成。', '');
await writeFile('COMPONENTS.md', output.join('\n'));
console.log('Components', topics.length, 'constructors', controls.length, summary.join(' / '));
