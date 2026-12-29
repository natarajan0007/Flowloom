// Screens for direct (peer to peer) rooms. The networking runs in the local app.
const $ = (s) => document.querySelector(s);

async function api(method, path, body) {
  const response = await fetch(`/api/p2p${path}`, {
    method,
    headers: method === 'GET' ? undefined : { 'content-type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

export function createDirect({ dialog, button, close, nameField, savedName, enter, leave, status, beforeForeign, current }) {
  let room = null; // the direct room on screen

  const note = (text) => Object.assign(document.createElement('p'), { textContent: text });
  const run = (fn) => async () => {
    try {
      await fn();
    } catch (error) {
      const out = $('#room-dialog .error');
      if (out) out.textContent = error.message;
    }
  };

  async function connect(info, name, create) {
    // Someone else's room must not overwrite the open project.
    if (!create) beforeForeign();
    await enter({ server: `${location.origin}/p2p`, keys: info.key, passcode: '', name, create, direct: true });
    room = info.id;
  }

  async function show() {
    let info = await api('GET', `/${room}`);
    const code = Object.assign(document.createElement('div'), { className: 'code' });
    const members = document.createElement('div');
    members.className = 'saved';
    const draw = () => {
      code.textContent = info.isHost ? `${info.code.slice(0, 3)} ${info.code.slice(3)}` : '';
      code.dataset.left = info.isHost ? `new code in ${info.seconds}s` : '';
      members.replaceChildren(...(info.isHost ? info.members : []).map((m) => {
        const row = note(m.name);
        row.append(button('Remove', run(async () => {
          await api('DELETE', `/${info.id}/${m.key}`);
          info = await api('GET', `/${info.id}`);
          draw();
        })));
        return row;
      }));
    };
    draw();
    dialog('Direct room', [{ key: 'invite', label: 'Invite link', props: { value: info.invite, readOnly: true } }], {
      label: 'Copy invite',
      async run() {
        await navigator.clipboard.writeText(info.invite);
        status('ok', 'Invite copied');
      },
    }, [button('Leave room', () => (close(), leave())), button('Close', close)],
    info.isHost ? [note('Give your teammate the link, then read them this code.'), code, members] : [note('You are a member. Only the host adds people.')]);
    if (!info.isHost) return;
    const form = $('#room-dialog form');
    const timer = setInterval(async () => {
      if (!form.isConnected || !$('#room-dialog').open) return clearInterval(timer);
      info = await api('GET', `/${info.id}`).catch(() => info);
      draw();
    }, 1000);
  }

  function joinScreen() {
    dialog('Join with an invite', [
      nameField(),
      { key: 'invite', label: 'Invite link', props: { required: true } },
      { key: 'code', label: '6-digit code from the host', props: { required: true, inputMode: 'numeric', autocomplete: 'one-time-code', maxLength: 7 } },
    ], {
      label: 'Join',
      async run({ name, invite, code }) {
        const info = await api('POST', '', { invite, code, name });
        await connect(info, name, false);
        close();
      },
    }, [button('Back', run(start))], [note('This replaces what is in the editor. Save it first.')]);
  }

  async function start() {
    const { rooms } = await api('GET', '');
    const saved = document.createElement('div');
    saved.className = 'saved';
    for (const item of rooms) {
      const row = note(`${item.title}${item.isHost ? ' · yours' : ''}`);
      const name = () => $('#room-dialog input').value.trim() || savedName() || 'Guest';
      row.append(
        button('Open', run(async () => {
          const who = name();
          await connect(await api('GET', `/${item.id}`), who, false);
          close();
        })),
        button('Forget', run(async () => {
          await api('DELETE', `/${item.id}`);
          row.remove();
        })),
      );
      saved.append(row);
    }
    dialog('Work together directly', [nameField()], {
      label: 'Start room',
      async run({ name }) {
        const info = await api('POST', '', { title: current().name });
        await connect(info, name, true);
        await show();
      },
    }, [button('Cancel', close), button('Join with invite', joinScreen)],
    [note('No server. Computers connect to each other, encrypted.'), ...(rooms.length ? [saved] : [])]);
  }

  return {
    open: run(async () => (room ? show() : start())),
    show: run(show),
    left: () => (room = null),
  };
}
