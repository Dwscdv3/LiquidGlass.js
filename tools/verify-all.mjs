import { spawnSync } from 'node:child_process';
const names = [
  'verify',
  'verify-vector',
  'verify-motion',
  'verify-geometry',
  'verify-density',
  'verify-ink',
  'verify-light-review',
  'verify-slider-light',
  'verify-field-ink',
  'verify-edges',
  'verify-ripple',
  'verify-scrollbar',
  'verify-menu',
  'verify-prewarm',
  'verify-menu-focus',
  'verify-pull-down',
  'verify-return',
  'verify-spot',
  'verify-surfaces',
  'verify-notes',
  'verify-droplets',
  'verify-selector-motion',
  'verify-toolbar',
  'verify-connections',
  'verify-phone-rim',
  'verify-phone-light',
  'verify-phone-edge',
  'verify-phone',
  'verify-landscape',
  'verify-replay',
  'verify-handoff',
  'verify-continuity',
  'verify-gestures',
  'verify-dom',
  'verify-caret',
  'verify-lifecycle',
  'verify-contact',
  'verify-lenses',
  'verify-sheets',
  'verify-panels',
  'verify-panel-header',
  'verify-sheet-vectors',
  'verify-adaptation',
  'verify-edge-kernel',
  'verify-bar',
  'verify-tab-reference',
  'verify-theme',
  'verify-contour',
  'verify-components',
  'verify-color',
  'verify-album',
  'verify-preview',
  'verify-transfer',
  'verify-stack',
  'verify-package',
];
const failed = [];
for (const name of names) {
  console.log('\n=== ' + name + ' ===');
  const check = spawnSync(process.execPath, ['tools/' + name + '.mjs', ...process.argv.slice(2)], {
    stdio: 'inherit',
    windowsHide: true,
  });
  if (check.error) throw check.error;
  if (check.status !== 0) failed.push(name);
}
console.log(names.length - failed.length + ' / ' + names.length + ' browser suites passed.');
if (failed.length) {
  console.error('Failed:', failed);
  process.exitCode = 1;
}
