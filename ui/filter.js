import { EditorView, keymap, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { bracketMatching } from '@codemirror/language';
import { $, send, editorExtensions, duration, warnings, summary } from './common';

let editor, running = false, lastHistory;
function run() {
  if (!editor || running) return true;
  send('run', { filter: editor.state.doc.toString() });
  return true;
}
function createEditor(filter) {
  editor = new EditorView({
    parent: $('editor'), doc: filter,
    extensions: [
      editorExtensions(true), history(), bracketMatching(), EditorView.lineWrapping,
      placeholder('select(.event_type == "http")'),
      EditorView.contentAttributes.of({ 'aria-label': 'jq filter', spellcheck: 'false', autocapitalize: 'off' }),
      keymap.of([{ key: 'Mod-Enter', run }, ...defaultKeymap, ...historyKeymap]),
      EditorView.updateListener.of(update => {
        if (update.docChanged) {
          $('syntax').dataset.kind = 'checking';
          $('syntax').textContent = 'Checking…';
          send('edit', { filter: update.state.doc.toString() });
        }
      })
    ]
  });
}
function setFilter(value) {
  if (!editor) return;
  editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value },
    selection: { anchor: value.length } });
  showHistory(false);
  editor.focus();
}
function choice(parent, name, filter) {
  const button = document.createElement('button');
  button.title = 'Use ' + filter;
  if (name) {
    const label = document.createElement('span');
    label.textContent = name;
    button.append(label);
  }
  const code = document.createElement('code');
  code.textContent = filter;
  button.append(code);
  button.onclick = () => setFilter(filter);
  parent.append(button);
}
choice($('examples'), 'HTTP events', 'select(.event_type == "http")');
choice($('examples'), 'Pick fields', '{timestamp, event_type, src_ip}');
choice($('examples'), 'All records', '.');
function showHistory(visible) {
  $('previous').hidden = !visible;
  $('history').setAttribute('aria-expanded', String(visible));
}

$('history').onclick = () => showHistory($('previous').hidden);
$('source').onclick = () => send('source');
$('pick').onclick = () => send('pick');
$('settings').onclick = () => send('settings');
$('run').onclick = () => running ? send('stop') : run();

function showStatus({status, serial}) {
  const {state, issues = []} = status;
  $('feedback').hidden = state === 'idle' && !status.note;
  $('summary').textContent = state === 'idle' ? status.note : summary(status);
  $('summary').dataset.kind = state === 'error' ? 'error' : status.count ? 'valid' : state;
  $('time').textContent = duration(status.elapsed);
  $('hint').textContent = status.message || (status.count ? 'Click a result line number to jump to the source.' :
    state === 'done' && !warnings(status) ? 'Try a different filter or use . for all records.' : '');
  const box = $('warnings');
  box.replaceChildren();
  if (!warnings(status)) return;
  const warning = document.createElement('div');
  warning.textContent = warnings(status);
  box.append(warning);
  for (const {line, kind, detail} of issues) {
    const item = document.createElement('button');
    item.className = 'link issue';
    item.textContent = 'Line ' + line + ' · ' + (kind === 'invalid' ? 'JSON' : 'jq') + ' · ' + detail;
    item.title = 'Go to source line ' + line;
    item.onclick = () => send('jump', { line, serial });
    box.append(item);
  }
}
window.addEventListener('message', ({data}) => {
  if (data.type !== 'state') return;
  const {file, status, filter, validation, mac, history} = data;
  if (!editor) createEditor(filter);
  running = status.state === 'running';
  $('filename').textContent = file?.name || 'No file selected';
  $('source').title = file?.path || 'Open a JSONL file or use Pick File';
  $('source').disabled = !file;
  $('action').textContent = running ? 'Stop' : 'Run Filter';
  $('play').hidden = running;
  $('key').textContent = mac ? '⌘ Enter' : 'Ctrl + Enter';
  $('key').hidden = running;
  $('run').classList.toggle('running', running);
  const fresh = editor.state.doc.toString() === filter;
  if (fresh) {
    const bad = validation.state === 'error';
    $('syntax').dataset.kind = validation.state;
    $('syntax').textContent = bad ? validation.message :
      validation.state === 'valid' ? 'Valid jq' : 'Checking…';
    $('editor').classList.toggle('error', bad);
    $('settings').hidden = !bad || !validation.message.includes('jqLines.executable');
    $('syntax').onclick = validation.line ? () => {
      const line = editor.state.doc.line(Math.min(validation.line, editor.state.doc.lines));
      editor.dispatch({ selection: { anchor: Math.min(line.to, line.from + validation.column - 1) }, scrollIntoView: true });
      editor.focus();
    } : null;
    $('syntax').classList.toggle('clickable', Boolean(validation.line));
  }
  if (lastHistory !== JSON.stringify(history)) {
    lastHistory = JSON.stringify(history);
    $('history').hidden = history.length === 0;
    $('previous').replaceChildren();
    for (const item of history) choice($('previous'), '', item);
  }
  showStatus(data);
});
send('ready');
