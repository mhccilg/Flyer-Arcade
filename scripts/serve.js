// Local preview server: npm run dev. Follows the same routes as vercel.json.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const port = Number(process.env.PORT) || 3000;
const { redirects } = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
};

async function find(path) {
  const slug = path.match(/^\/([a-z0-9-]+)$/)?.[1];
  const candidates = [path, `${path}.html`, join(path, 'index.html')];
  if (slug) candidates.push(`/games/${slug}/index.html`);
  for (const candidate of candidates) {
    const file = join(root, normalize(candidate));
    const info = await stat(file).catch(() => null);
    if (info?.isFile()) return file;
  }
  return null;
}

createServer(async (request, response) => {
  let path;
  try {
    path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    path = '/404';
  }
  if (path.length > 1 && path.endsWith('/')) {
    response.writeHead(308, { Location: path.replace(/\/+$/, '').replace(/^\/+/, '/') || '/' }).end();
    return;
  }
  const redirect = redirects.find((rule) => rule.source === path);
  if (redirect) {
    response.writeHead(redirect.permanent ? 308 : 307, { Location: redirect.destination }).end();
    return;
  }
  const file = await find(path);
  response.writeHead(file ? 200 : 404, {
    'Content-Type': types[extname(file ?? '404.html')] ?? 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  response.end(await readFile(file ?? join(root, '404.html')));
}).listen(port, '127.0.0.1', () => console.log(`Arcade running at http://localhost:${port}`));
