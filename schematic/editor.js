// VHDL editor of vhdl-schematic.html: CodeMirror 6 with the VHDL mode, line
// numbers, and GHDL's messages as diagnostics (underline, gutter marker,
// message on hover). Bundled by esbuild as the global VhdlEditor.
import { EditorView, basicSetup } from 'codemirror';
import { keymap } from '@codemirror/view';
import { StreamLanguage } from '@codemirror/language';
import { vhdl } from '@codemirror/legacy-modes/mode/vhdl';
import { setDiagnostics, lintGutter } from '@codemirror/lint';

// onRun: called for Ctrl+Enter (Cmd+Enter on macOS).
export function create(parent, doc, onRun) {
  return new EditorView({
    parent,
    doc,
    extensions: [
      keymap.of([{ key: 'Mod-Enter', run: () => { onRun(); return true; } }]),
      basicSetup,
      StreamLanguage.define(vhdl),
      lintGutter(),
      EditorView.theme({
        '&': { height: '100%', fontSize: '0.85rem' },
        '.cm-scroller': { fontFamily: 'ui-monospace, monospace', lineHeight: '1.35' },
      }),
    ],
  });
}

export function getText(view) {
  return view.state.doc.toString();
}

export function setText(view, text) {
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
}

// GHDL messages for FILE: "FILE:LINE:COL:error: text" (also warning, note),
// and the simulator's "FILE:LINE:COL:@TIME:(report note): text" (report and
// assertion, note, warning, error or failure).
export function parseMessages(log, file) {
  const f = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${f}:(\\d+):(\\d+):(?:(error|warning|note)|@([^:]*):\\((report|assertion) (note|warning|error|failure)\\)):\\s*(.*)$`, 'gm');
  const level = { note: 'note', warning: 'warning', error: 'error', failure: 'error' };
  const msgs = [];
  for (const m of log.matchAll(re)) {
    if (m[3]) msgs.push({ line: Number(m[1]), col: Number(m[2]), severity: m[3], text: m[7] });
    else msgs.push({ line: Number(m[1]), col: Number(m[2]), severity: level[m[6]], time: m[4], text: `@${m[4]} ${m[5]} ${m[6]}: ${m[7]}` });
  }
  return msgs;
}

// GHDL counts columns with tabs expanded to multiples of 8.
function columnOffset(text, col) {
  let c = 1;
  for (let i = 0; i < text.length; i++) {
    if (c >= col) return i;
    c = text[i] === '\t' ? (Math.floor((c - 1) / 8) + 1) * 8 + 1 : c + 1;
  }
  return text.length;
}

function range(view, msg) {
  const doc = view.state.doc;
  const line = doc.line(Math.min(Math.max(msg.line, 1), doc.lines));
  const from = line.from + columnOffset(line.text, msg.col);
  // Underline the word at the position, else one character (or the end).
  const word = /^[\w']+/.exec(line.text.slice(from - line.from));
  const to = Math.min(from + (word ? word[0].length : 1), line.to);
  return { from, to: Math.max(to, from) };
}

// Show the messages as diagnostics (an empty list clears them).
export function showMessages(view, msgs) {
  const severity = { error: 'error', warning: 'warning', note: 'info' };
  const diagnostics = msgs.map((m) => ({
    ...range(view, m), severity: severity[m.severity], message: m.text, source: 'ghdl',
  }));
  view.dispatch(setDiagnostics(view.state, diagnostics));
}

// Put the cursor on a message's position and scroll it into view.
export function jumpTo(view, msg) {
  const { from, to } = range(view, msg);
  view.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true });
  view.focus();
}
