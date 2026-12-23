// Offline only. Keep files separate so runs from different machines,
// browser versions and tracing levels never form one median.
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { gunzipSync } from 'node:zlib';
import { inspectMenuGap, summarizeMenuRuns } from './menu-trace.mjs';

const { values, positionals } = parseArgs({
  options: {
    shader: { type: 'string' },
    stage: { type: 'string' },
    gap: { type: 'string' },
    presented: { type: 'boolean' },
  },
  allowPositionals: true,
});
const { gap, stage = 'pixel', shader } = values;
if (
  !positionals.length ||
  (values.presented && !gap) ||
  (gap != null && (values.stage != null || shader != null || !['cold', 'second', 'third'].includes(gap)))
)
  throw Error(
    'Usage: node tools/report-first-menu.mjs [--stage=pixel|vertex] [--shader=substring] summary.json [...]\n' +
      '    or node tools/report-first-menu.mjs --gap=cold|second|third [--presented] trace.json.gz [...]'
  );
for (const file of positionals) {
  if (gap) {
    const { traceEvents } = JSON.parse(gunzipSync(await readFile(file)));
    const { tasks, ...window } = inspectMenuGap(traceEvents, gap, values);
    console.log(file, gap, window);
    console.log('Peak overlap per task and thread (>= 8 ms). Wall and CPU cover the entire task.');
    console.table(
      tasks.map(({ name, ...task }) => ({
        ...task,
        name: name.replace(/^.*skgpu::graphite::([^()]+)\(.*/, '$1'),
      }))
    );
    continue;
  }
  const { runs, version } = JSON.parse(await readFile(file, 'utf8'));
  const { timings, shaders, loading } = summarizeMenuRuns(runs, { stage });
  const { input, trace, native, deviceScaleFactor, backend, device, skia, colorScheme } = runs[0];
  console.log(file, version, {
    input,
    trace,
    native,
    deviceScaleFactor,
    backend,
    device,
    skia,
    colorScheme,
    catalog: runs[0].catalog,
  });
  if (loading.length) console.table(loading);
  console.table(timings);
  if (trace === 'display') continue;
  for (const source of new Set(timings.map((t) => t.source))) {
    const matches = shaders.filter((s) => s.source === source && s.label.includes(shader ?? ''));
    console.log(source, matches.length, 'matching', stage, 'shader labels');
    for (const { count, n, label, peak } of shader ? matches : matches.slice(0, 5)) {
      console.log(`${count}/${n} processes · ${label}`);
      console.log(
        `  ${peak.overlapMs} ms overlap of ${peak.wallMs} ms FXC · ${peak.file} · ${peak.pass}`
      );
    }
  }
}
