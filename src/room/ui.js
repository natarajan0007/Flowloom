// Share and join dialogs, the people bar, and live pointers on the canvas.
import * as Y from 'yjs';
import { joinRoom } from './client.js';
import { newRoom, parseLink, roomLink } from './crypto.js';
import { alertAway, createChat, toast } from './chat.js';
import { createDirect } from './direct.js';

const $ = (s) => document.querySelector(s);
const COLOURS = [
  ['#5CC83A', '#000000'], ['#191919', '#FFFFFF'], ['#5D5D5D', '#FFFFFF'],
  ['#8CD875', '#000000'], ['#8B8B8B', '#000000'], ['#D1D1D1', '#000000'],
];
const DEFAULT_SERVER = 'http://localhost:5180';
const MESSAGES = {
  denied: 'Wrong passcode, or the link is not valid.',
  gone: 'This room has ended.',
  full: 'This room is full.',
  wait: 'Too many wrong tries. Wait one minute.',
  large: 'The room is over its size limit.',
  offline: 'Cannot reach the room server.',
};

const remember = (key, value) => {
  try {
    if (value === undefined) return localStorage.getItem(`flowloom.${key}`) ?? '';
    localStorage.setItem(`flowloom.${key}`, value);
  } catch {
    // Not saved. Sharing still works.
  }
  return '';
};

