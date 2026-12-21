import { browsers } from './browsers.mjs';
import { serve } from './serve.mjs';
const { url, server } = await serve();
try {
  await browsers(async (browser) => {
    const page = await browser.newPage();
    await page.goto(url + '/test/blank.html');
    console.log(
      await page.evaluate(async () => {
        const make = () => document.createElement('canvas');
        const gl = make().getContext('webgl2');
        let cc;
        try {
          cc = make().getContext('2d', {
            colorSpace: 'srgb-linear',
            colorType: 'float16',
            toneMapping: { mode: 'extended' },
          });
        } catch {
          cc = make().getContext('2d');
        }
        const gpu = await navigator.gpu?.requestAdapter();
        return {
          supports: Object.fromEntries(
            [
              'backdrop-filter: url(#foo)',
              'color: color(rec2100-linear 2 2 2)',
              'dynamic-range-limit: no-limit',
              'color: hdr-color(white 0, white 1)',
            ].map((s) => [s, CSS.supports('(' + s + ')')])
          ),
          hdr: matchMedia('(dynamic-range: high)').matches,
          gl:
            gl &&
            gl.getParameter(
              gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL || gl.RENDERER
            ),
          c2: cc?.getContextAttributes?.(),
          gpu: gpu?.info?.description,
          vendor: gpu?.info?.vendor,
          adapter: !!gpu,
          hic: [make(), cc, gl].map(
            (c) =>
              c &&
              Object.getOwnPropertyNames(Object.getPrototypeOf(c)).filter((k) =>
                /element|paint|drawable|content|layout/i.test(k)
              )
          ),
        };
      })
    );
  });
} finally {
  server.close();
}
