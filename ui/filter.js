import { EditorView, keymap, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { bracketMatching, language } from '@codemirror/language';
import { highlightCode } from '@lezer/highlight';
import { $, send, editorExtensions, duration, warnings, summary, highlight } from './common';
import examples from './examples.json';

let editor, running = false, lastHistory;
function run() {
  if (!editor || running || $('run').disabled) return true;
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
          markExample(update.state.doc.toString());
          if (!$('run').disabled) {
            $('syntax').dataset.kind = 'checking';
            $('syntax').textContent = 'Checking…';
          }
          send('edit', { filter: update.state.doc.toString() });
        }
      })
    ]
  });
  buildSheet();
  markExample(filter);
}
function setFilter(value) {
  if (!editor) return;
  editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value },
    selection: { anchor: value.length } });
  showHistory(false);
  editor.focus();
  $('editor').scrollIntoView({ block: 'nearest' });
}
function choice(parent, name, filter, parser) {
  const button = document.createElement('button');
  button.title = 'Load in filter editor — ' + filter;
  if (name) {
    const label = document.createElement('span');
    label.textContent = name;
    button.append(label);
  }
  const code = document.createElement('code');
  if (parser) {
    highlightCode(filter, parser.parse(filter), highlight, (token, classes) => {
      const span = document.createElement('span');
      span.className = classes;
      span.textContent = token;
      code.append(span);
    }, () => code.append('\n'));
  } else {
    code.textContent = filter;
  }
  button.append(code);
  button.onclick = () => setFilter(filter);
  parent.append(button);
  return button;
}

const groups = [];
const byFilter = new Map();
function buildSheet() {
  const parser = editor.state.facet(language).parser;
  for (const [title, items] of Object.entries(examples)) {
    const section = document.createElement('details');
    section.open = true;
    const heading = document.createElement('summary');
    heading.textContent = title;
    const list = document.createElement('div');
    list.className = 'choices';
    section.append(heading, list);
    $('examples').append(section);
    const rows = Object.entries(items).map(([name, filter]) => {
      const button = choice(list, name, filter, parser);
      byFilter.set(filter, button);
      return { button, text: [title, name, filter].join(' ').toLowerCase() };
    });
    groups.push({ section, rows });
  }
  searchExamples();
}
function markExample(filter) {
  $('examples').querySelector('[aria-current]')?.removeAttribute('aria-current');
  byFilter.get(filter)?.setAttribute('aria-current', 'true');
}
function searchExamples() {
  const query = $('findExample').value.toLowerCase().trim();
  const terms = query.split(/\s+/);
  let count = 0;
  for (const group of groups) {
    const { section, rows } = group;
    const before = count;
    for (const { button, text } of rows) {
      button.hidden = !terms.every(term => text.includes(term));
      if (!button.hidden) count++;
    }
    section.hidden = before === count;
    // Searching temporarily expands matches. Clearing restores the user's groups.
    if (query) {
      group.wasOpen ??= section.open;
      section.open = true;
    } else if (group.wasOpen !== undefined) {
      section.open = group.wasOpen;
      delete group.wasOpen;
    }
  }
  $('exampleCount').textContent = count + (count === 1 ? ' example' : ' examples');
  $('noExamples').hidden = count > 0;
  $('examples').scrollTop = 0;
}
$('sheetToggle').onclick = () => {
  const body = $('sheetBody');
  body.hidden = !body.hidden;
  $('sheetToggle').setAttribute('aria-expanded', String(!body.hidden));
};
$('findExample').oninput = searchExamples;
$('findExample').onkeydown = event => {
  if (event.isComposing) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    $('examples').querySelector('details[open]:not([hidden]) button:not([hidden])')?.click();
  } else if (event.key === 'Escape') {
    $('findExample').value = '';
    searchExamples();
  }
};

function showHistory(visible) {
  $('previous').hidden = !visible;
  $('history').setAttribute('aria-expanded', String(visible));
}

$('history').onclick = () => showHistory($('previous').hidden);
$('source').onclick = () => send('source');
$('pick').onclick = () => send('pick');
$('settings').onclick = $('jqVersion').onclick = () => send('settings');
$('install').onclick = () => send('install');
$('retry').onclick = () => send('retry');
$('run').onclick = () => running ? send('stop') : run();

const installCommands = {
  darwin: ['macOS · Homebrew', 'brew install jq'],
  win32: ['Windows · WinGet', 'winget install jqlang.jq'],
  linux: ['Debian or Ubuntu', 'sudo apt-get install jq']
};
function showInstallation(jq, platform) {
  const ready = jq.state === 'ready';
  $('run').disabled = !ready;
  $('jqSetup').hidden = jq.state !== 'missing';
  $('jqVersion').hidden = !ready;
  $('syntax').hidden = jq.state === 'missing';
  if (ready) {
    $('jqVersion').textContent = 'jq ' + jq.version;
    $('jqVersion').title = jq.path + '\nClick to change the jq path';
    return;
  }
  $('editor').classList.remove('error');
  $('syntax').dataset.kind = 'checking';
  $('syntax').classList.remove('clickable');
  $('syntax').onclick = null;
  $('syntax').textContent = 'Checking for jq…';
  if (jq.state === 'missing') {
    const [label, command] = installCommands[platform] || [];
    $('jqProblem').textContent = jq.message;
    $('jqPlatform').hidden = $('jqCommand').hidden = !command;
    $('jqPlatform').textContent = label || '';
    $('jqCommand').textContent = command || '';
  }
}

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
  const {file, status, filter, validation, jq, platform, history} = data;
  if (!editor) createEditor(filter);
  showInstallation(jq, platform);
  running = status.state === 'running';
  $('filename').textContent = file?.name || 'No file selected';
  $('source').title = file?.path || 'Open a JSONL file or use Pick File';
  $('source').disabled = !file;
  $('action').textContent = running ? 'Stop' : 'Run Filter';
  $('play').hidden = running;
  $('key').textContent = platform === 'darwin' ? '⌘ Enter' : 'Ctrl + Enter';
  $('key').hidden = running;
  $('run').classList.toggle('running', running);
  const fresh = editor.state.doc.toString() === filter;
  if (fresh && jq.state === 'ready') {
    const bad = validation.state === 'error';
    $('syntax').dataset.kind = validation.state;
    $('syntax').textContent = bad ? validation.message :
      validation.state === 'valid' ? 'Valid jq' : 'Checking…';
    $('editor').classList.toggle('error', bad);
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
