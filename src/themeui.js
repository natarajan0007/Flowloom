// The theme panel. It stays beside the diagram, so changes show at once.
import { FIELDS, THEMES, applyTheme, clean, resolve } from './theme.js';

export function createThemeUi({ key, onChange, download }) {
  const panel = document.querySelector('#theme-dialog');
  let choice = clean(null);
  try {
    choice = clean(JSON.parse(localStorage.getItem(key)));
  } catch {
    // Unreadable. Start with the default.
  }

  const make = (tag, content, attrs = {}) => {
    const node = Object.assign(document.createElement(tag), attrs);
    if (content) node.textContent = content;
    return node;
  };

  // Themes the person made and kept.
  const mineKey = `${key}.mine`;
  let mine = [];
  try {
    mine = JSON.parse(localStorage.getItem(mineKey) ?? '[]').slice(0, 12).map(clean);
  } catch {
    // Unreadable. Start with none.
  }
  const keep = (next) => {
    mine = next;
    try {
      localStorage.setItem(mineKey, JSON.stringify(mine));
    } catch {
      // Not saved. They last until the page closes.
    }
  };
  const all = () => [
    ...Object.entries(THEMES).map(([id, theme]) => ({ key: id, name: theme.name, theme, choice: { id, many: choice.many } })),
    ...mine.map((m, i) => ({ key: `mine-${i}`, name: `Mine ${i + 1}`, theme: resolve(m), choice: m })),
  ];
  const current = () => {
    const now = JSON.stringify(choice);
    const saved = mine.findIndex((m) => JSON.stringify(m) === now);
    if (saved >= 0) return `mine-${saved}`;
    return Object.keys(choice.colours).length || choice.tones ? null : choice.id;
  };

  const set = (next) => {
    choice = clean(next);
    try {
      localStorage.setItem(key, JSON.stringify(choice));
    } catch {
      // Not saved. The theme still applies.
    }
    applyTheme(choice);
    paint();
    onChange();
  };

  const swatch = (entry) => {
    const button = make('button', '', { type: 'button', className: 'swatch' });
    button.dataset.theme = entry.key;
    const preview = make('i');
    preview.style.background = entry.theme.canvas;
    for (const fill of entry.theme.tones.slice(0, 3)) {
      const dot = make('b');
      dot.style.background = fill;
      preview.append(dot);
    }
    button.append(preview, make('span', entry.name));
    button.onclick = () => set(entry.choice.id && !entry.key.startsWith('mine-') ? { id: entry.key, many: choice.many } : entry.choice);
    return button;
  };

  const tones = Array.from({ length: 6 }, (_, i) => {
    const input = make('input', '', { type: 'color', title: `Card colour ${i + 1}` });
    input.setAttribute('aria-label', `Card colour ${i + 1}`);
    input.onchange = () => {
      const next = [...resolve(choice).tones];
      next[i] = input.value;
      set({ ...choice, many: true, tones: next });
    };
    panel.querySelector('#theme-tones').append(input);
    return input;
  });

  const inputs = new Map();
  for (const [field, label] of FIELDS) {
    const input = make('input', '', { type: 'color' });
    input.onchange = () => set({ ...choice, colours: { ...choice.colours, [field]: input.value } });
    const row = make('label');
    row.append(input, make('span', label));
    panel.querySelector('#theme-colours').append(row);
    inputs.set(field, input);
  }

  function paint() {
    const now = resolve(choice);
    const groups = { '#themes-light': [], '#themes-dark': [], '#themes-mine': [] };
    for (const entry of all()) groups[entry.key.startsWith('mine-') ? '#themes-mine' : entry.theme.dark ? '#themes-dark' : '#themes-light'].push(swatch(entry));
    for (const [where, buttons] of Object.entries(groups)) panel.querySelector(where).replaceChildren(...buttons);
    const on = current();
    for (const b of panel.querySelectorAll('.swatch')) b.setAttribute('aria-pressed', String(b.dataset.theme === on));
    for (const [field, input] of inputs) input.value = now[field].toLowerCase();
    tones.forEach((input, i) => (input.value = now.tones[i % now.tones.length].toLowerCase()));
    panel.querySelector('#theme-many').checked = choice.many;
    panel.querySelector('[data-theme-act=forget]').hidden = !on?.startsWith('mine-');
  }

  panel.querySelector('#theme-many').onchange = (e) => set({ ...choice, many: e.target.checked });
  panel.querySelector('[data-theme-act=reset]').onclick = () => set({ id: choice.id });
  panel.querySelector('[data-theme-act=keep]').onclick = () => {
    if (current()?.startsWith('mine-') || mine.length >= 12) return;
    keep([...mine, clean(choice)]);
    paint();
  };
  panel.querySelector('[data-theme-act=forget]').onclick = () => {
    const at = Number(current()?.slice(5));
    keep(mine.filter((_, i) => i !== at));
    paint();
  };
  panel.querySelector('[data-theme-act=close]').onclick = () => panel.close();
  panel.querySelector('[data-theme-act=export]').onclick = () => download(new Blob([JSON.stringify(choice, null, 2)], { type: 'application/json' }), 'flowloom-theme.json');
  const file = panel.querySelector('#theme-file');
  panel.querySelector('[data-theme-act=import]').onclick = () => file.click();
  file.onchange = async () => {
    const chosen = file.files[0];
    file.value = '';
    if (!chosen || chosen.size > 10_000) return;
    const error = panel.querySelector('.error');
    error.textContent = '';
    try {
      set(JSON.parse(await chosen.text()));
    } catch {
      error.textContent = 'That is not a theme file.';
    }
  };
  panel.addEventListener('keydown', (e) => e.key === 'Escape' && panel.close());

  applyTheme(choice);
  paint();
  return {
    toggle: () => (panel.open ? panel.close() : panel.show()),
    current,
    list: all,
    pick: (id) => set(all().find((e) => e.key === id)?.choice ?? choice),
  };
}
