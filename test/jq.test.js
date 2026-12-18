const assert = require('node:assert/strict');
const test = require('node:test');
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { execute, findJq, inspectJq, JqInstallationError } = require('../src/jq');

test('detects the installed jq version using a configured path in restricted mode', async () => {
  const bin = findJq();
  const info = await inspectJq({ executable: bin, restricted: true });
  assert.equal(info.path, bin);
  assert.equal('jq-' + info.version, execFileSync(bin, ['--version'], { encoding: 'utf8' }).trim());
});
test('missing and unrelated executables produce setup errors', async () => {
  await assert.rejects(inspectJq({ executable: join(__dirname, 'absent') }), JqInstallationError);
  await assert.rejects(inspectJq({ executable: process.execPath }), /Expected a jq version/);
});

const sample = join(__dirname, '..', 'examples', 'events.jsonl');

test('matches records in a JSONL file and keeps their original line numbers', async () => {
  const r = await execute({ file: sample, filter: 'select(.event_type == "http")' });
  assert.deepEqual(r.lines, [2, 4, 7]);
  assert.deepEqual(r.values.map(v => JSON.parse(v).http.status), [200, 201, 404]);
  assert.equal(r.invalid + r.runtime, 0);
});
test('valid filter with zero results is a success', async () => {
  const r = await execute({ file: sample, filter: 'select(.event_type == "none")' });
  assert.deepEqual(r.values, []);
  assert.equal(r.limit, '');
  assert.equal(r.invalid + r.runtime, 0);
});
test('handles a BOM, CRLF, empty lines, invalid JSON and a final line with no newline', async () => {
  const text = '\ufeff{"a":1}\r\n\r\n  \t\r\nnot-json\r\n{} {}\r\n{"a":2}';
  const r = await execute({ text, filter: '.a' });
  assert.deepEqual(r.lines, [1, 6]);
  assert.deepEqual(r.values, ['1', '2']);
  assert.equal(r.invalid, 2);
  assert.deepEqual(r.issues.map(i => i.line), [4, 5]);
});
test('runtime errors are distinct from parse errors and do not end a run', async () => {
  const r = await execute({ text: '{}\n123\n{bad\n{"a":"ok"}', filter: '.a' });
  assert.deepEqual(r.lines, [1, 4]);
  assert.deepEqual(r.values, ['null', '"ok"']);
  assert.equal(r.invalid, 1);
  assert.equal(r.runtime, 1);
  assert.deepEqual(r.issues.map(({kind, line}) => [kind, line]), [['runtime', 2], ['invalid', 3]]);
});
test('multiple results, null, false, quoted strings and newlines are preserved', async () => {
  const r = await execute({ text: '[false,null,"a\\nb"]\n[]\n[0,"猫"]\n', filter: '.[]' });
  assert.deepEqual(r.lines, [1, 1, 1, 3, 3]);
  assert.deepEqual(r.values, ['false', 'null', '"a\\nb"', '0', '"猫"']);
});
test('does not convert large integer output to a JavaScript number', async () => {
  const text = '{"flow_id":12588165222227194320}';
  const r = await execute({ text, filter: '.flow_id' });
  const expected = execFileSync(findJq(), ['-Mc', '.flow_id'], { input: text, encoding: 'utf8' }).trim();
  assert.equal(r.values[0], expected);
});
test('multiline definitions work and preserve line numbers', async () => {
  const r = await execute({ text: '\n{"x":2}\n{"x":4}', filter: 'def twice: . * 2;\n.x | twice # tail' });
  assert.deepEqual(r.values, ['4', '8']);
  assert.deepEqual(r.lines, [2, 3]);
});
test('syntax checking reports user filter coordinates and undefined functions', async () => {
  await assert.rejects(execute({ check: true, filter: '. |\nselect( == )' }), e => e.line === 2 && e.column >= 1);
  await assert.rejects(execute({ check: true, filter: 'not_a_real_function' }), /not defined/);
  await assert.rejects(execute({ check: true, filter: '  # comment' }), /Enter a jq filter/);
  await assert.rejects(execute({ check: true, filter: '   ' }), /Enter a jq filter/);
});
test('syntax checking does not execute the filter', async () => {
  const r = await execute({ check: true, filter: 'halt_error(8)' });
  assert.deepEqual(r.values, []);
});
test('limits only truncate if additional output exists', async () => {
  const exact = await execute({ text: '1\n2\n3', filter: '.', maxResults: 3 });
  const limited = await execute({ text: '1\n2\n3\n4', filter: '.', maxResults: 3 });
  assert.equal(exact.limit, '');
  assert.ok(limited.limit);
  assert.deepEqual(limited.lines, [1, 2, 3]);
  const bytes = await execute({ text: '0\n"猫"', filter: '.', maxBytes: 5 });
  assert.ok(bytes.limit);
  assert.deepEqual(bytes.values, ['0']);
});
test('stops infinite output and kills cancelled or timed out processes', async () => {
  const r = await execute({ text: '0', filter: 'repeat(1)', maxResults: 3, timeoutMs: 2000 });
  assert.equal(r.lines.length, 3);
  const ctrl = new AbortController();
  const run = execute({ text: '0', filter: 'repeat(1) | empty', signal: ctrl.signal });
  setTimeout(() => ctrl.abort(), 25);
  await assert.rejects(run, /Stopped/);
  await assert.rejects(execute({ text: '0', filter: 'repeat(1) | empty', timeoutMs: 60 }), /timed out/);
});
test('handles long records across stdout chunks', async () => {
  const value = JSON.stringify('中Á★'.repeat(40000));
  const r = await execute({ text: value + '\n5', filter: '.' });
  assert.deepEqual(r.lines, [1, 2]);
  assert.deepEqual(r.values, [value, '5']);
});
test('missing jq or source file produces an actionable failure', async () => {
  await assert.rejects(execute({ check: true, executable: 'missing-jq', filter: '.' }), /jqLines.executable/);
  await assert.rejects(execute({ file: join(__dirname, 'no-input.jsonl'), filter: '.' }), /ENOENT/);
});
