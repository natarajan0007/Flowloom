// The walkthrough: one connection per step, with everything else faded.
// The screen and the video export share these steps.

// Returns what can fade and, for each step, what stays bright.
export function tourPlan(root) {
  const cards = [...root.querySelectorAll('.card')];
  // Mermaid gives no dependable link ends, so it walks node by node.
  if (!cards.length) {
    const nodes = [...root.querySelectorAll('.node, .actor, .entity')];
    const lines = [...root.querySelectorAll('.edgePaths > *, .edgeLabels > *, .messageLine0, .messageLine1, .messageText')];
    return { all: [...nodes, ...lines], steps: nodes.map((n) => ({ lit: [n], link: null, card: n })) };
  }

  const byKey = new Map(cards.map((c) => [c.dataset.key, c]));
  const links = [...root.querySelectorAll('.link, .edge[data-from]')];
  const out = new Map();
  const incoming = new Set();
  for (const link of links) {
    const list = out.get(link.dataset.from) ?? [];
    out.set(link.dataset.from, [...list, link]);
    incoming.add(link.dataset.to);
  }

  const steps = [];
  const shown = new Set();
  const used = new Set();
  const show = (card, link = null, from = null) => {
    steps.push({ lit: [from, link, card].filter(Boolean), link, card });
    shown.add(card);
  };
  // Start where nothing points in, then follow the arrows level by level.
  const starts = [...cards.filter((c) => !incoming.has(c.dataset.key)), ...cards];
  for (const start of starts) {
    if (shown.has(start)) continue;
    show(start);
    const queue = [start];
    while (queue.length) {
      const from = queue.shift();
      for (const link of out.get(from.dataset.key) ?? []) {
        const to = byKey.get(link.dataset.to);
        if (!to || used.has(link)) continue;
        used.add(link);
        if (!shown.has(to)) queue.push(to);
        show(to, link, from);
      }
    }
  }
  return { all: [...cards, ...links], steps };
}

export const linePath = (link) => (link.matches('path') ? link : link.querySelector('.edge, path'));

const STEP_MS = 2200;

// The on screen player.
export function createTour({ onStep, onState }) {
  let plan = null;
  let at = 0;
  let timer = 0;
  let playing = false;

  const clear = () => plan?.all.forEach((n) => n.classList.remove('dim'));
  const emit = () => onState(plan ? { at, total: plan.steps.length, playing } : null);

  const go = (index) => {
    at = Math.min(plan.steps.length - 1, Math.max(0, index));
    const step = plan.steps[at];
    for (const node of plan.all) node.classList.toggle('dim', !step.lit.includes(node));
    const path = step.link && linePath(step.link);
    // Dashed lines keep their pattern, so they are not drawn in.
    if (path?.getTotalLength && !path.getAttribute('stroke-dasharray')) {
      const length = path.getTotalLength();
      path.animate([{ strokeDasharray: `${length} ${length}`, strokeDashoffset: length }, { strokeDasharray: `${length} ${length}`, strokeDashoffset: 0 }], { duration: 600, easing: 'ease-out' });
    }
    onStep(step.card);
    emit();
  };

  const pause = () => {
    playing = false;
    clearInterval(timer);
    if (plan) emit();
  };

  const play = () => {
    if (!plan) return;
    pause();
    playing = true;
    if (at === plan.steps.length - 1) go(0);
    timer = setInterval(() => (at === plan.steps.length - 1 ? pause() : go(at + 1)), STEP_MS);
    emit();
  };

  return {
    start(root) {
      this.stop();
      const next = tourPlan(root);
      if (!next.steps.length) return false;
      plan = next;
      go(0);
      play();
      return true;
    },
    stop() {
      if (!plan) return;
      clearInterval(timer);
      clear();
      plan = null;
      playing = false;
      emit();
    },
    active: () => Boolean(plan),
    toggle: () => (playing ? pause() : play()),
    // Stepping by hand stops the auto play.
    move(delta) {
      pause();
      go(at + delta);
    },
  };
}
