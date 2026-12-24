import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';

// Pin both libraries before any browser launches. Keep the same fixture,
// fonts and input code unless explicitly profiling the demo stylesheet.
export function compareSources(base, { demoStyles = false } = {}) {
  assert(!demoStyles || base, 'Select a baseline to compare the demonstration styles');
  if (!base) return null;
  assert(/^(HEAD|[0-9a-f]{7,40})$/.test(base));
  const git = (...args) => execFileSync('git', args, { windowsHide: true });
  const assets = (names, read) =>
    new Map(names.filter((n) => /\.(css|js)$/.test(n)).map((n) => ['/src/' + n, read('src/' + n)]));
  const baseline = assets(
    git('ls-tree', '--name-only', base + ':src')
      .toString()
      .split(/\r?\n/),
    (file) => git('show', base + ':' + file)
  );
  const working = assets(readdirSync('src'), readFileSync);
  if (demoStyles) {
    baseline.set('/demo/style.css', git('show', base + ':demo/style.css'));
    working.set('/demo/style.css', readFileSync('demo/style.css'));
  }
  return async (page, url, source) => {
    const files = source === base ? baseline : working;
    const serve = (route) => {
      const path = new URL(route.request().url()).pathname;
      const body = files.get(path);
      return body
        ? route.fulfill({ body, contentType: path.endsWith('.css') ? 'text/css' : 'text/javascript' })
        : route.abort();
    };
    if (demoStyles) await page.route(url + '/demo/style.css', serve);
    return page.route(url + '/src/**', serve);
  };
}
