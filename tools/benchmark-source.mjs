import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';

// Pin both libraries before any browser launches. Use the same routes,
// test fixture, fonts and input code without switching Git revisions.
export function compareSources(base) {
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
  return (page, url, source) => {
    const files = source === base ? baseline : working;
    return page.route(url + '/src/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      const body = files.get(path);
      return body
        ? route.fulfill({ body, contentType: path.endsWith('.css') ? 'text/css' : 'text/javascript' })
        : route.abort();
    });
  };
}
