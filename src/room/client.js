// One shared diagram: a Yjs document kept in step through an encrypted relay.
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { deriveKeys, open, seal } from './crypto.js';

const REMOTE = 'room';
const FINAL = new Set(['denied', 'gone', 'full', 'wait', 'large']);

export async function joinRoom({ server, room, passcode, create = false, seed, onState = () => {}, Socket = WebSocket }) {
  const { key, token } = await deriveKeys(room, passcode);
  const doc = new Y.Doc();
  const awareness = new Awareness(doc);
  const peers = new Map(); // server peer number -> awareness client IDs
  const url = `${server.replace(/^http/, 'ws').replace(/\/+$/, '')}/rooms`;
  let socket;
  let ready = false;
  let joined = false;
  let closed = false;
  let lastSeq = 0;
  let outbox = Promise.resolve();
  let inbox = Promise.resolve();
  let settle;
  const first = new Promise((resolve, reject) => (settle = { resolve, reject }));

  // Encrypt one at a time, so messages leave in the order they were made.
  function send(type, bytes, extra = {}) {
    outbox = outbox.then(async () => {
      if (!ready) return;
      const d = await seal(key, type === 'snap' ? 'up' : type, bytes);
      if (socket.readyState === 1) socket.send(JSON.stringify({ t: type, d, ...extra }));
    });
  }
  const sendPresence = () => send('aw', encodeAwarenessUpdate(awareness, [doc.clientID]));

  doc.on('update', (update, origin) => origin !== REMOTE && send('up', update));
  awareness.on('update', ({ added, updated, removed }) => {
    if ([...added, ...updated, ...removed].includes(doc.clientID)) sendPresence();
  });

  async function receive(message) {
    if (message.t === 'joined') {
      for (const entry of message.log) Y.applyUpdate(doc, await open(key, 'up', entry.d), REMOTE);
      lastSeq = message.seq;
      ready = true;
      if (!joined && create) seed?.(doc);
      // After a reconnect, send what the room may have missed.
      else if (joined) send('up', Y.encodeStateAsUpdate(doc));
      joined = true;
      sendPresence();
      onState('open');
      settle.resolve();
    } else if (message.t === 'up') {
      Y.applyUpdate(doc, await open(key, 'up', message.d), REMOTE);
      lastSeq = message.seq;
    } else if (message.t === 'ack') lastSeq = message.seq;
    else if (message.t === 'compact') send('snap', Y.encodeStateAsUpdate(doc), { upto: lastSeq });
    else if (message.t === 'aw') {
      const update = await open(key, 'aw', message.d);
      const seen = peers.get(message.from) ?? new Set();
      peers.set(message.from, seen);
      const note = ({ added, updated }) => [...added, ...updated].forEach((id) => id !== doc.clientID && seen.add(id));
      awareness.on('change', note);
      applyAwarenessUpdate(awareness, update, REMOTE);
      awareness.off('change', note);
    } else if (message.t === 'hello') sendPresence();
    else if (message.t === 'left') {
      removeAwarenessStates(awareness, [...(peers.get(message.from) ?? [])], REMOTE);
      peers.delete(message.from);
    } else if (message.t === 'error') fail(message.code);
  }

  function fail(code) {
    closed = true;
    socket.close();
    onState(code);
    // Nothing was shown yet, so drop the timers. A live editor is torn down by leave().
    if (!joined) {
      awareness.destroy();
      doc.destroy();
    }
    settle.reject(Object.assign(new Error(code), { code }));
  }

  function connect() {
    socket = new Socket(url);
    // A room that was lost, say by a server restart, is created again.
    socket.onopen = () => socket.send(JSON.stringify({ t: 'join', room: room.id, token, create: create || joined }));
    socket.onmessage = (event) => {
      inbox = inbox.then(() => receive(JSON.parse(event.data))).catch((error) => {
        console.error(error);
        fail('denied');
      });
    };
    socket.onerror = () => {};
    socket.onclose = () => {
      ready = false;
      if (closed) return;
      if (!joined) return fail('offline');
      for (const seen of peers.values()) removeAwarenessStates(awareness, [...seen], REMOTE);
      peers.clear();
      onState('reconnecting');
      setTimeout(() => !closed && connect(), 1500);
    };
  }

  connect();
  await first;

  return {
    doc,
    awareness,
    final: (code) => FINAL.has(code),
    leave() {
      closed = true;
      awareness.destroy();
      socket.close();
      doc.destroy();
    },
  };
}
