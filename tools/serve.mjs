import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};
export async function serve(port = 0) {
  const server = createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, 'http://localhost/');
      if (pathname === '/favicon.ico') return res.writeHead(204).end();
      const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
      if (
        !/^(?:(?:src|demo|assets|dist|test)\/)*[a-z0-9_-]+(?:\.global)?\.(?:html|js|css|avif|svg|png|json|woff2|txt)$/i.test(
          relative
        ) &&
        relative !== 'node_modules/html2canvas/dist/html2canvas.min.js'
      )
        throw Error();
      const data = await readFile(resolve(root, relative));
      res.writeHead(200, { 'Content-Type': mime[extname(relative)], 'Cache-Control': 'no-cache' });
      res.end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((ok, fail) => server.on('error', fail).listen(port, '127.0.0.1', ok));
  return { server, url: 'http://127.0.0.1:' + server.address().port };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await serve(Number(process.env.PORT || 4173));
  console.log(url);
}
