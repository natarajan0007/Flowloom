// Direct rooms. Computers find each other through a public hash table, as
// torrents do, and talk over Hyperswarm's encrypted (Noise) connections.
// There is no server: every member keeps a copy of the room.
//
// Protocol "flowloom/1"
//   join     newcomer -> host   room, code, name
//   welcome  host -> newcomer   members
//   refused  host -> newcomer   reason
//   hello    member <-> member  room, state vector
//   update   member <-> member  document changes
//   aw       member <-> member  names and cursors
//   members  host -> members    who belongs
//   removed  host -> member     you were removed
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join as joinPath } from 'node:path';
import Hyperswarm from 'hyperswarm';
import DHT from 'hyperdht';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness';
import { StoreError } from '../store.js';
import { LARGE, SMALL, read, write } from './frames.js';
import { STEP, check, stepAt, totp } from './totp.js';

const INVITE = /^flowloom:([0-9a-f]{32})\.([0-9a-f]{64})$/;
const ROOM = /^[0-9a-f]{32}$/;
const TRIES = 5;
const WINDOW = 10 * 60 * 1000;
const REASONS = {
  wrong: 'Wrong code. Ask for the current one.',
  used: 'That code was already used. Wait for the next one.',
  locked: 'Too many wrong codes. Wait ten minutes.',
};
const b64 = (bytes) => Buffer.from(bytes).toString('base64');
const clean = (value, fallback) => String(value ?? '').trim().slice(0, 40) || fallback;

