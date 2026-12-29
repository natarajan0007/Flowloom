// ABL (Agent Blueprint Language) agent files, drawn as a system map.
// A small reader for the outline of a file. It does not validate ABL.
// Result has the same shape as parseLoom, so one renderer draws both.
import { ParseError } from './data.js';

const SECTION = /^([A-Z][A-Z0-9_]*(?: [A-Za-z][\w-]*)?):(?:\s+(.*))?$/;
const indentOf = (s) => s.length - s.trimStart().length;
const unquote = (s) => s.trim().replace(/^"(.*)"$/, '$1');
const short = (s, max = 40) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const title = (s) => s.charAt(0) + s.slice(1).toLowerCase().replaceAll('_', ' ');

// Lines of a section, with "|" text blocks folded into the line that opens them.
function entries(body) {
  const out = [];
  for (let i = 0; i < body.length; i++) {
    const { raw, line } = body[i];
    let text = raw.trim();
    if (!text || text.startsWith('#') || text.startsWith('//')) continue;
    const indent = indentOf(raw);
    let block = null;
    if (/(^|:\s*)\|[+-]?$/.test(text)) {
      block = [];
      while (i + 1 < body.length && (!body[i + 1].raw.trim() || indentOf(body[i + 1].raw) > indent)) {
        block.push(body[++i].raw.trim());
      }
      text = text.replace(/\|[+-]?$/, '').trim();
    }
    out.push({ text, indent, line, block: block?.join('\n').trim() ?? null });
  }
  return out;
}

const valueLines = (e) => [e.text, ...(e.block ? e.block.split('\n') : [])].filter(Boolean);

// Splits entries into one item per line that sits at the first indent and passes `starts`.
function items(list, starts) {
  const base = Math.min(...list.map((e) => e.indent));
  const out = [];
  for (const e of list) {
    const found = e.indent === base && starts(e.text);
    if (found) out.push({ name: found[1], head: e, rest: [] });
    else out.at(-1)?.rest.push(e);
  }
  return out;
}

const property = (item, key) => {
  const e = item.rest.find((r) => r.text.startsWith(`${key}:`));
  if (!e) return '';
  return unquote(e.text.slice(key.length + 1)) || e.block || '';
};

