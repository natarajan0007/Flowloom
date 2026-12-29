import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import createTestnet from 'hyperdht/testnet.js';
import { createHub } from '../server/p2p/hub.js';
import { attachBridge } from '../server/p2p/bridge.js';
import { check, hotp, totp } from '../server/p2p/totp.js';
import { WebSocket } from 'ws';
import { joinRoom } from '../src/room/client.js';

const until = async (test) => {
  for (let i = 0; i < 500; i++) {
    if (test()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail('timed out');
};

test('codes match the published RFC values', () => {
  const secret = Buffer.from('12345678901234567890');
  assert.equal(hotp(secret, 0), '755224'); // RFC 4226
  assert.equal(hotp(secret, 1), '287082');
  assert.equal(hotp(secret, Math.floor(1111111109 / 30), 8), '07081804'); // RFC 6238
  assert.equal(check(secret, totp(secret, 60000), 89000), 2);
  assert.equal(check(secret, totp(secret, 0), 120000), null);
});

test('peers join with a code, sync, and can be removed', async (t) => {
  const net = await createTestnet(3);
  const homes = [0, 1, 2].map(() => mkdtempSync(join(tmpdir(), 'nodeloom-p2p-')));
  const [host, ben, eve] = homes.map((home) => createHub({ home, bootstrap: net.bootstrap, timeout: 8000 }));
  t.after(async () => {
    await Promise.all([host, ben, eve].map((hub) => hub.close()));
    await net.destroy();
    for (const home of homes) rmSync(home, { recursive: true, force: true });
  });

  const room = await host.create('demo');
  host.room(room.id).doc.getText('source').insert(0, 'flowchart LR');

  const wrong = room.code === '000000' ? '111111' : '000000';
  await assert.rejects(eve.join({ invite: room.invite, code: wrong, name: 'Eve' }), /Wrong code/);
  const code = host.info(room.id).code;
  await ben.join({ invite: room.invite, code, name: 'Ben' });
  await assert.rejects(eve.join({ invite: room.invite, code, name: 'Eve' }), /already used/);
  assert.equal(eve.list().length, 0);

  const a = host.room(room.id).doc.getText('source');
  const b = ben.room(room.id).doc.getText('source');
  await until(() => b.toString() === 'flowchart LR');
  b.insert(b.length, '\n A-->B');
  await until(() => a.toString() === b.toString());

  // Ben's browser, through the local bridge.
  const web = createServer();
  attachBridge(web, ben);
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${web.address().port}`;
  // A browser always sends its page's origin.
  const Socket = class extends WebSocket {
    constructor(address) {
      super(address, { origin: url });
    }
  };
  const states = [];
  const browser = await joinRoom({ server: `${url}/p2p`, room: ben.info(room.id).key, passcode: '', Socket, onState: (s) => states.push(s) });
  t.after(() => (browser.leave(), web.close()));
  assert.equal(browser.doc.getText('source').toString(), a.toString());
  browser.awareness.setLocalStateField('user', { name: 'Ben' });
  const onHost = () => [...host.room(room.id).awareness.getStates().values()].some((s) => s.user?.name === 'Ben');
  await until(onHost);

  const member = host.info(room.id).members[0];
  assert.equal(member.name, 'Ben');
  host.remove(room.id, member.key);
  await until(() => ben.list().length === 0 && states.includes('gone'));
  assert.ok(!onHost());
});
