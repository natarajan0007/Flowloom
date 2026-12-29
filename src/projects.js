// The projects panel, the open session and its autosave.
const $ = (s) => document.querySelector(s);

async function api(method, url, body) {
  const response = await fetch(`/api/${url}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error), { status: response.status });
  return data;
}

const make = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

export function createProjects({ state, apply, rename, status, compare }) {
  let session = null; // { id, rev, text, type, name }
  let library = { folders: [], diagrams: [] };
  let versions = [];
  let queue = Promise.resolve();
  let timer;
  let conflicted = false;

  const report = (error) => status('error', error.message);

  function adopt(doc) {
    session = { id: doc.id, rev: doc.rev, text: doc.text, type: doc.type, name: doc.name };
    versions = doc.versions;
    conflicted = false;
    $('#conflict').hidden = true;
    history.replaceState(null, '', `?s=${doc.id}`);
    $('#session').hidden = false;
    $('#session').textContent = doc.id;
  }

  function detach() {
    flush();
    session = null;
    versions = [];
    conflicted = false;
    $('#conflict').hidden = true;
    $('#session').hidden = true;
    history.replaceState(null, '', location.pathname);
    draw();
  }

  // Saves run one at a time. The text is read now, the revision when sent.
  function flush(extra = {}) {
    clearTimeout(timer);
    const target = session;
    if (!target || conflicted) return queue;
    const { text, type } = state();
    queue = queue.then(async () => {
      if (text === target.text && type === target.type && !Object.keys(extra).length) return;
      try {
        const doc = await api('PUT', `diagrams/${target.id}`, { text, type, baseRev: target.rev, ...extra });
        Object.assign(target, { rev: doc.rev, text: doc.text, type: doc.type, name: doc.name });
        if (session === target) versions = doc.versions;
        refresh();
      } catch (error) {
        if (error.status === 409 && session === target) showConflict();
        else report(error);
      }
    });
    return queue;
  }

  function showConflict() {
    conflicted = true;
    $('#conflict').hidden = false;
  }

  async function open(id) {
    await flush();
    const doc = await api('GET', `diagrams/${id}`);
    adopt(doc);
    apply(doc, { fresh: true });
    draw();
  }

  // Pick up changes made by the MCP server or another tab.
  async function poll() {
    if (!session || document.hidden || conflicted) return;
    const target = session;
    try {
      await queue;
      const doc = await api('GET', `diagrams/${target.id}?rev=${target.rev}`);
      if (session !== target || doc.unchanged) return;
      const now = state();
      if (now.text !== target.text) return showConflict();
      adopt(doc);
      await apply(doc, { fresh: false });
      refresh();
      status('ok', doc.by === 'mcp' ? 'Updated over MCP' : 'Updated elsewhere');
    } catch (error) {
      report(error);
    }
  }

  async function refresh() {
    try {
      library = await api('GET', 'library');
      draw();
    } catch (error) {
      report(error);
    }
  }

  const act = (fn) => async (event) => {
    event?.preventDefault();
    try {
      await fn(event);
    } catch (error) {
      report(error);
    }
  };

  async function saveNew(folder) {
    const { text, type, name } = state();
    const doc = await api('POST', 'diagrams', { name, folder, text, type });
    adopt(doc);
    await refresh();
    status('ok', `Saved as ${doc.id}`);
  }

  function row(d) {
    const openButton = make('button', { className: 'name', onclick: act(() => open(d.id)) }, d.name, make('small', { textContent: d.id }));
    const move = make('select', { title: 'Move to folder', ariaLabel: `Move ${d.name}` });
    move.append(new Option('↪', ''), ...library.folders.filter((f) => f !== d.folder).map((f) => new Option(f, f)));
    move.onchange = act(async () => {
      await api('PUT', `diagrams/${d.id}`, { folder: move.value });
      await refresh();
    });
    // Two clicks to delete. The file goes to trash.
    const remove = make('button', { textContent: '×', title: 'Delete' });
    remove.onclick = act(async () => {
      if (remove.textContent === '×') {
        remove.textContent = 'Delete?';
        return setTimeout(() => (remove.textContent = '×'), 3000);
      }
      if (session?.id === d.id) detach();
      await api('DELETE', `diagrams/${d.id}`, {});
      await refresh();
    });
    return make('div', { className: `item${session?.id === d.id ? ' open' : ''}` }, openButton, move, remove);
  }

  function draw() {
    const panel = $('#library');
    if (panel.hidden || panel.contains(document.activeElement) && ['INPUT', 'SELECT'].includes(document.activeElement.tagName)) return;
    const folderName = make('input', { placeholder: 'New folder', ariaLabel: 'New folder name' });
    const newFolder = make('form', { onsubmit: act(async () => {
      if (!folderName.value.trim()) return;
      await api('POST', 'folders', { name: folderName.value });
      document.activeElement.blur();
      await refresh();
    }) }, folderName, make('button', { textContent: 'Add' }));

    const parts = [];
    if (!session) {
      const pick = make('select', { ariaLabel: 'Folder' }, ...library.folders.map((f) => new Option(f, f)));
      parts.push(make('h3', { textContent: 'Save this diagram' }), make('form', { onsubmit: act(async () => {
        document.activeElement.blur();
        await saveNew(pick.value);
      }) }, pick, make('button', { textContent: 'Save' })));
    }
    parts.push(make('h3', { textContent: 'Folders' }), newFolder);
    for (const folder of library.folders) {
      const inside = library.diagrams.filter((d) => d.folder === folder);
      const head = make('h3', {}, make('span', { textContent: `${folder} · ${inside.length}` }));
      parts.push(head, ...inside.map(row));
    }
    if (session) {
      parts.push(make('h3', { textContent: 'Versions' }));
      if (!versions.length) parts.push(make('p', { textContent: 'Use Save version to keep a copy.' }));
      for (const v of [...versions].reverse()) {
        const label = make('span', { className: 'name' }, v.label || `Version ${v.n}`, make('small', { textContent: `${new Date(v.at).toLocaleString()} · ${v.by}` }));
        const diff = make('button', { textContent: 'Diff', onclick: () => compare(`v:${session.id}:${v.n}`, 'current') });
        const back = make('button', { textContent: 'Restore', onclick: act(async () => {
          await flush({ label: 'Before restore' });
          apply({ ...session, text: v.text, type: v.type }, { fresh: false });
        }) });
        parts.push(make('div', { className: 'item' }, label, diff, back));
      }
    }
    panel.replaceChildren(...parts);
  }

  $('#projects').onclick = () => {
    const panel = $('#library');
    panel.hidden = !panel.hidden;
    $('#projects').setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) refresh();
  };
  $('#session').onclick = act(async () => {
    await navigator.clipboard.writeText(session.id);
    status('ok', 'Session ID copied');
  });
  $('#snapshot').onclick = act(async () => {
    const note = `Saved ${new Date().toLocaleTimeString()}`;
    if (!session) await saveNew('General');
    await flush({ label: note });
    draw();
    status('ok', 'Version saved');
  });
  $('#filename').onchange = () => {
    const name = $('#filename').value.trim() || 'untitled';
    rename(name);
    if (session) flush({ name });
  };
  $('#theirs').onclick = act(async () => {
    const doc = await api('GET', `diagrams/${session.id}`);
    adopt(doc);
    apply(doc, { fresh: false });
    refresh();
  });
  $('#mine').onclick = act(async () => {
    const doc = await api('GET', `diagrams/${session.id}`);
    // Take their revision, so the save keeps their text as a version.
    session.rev = doc.rev;
    conflicted = false;
    $('#conflict').hidden = true;
    await flush({ keep: true });
  });

  setInterval(poll, 2000);

  return {
    flush,
    detach,
    open,
    changed() {
      if (!session) return;
      clearTimeout(timer);
      timer = setTimeout(flush, 800);
    },
    // Open the session named in the address, if any.
    async restore() {
      const id = new URLSearchParams(location.search).get('s');
      if (!id) return false;
      try {
        await open(id);
        return true;
      } catch (error) {
        history.replaceState(null, '', location.pathname);
        report(error);
        return false;
      }
    },
    session: () => session,
    get: (id) => api('GET', `diagrams/${id}`),
    library: () => api('GET', 'library'),
  };
}
