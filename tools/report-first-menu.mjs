// Offline only. Keep files separate so runs from different machines,
// browser versions and tracing levels never form one median.
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { summarizeMenuRuns } from './menu-trace.mjs';

const { values, positionals } = parseArgs({
  options: { shader: { type: 'string' } },
  allowPositionals: true,
});
if (!positionals.length)
  throw Error('Usage: node tools/report-first-menu.mjs [--shader=substring] summary.json [...]');
for (const file of positionals) {
  const { runs, version } = JSON.parse(await readFile(file, 'utf8'));
  const { timings, shaders } = summarizeMenuRuns(runs);
  const { input, trace, native, deviceScaleFactor, backend, device, skia } = runs[0];
  console.log(file, version, { input, trace, native, deviceScaleFactor, backend, device, skia });
  console.table(timings);
  if (trace === 'display') continue;
  for (const source of new Set(timings.map((t) => t.source))) {
    const matches = shaders.filter((s) => s.source === source && s.label.includes(values.shader ?? ''));
    console.log(source, matches.length, 'matching pixel shader labels');
    for (const { count, n, label, peak } of values.shader ? matches : matches.slice(0, 5)) {
      console.log(`${count}/${n} processes · ${label}`);
      console.log(
        `  ${peak.overlapMs} ms overlap of ${peak.wallMs} ms FXC · ${peak.file} · ${peak.pass}`
      );
    }
  }
}