const AGENT_LINE = /^(?:AGENT|SUPERVISOR):[ \t]*([^\s#]+)/;

// Several agent files can sit in one document, one after another.
export function splitAgents(source) {
  const lines = source.split('\n');
  const heads = lines.flatMap((raw, at) => (raw.match(AGENT_LINE) ? [{ name: raw.match(AGENT_LINE)[1], at }] : []));
  const seen = new Map();
  return heads.map(({ name, at }, i) => {
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    // The first agent keeps whatever sits above it.
    const start = i ? at : 0;
    return { name: count > 1 ? `${name} (${count})` : name, line: at + 1, start, text: lines.slice(start, heads[i + 1]?.at).join('\n') };
  });
}

// One agent out of several. Blank lines in front keep line numbers true to the editor.
export const parseAblAgent = (agent) => parseOne('\n'.repeat(agent.start) + agent.text);

// One file draws as that agent. Several draw as a map of who hands over to whom.
export function parseAbl(source) {
  const agents = splitAgents(source);
  return agents.length > 1 ? overview(agents) : parseOne(source);
}

function overview(agents) {
  const doc = { title: 'Agents', direction: 'right', nodes: new Map(), groups: [], edges: [] };
  const add = (name, fields) => {
    if (!doc.nodes.has(name)) doc.nodes.set(name, { id: name, label: name, sub: 'Agent', notes: [], links: [], props: [], group: null, declared: true, ...fields });
    return doc.nodes.get(name);
  };
  const parsed = agents.map((agent) => ({ agent, one: parseAblAgent(agent) }));
  for (const { agent, one } of parsed) {
    const tools = [...one.nodes.keys()].filter((id) => id.startsWith('tool:')).length;
    const root = one.nodes.get('agent');
    add(agent.name, { sub: `${root.sub}${tools ? ` · ${tools} tool${tools > 1 ? 's' : ''}` : ''}`, notes: root.notes, line: agent.line });
  }
  for (const { agent, one } of parsed) {
    for (const e of one.edges) {
      if (!e.to.startsWith('agent:')) continue;
      const to = e.to.slice(6);
      add(to, { sub: 'File not added', line: e.line });
      doc.edges.push({ ...e, from: agent.name, to });
    }
  }
  return doc;
}

function parseOne(source) {
  const sections = [];
  source.split('\n').forEach((raw, i) => {
    const head = !/^\s/.test(raw) && raw.trimEnd().match(SECTION);
    if (head) sections.push({ key: head[1], value: head[2]?.trim() ?? '', line: i + 1, body: [] });
    else sections.at(-1)?.body.push({ raw, line: i + 1 });
  });

  const agent = sections.find((s) => s.key === 'AGENT' || s.key === 'SUPERVISOR');
  if (!agent?.value) throw new ParseError('ABL needs "AGENT: Name" or "SUPERVISOR: Name"', 1);

  const doc = { title: agent.value, direction: 'right', nodes: new Map(), groups: [], edges: [] };
  const groups = new Map();
  const group = (label, line) => {
    if (!groups.has(label)) {
      groups.set(label, { id: `group:${groups.size}`, label, parent: null, line });
      doc.groups.push(groups.get(label));
    }
    return groups.get(label).id;
  };
  const node = (id, fields) => {
    if (!doc.nodes.has(id)) {
      doc.nodes.set(id, { id, label: id, sub: '', notes: [], links: [], props: [], group: null, declared: true, ...fields });
    }
    return doc.nodes.get(id);
  };
  const edge = (from, to, line, label = '', dashed = false) => {
    if (!doc.edges.some((e) => e.from === from && e.to === to && e.label === label)) {
      doc.edges.push({ from, to, label, dashed, both: false, line });
    }
  };

  const root = node('agent', { label: agent.value, sub: title(agent.key), line: agent.line });

  for (const section of sections) {
    if (section === agent) continue;
    const { key, value, line } = section;
    const list = entries(section.body);
    const lines = [value.replace(/^\|[+-]?$/, ''), ...list.flatMap(valueLines)].map((l) => unquote(l.replace(/^- /, ''))).filter(Boolean);

    if (key === 'VERSION' || key === 'MODE' || key === 'LANGUAGE') {
      root.props.push([key.toLowerCase(), unquote(value)]);
    } else if (key === 'DESCRIPTION') {
      root.notes.push(...lines);
    } else if (key === 'TOOLS' && list.length) {
      for (const tool of items(list, (t) => t.match(/^(?:- )?([\w.-]+)\s*[(:]/))) {
        const signature = tool.head.text.replace(/^- /, '').slice(tool.name.length).trim();
        const description = property(tool, 'description');
        const id = `tool:${tool.name}`;
        node(id, { label: tool.name, sub: short(signature), notes: [signature, description].filter(Boolean), line: tool.head.line, group: group('Tools', line) });
        edge('agent', id, tool.head.line);
      }
    } else if ((key === 'HANDOFF' || key === 'DELEGATE') && list.length) {
      for (const item of items(list, (t) => t.match(/^- (?:TO|AGENT):\s*([\w.-]+)/))) {
        const when = property(item, 'WHEN');
        const id = `agent:${item.name}`;
        const target = node(id, { label: item.name, sub: 'Agent', line: item.head.line, group: group('Other agents', line) });
        target.notes.push(...item.rest.flatMap(valueLines));
        edge('agent', id, item.head.line, short(when || title(key), 32), key === 'DELEGATE');
      }
    } else if (key === 'GATHER' && list.length) {
      for (const field of items(list, (t) => t.match(/^(?:- )?(?:name:\s*)?([\w.-]+):?$/) ?? t.match(/^([\w.-]+):/))) {
        const id = `gather:${field.name}`;
        node(id, { label: field.name, sub: short(property(field, 'type') || 'field'), notes: field.rest.flatMap(valueLines), line: field.head.line, group: group('Gather', line) });
        edge('agent', id, field.head.line, 'asks', true);
      }
    } else if (key === 'FLOW' || key === 'STEPS') {
      flow(list, line);
    } else {
      const id = `section:${key}`;
      node(id, { label: title(key), sub: short(lines[0] ?? ''), notes: lines, line, group: group('Blueprint', line) });
      edge(id, 'agent', line, '', true);
    }
  }

  // Step headers are "name:" lines. THEN, GOTO and "a -> b" lines link them.
  function flow(list, line) {
    if (!list.length) return;
    const step = (name, at) => {
      const id = `step:${name}`;
      node(id, { label: name, sub: 'Step', line: at, group: group('Flow', line) });
      return id;
    };
    const header = (e) => /^[\w.-]+:$/.test(e.text) && !/^(steps|global_digressions|digressions|sub_intents|[A-Z_]+):$/.test(e.text);
    const headers = list.filter(header);
    const depth = Math.min(...headers.map((e) => e.indent));
    let current = null;
    let entry = null;
    for (const e of list) {
      let m;
      if ((m = e.text.match(/^entry_point:\s*([\w.-]+)/))) entry = { name: m[1], line: e.line };
      else if (header(e) && e.indent === depth) current = step(e.text.slice(0, -1), e.line);
      else if (/^[\w.-]+(\s*->\s*[\w.-]+)+$/.test(e.text)) {
        const chain = e.text.split('->').map((name) => step(name.trim(), e.line));
        chain.slice(1).forEach((to, i) => edge(chain[i], to, e.line));
      } else if (current) {
        const target = e.text.match(/\b(?:THEN|GOTO):\s*([\w.-]+)/)?.[1];
        if (target && target !== 'COMPLETE') edge(current, step(target, e.line), e.line);
        doc.nodes.get(current).notes.push(...valueLines(e));
      }
    }
    const first = entry?.name ?? [...doc.nodes.keys()].find((id) => id.startsWith('step:'))?.slice(5);
    if (first) edge('agent', step(first, entry?.line ?? line), entry?.line ?? line, 'starts');
  }

  return doc;
}
