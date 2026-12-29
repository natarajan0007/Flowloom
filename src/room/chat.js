// Room chat and alerts. Messages live in the shared document, so they are
// encrypted like the diagram and late joiners see the history.
const $ = (s) => document.querySelector(s);
const MAX_TEXT = 1000;
const KEEP = 500;
const TITLE = document.title;

export function toast(message, onClick) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = 'toast';
  node.textContent = message.length > 120 ? `${message.slice(0, 119)}…` : message;
  node.onclick = () => {
    node.remove();
    onClick?.();
  };
  $('#toasts').append(node);
  // Keep the stack short.
  while ($('#toasts').children.length > 3) $('#toasts').firstChild.remove();
  setTimeout(() => node.remove(), 5000);
}

// Browser alerts only show when you are on another tab or app.
export function alertAway(title, body) {
  if (!document.hidden || globalThis.Notification?.permission !== 'granted') return;
  try {
    const note = new Notification(title, { body, tag: 'nodeloom' });
    note.onclick = () => window.focus();
  } catch {
    // Some browsers refuse here. The tab title still counts.
  }
}

export function createChat(room, me) {
  const list = room.doc.getArray('chat');
  const panel = $('#chat');
  const log = $('#chat-log');
  const input = $('#chat-input');
  const alerts = $('#chat-alerts');
  let unread = 0;

  function count() {
    $('#chat-count').textContent = unread || '';
    $('#chat-count').hidden = !unread;
    document.title = unread ? `(${unread}) ${TITLE}` : TITLE;
  }

  function item(message) {
    const node = document.createElement('li');
    const head = document.createElement('b');
    const dot = document.createElement('i');
    const time = document.createElement('time');
    const body = document.createElement('p');
    dot.style.background = /^#[0-9a-f]{6}$/i.test(message.color) ? message.color : '';
    head.textContent = message.by === room.doc.clientID ? 'You' : String(message.name);
    time.textContent = new Date(message.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    head.prepend(dot);
    head.append(time);
    body.textContent = String(message.text);
    node.append(head, body);
    return node;
  }

  function draw() {
    log.replaceChildren(...list.toArray().map(item));
    log.scrollTop = log.scrollHeight;
  }

  function read() {
    if (panel.hidden || document.hidden) return;
    unread = 0;
    count();
  }

  function open(show) {
    panel.hidden = !show;
    $('#chat-open').setAttribute('aria-expanded', String(show));
    if (!show) return;
    log.scrollTop = log.scrollHeight;
    input.focus();
    read();
  }

  function changed(event) {
    draw();
    const fresh = event.changes.delta.flatMap((d) => d.insert ?? []).filter((m) => m.by !== room.doc.clientID);
    if (!fresh.length || (!panel.hidden && !document.hidden)) return;
    unread += fresh.length;
    count();
    const last = fresh.at(-1);
    toast(`${last.name}: ${last.text}`, () => open(true));
    alertAway(`${last.name} in Nodeloom`, String(last.text));
  }

  function showAlerts() {
    const state = globalThis.Notification?.permission;
    alerts.hidden = !state || state === 'granted';
    alerts.textContent = state === 'denied' ? 'Alerts blocked' : 'Turn on alerts';
    alerts.disabled = state === 'denied';
  }

  $('#chat-form').onsubmit = (e) => {
    e.preventDefault();
    const value = input.value.trim().slice(0, MAX_TEXT);
    if (!value) return;
    room.doc.transact(() => {
      list.push([{ by: room.doc.clientID, name: me.name, color: me.color, text: value, at: Date.now() }]);
      if (list.length > KEEP) list.delete(0, list.length - KEEP);
    });
    input.value = '';
  };
  $('#chat-open').onclick = () => open(panel.hidden);
  $('#chat-close').onclick = () => open(false);
  alerts.onclick = async () => {
    await Notification.requestPermission();
    showAlerts();
  };
  document.addEventListener('visibilitychange', read);
  list.observe(changed);
  draw();
  count();
  showAlerts();

  return () => {
    list.unobserve(changed);
    document.removeEventListener('visibilitychange', read);
    open(false);
    log.replaceChildren();
    $('#toasts').replaceChildren();
    unread = 0;
    count();
  };
}
