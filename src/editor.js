import { EditorView, basicSetup } from 'codemirror';
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next';
import { Compartment, Prec, StateEffect, StateField } from '@codemirror/state';
import { Decoration, keymap, placeholder } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { json } from '@codemirror/lang-json';
import { yaml } from '@codemirror/lang-yaml';
import { xml } from '@codemirror/lang-xml';
import { tags as t } from '@lezer/highlight';
import { C, MONO } from './render/svg.js';

const setMarks = StateEffect.define();
const marks = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    value = value.map(tr.changes);
    for (const e of tr.effects) {
      if (!e.is(setMarks)) continue;
      const doc = tr.state.doc;
      value = Decoration.set(
        e.value
          .filter((m) => m.line >= 1 && m.line <= doc.lines)
          .map((m) => Decoration.line({ class: m.class }).range(doc.line(m.line).from))
          .sort((a, b) => a.from - b.from),
      );
    }
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const highlight = HighlightStyle.define([
  { tag: [t.propertyName, t.tagName, t.definition(t.propertyName)], color: C.black, fontWeight: '600' },
  { tag: [t.string, t.attributeValue, t.content], color: C.g900 },
  { tag: [t.number, t.bool, t.null, t.keyword], color: C.black },
  { tag: [t.punctuation, t.bracket, t.angleBracket, t.separator], color: C.g600 },
  { tag: t.comment, color: C.g600, fontStyle: 'italic' },
]);

const theme = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: C.white },
  '.cm-scroller': { fontFamily: MONO, lineHeight: '1.6' },
  '&.cm-focused': { outline: 'none' },
  '.cm-gutters': { backgroundColor: C.white, color: C.g600, border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: C.oat },
});

const LANGUAGES = { json, jsonl: json, yaml, xml };

export function createEditor(parent, { doc, onChange }) {
  const language = new Compartment();
  const shared = new Compartment();
  let current = null;
  const view = new EditorView({
    parent,
    doc,
    extensions: [
      basicSetup,
      theme,
      syntaxHighlighting(highlight),
      marks,
      language.of([]),
      shared.of([]),
      placeholder('Type or paste content to auto-detect.'),
      EditorView.contentAttributes.of({ 'aria-label': 'Source editor' }),
      EditorView.updateListener.of((u) => u.docChanged && onChange(u.state.doc.toString())),
    ],
  });

  return {
    get: () => view.state.doc.toString(),
    set(text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: 0 } });
    },
    setLanguage(type) {
      if (type === current) return;
      current = type;
      view.dispatch({ effects: language.reconfigure(LANGUAGES[type]?.() ?? []) });
    },
    mark(list, scroll = false) {
      const effects = [setMarks.of(list)];
      const line = list[0]?.line;
      if (scroll && line >= 1 && line <= view.state.doc.lines) {
        effects.push(EditorView.scrollIntoView(view.state.doc.line(line).from, { y: 'center' }));
      }
      view.dispatch({ effects });
    },
    focus: () => view.focus(),
    // Show the shared text and keep the two in step. Undo then only undoes your own typing.
    bind(ytext, awareness, undoManager) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: ytext.toString() } });
      view.dispatch({ effects: shared.reconfigure([yCollab(ytext, awareness, { undoManager }), Prec.high(keymap.of(yUndoManagerKeymap))]) });
    },
    unbind: () => view.dispatch({ effects: shared.reconfigure([]) }),
  };
}
