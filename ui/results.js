import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, lineNumbers, keymap, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import { search, searchKeymap } from '@codemirror/search';
import { $, api, send, editorExtensions, duration, warnings, summary } from './common';

let editor, serial, copyTimer;
let wrap = Boolean(api.getState()?.wrap);
const wrapping = new Compartment();
const wrapMode = () => wrap ? EditorView.lineWrapping : [];
$('wrap').setAttribute('aria-pressed', String(wrap));
$('wrap').onclick = () => {
  wrap = !wrap;
  api.setState({wrap});
  $('wrap').setAttribute('aria-pressed', String(wrap));
  editor?.dispatch({ effects: wrapping.reconfigure(wrapMode()) });
};
for (const id of ['copy', 'open']) $(id).onclick = () => send(id, {serial});

function render({lines, text, serial: id}) {
  editor?.destroy();
  editor = undefined;
  if (!lines?.length) return;
  editor = new EditorView({
    parent: $('output'), doc: text,
    extensions: [
      editorExtensions(false), EditorState.readOnly.of(true), EditorView.editable.of(false),
      EditorView.contentAttributes.of({tabindex: '0', 'aria-label': 'Filtered JSON Lines'}),
      wrapping.of(wrapMode()), search({top: true}), keymap.of([...searchKeymap, ...defaultKeymap]),
      highlightActiveLine(), highlightActiveLineGutter(),
      EditorView.domEventHandlers({
        click(event, view) {
          if (event.button !== 0 || event.detail > 1 || event.shiftKey || event.metaKey ||
              event.ctrlKey || event.altKey || !view.dom.ownerDocument.getSelection()?.isCollapsed) return false;
          const row = event.target.closest('.cm-line');
          if (!row) return false;
          // Wrapped fragments and projected values still belong to one logical result.
          const index = view.state.doc.lineAt(view.posAtDOM(row)).number - 1;
          send('preview', { line: lines[index], serial: id });
          return false;
        }
      }),
      lineNumbers({
        formatNumber: number => String(lines[number - 1] || number),
        domEventHandlers: {
          mousedown(view, block, event) {
            if (event.button !== 0) return false;
            const line = lines[view.state.doc.lineAt(block.from).number - 1];
            send('jump', { line, serial: id });
            return true;
          }
        }
      })
    ]
  });
  editor.dom.querySelector('.cm-lineNumbers').title = 'Go to source line';
}
window.addEventListener('message', ({data}) => {
  if (data.type === 'copied') {
    const label = $('copy').querySelector('span');
    label.textContent = 'Copied';
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { label.textContent = 'Copy'; }, 1600);
    return;
  }
  if (data.type !== 'state') return;
  const {file, status} = data;
  const hasOutput = !!data.lines?.length;
  $('summary').textContent = summary(status);
  $('summary').dataset.kind = hasOutput ? 'valid' : status.state;
  $('file').textContent = file?.name || '';
  $('file').disabled = !file;
  $('file').title = file ? 'Open source file — ' + file.path : '';
  $('file').onclick = () => send('source', { serial: data.serial });
  $('time').textContent = duration(status.elapsed);
  $('notice').hidden = !warnings(status);
  $('notice').textContent = warnings(status);
  $('copy').disabled = $('open').disabled = !hasOutput;
  $('empty').hidden = hasOutput;
  $('output').hidden = !hasOutput;
  $('emptyText').textContent = status.message || status.note ||
    (status.state === 'running' ? 'Filtering ' + file.name + '…' :
      status.state === 'done' ? (warnings(status) ? 'See the jq Lines sidebar for details.' :
        'No matches. Try a different filter or use . to show all records.') :
        'Run a filter from the jq Lines sidebar.');
  if (serial !== data.serial || hasOutput !== !!editor) {
    serial = data.serial;
    render(data);
  }
});
send('ready');
