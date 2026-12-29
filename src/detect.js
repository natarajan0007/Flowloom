export const TYPES = ['mermaid', 'loom', 'abl', 'sql', 'json', 'yaml', 'xml', 'csv', 'jsonl'];

const MERMAID =
  /^(flowchart|graph|sequenceDiagram|classDiagram(-v2)?|stateDiagram(-v2)?|erDiagram|journey|gantt|pie|gitGraph|mindmap|timeline|quadrantChart|requirementDiagram|C4\w+|sankey(-beta)?|xychart(-beta)?|block(-beta)?|packet(-beta)?|kanban|architecture(-beta)?)(?=\s|;|$)/;

function parses(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function firstCodeLine(text) {
  let body = text.trimStart();
  // Mermaid allows YAML front matter and %% comments before the keyword.
  body = body.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  return body.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('%%')) ?? '';
}

function looksLikeCsv(lines) {
  if (lines.length < 2) return false;
  if (/^\s*(- |[\w.-]+:(\s|$))/.test(lines[0])) return false;
  return [',', ';', '\t', '|'].some((d) => {
    const count = (l) => l.replace(/"[^"]*"/g, '').split(d).length - 1;
    const head = count(lines[0]);
    return head > 0 && lines.slice(1, 6).every((l) => count(l) === head);
  });
}

export function detect(text) {
  const t = text.trim();
  if (!t) return null;
  if (MERMAID.test(firstCodeLine(t))) return 'mermaid';
  if (/^(create|alter)\s+(or\s+replace\s+)?(unlogged\s+)?(table|schema|type|extension)\b/i.test(t.replace(/^(\s*(--[^\n]*|\/\*[\s\S]*?\*\/))+\s*/, ''))) return 'sql';
  if (t.startsWith('<')) return 'xml';
  // ABL names its agent in capitals. Its tool signatures also contain "->".
  if (/^(AGENT|SUPERVISOR):[ \t]*\S/m.test(t) && /^([A-Z][A-Z_ ]*:|#|\/\/)/.test(t)) return 'abl';
  const lines = t.split('\n').filter((l) => l.trim());
  if (t[0] === '{' || t[0] === '[') {
    if (parses(t)) return 'json';
    if (lines.length > 1 && lines.every(parses)) return 'jsonl';
    // A Loom or YAML file never starts with a brace, so this is broken JSON.
    return lines.length > 1 && lines.slice(0, 2).every(parses) ? 'jsonl' : 'json';
  }
  if (lines.some((l) => /^\s*[\w.-]+\s*(->|-->|<->)\s*[\w.-]+/.test(l) || /^group\s+\S/.test(l))) return 'loom';
  if (looksLikeCsv(lines)) return 'csv';
  return 'yaml';
}
