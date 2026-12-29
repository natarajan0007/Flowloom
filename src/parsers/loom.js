// Loom: the app's own diagram format. One statement per line.
//   title: Checkout flow
//   direction: right | down
//   group Name ... end
//   id: Label | subtitle
//     note: text      (indented lines belong to the node above)
//     link: url
//     any-key: value
//   a -> b: label     (--> is dashed, <-> goes both ways)
import { ParseError } from './data.js';

const ID = '[\\w.-]+';
const EDGE = new RegExp(`^(${ID})\\s*(<->|-->|->)\\s*(${ID})\\s*(?::\\s*(.*))?$`);
const NODE = new RegExp(`^(${ID})\\s*(?::\\s*(.*))?$`);
const PROP = /^([\w .-]+?)\s*:\s*(.*)$/;

export function parseLoom(text) {
  const doc = { title: '', direction: 'right', nodes: new Map(), groups: [], edges: [] };
  const stack = [];
  let last = null;

  const ensure = (id, line) => {
    let node = doc.nodes.get(id);
    if (!node) {
      node = { id, label: id, sub: '', notes: [], links: [], props: [], line, group: null, declared: false };
      doc.nodes.set(id, node);
    }
    return node;
  };

  text.split('\n').forEach((raw, i) => {
    const line = i + 1;
    const s = raw.trim();
    if (!s || s.startsWith('#')) return;

    // Indented key: value lines describe the node declared above them.
    const indent = raw.length - raw.trimStart().length;
    if (last && indent > last.indent) {
      const prop = s.match(PROP);
      if (prop) {
        const [, key, value] = prop;
        if (key === 'note') last.node.notes.push(value);
        else if (key === 'link') last.node.links.push(value);
        else last.node.props.push([key, value]);
        return;
      }
    }
    last = null;

    let m;
    if (!stack.length && (m = s.match(/^title:\s*(.*)$/))) doc.title = m[1];
    else if (!stack.length && (m = s.match(/^direction:\s*(right|down)$/))) doc.direction = m[1];
    else if ((m = s.match(/^group\s+(.+)$/))) {
      const group = { id: `group:${doc.groups.length}`, label: m[1], parent: stack.at(-1)?.id ?? null, line };
      doc.groups.push(group);
      stack.push(group);
    } else if (s === 'end') {
      if (!stack.pop()) throw new ParseError('"end" has no matching group', line);
    } else if ((m = s.match(EDGE))) {
      const [, from, arrow, to, label = ''] = m;
      ensure(from, line);
      ensure(to, line);
      doc.edges.push({ from, to, label, dashed: arrow === '-->', both: arrow === '<->', line });
    } else if ((m = s.match(NODE))) {
      const [, id, rest = ''] = m;
      const node = ensure(id, line);
      if (node.declared) throw new ParseError(`"${id}" is declared twice`, line);
      const [label, ...sub] = rest.split('|').map((p) => p.trim());
      Object.assign(node, { label: label || id, sub: sub.join(' | '), line, declared: true, group: stack.at(-1)?.id ?? null });
      last = { node, indent };
    } else {
      throw new ParseError(`Loom does not understand: ${s.slice(0, 40)}`, line);
    }
  });

  if (stack.length) throw new ParseError(`Group "${stack.at(-1).label}" needs "end"`, stack.at(-1).line);
  if (!doc.nodes.size) throw new ParseError('Add at least one node', 1);
  return doc;
}
