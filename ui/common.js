import { EditorView } from '@codemirror/view';
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';

export const $ = id => document.getElementById(id);
export const api = acquireVsCodeApi();
export const send = (type, data = {}) => api.postMessage({ type, ...data });
export const nonce = document.currentScript.nonce;
const dark = document.body.classList.contains('vscode-dark') || document.body.classList.contains('vscode-high-contrast');
const color = (light, night) => dark ? night : light;
export const highlight = HighlightStyle.define([
  { tag: tags.propertyName, color: color('#0451a5', '#9cdcfe') },
  { tag: tags.string, color: color('#a31515', '#ce9178') },
  { tag: tags.number, color: color('#098658', '#b5cea8') },
  { tag: [tags.bool, tags.null, tags.keyword], color: color('#0000ff', '#569cd6') },
  { tag: tags.comment, color: color('#008000', '#6a9955') },
  { tag: tags.variableName, color: color('#795e26', '#dcdcaa') },
  { tag: tags.operator, color: color('#af00db', '#c586c0') },
  { tag: tags.bracket, color: color('#795e26', '#ffd700') }
]);

// Highlighting only. The local jq compiler is the source of syntax diagnostics.
export function editorExtensions(jq) {
  const language = StreamLanguage.define({
    token(stream) {
      if (stream.eatSpace()) return null;
      if (jq && stream.eat('#')) { stream.skipToEnd(); return 'comment'; }
      if (stream.eat('"')) {
        while (!stream.eol()) {
          const c = stream.next();
          if (c === '\\') stream.next();
          else if (c === '"') break;
        }
        return stream.match(/^\s*:/, false) ? 'propertyName' : 'string';
      }
      if (stream.match(/^-?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?/)) return 'number';
      if (stream.match(/^(?:true|false|null)\b/)) return 'keyword';
      if (stream.eat(/[()[\]{}]/)) return 'bracket';
      if (jq) {
        if (stream.match(/^\.[\w]*/)) return 'propertyName';
        if (stream.match(/^(?:if|then|elif|else|end|and|or|as|def|try|catch|reduce|foreach|empty)\b/)) return 'keyword';
        if (stream.match(/^[\w$]+/)) return 'variableName';
        if (stream.match(/^[|=!?+*/<>-]+/)) return 'operator';
      }
      stream.next();
      return null;
    }
  });
  return [EditorView.cspNonce.of(nonce), language, syntaxHighlighting(highlight)];
}

const quantity = (n, one, many = one + 's') => n.toLocaleString() + ' ' + (n === 1 ? one : many);
export function summary(status) {
  if (status.state === 'running') return 'Running…';
  if (status.state === 'error') return 'Run failed';
  if (status.state !== 'done') return status.note === 'Stopped.' ? 'Stopped' : 'No results yet';
  if (status.limit) return quantity(status.count, 'result') + ' shown';
  if (!status.count) return status.invalid || status.runtime ? 'No results · Check errors' : 'No matches';
  if (status.count === status.matches) return quantity(status.matches, 'match', 'matches');
  return quantity(status.count, 'result') + ' from ' + quantity(status.matches, 'line');
}
export function warnings(status) {
  return [status.limit,
    status.invalid && quantity(status.invalid, 'invalid JSON line') + ' skipped',
    status.runtime && quantity(status.runtime, 'filter error')
  ].filter(Boolean).join(' · ');
}
export const duration = ms => ms === undefined ? '' : (ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(2) + ' s');
