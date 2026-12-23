import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeMenuTrace } from '../tools/menu-trace.mjs';

test('menu trace separates presentation from callbacks and merges parallel shader intervals', () => {
  const mark = (name, t) => ({ name, pid: 10, tid: 1, ts: t * 1000, ph: 'I' });
  const task = (name, t, d, tid) => ({ ...mark(name, t), ph: 'X', dur: d * 1000, tid });
  const events = [
    { name: 'thread_name', args: { name: 'CrGpuMain' }, pid: 10, tid: 2 },
    mark('cold-open', 100),
    mark('cold-setup', 110),
    mark('glass-draw-begin', 114),
    mark('glass-draw-end', 116),
    mark('glass-callback', 118),
    mark('glass-callback', 170),
    mark('cold-rest', 171),
    mark('cold-end', 200),
    mark('Display::FrameDisplayed', 120),
    mark('Display::FrameDisplayed', 180),
    mark('Display::FrameDisplayed', 191),
    task('RunTask', 99, 12, 1),
    task('RunTask', 98, 66, 2),
    task('RunTask', 100, 90, 3),
    { ...task('RasterDecoderImpl::DoEndRasterCHROMIUM::Flush', 99, 63, 2), tdur: 3200 },
    // Out of order, concurrent and crossing the measurement boundaries.
    task('CompileShaderFXC', 153, 34, 3),
    task('CompileShaderFXC', 95, 15, 4),
    task('CompileShaderFXC', 114, 22, 4),
    task('CompileShaderFXC', 116, 16, 5),
    task('CompileShaderFXC', 210, 10, 5),
  ];
  const row = summarizeMenuTrace(events, 'cold');
  assert.deepEqual([row.firstMs, row.gapMs, row.rAFms, row.drawMs], [20, 60, 52, 2]);
  assert.deepEqual([row.mainMs, row.gpuMs, row.flushMs, row.renderMs], [12, 66, 63, null]);
  assert.deepEqual([row.fxc, row.firstFXCms, row.gapFXCms], [4, 16, 43]);
  assert.deepEqual(row.intervals.displayGap, [20, 80]);
  assert.equal(row.intervals.raster.cpuMs, 3.2);
  assert.equal(row.intervals.main.cpuMs, null);
  assert.equal(row.intervals.raster.overlapMs, 42);
  assert.equal(row.intervals.longSubmissions.length, 1);
  assert.equal(row.intervals.longestCompile.stage, null);
  const init = (tid, label) => ({
    ...task('CreatePipelineAsyncEvent::InitializeImpl', 145, 53, tid),
    args: { label },
  });
  const tagged = summarizeMenuTrace(
    [
      ...events,
      task('RenderPipelineD3D11::CreatePixelShader', 188, 1, 3),
      task('ShaderModuleD3D11::Compile', 152, 36, 3),
      task('RenderPipelineD3D11::CreateVertexShader', 151, 1, 3),
      task('CompileShaderFXC', 148, 2, 3),
      task('ShaderModuleD3D11::Compile', 147, 4, 3),
      init(3, 'Some blur '),
      { ...init(3, 'Different process'), pid: 90 },
      init(2, 'Other worker'),
      // The following compilation has no creation event of its own.
      task('CompileShaderFXC', 145, 1, 3),
      task('ShaderModuleD3D11::Compile', 145, 2, 3),
    ],
    'cold'
  );
  assert.equal(tagged.intervals.longestCompile.label, 'Some blur');
  assert.deepEqual(
    tagged.intervals.compiles.filter((c) => c.tid === 3).map((c) => c.stage),
    [null, 'vertex', 'pixel']
  );
  const click = summarizeMenuTrace(
    [...events, mark('cold-down', 60), task('CompileShaderFXC', 45, 30, 5)],
    'cold'
  );
  assert.deepEqual([click.pressMs, click.pressFXCms, click.fxc, click.firstFXCms], [40, 20, 4, 16]);
  assert.throws(
    () =>
      summarizeMenuTrace(
        events.filter((e) => e.name !== 'Display::FrameDisplayed'),
        'cold'
      ),
    /Too few/
  );
});
