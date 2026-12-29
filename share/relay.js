// Room relay. It stores and forwards ciphertext; it has no key.
import { createHash, timingSafeEqual } from 'node:crypto';
import { WebSocketServer } from 'ws';

const DEFAULTS = {
  maxMessage: 10 * 1024 * 1024,
  maxRoomBytes: 40 * 1024 * 1024,
  maxRooms: 200,
  maxPeers: 30,
  compactAt: 200,
  keepEmptyMs: 24 * 60 * 60 * 1000,
  maxFailures: 10, // wrong passcodes per room per minute
};
const ID = /^[\w-]{12}$/;
const hash = (value) => createHash('sha256').update(value).digest();

export function attachRelay(server, options = {}) {
  const limits = { ...DEFAULTS, ...options };
  const rooms = new Map();
  const wss = new WebSocketServer({ server, path: '/rooms', maxPayload: limits.maxMessage });
  let peerNumber = 0;

  const send = (socket, message) => socket.readyState === 1 && socket.send(JSON.stringify(message));
  const others = (room, socket, message) => {
    for (const peer of room.peers) if (peer !== socket) send(peer, message);
  };
  const refuse = (socket, code) => {
    send(socket, { t: 'error', code });
    socket.close();
  };

  function join(socket, message) {
    const { room: id, token, create } = message;
    if (!ID.test(id ?? '') || typeof token !== 'string') return refuse(socket, 'denied');
    let room = rooms.get(id);
    if (!room) {
      if (!create) return refuse(socket, 'gone');
      if (rooms.size >= limits.maxRooms) return refuse(socket, 'full');
      room = { token: hash(token), log: [], seq: 0, bytes: 0, peers: new Set(), failures: [], timer: null };
      rooms.set(id, room);
    }
    const now = Date.now();
    room.failures = room.failures.filter((at) => now - at < 60000);
    if (room.failures.length >= limits.maxFailures) return refuse(socket, 'wait');
    if (!timingSafeEqual(room.token, hash(token))) {
      room.failures.push(now);
      return refuse(socket, 'denied');
    }
    if (room.peers.size >= limits.maxPeers) return refuse(socket, 'full');
    clearTimeout(room.timer);
    socket.room = room;
    socket.peer = ++peerNumber;
    room.peers.add(socket);
    send(socket, { t: 'joined', peer: socket.peer, seq: room.seq, log: room.log });
    others(room, socket, { t: 'hello', from: socket.peer });
  }

  function handle(socket, message) {
    if (!socket.room) return message.t === 'join' ? join(socket, message) : refuse(socket, 'denied');
    const room = socket.room;
    if (typeof message.d !== 'string') return;
    if (message.t === 'aw') return others(room, socket, { t: 'aw', from: socket.peer, d: message.d });
    if (message.t === 'up') {
      if (room.bytes + message.d.length > limits.maxRoomBytes) return refuse(socket, 'large');
      const entry = { seq: ++room.seq, d: message.d };
      room.log.push(entry);
      room.bytes += entry.d.length;
      others(room, socket, { t: 'up', ...entry });
      send(socket, { t: 'ack', seq: entry.seq });
      if (room.log.length % limits.compactAt === 0) send(socket, { t: 'compact' });
    } else if (message.t === 'snap' && Number.isInteger(message.upto) && message.upto <= room.seq) {
      // One snapshot replaces the updates it already contains.
      room.log = [{ seq: message.upto, d: message.d }, ...room.log.filter((e) => e.seq > message.upto)];
      room.bytes = room.log.reduce((sum, e) => sum + e.d.length, 0);
    }
  }

  wss.on('connection', (socket) => {
    socket.alive = true;
    socket.on('pong', () => (socket.alive = true));
    socket.on('error', () => {});
    const deadline = setTimeout(() => !socket.room && socket.close(), 10000);
    socket.on('message', (data) => {
      try {
        handle(socket, JSON.parse(data));
      } catch {
        refuse(socket, 'denied');
      }
    });
    socket.on('close', () => {
      clearTimeout(deadline);
      const room = socket.room;
      if (!room) return;
      room.peers.delete(socket);
      others(room, socket, { t: 'left', from: socket.peer });
      if (!room.peers.size) {
        room.timer = setTimeout(() => {
          for (const [id, r] of rooms) if (r === room) rooms.delete(id);
        }, limits.keepEmptyMs);
        room.timer.unref?.();
      }
    });
  });

  const beat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!socket.alive) socket.terminate();
      else {
        socket.alive = false;
        socket.ping();
      }
    }
  }, 30000);
  beat.unref();

  return { rooms, close: () => (clearInterval(beat), wss.clients.forEach((s) => s.terminate()), wss.close()) };
}
