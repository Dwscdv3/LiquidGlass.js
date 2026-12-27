// Run from the project root. Each cut is independently reproducible and
// gets its own page so no scroll, focus or pointer state crosses a cut.
import { readFile, writeFile, mkdir, rename, stat } from 'node:fs/promises';
import { resolve, join, relative, sep } from 'node:path';
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { serve } from '../tools/serve.mjs';

const { values: options } = parseArgs({
  options: {
    portrait: { type: 'boolean' },
    size: { type: 'string', default: '1080' },
    shots: { type: 'string' },
    stills: { type: 'string' },
    assemble: { type: 'boolean' },
    cover: { type: 'boolean' },
    channel: { type: 'string', default: 'chrome' },
  },
});
const portrait = Boolean(options.portrait);
const short = +options.size;
const stage = portrait ? { width: 540, height: 960 } : { width: 960, height: 540 };
// A close-up changes the field of view and the raster density together.
// Layout, UI scale, minimum hit size and the menu's viewport stay in CSS px.
const cameras = [
  1,
  3,
  portrait ? 1.875 : 2.5,
  portrait ? 1.25 : 1.5,
  portrait ? 1.25 : 1.5,
  1.875,
  3,
  1,
  1,
];
if (!Number.isInteger(short) || short < 270 || short > 2160 || short % 18)
  throw Error('Choose a short edge divisible by 18, from 270 to 2160');
const shape = (portrait ? 'tall-' : 'wide-') + short;
const work = resolve('.test-output/film', shape);
const dest = resolve('dist/film');
await mkdir(work, { recursive: true });
await mkdir(dest, { recursive: true });
const fps = 60;
const perShot = 4 * fps;
const shots = Array.from({ length: 9 }, (_, i) => i);
const selected = options.shots ? options.shots.split(',').map(Number) : shots;
const samples = options.stills
  ? new Set(options.stills.split(',').map((t) => Math.round(Number(t) * fps)))
  : null;
if (
  selected.some((i) => !shots.includes(i)) ||
  (samples && [...samples].some((n) => !Number.isInteger(n) || n < 0 || n >= shots.length * perShot))
)
  throw Error('Unknown shot or timestamp');
if ((options.assemble || options.cover) && (options.stills || options.shots))
  throw Error('Capture shots before assembling or extracting a cover');
const output = 'LiquidGlass-' + (portrait ? 'vertical-' : '') + short + 'p60.mp4';
const cut = (i) => join(work, 'shot-' + i + '.mp4');

function encode(args) {
  const process = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], {
    windowsHide: true,
    stdio: ['pipe', 'ignore', 'inherit'],
  });
  const done = once(process, 'close').then(([code]) => {
    if (code !== 0) throw Error('FFmpeg exited with ' + code);
  });
  // A codec error can precede the next screenshot by several seconds.
  done.catch(() => {});
  process.stdin.on('error', () => {});
  return { stream: process.stdin, done };
}

async function assemble() {
  for (const i of shots) await stat(cut(i));
  // FFmpeg 4.x resolves the entries as URLs. A Windows drive path
  // with backslashes makes it look for the clips in the process cwd.
  const list = relative('.', join(work, 'shots.txt')).split(sep).join('/');
  await writeFile(list, shots.map((i) => "file 'shot-" + i + ".mp4'\n").join(''));
  const tmp = join(work, 'assembled.mp4');
  const { done } = encode([
    '-f',
    'concat',
    '-safe',
    '1',
    '-i',
    list,
    '-i',
    'film/flow.flac',
    '-map',
    '0:v:0',
    '-map',
    '1:a:0',
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-b:a',
    '256k',
    '-af',
    'afade=t=out:st=35.65:d=0.35',
    '-movflags',
    '+faststart',
    '-metadata',
    'title=LiquidGlass.js · 让网页有触感',
    tmp,
  ]);
  await done;
  await rename(tmp, join(dest, output));
  console.log(join(dest, output));
}

async function cover() {
  const path = join(dest, 'LiquidGlass-' + (portrait ? 'vertical-' : '') + 'cover.jpg');
  const tmp = join(work, 'cover.jpg');
  // Freeze the title before its second sweep of light. JPEG readers
  // normally assume a full-range 601 matrix instead of the movie's 709.
  const { done } = encode([
    '-ss',
    '1.833333',
    '-threads',
    '2',
    '-i',
    join(dest, output),
    '-frames:v',
    '1',
    '-q:v',
    '1',
    '-vf',
    'scale=in_color_matrix=bt709:out_color_matrix=bt601,format=yuvj444p',
    tmp,
  ]);
  await done;
  await rename(tmp, path);
  console.log(path);
}

