'use strict';

const vscode = require('vscode');
const path = require('node:path');
const fs = require('node:fs');
const { randomBytes } = require('node:crypto');
const { recentFilters } = require('./history');
const { execute, inspectJq, JqInstallationError } = require('./jq');

const { window: win, workspace, commands } = vscode;
const config = () => workspace.getConfiguration('jqLines');
const jqOptions = () => ({ executable: config().get('executable'), restricted: !workspace.isTrusted });
const message = err => err?.message || String(err);
const same = (a, b) => a?.toString() === b?.toString();
const isLines = doc => doc && ['file', 'untitled'].includes(doc.uri.scheme) &&
  (doc.languageId === 'jsonl' || /\.(jsonl|ndjson|jsonlines)$/i.test(doc.fileName));

function activate(context) {
  const add = item => context.subscriptions.push(item);
  const views = {};
  const exported = new Set();
  let history = recentFilters(context.workspaceState.get('history'), context.workspaceState.get('filter'));
  let source, filter = history[0] || '.';
  let validation = { state: 'checking' }, status = { state: 'idle' };
  // The sidebar follows the active input. A running or completed query owns its own URI.
  let resultSource, output, checker, job, debounce;
  let jq = { state: 'checking' }, probe, pending;
  let serial = 0;
  const sourceHighlight = win.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
    overviewRulerColor: new vscode.ThemeColor('editorOverviewRuler.findMatchForeground')
  });
  add(sourceHighlight);
  let highlighted;
  function clearHighlight() {
    if (highlighted && win.visibleTextEditors.includes(highlighted)) {
      highlighted.setDecorations(sourceHighlight, []);
    }
    highlighted = undefined;
  }
  add(win.onDidChangeTextEditorSelection(event => {
    if (event.textEditor === highlighted && event.kind) clearHighlight();
  }));

  function saveHistory(entries) {
    history = entries;
    void context.workspaceState.update('history', entries);
    void context.workspaceState.update('filter', undefined);
    update('filter');
  }

  function post(name, data) {
    const view = views[name];
    if (view?.visible) void view.webview.postMessage(data);
  }
  function update(name) {
    const describe = uri => uri && { name: path.basename(uri.fsPath), path: uri.fsPath };
    const file = describe(source);
    const common = { type: 'state', file, status, serial };
    if (resultSource && !same(resultSource, source)) {
      common.resultFile = describe(resultSource);
    }
    if (name !== 'results') {
      post('filter', { ...common, filter, validation, jq, platform: process.platform, history });
    }
    if (name !== 'filter' && views.results?.visible) {
      post('results', { ...common, file: common.resultFile || file, lines: output?.lines, text: output?.values.join('\n') });
    }
  }
  function clear(note) {
    clearHighlight();
    const interrupted = job && validation.state === 'checking';
    job?.abort();
    job = undefined;
    resultSource = undefined;
    output = undefined;
    serial++;
    status = { state: 'idle', note };
    if (interrupted) check();
  }
  function setSource(uri) {
    if (same(source, uri)) return;
    if (!resultSource) clear();
    source = uri;
    update(resultSource ? 'filter' : undefined);
  }
  function follow(editor) {
    const doc = editor?.document;
    if (isLines(doc) && !exported.has(doc)) setSource(doc.uri);
  }

  function cancelCheck() {
    clearTimeout(debounce);
    checker?.abort();
    checker = undefined;
  }
  function checkInstallation() {
    probe?.abort();
    cancelCheck();
    const ctrl = probe = new AbortController();
    jq = { state: 'checking' };
    validation = { state: 'checking' };
    clear();
    update();
    pending = inspectJq({ ...jqOptions(), signal: ctrl.signal }).then(info => {
      if (ctrl.signal.aborted) return;
      jq = { state: 'ready', ...info };
      check(0);
    }, err => {
      if (ctrl.signal.aborted) return;
      jq = { state: 'missing', message: message(err) };
      update('filter');
    });
    return pending;
  }
  function check(delay = 240) {
    cancelCheck();
    if (jq.state !== 'ready') return;
    validation = { state: 'checking' };
    update('filter');
    debounce = setTimeout(async () => {
      const ctrl = checker = new AbortController();
      try {
        await execute({ filter, executable: jq.path, check: true,
          timeoutMs: 5000, signal: ctrl.signal });
        if (ctrl === checker) validation = { state: 'valid' };
      } catch (err) {
        if (ctrl !== checker) return;
        if (err instanceof JqInstallationError) return checkInstallation();
        validation = diagnostic(err);
      } finally {
        if (ctrl === checker) {
          checker = undefined;
          update('filter');
        }
      }
    }, delay);
  }
  function diagnostic(err) {
    return { state: 'error', message: message(err), line: err.line, column: err.column };
  }
  function changeFilter(value) {
    if (typeof value !== 'string' || value === filter) return;
    filter = value;
    if (status.state !== 'idle') {
      clear('Filter changed. Run again to see results.');
      update('results');
    }
    check();
  }
  async function pick() {
    const selected = await win.showOpenDialog({
      canSelectMany: false, canSelectFolders: false, canSelectFiles: true,
      title: 'Pick a JSON Lines file', openLabel: 'Use file',
      filters: { 'JSON Lines': ['jsonl', 'ndjson', 'jsonlines', 'json', 'log'], 'All files': ['*'] }
    });
    if (!selected) return false;
    const [uri] = selected;
    if (uri.scheme !== 'file') throw new Error('Select a local file.');
    const stats = await fs.promises.stat(uri.fsPath);
    setSource(uri);
    // Large log files can run directly from disk without loading a text editor.
    if (stats.size < 32 * 1024 * 1024) {
      try { await win.showTextDocument(uri, { preserveFocus: true, preview: false }); }
      catch { /* The file can still be read as a stream. */ }
    }
    return true;
  }
  function stop() {
    if (!job) return;
    clear('Stopped.');
    update();
  }
  async function run() {
    if (jq.state === 'checking') await pending;
    if (jq.state !== 'ready') return;
    if (!source && !await pick()) return;
    if (jq.state !== 'ready') return;
    clear();
    cancelCheck();
    const ctrl = job = new AbortController();
    status = { state: 'running' };
    validation = { state: 'checking' };
    const started = Date.now();
    const uri = resultSource = source;
    const doc = workspace.textDocuments.find(d => same(d.uri, uri));
    const settings = config();
    const options = { filter, executable: jq.path, signal: ctrl.signal };
    update();
    try {
      await execute({ ...options, check: true, timeoutMs: 5000 });
      if (ctrl !== job) return;
      validation = { state: 'valid' };
      saveHistory(recentFilters(history, filter));
      void commands.executeCommand('jqLines.results.focus', { preserveFocus: true });
      const fromBuffer = doc && (doc.isDirty || doc.isUntitled || (doc.encoding && doc.encoding !== 'utf8' && doc.encoding !== 'utf8bom'));
      if (uri.scheme === 'untitled' && !doc) throw new Error('The untitled document was closed. Pick a file.');
      const data = await execute({
        ...options, file: uri.fsPath, text: fromBuffer ? doc.getText() : undefined,
        maxResults: settings.get('maxResults'), timeoutMs: settings.get('timeoutSeconds') * 1000
      });
      if (ctrl !== job) return;
      output = data;
      status = {
        state: 'done', count: data.lines.length, matches: new Set(data.lines).size,
        elapsed: Date.now() - started, invalid: data.invalid, runtime: data.runtime,
        issues: data.issues, limit: data.limit
      };
    } catch (err) {
      if (ctrl !== job) return;
      if (err instanceof JqInstallationError) return checkInstallation();
      if (validation.state === 'checking') {
        validation = diagnostic(err);
        status = { state: 'idle', note: 'Fix the filter to run it.' };
        void commands.executeCommand('jqLines.filter.focus');
      } else {
        status = { state: 'error', message: message(err) };
      }
    } finally {
      if (ctrl === job) {
        job = undefined;
        update();
      }
    }
  }
  async function reveal(uri, line, preview = false) {
    if (!uri) return;
    const id = serial;
    const visible = win.visibleTextEditors.find(e => same(e.document.uri, uri));
    const viewColumn = visible?.viewColumn || win.tabGroups.all.find(group =>
      group.tabs.some(tab => tab.input instanceof vscode.TabInputText && same(tab.input.uri, uri)))?.viewColumn;
    const editor = (preview && visible) ||
      await win.showTextDocument(uri, { viewColumn, preview: false, preserveFocus: preview });
    if (!line || id !== serial) return;
    clearHighlight();
    const row = editor.document.lineAt(Math.min(editor.document.lineCount, Math.max(1, line)) - 1);
    if (preview) {
      highlighted = editor;
      editor.setDecorations(sourceHighlight, [row.range]);
    } else {
      editor.selection = new vscode.Selection(row.range.end, row.range.start);
    }
    editor.revealRange(new vscode.Range(row.range.start, row.range.start),
      vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }
  async function onMessage(name, data) {
    if (data?.type === 'ready') return update(name);
    if (name === 'filter') {
      switch (data.type) {
        case 'clearHistory': return saveHistory([]);
        case 'edit': return changeFilter(data.filter);
        case 'pick': return pick();
        case 'run': changeFilter(data.filter); return run();
        case 'stop': return stop();
        case 'source': return reveal(source);
        case 'retry': return checkInstallation();
        case 'install': return vscode.env.openExternal(vscode.Uri.parse('https://jqlang.org/download/'));
        case 'settings': return commands.executeCommand('workbench.action.openSettings', 'jqLines.executable');
      }
    }
    if (data.serial !== serial) return;
    if (name === 'results' && data.type === 'source') return reveal(resultSource || source);
    if (!output) return;
    const preview = name === 'results' && data.type === 'preview';
    if ((preview || data.type === 'jump') && Number.isSafeInteger(data.line) &&
      (output.lines.includes(data.line) || output.issues.some(issue => issue.line === data.line))) {
      return reveal(resultSource, data.line, preview);
    }
    if (name !== 'results' || !output.values.length) return;
    if (data.type === 'copy') {
      await vscode.env.clipboard.writeText(output.values.join('\n') + '\n');
      post(name, { type: 'copied' });
    } else if (data.type === 'open') {
      const content = output.values.join('\n') + '\n';
      const language = (await vscode.languages.getLanguages()).includes('jsonl') ? 'jsonl' : 'plaintext';
      const doc = await workspace.openTextDocument({ content, language });
      exported.add(doc);
      await win.showTextDocument(doc, { preview: false });
    }
  }
  function guard(callback) {
    return async (...args) => {
      try { await callback(...args); }
      catch (err) { void win.showErrorMessage('jq Lines — ' + message(err)); }
    };
  }
  function registerView(name) {
    add(win.registerWebviewViewProvider('jqLines.' + name, {
      resolveWebviewView(view) {
        views[name] = view;
        const web = view.webview;
        const media = vscode.Uri.joinPath(context.extensionUri, 'media');
        web.options = { enableScripts: true, localResourceRoots: [media] };
        const resource = file => web.asWebviewUri(vscode.Uri.joinPath(media, file)).toString();
        const nonce = randomBytes(18).toString('base64');
        const html = fs.readFileSync(path.join(context.extensionPath, 'ui', name + '.html'), 'utf8');
        const policy = "default-src 'none'; style-src " + web.cspSource + " 'nonce-" + nonce +
          "'; style-src-attr 'unsafe-inline'; script-src 'nonce-" + nonce + "';";
        web.onDidReceiveMessage(guard(data => onMessage(name, data)));
        view.onDidChangeVisibility(() => update(name));
        view.onDidDispose(() => { if (views[name] === view) delete views[name]; });
        web.html = html.replace('{{policy}}', policy).replace('{{css}}', resource('style.css'))
          .replace('{{script}}', resource(name + '.js')).replace('{{nonce}}', nonce);
      }
    }, { webviewOptions: { retainContextWhenHidden: true } }));
  }

  registerView('filter');
  registerView('results');
  const focus = () => commands.executeCommand('jqLines.filter.focus');
  const command = (name, callback) => add(commands.registerCommand('jqLines.' + name, guard(callback)));
  command('open', async () => { follow(win.activeTextEditor); await focus(); });
  command('run', async () => { await focus(); await run(); });
  command('pick', async () => { await focus(); await pick(); });
  command('stop', stop);
  add(win.onDidChangeActiveTextEditor(follow));
  add(workspace.onDidGrantWorkspaceTrust(checkInstallation));
  add(workspace.onDidChangeTextDocument(event => {
    if (event.contentChanges.length && same(event.document.uri, resultSource)) {
      clear('Source changed. Run again to see results.');
      update();
    }
  }));
  add(workspace.onDidCloseTextDocument(doc => {
    exported.delete(doc);
    if (!doc.isUntitled) return;
    if (same(doc.uri, resultSource)) {
      clear('The untitled source was closed. Pick a file and run again.');
      update();
    }
    if (same(doc.uri, source)) setSource(undefined);
  }));
  add(workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration('jqLines.executable')) checkInstallation();
  }));
  add({ dispose() { probe?.abort(); cancelCheck(); job?.abort(); } });
  follow(win.activeTextEditor || win.visibleTextEditors.find(editor => isLines(editor.document)));
  checkInstallation();
}

module.exports = { activate };
