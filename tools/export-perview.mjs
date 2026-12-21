// Copy the self-contained DOM runtime into the opt-in, local UI worktree.
// No application code runs here. Regenerate the local UI font before calling.
import { fontCSS } from './font-css.mjs';
import { build } from 'esbuild';
import { readFile, writeFile, realpath } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';

const root = await realpath('.worktrees/PERView');
const dest = await realpath(join(root, 'web'));
if (
  dest !== resolve(root, 'web') ||
  execFileSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' }).trim() !==
    'experiment/liquid-glass-ui'
)
  throw Error('Use the experimental UI worktree');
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
const header =
  '/* LiquidGlass.js · browser runtime for the experimental 色廊 UI.\\n * Rebuild with tools/export-perview.mjs in the LiquidGlass.js workspace.\\n */\\n'.replaceAll(
    '\\n',
    '\n'
  );
if (!ofl.includes('SIL OPEN FONT LICENSE')) throw Error('Missing font or licence');
await writeFile(join(dest, 'liquid-glass.js'), header + outputFiles[0].text);
await writeFile(join(dest, 'liquid-glass.css'), header + '/* ' + ofl + ' */\n' + fontCSS(css, font));
console.log('Exported normal browser script, controls, local WOFF2 and OFL to', dest);