// guest: this page was opened from a room link.
export function createRoomUi({ guest, editor, canvas, current, view, applyMeta, status, defaultServer = () => DEFAULT_SERVER, beforeForeign = () => {} }) {
  let room = null;
  let isDirect = false;
  let link = '';
  let unwatch = () => {};
  let endChat = () => {};
  let known = new Map(); // who was here last time we looked
  let quietUntil = 0; // no join and leave alerts while the room fills up
  const pointers = document.createElement('div');
  pointers.id = 'pointers';
  $('#canvas').append(pointers);

  const problem = (error) => MESSAGES[error.code] ?? error.message;

  function people() {
    return [...room.awareness.getStates()].filter(([, s]) => s.user).map(([id, s]) => ({ id, ...s, me: id === room.doc.clientID }));
  }

  function chip(person) {
    const node = document.createElement('span');
    node.className = 'person';
    node.textContent = person.me ? `${person.user.name} (you)` : person.user.name;
    node.style.background = person.user.color;
    node.style.color = person.user.text;
    return node;
  }

  function drawPointers() {
    if (!room) return pointers.replaceChildren();
    const shown = people().filter((p) => !p.me && p.pointer && p.pointer.view === view());
    const old = new Map([...pointers.children].map((n) => [Number(n.dataset.id), n]));
    for (const person of shown) {
      let node = old.get(person.id);
      old.delete(person.id);
      if (!node) {
        node = document.createElement('div');
        node.className = 'pointer';
        node.dataset.id = person.id;
        node.innerHTML = '<svg width="16" height="18" viewBox="0 0 16 18"><path d="M1 1L15 9L8 10.5L5 17Z" stroke="#fff"/></svg><span></span>';
        pointers.append(node);
      }
      node.querySelector('path').setAttribute('fill', person.user.color);
      const label = node.querySelector('span');
      label.textContent = person.user.name;
      label.style.background = person.user.color;
      label.style.color = person.user.text;
      const at = canvas.toScreen(person.pointer.x, person.pointer.y);
      node.style.transform = `translate(${at.x}px, ${at.y}px)`;
    }
    for (const node of old.values()) node.remove();
  }

  function drawPeople() {
    if (room) $('#people').replaceChildren(...people().map(chip));
  }

  function announce() {
    const now = new Map(people().filter((p) => !p.me).map((p) => [p.id, p.user.name]));
    if (performance.now() > quietUntil) {
      const changes = [
        ...[...now].filter(([id]) => !known.has(id)).map(([, name]) => `${name} joined`),
        ...[...known].filter(([id]) => !now.has(id)).map(([, name]) => `${name} left`),
      ];
      for (const change of changes) {
        toast(change);
        alertAway('Flowloom', change);
      }
    }
    known = now;
  }

  // The shared parts of the header: who is here, and the way out.
  function show(active) {
    $('#room-bar').hidden = !active;
    $('#share').textContent = active && !isDirect ? 'Room link' : 'Share';
    $('#share').hidden = active && isDirect;
    $('#direct b').textContent = active && isDirect ? 'Invite' : 'Direct';
    $('#direct').hidden = active && !isDirect;
    if (!active) {
      $('#people').replaceChildren();
      pointers.replaceChildren();
    }
  }

  async function enter({ server, keys, passcode, name, create, direct = false }) {
    leave();
    const next = await joinRoom({
      server,
      room: keys,
      passcode,
      create,
      seed(doc) {
        const now = current();
        doc.transact(() => {
          doc.getText('source').insert(0, now.text);
          const meta = doc.getMap('meta');
          meta.set('type', now.type);
          meta.set('name', now.name);
        });
      },
      onState(state) {
        if (state !== 'open') quietUntil = Infinity;
        else quietUntil = performance.now() + 3000;
        $('#room-state').textContent = state === 'open' ? '' : state === 'reconnecting' ? 'Reconnecting' : '';
        if (room && room.final(state)) {
          status('error', MESSAGES[state]);
          leave();
        }
      },
    });
    room = next;
    isDirect = direct;
    link = direct ? '' : roomLink(server, keys);
    const [color, text] = COLOURS[room.doc.clientID % COLOURS.length];
    remember('name', name);
    room.awareness.setLocalStateField('user', { name, color, text, colorLight: `${color}33` });

    const source = room.doc.getText('source');
    const meta = room.doc.getMap('meta');
    const readMeta = () => applyMeta({ type: meta.get('type') ?? 'auto', name: meta.get('name') ?? 'untitled' });
    meta.observe(readMeta);
    known = new Map();
    quietUntil = performance.now() + 2000;
    endChat = createChat(room, { name, color });
    room.awareness.on('change', () => {
      // Leaving also reports a change, after the room is already gone.
      if (!room) return;
      announce();
      drawPeople();
      drawPointers();
    });
    readMeta();
    editor.bind(source, room.awareness, new Y.UndoManager(source));
    show(true);
    drawPeople();

    let last = 0;
    const move = (e) => {
      if (performance.now() - last < 50) return;
      last = performance.now();
      room?.awareness.setLocalStateField('pointer', { ...canvas.toLocal(e.clientX, e.clientY), view: view() });
    };
    const out = () => room?.awareness.setLocalStateField('pointer', null);
    $('#canvas').addEventListener('pointermove', move);
    $('#canvas').addEventListener('pointerleave', out);
    unwatch = () => {
      $('#canvas').removeEventListener('pointermove', move);
      $('#canvas').removeEventListener('pointerleave', out);
    };
    status('ok', 'You are in the room');
  }

  function leave() {
    if (!room) return;
    const old = room;
    room = null;
    unwatch();
    endChat();
    editor.unbind();
    old.leave();
    direct.left();
    show(false);
    isDirect = false;
    // A guest's page holds only the room, so start clean.
    if (guest) location.replace(location.pathname);
  }

  function dialog(title, fields, submit, extra = [], body = []) {
    const box = $('#room-dialog');
    const form = document.createElement('form');
    const heading = document.createElement('h2');
    heading.textContent = title;
    const error = document.createElement('p');
    error.className = 'error';
    error.setAttribute('role', 'alert');
    const inputs = {};
    form.append(heading);
    for (const field of fields) {
      const label = document.createElement('label');
      const input = Object.assign(document.createElement('input'), field.props);
      inputs[field.key] = input;
      label.append(field.label, input);
      form.append(label);
    }
    const go = Object.assign(document.createElement('button'), { textContent: submit.label, className: 'primary' });
    const row = document.createElement('div');
    row.className = 'actions';
    row.append(...extra, go);
    form.append(...body, error, row);
    form.onsubmit = async (e) => {
      e.preventDefault();
      go.disabled = true;
      error.textContent = '';
      try {
        await submit.run(Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value.trim()])));
      } catch (failure) {
        error.textContent = problem(failure);
      }
      go.disabled = false;
    };
    box.replaceChildren(form);
    if (!box.open) box.showModal();
  }

  const button = (label, onclick) => Object.assign(document.createElement('button'), { type: 'button', textContent: label, onclick });
  const close = () => $('#room-dialog').close();
  const nameField = () => ({ key: 'name', label: 'Your name', props: { value: remember('name'), required: true, maxLength: 40 } });

  function showLink() {
    dialog('Room link', [{ key: 'link', label: 'Anyone with this can join', props: { value: link, readOnly: true } }], {
      label: 'Copy link',
      async run() {
        await navigator.clipboard.writeText(link);
        status('ok', 'Link copied');
        close();
      },
    }, [button('Leave room', () => (close(), leave())), button('Close', close)]);
  }

  function share() {
    if (room) return showLink();
    dialog('Share this diagram', [
      nameField(),
      { key: 'passcode', label: 'Passcode (optional)', props: { type: 'password', autocomplete: 'new-password', minLength: 4 } },
      { key: 'server', label: 'Room server', props: { value: document.body.classList.contains('hosted') ? location.origin : remember('server') || defaultServer(), required: true, type: 'url' } },
    ], {
      label: 'Create room',
      async run({ name, passcode, server }) {
        const keys = newRoom(passcode);
        await enter({ server, keys, passcode, name, create: true });
        remember('server', server);
        showLink();
      },
    }, [button('Cancel', close)]);
  }

  function join() {
    const keys = parseLink(location.hash);
    if (!keys || !crypto.subtle) {
      // Browsers only offer encryption on https or on this computer.
      dialog('Cannot join', [], { label: 'Close', run: close });
      $('#room-dialog .error').textContent = keys ? 'This page needs https.' : 'This link is not complete.';
      return;
    }
    const fields = [nameField()];
    if (keys.locked) fields.push({ key: 'passcode', label: 'Passcode', props: { type: 'password', required: true } });
    dialog('Join the room', fields, {
      label: 'Join',
      async run({ name, passcode }) {
        await enter({ server: location.origin, keys, passcode, name, create: false });
        close();
      },
    });
    // There is nothing behind this dialog until you are in.
    $('#room-dialog').oncancel = (e) => !room && e.preventDefault();
  }

  const direct = createDirect({
    dialog, button, close, nameField, enter, leave, status, beforeForeign, current,
    savedName: () => remember('name'),
  });
  $('#direct').onclick = direct.open;
  $('#share').onclick = share;
  $('#leave').onclick = leave;
  window.addEventListener('hashchange', () => parseLink(location.hash) && location.reload());

  return {
    join,
    leave,
    active: () => Boolean(room),
    reposition: drawPointers,
    // Type and name are shared too.
    setMeta(key, value) {
      if (room && room.doc.getMap('meta').get(key) !== value) room.doc.getMap('meta').set(key, value);
    },
  };
}
