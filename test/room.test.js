import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { attachRelay } from '../share/relay.js';
import { joinRoom } from '../src/room/client.js';
import { newRoom, parseLink, roomLink } from '../src/room/crypto.js';

const until = async (check) => {
  for (let i = 0; i < 200; i++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail('timed out');
};

async function start(options) {
  const http = createServer();
  const relay = attachRelay(http, options);
  await new Promise((r) => http.listen(0, '127.0.0.1', r));
  return { relay, url: `http://127.0.0.1:${http.address().port}`, stop: () => (relay.close(), http.close()) };
}

test('links carry the room and the passcode flag', () => {
  const room = newRoom('1234');
  assert.deepEqual(parseLink(new URL(roomLink('http://a.test/', room)).hash), room);
  assert.equal(parseLink('#room=bad'), null);
});

test('two people edit one diagram, and the server cannot read it', async (t) => {
  const { relay, url, stop } = await start({ compactAt: 3 });
  const room = newRoom('open sesame');
  const a = await joinRoom({ server: url, room, passcode: 'open sesame', create: true, seed: (doc) => doc.getText('source').insert(0, 'flowchart LR') });
  t.after(stop);

  await until(() => relay.rooms.get(room.id).log.length === 1);
  const b = await joinRoom({ server: url, room, passcode: 'open sesame' });
  assert.equal(b.doc.getText('source').toString(), 'flowchart LR');

  // Both type at once, often enough to force a snapshot.
  for (let i = 0; i < 5; i++) {
    a.doc.getText('source').insert(0, `a${i} `);
    b.doc.getText('source').insert(b.doc.getText('source').length, ` b${i}`);
  }
  await until(() => a.doc.getText('source').toString() === b.doc.getText('source').toString() && a.doc.getText('source').toString().includes('a4'));
  assert.ok(!JSON.stringify(relay.rooms.get(room.id).log).includes('flowchart'));

  const c = await joinRoom({ server: url, room, passcode: 'open sesame' });
  assert.equal(c.doc.getText('source').toString(), a.doc.getText('source').toString());

  // Names travel, and leaving removes them.
  a.awareness.setLocalStateField('user', { name: 'Asha' });
  await until(() => [...b.awareness.getStates().values()].some((s) => s.user?.name === 'Asha'));
  a.leave();
  await until(() => ![...b.awareness.getStates().values()].some((s) => s.user?.name === 'Asha'));
  b.leave();
  c.leave();
});

test('a wrong passcode is refused, and guessing is slowed', async (t) => {
  const { url, stop } = await start({ maxFailures: 2 });
  const room = newRoom('right');
  const owner = await joinRoom({ server: url, room, passcode: 'right', create: true });
  t.after(() => (owner.leave(), stop()));
  await assert.rejects(joinRoom({ server: url, room, passcode: 'wrong' }), { code: 'denied' });
  await assert.rejects(joinRoom({ server: url, room, passcode: 'wrong too' }), { code: 'denied' });
  await assert.rejects(joinRoom({ server: url, room, passcode: 'right' }), { code: 'wait' });
  await assert.rejects(joinRoom({ server: url, room: newRoom(), passcode: '' }), { code: 'gone' });
});
