import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.avif': 'image/avif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain',
  '.ts': 'text/plain',
};
export async function serve(port = 0, { pages = false } = {}) {
  const prefix = pages ? '/LiquidGlass.js' : '';
  const directory = pages ? resolve(root, 'dist/pages') : root;
  const server = createServer(async (req, res) => {
    try {
      const { pathname, search } = new URL(req.url, 'http://localhost/');
      if (pages && pathname === prefix) {
        return res.writeHead(308, { Location: prefix + '/' + search }).end();
      }
      if (pathname === '/favicon.ico') return res.writeHead(204).end();
      if (!pathname.startsWith(prefix + '/')) throw Error();
      const relative = pathname.slice(prefix.length + 1) || 'index.html';
      if (
        !/^(?:(?:src|demo|assets|dist|test)\/)*[a-z0-9_-]+(?:\.global)?\.(?:html|js|css|avif|webp|svg|png|json|woff2|txt)$/i.test(
          relative
        ) &&
        !(pages
          ? ['demo/html2canvas.min.js', 'liquid-glass.d.ts'].includes(relative)
          : relative === 'node_modules/html2canvas/dist/html2canvas.min.js')
      )
        throw Error();
      let data = await readFile(resolve(directory, relative));
      if (
        !pages &&
        relative === 'index.html' &&
        !existsSync(resolve(root, 'dist/ColorGallery-preview.html'))
      ) {
        data = data.toString().replace(/ data-gallery="[^"]*"/, '');
      }
      res.writeHead(200, { 'Content-Type': mime[extname(relative)], 'Cache-Control': 'no-cache' });
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((ok, fail) => server.on('error', fail).listen(port, '127.0.0.1', ok));
  return { server, url: 'http://127.0.0.1:' + server.address().port + prefix };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pages = process.argv.includes('--pages');
  const { url } = await serve(Number(process.env.PORT || (pages ? 4174 : 4173)), { pages });
  console.log(url + '/');
}
