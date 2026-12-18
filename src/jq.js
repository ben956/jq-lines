'use strict';

const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');

const MAX_OUTPUT = 16 * 1024 * 1024;
const MAX_FILTER = 24 * 1024;
const runFile = promisify(execFile);

class JqInstallationError extends Error {}

function findJq(configured = '', restricted = false) {
  const name = process.platform === 'win32' ? 'jq.exe' : 'jq';
  const standard = process.platform === 'win32'
    ? [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'jq'),
       path.join(process.env.ProgramData || 'C:\\ProgramData', 'chocolatey', 'bin')]
    : ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/opt/local/bin'];
  const candidates = configured ? [configured] : [
    ...((restricted ? [] : (process.env.PATH || '').split(path.delimiter))),
    ...standard
  ].filter(dir => path.isAbsolute(dir)).map(dir => path.join(dir, name));
  for (const file of candidates) {
    if (!path.isAbsolute(file)) continue;
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch { /* Try the next directory. */ }
  }
  throw new JqInstallationError(configured
    ? 'Cannot run ' + configured + '. Check the absolute path in jqLines.executable.'
    : 'Install the jq command-line tool or select its path in User Settings.');
}

async function inspectJq({ executable, restricted, signal } = {}) {
  const bin = findJq(executable, restricted);
  let stdout;
  try {
    ({ stdout } = await runFile(bin, ['--version'], {
      cwd: __dirname, windowsHide: true, timeout: 3000, killSignal: 'SIGKILL',
      maxBuffer: 4096, signal
    }));
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new JqInstallationError('Could not run ' + bin + ' --version. Check the installation and permissions.');
  }
  const match = /^jq-([\w.+-]+)$/.exec(stdout.trim());
  if (!match) throw new JqInstallationError('Expected a jq version from ' + bin + '. Check the executable path.');
  return { path: bin, version: match[1] };
}

