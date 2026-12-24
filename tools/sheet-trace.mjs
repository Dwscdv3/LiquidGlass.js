import assert from 'node:assert/strict';
import {
  coveredMs,
  displayWindow,
  frameTimes,
  inspectFrameGap,
  shaderCompiles,
} from './compositor-trace.mjs';

const round = (v) => +v.toFixed(1);

// The fixed opening window may be over before the first scroll event.
// Keep that trial. Report the actual scroll separately, even for old
// traces that stopped recording after the first nonzero offset.
export function sheetScrollWindows(events, { touch } = {}) {
  const mark = (name) => events.find((e) => e.name === name)?.ts;
  const slide = mark('slide');
  const down = mark('sheet-down');
  const expand = mark('sheet-expand');
  const preparation = mark('warm-begin');
  const swipe = mark('swipe');
  const move = mark('swipe-move');
  const scrolls = frameTimes(events, 'scrolled', -Infinity, Infinity);
  const first = scrolls[0];
  const last = scrolls.at(-1);
  assert(Number.isFinite(slide), 'Missing sheet opening');
  assert(scrolls.length, 'No scroll events on the sheet');
  assert(first >= slide, 'Scroll preceded the opening animation');
  if (expand != null) assert(expand >= slide, 'Expansion preceded the opening animation');
  if (preparation != null) assert(preparation <= slide, 'Loading started after the sheet opened');
  if (touch || swipe != null || move != null) {
    assert(swipe != null && move >= swipe, 'No touch movement on the sheet');
    assert(first >= swipe, 'Scroll preceded the touch');
  }
  const start = slide + 200000;
  const end = slide + 800000;
  const active = last > first ? displayWindow(events, first, last) : null;
  return {
    slide,
    down,
    first,
    last,
    start,
    end,
    scroll: {
      firstScrollMs: round((first - slide) / 1000),
      ...(expand != null && { expandMs: round((expand - slide) / 1000) }),
      ...(preparation != null && { prepThroughScrollMs: round((first - preparation) / 1000) }),
      ...(down != null && { inputToScrollMs: round((first - down) / 1000) }),
      ...(swipe != null && {
        touchToMoveMs: round((move - swipe) / 1000),
        touchToScrollMs: round((first - swipe) / 1000),
      }),
      scrollEvents: scrolls.length,
      scrollSpanMs: round((last - first) / 1000),
      scrollFrames: active?.frames ?? null,
      scrollSameTime: active?.sameTime ?? null,
      scrollFps: active?.fps ?? null,
      scrollP95ms: active?.p95ms == null ? null : round(active.p95ms),
      scrollMaxMs: active ? round(active.maxMs) : null,
    },
  };
}

export function inspectSheetGap(events, phase) {
  const { slide, down, first, last, start, end } = sheetScrollWindows(events);
  const rest = events.find((e) => e.name === 'slide-end')?.ts;
  const ranges = {
    input: [down, Math.max(first, rest)],
    overlap: [start, end],
    scroll: [first, last],
  };
  assert(Object.hasOwn(ranges, phase), 'Unknown sheet phase');
  const [from, to] = ranges[phase];
  assert(from < to, 'Missing or empty sheet window for ' + phase);
  const { gapStart, gapEnd } = displayWindow(events, from, to);
  return {
    phase,
    clipped: gapStart === from || gapEnd === to,
    ...inspectFrameGap(events, gapStart, gapEnd, { origin: 'slide', input: slide }),
  };
}

// A pipeline can move from the scroll into the expansion, or into the
// loader. The longest gap alone cannot tell these cases apart. Clip
// concurrent compiles to each interval and retain the full pipeline names.
export function inspectSheetShader(events, shader) {
  const { slide, down, first, last } = sheetScrollWindows(events);
  const start = events.find((e) => e.name === 'warm-begin')?.ts;
  const finish = events.find((e) => e.name === 'warm-finish')?.ts;
  const input = down ?? slide;
  assert(input <= slide, 'Invalid input marker');
  if (start != null || finish != null)
    assert(start <= finish && finish <= input, 'Missing or inverted loading marks');
  const all = shaderCompiles(events, start ?? input, last);
  assert(
    all.length || events.some((e) => e.cat?.includes('gpu.dawn')),
    'Missing Dawn trace. Record with GLASS_BENCH_TRACE=1'
  );
  const matches = all.filter((e) => e.label?.includes(shader));
  return {
    input: down == null ? 'slide' : 'sheet-down',
    loadingFXCms: start == null ? null : coveredMs(matches, start, finish),
    revealFXCms: finish == null ? null : coveredMs(matches, finish, input),
    beforeScrollFXCms: coveredMs(matches, input, first),
    scrollFXCms: last > first ? coveredMs(matches, first, last) : null,
    unlabelledFXC: all.filter((e) => !e.label).length,
    compiles: matches.map((e) => ({
      startMs: (e.ts - slide) / 1000,
      wallMs: e.dur / 1000,
      stage: e.stage,
      label: e.label,
    })),
  };
}
