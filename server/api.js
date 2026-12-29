// Local JSON API for the web app, mounted inside the Vite server.
import { createStore, StoreError, MAX_TEXT } from './store.js';

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function body(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_TEXT * 2) {
        reject(new StoreError('Request is too large', 413));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new StoreError('Body is not JSON'));
      }
    });
    req.on('error', reject);
  });
}

export function apiHandler(store = createStore(), hub) {
  return async (req, res, next) => {
    const url = new URL(req.url, 'http://local');
    if (!url.pathname.startsWith('/api/')) return next();
    const send = (status, value) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(value));
    };
    try {
      // Only this machine, and only this page. Blocks other websites from reading projects.
      const { host, origin } = req.headers;
      if (!LOCAL.test(host ?? '') || (origin && new URL(origin).host !== host)) throw new StoreError('Not allowed', 403);
      const writing = req.method !== 'GET';
      if (writing && !req.headers['content-type']?.startsWith('application/json')) throw new StoreError('Send JSON', 415);
      const input = writing ? await body(req) : {};
      const [, , kind, key, sub] = url.pathname.split('/').map(decodeURIComponent);
      const route = `${req.method} ${kind}${key ? '/:key' : ''}${sub ? `/${sub}` : ''}`;
      // The browser never gets to claim it is another writer.
      input.by = 'you';

      if (kind === 'p2p' && hub) {
        if (route === 'GET p2p') return send(200, { rooms: hub.list() });
        if (route === 'POST p2p') return send(201, await (input.invite ? hub.join(input) : hub.create(input.title)));
        if (route === 'GET p2p/:key') return send(200, hub.info(key));
        if (route === 'DELETE p2p/:key') return send(200, hub.forget(key) ?? {});
        if (route === 'DELETE p2p/:key/' + sub) return send(200, hub.remove(key, sub) ?? {});
      }
      if (route === 'GET library') return send(200, store.list());
      if (route === 'POST folders') return send(201, { name: store.createFolder(input.name) });
      if (route === 'DELETE folders/:key') return send(200, store.deleteFolder(key) ?? {});
      if (route === 'POST diagrams') return send(201, store.create(input));
      if (route === 'GET diagrams/:key') {
        const doc = store.get(key);
        return send(200, Number(url.searchParams.get('rev')) === doc.rev ? { unchanged: true } : doc);
      }
      if (route === 'PUT diagrams/:key') return send(200, store.save(key, input));
      if (route === 'DELETE diagrams/:key') return send(200, store.remove(key) ?? {});
      throw new StoreError('Not found', 404);
    } catch (error) {
      if (!(error instanceof StoreError)) console.error(error);
      send(error.status ?? 500, { error: error instanceof StoreError ? error.message : 'Server error', rev: error.rev });
    }
  };
}
