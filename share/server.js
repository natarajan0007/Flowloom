// The room server: serves the built app and relays encrypted rooms.
// It has no projects API, so people in a room cannot see your saved diagrams.
import { createServer } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachRelay } from './relay.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const port = Number(process.env.NODELOOM_SHARE_PORT ?? 5180);
const host = process.env.NODELOOM_SHARE_HOST ?? '127.0.0.1';
const { NODELOOM_TLS_CERT: cert, NODELOOM_TLS_KEY: key } = process.env;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' };

if (!existsSync(join(root, 'index.html'))) {
  console.error('Run "npm run build" first.');
  process.exit(1);
}

function serve(req, res) {
  const path = new URL(req.url, 'http://x').pathname;
  let file = join(root, path === '/' ? 'index.html' : path);
  if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404);
    return res.end('Not found');
  }
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
  });
  createReadStream(file).pipe(res);
}

const server = cert && key ? createTlsServer({ cert: readFileSync(cert), key: readFileSync(key) }, serve) : createServer(serve);
attachRelay(server);
server.listen(port, host, () => {
  const scheme = cert && key ? 'https' : 'http';
  console.log(`Nodeloom rooms on ${scheme}://${host === '127.0.0.1' ? 'localhost' : host}:${port}`);
  if (host !== '127.0.0.1' && scheme === 'http') console.log('Other computers need https. Set NODELOOM_TLS_CERT and NODELOOM_TLS_KEY.');
});
