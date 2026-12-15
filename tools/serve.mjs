/**
 * Serves the built game (dist/) together with the stand-in RGS, as one static
 * site: what Stake Engine will host, on this machine.
 *
 *   npm run build && npm run serve          PORT=8190 by default; HOST=0.0.0.0 to open it from a phone
 *
 * then http://127.0.0.1:8190/?sessionID=test&rgs_url=127.0.0.1:8190&currency=USD
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMockRgs } from './mock-rgs.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.wasm': 'application/wasm' };

export function startServer({ port = Number(process.env.PORT ?? 8190), host = process.env.HOST ?? '127.0.0.1' } = {}) {
  const root = fileURLToPath(new URL('../dist/', import.meta.url));
  if (!existsSync(join(root, 'index.html'))) throw new Error('dist/ is empty: run "npm run build" first.');
  const rgs = createMockRgs(new URL('../math/publish/', import.meta.url));
  const server = createServer(async (req, res) => {
    if (await rgs(req, res)) return;
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
    let file = normalize(join(root, path));
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep) && file + sep !== root) return void res.writeHead(403).end();
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) return void res.writeHead(404).end('Not found');
    // The policy Stake Engine serves games under, more or less: nothing from another site.
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await startServer();
  const { port } = server.address();
  const host = process.env.HOST === '0.0.0.0' ? '<this machine>' : '127.0.0.1';
  console.log(`The game is at http://${host}:${port}/?sessionID=test&rgs_url=${host}:${port}&currency=USD`);
}
