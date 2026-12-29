// SQL table definitions (Supabase, Postgres and similar) turned into an ER diagram.
// Reads CREATE TABLE and foreign keys only. It does not run or check the SQL.
import { ParseError } from './data.js';

const NAME = '((?:"[^"]+"|`[^`]+`|[\\w$]+)(?:\\s*\\.\\s*(?:"[^"]+"|`[^`]+`|[\\w$]+))?)';
const CREATE = new RegExp(`create\\s+(?:unlogged\\s+)?table\\s+(?:if\\s+not\\s+exists\\s+)?${NAME}\\s*\\(`, 'gi');
const ALTER = new RegExp(`alter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?${NAME}[^;]*?foreign\\s+key\\s*\\(([^)]*)\\)\\s*references\\s+${NAME}`, 'gi');
const FOREIGN = new RegExp(`foreign\\s+key\\s*\\(([^)]*)\\)\\s*references\\s+${NAME}`, 'i');
const INLINE = new RegExp(`\\breferences\\s+${NAME}`, 'i');

const word = (s) => s.replace(/["`]/g, '').replace(/^public\s*\.\s*/i, '').replace(/\W+/g, '_').replace(/^_+|_+$/g, '') || 'x';
const columns = (s) => s.split(',').map(word);

// Comments and quoted text could hold brackets or commas, so blank them first.
const strip = (sql) => sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g, (m) => (m.startsWith("'") ? "''" : ' '));

// The text inside the bracket that opens just before `from`, split at its top level commas.
function body(sql, from) {
  const parts = [''];
  for (let i = from, depth = 0; i < sql.length; i++) {
    const c = sql[i];
    if (c === '(') depth++;
    if (c === ')' && depth-- === 0) return parts.map((p) => p.trim()).filter(Boolean);
    if (c === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += c;
  }
  throw new ParseError('A table is missing its closing bracket', sql.slice(0, from).split('\n').length);
}

export function parseSql(source) {
  const sql = strip(source);
  const tables = new Map();
  const links = [];
  for (const match of sql.matchAll(CREATE)) {
    const name = word(match[1]);
    const cols = new Map();
    tables.set(name, cols);
    for (const part of body(sql, match.index + match[0].length)) {
      let m;
      if ((m = part.match(FOREIGN))) links.push([name, columns(m[1]), word(m[2])]);
      else if ((m = part.match(/^(?:constraint\s+\S+\s+)?primary\s+key\s*\(([^)]*)\)/i))) {
        for (const c of columns(m[1])) if (cols.has(c)) cols.get(c).pk = true;
      } else if (!/^(constraint|unique|check|exclude|like)\b/i.test(part)) {
        const [, rawName, rest = ''] = part.match(/^("[^"]+"|`[^`]+`|\S+)\s*([\s\S]*)$/);
        const type = rest.split(/\s+(?=not\b|null\b|default\b|primary\b|references\b|unique\b|check\b|generated\b|constraint\b|collate\b)/i)[0];
        cols.set(word(rawName), { type: word(type || 'unknown'), pk: /primary\s+key/i.test(rest) });
        if ((m = rest.match(INLINE))) links.push([name, [word(rawName)], word(m[1])]);
      }
    }
  }
  for (const m of sql.matchAll(ALTER)) links.push([word(m[1]), columns(m[2]), word(m[3])]);
  if (!tables.size) throw new ParseError('Add at least one CREATE TABLE statement', 1);
  return { tables, links };
}

export function sqlToMermaid(source) {
  const { tables, links } = parseSql(source);
  const out = ['erDiagram'];
  for (const [name, cols] of tables) {
    const foreign = new Set(links.filter((l) => l[0] === name).flatMap((l) => l[1]));
    out.push(`  ${name} {`);
    for (const [column, { type, pk }] of cols) {
      const keys = [pk && 'PK', foreign.has(column) && 'FK'].filter(Boolean).join(', ');
      // Mermaid wants a type and a name that both start with a letter or underscore.
      const safe = (s) => (/^[A-Za-z_]/.test(s) ? s : `_${s}`);
      out.push(`    ${safe(type)} ${safe(column)}${keys ? ` ${keys}` : ''}`);
    }
    out.push('  }');
  }
  for (const [from, cols, to] of links) out.push(`  ${to} ||--o{ ${from} : "${cols.join(', ')}"`);
  return out.join('\n');
}
