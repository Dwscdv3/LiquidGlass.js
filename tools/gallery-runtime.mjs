// Build both assets in memory so a benchmark can use exactly the same
// script, subset and licence as the export without modifying the app.
import { fontCSS } from './font-css.mjs';
import { build } from 'esbuild';
import { readFile } from 'node:fs/promises';

export async function galleryRuntime() {
  const { outputFiles } = await build({
    entryPoints: ['src/liquid-glass.js'],
    bundle: true,
    format: 'iife',
    globalName: 'LiquidGlassJS',
    charset: 'utf8',
    target: 'chrome120',
    write: false,
    legalComments: 'inline',
    minify: false,
  });
  const font = (await readFile('.test-output/NotoSansSC-app.woff2')).toString('base64');
  const ofl = (await readFile('assets/NotoSansSC-OFL.txt', 'utf8')).replace(/[ \t]+$/gm, '');
  const css = await readFile('src/liquid-glass.css', 'utf8');
  const header = `/* LiquidGlass.js · browser runtime for the experimental 色廊 UI.
 * Rebuild with tools/export-perview.mjs in the LiquidGlass.js workspace.
 */
`;
  if (!ofl.includes('SIL OPEN FONT LICENSE')) throw Error('Missing font or licence');
  return new Map([
    ['liquid-glass.js', header + outputFiles[0].text],
    ['liquid-glass.css', header + '/* ' + ofl + ' */\n' + fontCSS(css, font)],
  ]);
}
