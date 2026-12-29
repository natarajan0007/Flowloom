// Lets this computer's browser into a direct room. It speaks the same protocol
// as the room server, so the editor, chat and cursors work unchanged.
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import { applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { deriveKeys, open, seal } from '../../src/room/crypto.js';

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export function attachBridge(server, hub) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 12 * 1024 * 1024 });
  server.on('upgrade', (request, socket, head) => {
    if (request.url !== '/p2p/rooms') return; // Vite uses upgrades too.
    const { host, origin } = request.headers;
    // Only the page served to this computer.
    if (!LOCAL.test(host ?? '') || !origin || new URL(origin).host !== host) return socket.destroy();
    wss.handleUpgrade(request, socket, head, (ws) => connect(ws, hub));
  });
}

function connect(socket, hub) {
  let room;
  let key;
  let listener;
  const seen = new Set();
  let inbox = Promise.resolve();
  let outbox = Promise.resolve();
  const send = (message) => socket.readyState === 1 && socket.send(JSON.stringify(message));

  async function receive(message) {
    if (!room) {
      let found;
      try {
        found = hub.room(message.room);
      } catch {
        send({ t: 'error', code: 'gone' });
        return socket.close();
      }
      const keys = await deriveKeys({ id: found.meta.id, secret: found.meta.local });
      if (message.t !== 'join' || message.token !== keys.token) return socket.close();
      room = found;
      key = keys.key;
      listener = {
        send(type, bytes) {
          outbox = outbox.then(async () => send({ t: type, from: 1, seq: 0, d: await seal(key, type, bytes) }));
        },
        end(reason) {
          if (reason) send({ t: 'error', code: reason });
          socket.close();
        },
      };
      // Read the state and start listening in one go, so no change slips between.
      const state = Y.encodeStateAsUpdate(room.doc);
      const ids = [...room.awareness.getStates().keys()];
      const presence = ids.length ? encodeAwarenessUpdate(room.awareness, ids) : null;
      room.listeners.add(listener);
      outbox = outbox.then(async () => send({ t: 'joined', peer: 0, seq: 0, log: [{ seq: 0, d: await seal(key, 'up', state) }] }));
      if (presence) listener.send('aw', presence);
      return;
    }
    if (message.t === 'up') Y.applyUpdate(room.doc, await open(key, 'up', message.d), listener);
    else if (message.t === 'aw') {
      const update = await open(key, 'aw', message.d);
      const note = ({ added, updated }) => [...added, ...updated].forEach((id) => seen.add(id));
      room.awareness.on('change', note);
      applyAwarenessUpdate(room.awareness, update, listener);
      room.awareness.off('change', note);
    }
  }

  socket.on('message', (data) => {
    inbox = inbox.then(() => receive(JSON.parse(data))).catch(() => socket.close());
  });
  socket.on('error', () => {});
  socket.on('close', () => {
    if (!room?.listeners.delete(listener)) return;
    // The browser left: take its name and cursor away from the others.
    if (seen.size) removeAwarenessStates(room.awareness, [...seen], listener);
  });
}
