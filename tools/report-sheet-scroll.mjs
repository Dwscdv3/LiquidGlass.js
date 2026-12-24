// Recompute frame timing from the original traces. Group numbered trials
// only within one directory, browser, gesture, study and treatment.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { displayWindow, median } from './compositor-trace.mjs';
import { inspectSheetGap, inspectSheetShader, sheetScrollWindows } from './sheet-trace.mjs';

const { values, positionals } = parseArgs({
  options: { json: { type: 'boolean' }, gap: { type: 'string' }, shader: { type: 'string' } },
  allowPositionals: true,
});
assert(
  positionals.length &&
    (values.gap == null || ['input', 'overlap', 'scroll'].includes(values.gap)) &&
    (values.shader == null || (values.shader.trim() && !values.gap)),
  'Usage: node tools/report-sheet-scroll.mjs [--json] [--gap=input|overlap|scroll | --shader=substring] trace.json.gz [...]'
);
assert.equal(new Set(positionals).size, positionals.length, 'Repeated input trace');
const groups = new Map();
const details = [];
for (const file of positionals) {
  const { traceEvents } = JSON.parse(gunzipSync(await readFile(file)));
  if (values.gap || values.shader) {
    const result = values.gap
      ? inspectSheetGap(traceEvents, values.gap)
      : inspectSheetShader(traceEvents, values.shader);
    details.push({ file, ...result });
    continue;
  }
  const { start, end, scroll } = sheetScrollWindows(traceEvents);
  const { frames, sameTime, fps, p95ms, maxMs } = displayWindow(traceEvents, start, end);
  const series = file.replace(/-\d+\.json\.gz$/, '');
  if (!groups.has(series)) groups.set(series, []);
  groups.get(series).push({
    file,
    frames,
    sameTime,
    fps,
    p95ms: p95ms == null ? null : +p95ms.toFixed(1),
    maxMs: +maxMs.toFixed(1),
    ...scroll,
  });
}
const summaries = Array.from(groups, ([series, rows]) => {
  const columns = (row) => Object.keys(row).filter((k) => k !== 'file');
  const keys = columns(rows[0]);
  for (const row of rows) assert.deepEqual(columns(row), keys, 'Incompatible trials in ' + series);
  const medians = Object.fromEntries(keys.map((k) => [k, median(rows, k)]));
  return { series, n: rows.length, medians, rows };
});
if (values.json) console.log(JSON.stringify(details.length ? details : summaries, null, 2));
else if (values.shader) {
  for (const { file, compiles, ...times } of details) {
    console.log(file, times);
    if (compiles.length) console.table(compiles);
  }
} else if (values.gap) {
  for (const { file, tasks, ...gap } of details) {
    console.log(file, gap);
    console.log('Peak overlap per task and thread (>= 8 ms). Wall and CPU cover the entire task.');
    console.table(tasks);
  }
} else console.table(summaries.map(({ series, n, medians }) => ({ series, n, ...medians })));
