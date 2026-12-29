// Projects on disk, shared by the web app and the MCP server.
//   ~/.nodeloom/folders.json
//   ~/.nodeloom/diagrams/<sessionId>.json
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const MAX_TEXT = 5 * 1024 * 1024;
const MAX_VERSIONS = 50;
const ID = /^s-[a-f0-9]{12}$/;
const DEFAULT_FOLDER = 'General';

export class StoreError extends Error {
  constructor(message, status = 400, extra) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

export function createStore(home = process.env.NODELOOM_HOME || path.join(os.homedir(), '.nodeloom')) {
  const dir = path.join(home, 'diagrams');
  const trash = path.join(home, 'trash');
  const foldersFile = path.join(home, 'folders.json');
  fs.mkdirSync(dir, { recursive: true });

  const write = (file, value) => {
    const tmp = `${file}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, file);
  };

  // The web app and MCP server are separate processes, so lock around changes.
  const locked = (fn) => {
    const lock = path.join(home, '.lock');
    const until = Date.now() + 3000;
    for (;;) {
      try {
        fs.mkdirSync(lock);
        break;
      } catch {
        const age = Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
        if (age > 5000) fs.rmSync(lock, { recursive: true, force: true });
        else if (Date.now() > until) throw new StoreError('Store is busy', 503);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
      }
    }
    try {
      return fn();
    } finally {
      fs.rmSync(lock, { recursive: true, force: true });
    }
  };

  const file = (id) => {
    if (!ID.test(id ?? '')) throw new StoreError('Unknown session ID', 404);
    return path.join(dir, `${id}.json`);
  };

  const get = (id) => {
    try {
      return JSON.parse(fs.readFileSync(file(id), 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') throw new StoreError('Unknown session ID', 404);
      throw error;
    }
  };

  const cleanName = (value, fallback) => {
    const name = String(value ?? '').replace(/[\u0000-\u001f/\\]/g, ' ').trim().slice(0, 80);
    if (!name && !fallback) throw new StoreError('A name is required');
    return name || fallback;
  };

  const checkText = (text) => {
    if (typeof text !== 'string') throw new StoreError('Text is required');
    if (Buffer.byteLength(text) > MAX_TEXT) throw new StoreError('Text is over 5 MB', 413);
    return text;
  };

  const readFolders = () => {
    try {
      return JSON.parse(fs.readFileSync(foldersFile, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return [DEFAULT_FOLDER];
    }
  };

  const addFolder = (name) => {
    const folders = readFolders();
    if (!folders.includes(name)) write(foldersFile, [...folders, name].sort((a, b) => a.localeCompare(b)));
    return name;
  };

  const meta = ({ id, name, folder, type, rev, created, updated, by, versions }) => ({
    id, name, folder, type, rev, created, updated, by, versions: versions.length,
  });

  const snapshot = (doc, label = '') => {
    const last = doc.versions.at(-1);
    if (last && last.text === doc.text) {
      if (label) last.label = label;
      return last.n;
    }
    const n = (last?.n ?? 0) + 1;
    doc.versions.push({ n, at: doc.updated, by: doc.by, label, type: doc.type, text: doc.text });
    if (doc.versions.length > MAX_VERSIONS) doc.versions.shift();
    return n;
  };

  return {
    home,
    get,
    list() {
      const diagrams = fs.readdirSync(dir)
        .filter((f) => f.endsWith('.json') && ID.test(f.slice(0, -5)))
        .flatMap((f) => {
          try {
            return [meta(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))];
          } catch {
            return []; // Skip a damaged file instead of hiding every project.
          }
        })
        .sort((a, b) => b.updated.localeCompare(a.updated));
      const folders = [...new Set([...readFolders(), ...diagrams.map((d) => d.folder)])].sort((a, b) => a.localeCompare(b));
      return { folders, diagrams };
    },
    createFolder: (name) => locked(() => addFolder(cleanName(name))),
    deleteFolder: (name) => locked(() => {
      if (this_has(name)) throw new StoreError('Folder is not empty', 409);
      write(foldersFile, readFolders().filter((f) => f !== name));
    }),
    create({ name, folder, text = '', type = 'auto', by = 'you' }) {
      return locked(() => {
        const now = new Date().toISOString();
        const doc = {
          id: `s-${randomBytes(6).toString('hex')}`,
          name: cleanName(name, 'Untitled'),
          folder: addFolder(cleanName(folder, DEFAULT_FOLDER)),
          type, text: checkText(text), rev: 1, created: now, updated: now, by, versions: [],
        };
        write(file(doc.id), doc);
        return doc;
      });
    },
    save(id, { text, name, folder, type, baseRev, by = 'you', keep = false, label }) {
      return locked(() => {
        const doc = get(id);
        if (baseRev !== undefined && baseRev !== doc.rev) throw new StoreError('Changed elsewhere', 409, { rev: doc.rev });
        const changed = text !== undefined && text !== doc.text;
        // Keep the old text when someone else wrote it, or when asked.
        if (changed && (keep || doc.by !== by) && doc.text) snapshot(doc);
        if (changed) Object.assign(doc, { text: checkText(text), by });
        if (name !== undefined) doc.name = cleanName(name);
        if (folder !== undefined) doc.folder = addFolder(cleanName(folder));
        if (type !== undefined) doc.type = type;
        doc.updated = new Date().toISOString();
        doc.rev += 1;
        if (label !== undefined) snapshot(doc, String(label).slice(0, 80));
        write(file(id), doc);
        return doc;
      });
    },
    // Deleted diagrams move to trash, so nothing is lost by mistake.
    remove: (id) => locked(() => {
      get(id);
      fs.mkdirSync(trash, { recursive: true });
      fs.renameSync(file(id), path.join(trash, `${id}.json`));
    }),
  };

  function this_has(name) {
    return fs.readdirSync(dir).some((f) => f.endsWith('.json') && JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).folder === name);
  }
}