async function render(browser, url, bundle, css, logo, i) {
  const first = i * perShot;
  const indices = samples ? [...samples].filter((n) => n >= first && n < first + perShot) : null;
  if (indices && !indices.length) return;
  const last = indices ? Math.max(...indices) : first + perShot - 1;
  const camera = cameras[i];
  const view = { width: stage.width / camera, height: stage.height / camera };
  const ratio = (short / 540) * camera;
  const page = await browser.newPage({
    viewport: view,
    deviceScaleFactor: ratio,
    locale: 'zh-CN',
    colorScheme: 'light',
  });
  const cdp = await page.context().newCDPSession(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('response', (r) => {
    if (!r.ok()) errors.push([r.status(), r.url()].join(' '));
  });
  await page.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(url + '/')
      ? r.continue()
      : r.abort()
  );
  await page.goto(url + '/test/blank.html');
  await page.addStyleTag({ url: url + '/src/liquid-glass.css' });
  await page.addStyleTag({ content: css });
  // The library drives its own springs in requestAnimationFrame. Advancing
  // by 16ms gives one and only one rAF per encoded frame in Playwright.
  const start = Date.UTC(2026, 11, 27);
  await page.clock.install({ time: new Date(start) });
  await page.clock.pauseAt(new Date(start + 2048));
  await page.addScriptTag({ content: bundle });
  await page.evaluate(async ({ i, logo, camera }) => window.prepare(i, logo, camera), {
    i,
    logo,
    camera,
  });
  await page.clock.runFor(320);
  const begin = performance.now();
  const tmp = join(work, 'shot-' + i + '.tmp.mp4');
  // Capturing each frame takes longer than decoding it. Bound PNG queues
  // as well as x264's lookahead to avoid buffering several dozen UHD frames.
  const encoder = samples
    ? null
    : encode([
        '-filter_threads',
        '2',
        '-f',
        'image2pipe',
        '-framerate',
        String(fps),
        '-vcodec',
        'png',
        '-threads',
        '1',
        '-i',
        'pipe:0',
        '-an',
        '-vf',
        'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
        '-colorspace',
        'bt709',
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        '-color_range',
        'tv',
        '-c:v',
        'libx264',
        '-preset',
        'fast',
        '-crf',
        short > 1080 ? '14' : '15',
        '-g',
        '60',
        '-threads',
        '4',
        '-x264-params',
        'rc-lookahead=8:sync-lookahead=1',
        '-video_track_timescale',
        '60000',
        tmp,
      ]);
  console.log(shape, 'shot', i, 'start');
  try {
    for (let n = first; n <= last; n++) {
      const capture = !samples || samples.has(n);
      const pointer = await page.evaluate(({ frame, capture }) => window.frame(frame, capture), {
        frame: n - first,
        capture,
      });
      if (pointer) {
        const [x, y, action] = pointer;
        await page.mouse.move(x, y);
        if (action === 'down') await page.mouse.down();
        if (action === 'up') await page.mouse.up();
      }
      await page.clock.runFor(16);
      if (!capture) continue;
      if (errors.length) throw Error(errors.join('\n'));
      // Chrome captures CSS pixels without an explicit clip scale even if
      // the page raster (and our WebGL drawing buffer) has a higher DPR.
      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        optimizeForSpeed: true,
        fromSurface: true,
        clip: { x: 0, y: 0, ...view, scale: ratio },
      });
      const buffer = Buffer.from(data, 'base64');
      if (
        buffer.readUInt32BE(16) !== Math.round(view.width * ratio) ||
        buffer.readUInt32BE(20) !== Math.round(view.height * ratio)
      )
        throw Error('Unexpected capture size');
      if (samples) {
        const path = join(work, 'f' + String(n).padStart(4, '0') + '.png');
        await writeFile(path, buffer);
      } else {
        if (encoder.stream.destroyed) throw Error('FFmpeg stopped');
        if (!encoder.stream.write(buffer))
          await Promise.race([once(encoder.stream, 'drain'), encoder.done]);
      }
      if (!samples && (n + 1) % 60 === 0)
        console.log(shape, (n + 1) / fps + 's', Math.round(performance.now() - begin) + 'ms');
    }
    if (errors.length) throw Error(errors.join('\n'));
    const report = await page.evaluate(() => window.report());
    console.log(shape, i, report, Math.round(performance.now() - begin) + 'ms');
    if (last === first + perShot - 1) {
      const expected = [
        [],
        ['press', 'like'],
        [],
        ['select 1', 'select 2'],
        ['action light'],
        ['change 86'],
        ['change false', 'change true'],
        [],
        [],
      ];
      assert.deepEqual(report.events, expected[i]);
    }
    if (encoder) {
      encoder.stream.end();
      await encoder.done;
      await rename(tmp, cut(i));
    }
  } finally {
    encoder?.stream.end();
    await page.close();
  }
}

if (!options.assemble && !options.cover) {
  const { outputFiles } = await build({
    entryPoints: ['film/stage.js'],
    bundle: true,
    format: 'iife',
    write: false,
    loader: { '.glsl': 'text', '.svg': 'text' },
    target: 'chrome130',
  });
  const css = await readFile('film/stage.css', 'utf8');
  const logo = (await readFile('index.html', 'utf8')).match(/<svg id="brand-drop"[\s\S]*?<\/svg>/)[0];
  const { server, url } = await serve();
  let browser;
  try {
    browser = await chromium.launch({
      channel: options.channel,
      headless: true,
      args: [
        '--enable-gpu',
        '--enable-webgl',
        '--force-color-profile=srgb',
        '--disable-background-timer-throttling',
      ],
    });
    console.log(options.channel, browser.version(), shape);
    for (const i of selected) await render(browser, url, outputFiles[0].text, css, logo, i);
  } finally {
    await browser?.close();
    server.close();
  }
}
if (options.assemble || (!options.cover && !samples && !options.shots)) await assemble();
if (options.cover) await cover();
