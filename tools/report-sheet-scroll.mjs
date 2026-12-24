// Recompute frame timing from the original traces. Group numbered trials
// only within one directory, browser, gesture, study and treatment.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { displayWindow, median } from './compositor-trace.mjs';
import { sheetScrollWindows } from './sheet-trace.mjs';

const { values, positionals } = parseArgs({
  options: { json: { type: 'boolean' } },
  allowPositionals: true,
});
assert(positionals.length, 'Usage: node tools/report-sheet-scroll.mjs [--json] trace.json.gz [...]');
assert.equal(new Set(positionals).size, positionals.length, 'Repeated input trace');
const groups = new Map();
for (const file of positionals) {
  const { traceEvents } = JSON.parse(gunzipSync(await readFile(file)));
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
if (values.json) console.log(JSON.stringify(summaries, null, 2));
else console.table(summaries.map(({ series, n, medians }) => ({ series, n, ...medians })));
