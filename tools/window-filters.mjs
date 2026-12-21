import { browsers } from './browsers.mjs';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { serve } from './serve.mjs';
const { url, server } = await serve();
process.env.GLASS_HEADED = '1';
try {
  await browsers(async (browser, key) => {
    const page = await browser.newPage({ viewport: { width: 780, height: 340 } });
    const token = randomBytes(16).toString('hex');
    await page.goto(url + '/test/filters.html');
    await page.waitForFunction(() => window.ready);
    await page.evaluate((id) => (document.title = 'LiquidGlass-HDR-' + id), token);
    await page.waitForTimeout(900);
    const levels = JSON.parse(
      execFileSync('.test-output/levels.exe', [token, '6'], { encoding: 'utf8' })
    );
    console.log('white, black, CSS, URL, glass blur, glass refraction', levels);
    await writeFile('.test-output/' + key + '-native-filters.json', JSON.stringify(levels));
  });
} finally {
  server.close();
}