// A named function isolates user code from the bookkeeping variables. Raw input
// preserves physical line numbers across blanks, parse errors and one-to-many filters.
function program(filter) {
  if (typeof filter !== 'string' || !filter.trim() || !filter.split('\n').some(s => !/^\s*(?:#|$)/.test(s))) {
    throw new Error('Enter a jq filter. Use . to show every record.');
  }
  if (Buffer.byteLength(filter) > MAX_FILTER || filter.includes('\0')) {
    throw new Error('Use a filter under 24 KiB without NUL characters.');
  }
  return [
    'def __jq_lines_filter: (',
    filter,
    ');',
    'input_line_number as $n',
    '| if $n == 1 then ltrimstr("\\uFEFF") else . end',
    '| select(length > 0)',
    '| . as $raw',
    '| (try {v: fromjson} catch {err: .})',
    '| if has("err") then',
    '    if ($raw | test("^[ \\\\t\\\\r]*$")) then empty else [$n, "invalid", .err] end',
    '  else',
    '    .v | try (__jq_lines_filter | [$n, "value", .]) catch [$n, "runtime", .]',
    '  end'
  ].join('\n');
}

function diagnostic(stderr, filter) {
  const msg = stderr.trim().split('\n')[0].replace(/^jq: (?:error: )?/, '');
  const match = /(?:at )?<top-level>, line (\d+)(?:, column (\d+))?/.exec(msg);
  const error = new Error(msg || 'jq exited with an error.');
  if (match) {
    const lines = filter.split('\n');
    const line = Number(match[1]) - 1;
    error.line = Math.max(1, Math.min(lines.length, line));
    error.column = line > lines.length ? lines.at(-1).length + 1 : Number(match[2]) || 1;
    error.message = msg.split(/(?: at)? <top-level>/)[0].replace(/,\s*$/, '') +
      ' (line ' + error.line + ', column ' + error.column + ')';
  }
  return error;
}

// Pass the program as a single argv entry. No shell, interpolation by a shell,
// temporary files or JSON round-trip through JavaScript numbers.
async function execute({ filter, file, text, executable, signal, check = false, restricted = false,
  maxResults = 10000, maxBytes = MAX_OUTPUT, timeoutMs = 60000 }) {
  const script = program(filter);
  const bin = findJq(executable, restricted);
  if (signal?.aborted) throw new Error('Stopped.');
  if (!check && text === undefined && (!file || !(await fs.promises.stat(file)).isFile())) {
    throw new Error('Select a regular file containing JSON Lines.');
  }
  if (signal?.aborted) throw new Error('Stopped.');
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['-R', '-c', '-M', script], {
      cwd: __dirname, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
    });
    const result = { lines: [], values: [], invalid: 0, runtime: 0, issues: [], limit: '' };
    let input, partial = '', pendingBytes = 0, stderr = '', size = 0, failure, stopped = false;
    const stop = error => {
      if (stopped) return;
      stopped = true;
      failure = error;
      input?.destroy();
      child.stdin.destroy();
      child.kill('SIGKILL');
    };
    const abort = () => stop(new Error('Stopped.'));
    const timer = setTimeout(() => stop(new Error(check ? 'Syntax check timed out.' :
      'Run timed out. Narrow the filter or increase jqLines.timeoutSeconds.')), timeoutMs);
    signal?.addEventListener('abort', abort, { once: true });
    const limit = reason => {
      result.limit = reason;
      stop();
    };
    const record = row => {
      // Slice the compact JSON wrapper to preserve jq's exact numeric output.
      const header = /^\[(\d+),"(value|invalid|runtime)",/.exec(row);
      if (!header || !row.endsWith(']')) return stop(new Error('Unexpected output from jq.'));
      const line = Number(header[1]);
      const value = row.slice(header[0].length, -1);
      const kind = header[2];
      if (kind !== 'value') {
        result[kind]++;
        if (result.issues.length < 5) {
          let detail = value;
          try { detail = JSON.parse(value); } catch { /* Keep the original error. */ }
          if (typeof detail !== 'string') detail = value;
          detail = detail.split(' (while parsing ')[0].slice(0, 200);
          if (kind === 'invalid') detail = detail.replace('at line 1, column ', 'at column ');
          result.issues.push({ line, kind, detail });
        }
      } else {
        if (result.lines.length >= maxResults) return limit('Result limit reached');
        size += Buffer.byteLength(value) + 1;
        if (size > maxBytes) return limit('Output size limit reached');
        result.lines.push(line);
        result.values.push(value);
      }
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      if (stopped) return;
      // Scan only newly received bytes. A single large record may span many chunks.
      let start = 0;
      for (let end; (end = chunk.indexOf('\n', start)) >= 0; start = end + 1) {
        const row = partial + chunk.slice(start, end);
        partial = '';
        pendingBytes = 0;
        record(row.endsWith('\r') ? row.slice(0, -1) : row);
        if (stopped) return;
      }
      const rest = chunk.slice(start);
      partial += rest;
      pendingBytes += Buffer.byteLength(rest);
      if (pendingBytes > maxBytes + 1024) limit('Output size limit reached');
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { if (stderr.length < 8000) stderr += chunk.slice(0, 8000); });
    child.on('error', err => stop(new JqInstallationError(err.message)));
    child.stdin.on('error', err => {
      // A compile error, halt, or a cancelled run may close stdin first.
      if (err.code !== 'EPIPE' && err.code !== 'ECONNRESET') stop(err);
    });
    child.once('close', (code, sig) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      input?.destroy();
      if (failure) return reject(failure);
      if (!result.limit && code !== 0) {
        return reject(diagnostic(stderr || 'jq stopped with ' + (sig || 'exit code ' + code), filter));
      }
      if (!result.limit && partial) return reject(new Error('Incomplete response from jq.'));
      resolve(result);
    });

    if (check) {
      // Empty stdin compiles the exact same program without evaluating the filter.
      child.stdin.end();
    } else {
      input = text === undefined ? fs.createReadStream(file) : Readable.from([text]);
      input.on('error', stop);
      // In raw mode jq counts newline characters. Terminate the last record
      // even if a log writer omitted the final LF, or its line number is off by one.
      input.pipe(child.stdin, { end: false });
      input.once('end', () => { if (!stopped) child.stdin.end('\n'); });
    }
  });
}

module.exports = { execute, findJq, inspectJq, JqInstallationError };
