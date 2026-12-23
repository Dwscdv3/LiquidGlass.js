// Copy the self-contained DOM runtime into the opt-in, local UI worktree.
// No application code runs here. Regenerate the local UI font before calling.
import { galleryRuntime } from './gallery-runtime.mjs';
import { writeFile, realpath } from 'node:fs/promises';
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
for (const [name, asset] of await galleryRuntime()) await writeFile(join(dest, name), asset);
console.log('Exported normal browser script, controls, local WOFF2 and OFL to', dest);
