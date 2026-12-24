import assert from 'node:assert/strict';

export const warmEnabled = process.env.GLASS_BENCH_WARM === '1';
export const warmBudgetMs = Number(process.env.GLASS_BENCH_WARM_MS ?? 5500);

export function benchmarkPrewarm(page, options) {
  return page.evaluate(warmLoadingPage, { budgetMs: warmBudgetMs, ...options });
}

// Wrap only the demo's loading hook. Keep the real modal, application
// startup and control tree identical for the sheet and menu trials.
export async function openCatalog(page, url, { enabled, abortMs }) {
  let loading;
  await page.exposeFunction('prepareCatalog', async () => {
    loading = await benchmarkPrewarm(page, {
      enabled,
      surfaces: ['menu', 'sheet'],
      catalog: true,
      abortMs,
    });
  });
  await page.route(url + '/src/prewarm.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'export const prewarmGlass = () => window.prepareCatalog()',
    })
  );
  await page.goto(url + '/?prewarm=1#components');
  await page.waitForFunction(() => !document.querySelector('.loading-screen'));
  assert(loading, 'Demo did not run the loading hook');
  if (abortMs == null) assert.equal(loading.prewarmed, enabled);
  return loading;
}

// Self-contained so both benchmarks can run this via page.evaluate().
export async function warmLoadingPage({ enabled, surfaces, budgetMs, abortMs, catalog }) {
  if (!Number.isFinite(budgetMs) || budgetMs < 0) throw RangeError('Invalid warm-up budget');
  const { prewarmGlass } = catalog
    ? await import('/src/prewarm.js?direct')
    : await import('/src/liquid-glass.js');
  const container = catalog ? document.querySelector('.loading-screen:modal') : document.body;
  if (!container) throw Error('Missing loading dialog');
  const controller = new AbortController();
  const cover = document.createElement('div');
  cover.style.cssText = 'position:fixed;inset:0;z-index:100000;background:#202124;pointer-events:none';
  cover.setAttribute('aria-hidden', 'true');
  // A stationary loading screen produces no display events. Repaint only
  // this small patch to the right of the 288px prewarm surfaces. In large
  // headless Edge viewports a bottom-right patch can be culled entirely.
  const patch = document.createElement('span');
  patch.style.cssText =
    'position:fixed;z-index:100001;left:300px;top:12px;width:14px;height:16px;will-change:transform;pointer-events:none';
  patch.setAttribute('aria-hidden', 'true');
  let raf, timer, wake, abortAt;
  let hidden = false;
  let count = 0;
  const tick = () => {
    patch.style.transform = 'translateX(' + ((++count % 4) - 2) + 'px)';
    patch.style.backgroundColor = count % 2 ? '#241730' : '#543344';
    raf = requestAnimationFrame(tick);
    wake?.();
  };
  const visibility = () => {
    if (document.visibilityState === 'visible') return;
    hidden = true;
    controller.abort();
    wake?.();
  };
  const frame = async () => {
    if (!hidden) await new Promise((resolve) => (wake = resolve));
    wake = undefined;
    if (hidden) throw Error('Loading trial lost visibility');
  };
  const round = (ms) => +ms.toFixed(1);
  try {
    if (!catalog) container.append(cover);
    container.append(patch);
    document.addEventListener('visibilitychange', visibility);
    visibility();
    tick();
    for (let i = 0; i < 3; i++) await frame();
    const begin = performance.mark('warm-begin').startTime;
    if (enabled && typeof abortMs === 'number') {
      timer = setTimeout(() => {
        abortAt = performance.mark('warm-abort').startTime;
        controller.abort();
      }, abortMs);
    }
    const prewarmed = enabled
      ? await prewarmGlass({ surfaces, container, signal: controller.signal })
      : false;
    const end = performance.mark('warm-dispatch-end').startTime;
    clearTimeout(timer);
    // Dispatch time comes out of the shared loading budget. A slow
    // dispatch can overrun it and is reported at its actual duration.
    while (abortAt == null && performance.now() - begin < budgetMs) await frame();
    // An abort represents an immediate request to reveal the page. Don't
    // give queued GPU work extra frames behind the cover in either arm.
    if (abortMs == null) {
      await frame();
      await frame();
    }
    patch.remove();
    cover.remove();
    const finish = performance.mark('warm-finish').startTime;
    // The catalogue removes its own modal when this helper returns.
    if (!catalog) {
      await frame();
      await frame();
    }
    return {
      enabled,
      prewarmed,
      budgetMs,
      prewarmMs: enabled ? round(end - begin) : 0,
      readyMs: round(finish - begin),
      abortLagMs: abortAt == null ? null : round(end - abortAt),
    };
  } finally {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    document.removeEventListener('visibilitychange', visibility);
    patch.remove();
    cover.remove();
  }
}
