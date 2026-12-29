// The command menu: every action in one searchable panel. Opens with Menu or Cmd/Ctrl + K.

// 24px line icons.
const ICONS = {
  new: 'M6 3h8l4 4v14H6zM14 3v4h4M12 11v6M9 14h6',
  open: 'M3 7h6l2 2h10v10H3zM3 7V5h6l2 2',
  save: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  projects: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  snapshot: 'M7 3h10v18l-5-4-5 4z',
  compare: 'M4 5h6v14H4zM14 5h6v14h-6z',
  direct: 'M8 12h8M9 8H7a4 4 0 0 0 0 8h2M15 8h2a4 4 0 0 1 0 8h-2',
  tour: 'M5 12a7 7 0 1 0 14 0 7 7 0 1 0-14 0M10 9l5 3-5 3z',
  export: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  theme: 'M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18',
  apps: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
};

export function createMenu({ themes }) {
  const $ = (s) => document.querySelector(s);
  const menu = $('#menu');
  const shade = $('#menu-shade');
  const trigger = $('#menu-open');
  const search = $('#menu-search');
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);

  menu.querySelectorAll('[data-icon]').forEach((b, i) => {
    b.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[b.dataset.icon]}"/></svg>`);
    b.style.setProperty('--i', i);
  });
  for (const k of document.querySelectorAll('[data-key]')) k.textContent = `${mac ? '⌘' : 'Ctrl '}${k.dataset.key}`;

  const dots = menu.querySelector('#menu-themes');
  const drawDots = () => {
    const on = themes.current();
    dots.replaceChildren(
      ...themes.list().map(({ key, name, theme }) => {
        const dot = Object.assign(document.createElement('button'), { type: 'button', title: name });
        dot.dataset.theme = key;
        dot.setAttribute('aria-label', `${name} theme`);
        dot.setAttribute('aria-pressed', String(key === on));
        dot.style.background = `linear-gradient(135deg, ${theme.canvas} 50%, ${theme.tones[0]} 50%)`;
        return dot;
      }),
    );
  };

  const items = () => [...menu.querySelectorAll('.tile, #menu-themes button')].filter((b) => !b.hidden && b.offsetParent);
  let active = 0;
  const highlight = (next) => {
    const list = items();
    for (const b of menu.querySelectorAll('.active')) b.classList.remove('active');
    if (!list.length) return;
    active = (next + list.length) % list.length;
    list[active].classList.add('active');
    list[active].scrollIntoView({ block: 'nearest' });
  };

  const filter = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    for (const b of menu.querySelectorAll('.tile, #menu-themes button')) {
      const text = `${b.textContent} ${b.title} ${b.dataset.theme ? 'theme colour' : ''}`.toLowerCase();
      b.classList.toggle('miss', !words.every((w) => text.includes(w)));
    }
    menu.querySelector('.none').hidden = items().length > 0;
    highlight(0);
  };

  const show = (open) => {
    menu.hidden = shade.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (!open) return;
    search.value = '';
    drawDots();
    filter();
    search.focus();
  };
  const dismiss = () => {
    show(false);
    trigger.focus();
  };

  trigger.onclick = () => show(menu.hidden);
  shade.onclick = dismiss;
  search.oninput = filter;
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    show(false);
    // These stand in for buttons that live elsewhere on the page.
    if (b.dataset.run) {
      const target = $(b.dataset.run);
      target.focus();
      target.click();
    }
    if (b.dataset.theme) themes.pick(b.dataset.theme);
  });
  menu.addEventListener('pointermove', (e) => {
    const at = items().indexOf(e.target.closest('button'));
    if (at >= 0 && at !== active) highlight(at);
  });
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') dismiss();
    const columns = getComputedStyle(menu.querySelector('.tiles')).gridTemplateColumns.split(' ').length;
    const step = { ArrowDown: columns, ArrowUp: -columns, ArrowRight: 1, ArrowLeft: -1 }[e.key];
    // Left and right still move the cursor once something is typed.
    if (step && !(Math.abs(step) === 1 && e.key.startsWith('Arrow') && search.value && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) {
      e.preventDefault();
      highlight(active + step);
    }
    if (e.key === 'Enter' && e.target === search) {
      e.preventDefault();
      items()[active]?.click();
    }
    if (e.key === 'Tab') {
      // Keep focus inside the panel while it is open.
      const all = [search, ...items()];
      const at = all.indexOf(document.activeElement);
      e.preventDefault();
      all[(at + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
    }
  });
  window.addEventListener(
    'keydown',
    (e) => {
      const mod = mac ? e.metaKey : e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'k') show(menu.hidden);
      else if (mod && key === 's') $('#save').click();
      else return;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
}