export function createHub({ home = process.env.FLOWLOOM_HOME ?? joinPath(homedir(), '.flowloom'), bootstrap, timeout = 30000 } = {}) {
  const root = joinPath(home, 'p2p');
  const open = new Map(); // room ID -> live room
  const peers = new Map(); // public key (hex) -> connection
  const pending = new Map(); // room ID -> a join waiting for an answer
  let swarm;
  let identity;

  const file = (id, kind) => joinPath(root, 'rooms', `${id}.${kind}`);
  const save = (path, data) => {
    mkdirSync(joinPath(root, 'rooms'), { recursive: true, mode: 0o700 });
    writeFileSync(path, data, { mode: 0o600 });
  };
  const loadMeta = (id) => {
    if (!ROOM.test(id)) throw new StoreError('No such room', 404);
    try {
      return JSON.parse(readFileSync(file(id, 'json'), 'utf8'));
    } catch {
      throw new StoreError('No such room', 404);
    }
  };

  // This computer's lasting key. Hosts remember members by it.
  function keyPair() {
    if (identity) return identity;
    let seed;
    try {
      seed = Buffer.from(JSON.parse(readFileSync(joinPath(root, 'device.json'), 'utf8')).seed, 'hex');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      seed = randomBytes(32);
      save(joinPath(root, 'device.json'), JSON.stringify({ seed: seed.toString('hex') }));
    }
    identity = DHT.keyPair(seed);
    return identity;
  }
  const myKey = () => keyPair().publicKey.toString('hex');

  // Networking starts only when a room is used.
  function network() {
    if (swarm) return swarm;
    const nodes = bootstrap ?? process.env.FLOWLOOM_BOOTSTRAP?.split(',').map((entry) => {
      const [host, port] = entry.split(':');
      return { host, port: Number(port) };
    });
    swarm = new Hyperswarm({ keyPair: keyPair(), ...(nodes ? { bootstrap: nodes } : {}) });
    swarm.on('connection', connected);
    return swarm;
  }

  const allowed = (room, key) => key === room.meta.hostKey || room.meta.members.some((m) => m.key === key);
  const isHost = (room) => room.meta.hostKey === myKey();

  function connected(connection) {
    const key = connection.remotePublicKey.toString('hex');
    const known = () => [...open.values()].some((room) => allowed(room, key)) || [...pending.values()].some((p) => p.hostKey === key);
    peers.set(key, connection);
    connection.on('error', () => {});
    connection.on('close', () => {
      if (peers.get(key) !== connection) return;
      peers.delete(key);
      for (const room of open.values()) {
        const seen = room.seen.get(key);
        room.seen.delete(key);
        room.synced.delete(key);
        if (seen?.size) removeAwarenessStates(room.awareness, [...seen], connection);
      }
    });
    read(connection, () => (known() ? LARGE : SMALL), (message) => receive(connection, key, message));
    for (const [id, join] of pending) if (join.hostKey === key) write(connection, { t: 'join', room: id, code: join.code, name: join.name });
    for (const room of open.values()) hello(room, key);
  }

  function hello(room, key, reply = false) {
    const connection = peers.get(key);
    if (connection && allowed(room, key) && key !== myKey()) write(connection, { t: 'hello', room: room.meta.id, sv: b64(Y.encodeStateVector(room.doc)), reply });
  }

  const sendMembers = (room, key) => write(peers.get(key), { t: 'members', room: room.meta.id, members: room.meta.members });

  // The host decides who gets in.
  function admit(connection, key, message) {
    const room = open.get(message.room);
    if (!room || !isHost(room)) return;
    const refuse = (reason) => write(connection, { t: 'refused', room: room.meta.id, reason });
    if (!allowed(room, key)) {
      const now = Date.now();
      room.failures = room.failures.filter((at) => now - at < WINDOW);
      if (room.failures.length >= TRIES) return refuse('locked');
      const step = check(Buffer.from(room.meta.secret, 'hex'), String(message.code));
      if (step === null) {
        room.failures.push(now);
        return refuse('wrong');
      }
      // One code lets in one device.
      if (step <= room.meta.usedStep) return refuse('used');
      room.meta.usedStep = step;
      room.meta.members.push({ key, name: clean(message.name, 'Guest') });
      room.persist();
    }
    write(connection, { t: 'welcome', room: room.meta.id, members: room.meta.members });
    for (const member of room.meta.members) if (peers.has(member.key)) sendMembers(room, member.key);
    hello(room, key);
  }

  function receive(connection, key, message) {
    if (message.t === 'join') return admit(connection, key, message);
    const join = pending.get(message.room);
    if (join && key === join.hostKey) {
      if (message.t === 'welcome') return join.done(null, message.members);
      if (message.t === 'refused') return join.done(new StoreError(REASONS[message.reason] ?? 'Refused', 403));
    }
    const room = open.get(message.room);
    if (!room || !allowed(room, key)) return;
    if (message.t === 'hello') {
      room.synced.add(key);
      write(connection, { t: 'update', room: message.room, d: b64(Y.encodeStateAsUpdate(room.doc, Buffer.from(message.sv, 'base64'))) });
      const ids = [...room.awareness.getStates().keys()];
      if (ids.length) write(connection, { t: 'aw', room: message.room, d: b64(encodeAwarenessUpdate(room.awareness, ids)) });
      if (isHost(room)) sendMembers(room, key);
      if (!message.reply) hello(room, key, true);
    } else if (message.t === 'update') Y.applyUpdate(room.doc, Buffer.from(message.d, 'base64'), connection);
    else if (message.t === 'aw') {
      const seen = room.seen.get(key) ?? new Set();
      room.seen.set(key, seen);
      const note = ({ added, updated }) => [...added, ...updated].forEach((id) => seen.add(id));
      room.awareness.on('change', note);
      applyAwarenessUpdate(room.awareness, Buffer.from(message.d, 'base64'), connection);
      room.awareness.off('change', note);
    } else if (key === room.meta.hostKey && message.t === 'members') {
      const before = new Set(room.meta.members.map((m) => m.key));
      room.meta.members = message.members;
      room.persist();
      for (const old of before) if (!allowed(room, old)) drop(room, old);
      for (const m of message.members) if (!before.has(m.key)) hello(room, m.key);
    } else if (key === room.meta.hostKey && message.t === 'removed') forget(room.meta.id);
  }

  function live(meta) {
    if (open.has(meta.id)) return open.get(meta.id);
    const doc = new Y.Doc();
    try {
      Y.applyUpdate(doc, readFileSync(file(meta.id, 'doc')));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const awareness = new Awareness(doc);
    awareness.setLocalState(null);
    let timer;
    const room = {
      meta,
      doc,
      awareness,
      seen: new Map(),
      synced: new Set(),
      failures: [],
      listeners: new Set(), // the local browser
      persist: () => save(file(meta.id, 'json'), JSON.stringify(meta)),
      flush() {
        clearTimeout(timer);
        save(file(meta.id, 'doc'), Y.encodeStateAsUpdate(doc));
      },
      // reason is set when the room is over for this computer, not just restarting.
      close(reason) {
        room.flush();
        awareness.destroy();
        doc.destroy();
        for (const listener of room.listeners) listener.end(reason);
        open.delete(meta.id);
      },
    };
    const spread = (message, origin) => {
      for (const key of room.synced) {
        const connection = peers.get(key);
        if (connection && connection !== origin && allowed(room, key)) write(connection, message);
      }
    };
    doc.on('update', (update, origin) => {
      clearTimeout(timer);
      timer = setTimeout(() => room.flush(), 500);
      spread({ t: 'update', room: meta.id, d: b64(update) }, origin);
      for (const listener of room.listeners) if (listener !== origin) listener.send('up', update);
    });
    awareness.on('update', ({ added, updated, removed }, origin) => {
      const update = encodeAwarenessUpdate(awareness, [...added, ...updated, ...removed]);
      spread({ t: 'aw', room: meta.id, d: b64(update) }, origin);
      for (const listener of room.listeners) if (listener !== origin) listener.send('aw', update);
    });
    open.set(meta.id, room);
    const net = network();
    net.join(createHash('sha256').update(`flowloom/1:${meta.id}`).digest(), { server: true, client: true });
    if (meta.hostKey !== myKey()) net.joinPeer(Buffer.from(meta.hostKey, 'hex'));
    for (const key of peers.keys()) hello(room, key);
    return room;
  }

  function info(id) {
    const room = live(loadMeta(id));
    const { meta } = room;
    const host = isHost(room);
    return {
      id,
      isHost: host,
      invite: `flowloom:${id}.${meta.hostKey}`,
      key: { id, secret: meta.local }, // lets this computer's browser into the room
      members: meta.members,
      online: room.synced.size,
      ...(host ? { code: totp(Buffer.from(meta.secret, 'hex')), seconds: STEP - (Math.floor(Date.now() / 1000) % STEP) } : {}),
    };
  }

  // Take a removed person's name and cursor off every screen.
  function drop(room, key) {
    const seen = room.seen.get(key);
    room.seen.delete(key);
    room.synced.delete(key);
    if (seen?.size) removeAwarenessStates(room.awareness, [...seen], 'dropped');
  }

  function forget(id) {
    open.get(id)?.close('gone');
    for (const kind of ['json', 'doc']) rmSync(file(id, kind), { force: true });
    swarm?.leave(createHash('sha256').update(`flowloom/1:${id}`).digest())?.catch(() => {});
  }

  return {
    info,
    list() {
      let names = [];
      try {
        names = readdirSync(joinPath(root, 'rooms'));
      } catch {
        // No rooms yet.
      }
      return names.filter((n) => n.endsWith('.json')).map((n) => {
        const meta = loadMeta(n.slice(0, -5));
        return { id: meta.id, title: meta.title, isHost: meta.hostKey === myKey() };
      });
    },
    async create(title) {
      const meta = {
        id: randomBytes(16).toString('hex'),
        title: clean(title, 'untitled'),
        hostKey: myKey(),
        secret: randomBytes(20).toString('hex'),
        local: randomBytes(16).toString('hex'),
        usedStep: stepAt() - 2,
        members: [],
      };
      save(file(meta.id, 'json'), JSON.stringify(meta));
      const answer = info(meta.id);
      // Do not hand out an invite before others can reach this computer.
      await swarm.listen();
      return answer;
    },
    async join({ invite, code, name }) {
      const match = INVITE.exec(String(invite ?? '').trim());
      if (!match) throw new StoreError('That is not an invite link');
      const [, id, hostKey] = match;
      if (hostKey === myKey()) throw new StoreError('This is your own room. Open it from the list.');
      try {
        loadMeta(id);
        return info(id); // Already a member.
      } catch (error) {
        if (error.status !== 404) throw error;
      }
      const net = network();
      await net.listen();
      const host = Buffer.from(hostKey, 'hex');
      const members = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => done(new StoreError('Cannot reach the host. Is their app running?', 504)), timeout);
        // A first try can miss. Start again instead of waiting out the back-off.
        const retry = setInterval(() => {
          if (peers.has(hostKey)) return;
          net.leavePeer(host);
          net.joinPeer(host);
        }, 2000);
        function done(error, value) {
          clearTimeout(timer);
          clearInterval(retry);
          pending.delete(id);
          if (error) reject(error);
          else resolve(value);
        }
        const request = { hostKey, code: String(code ?? '').replace(/\s/g, ''), name: clean(name, 'Guest'), done };
        pending.set(id, request);
        const existing = peers.get(hostKey);
        if (existing) write(existing, { t: 'join', room: id, code: request.code, name: request.name });
        else net.joinPeer(host);
      });
      save(file(id, 'json'), JSON.stringify({ id, title: 'Joined room', hostKey, local: randomBytes(16).toString('hex'), members }));
      const answer = info(id);
      hello(open.get(id), hostKey);
      return answer;
    },
    remove(id, member) {
      const room = live(loadMeta(id));
      if (!isHost(room)) throw new StoreError('Only the host can remove people', 403);
      room.meta.members = room.meta.members.filter((m) => m.key !== member);
      room.persist();
      if (peers.has(member)) write(peers.get(member), { t: 'removed', room: id });
      drop(room, member);
      for (const m of room.meta.members) if (peers.has(m.key)) sendMembers(room, m.key);
    },
    forget(id) {
      loadMeta(id);
      forget(id);
    },
    room: (id) => live(loadMeta(id)),
    async close() {
      for (const room of [...open.values()]) room.close();
      await swarm?.destroy();
      swarm = undefined;
    },
  };
}
