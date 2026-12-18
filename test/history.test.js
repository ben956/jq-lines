const test = require('node:test');
const assert = require('node:assert/strict');
const { recentFilters, suggest } = require('../src/history');

test('history migrates the last filter, deduplicates and limits storage', () => {
  assert.deepEqual(recentFilters(undefined, '.a'), ['.a']);
  assert.deepEqual(recentFilters(['.b', '.a', null, ''], '.a'), ['.a', '.b']);
  const entries = Array.from({ length: 20 }, (_, i) => '.' + i);
  assert.deepEqual(recentFilters(entries, '.new'), ['.new', ...entries.slice(0, 19)]);
});
test('suggestions favor prefixes, then match terms anywhere in recency order', () => {
  const list = ['select(.ip)', '.ip', '.ip_addr', '{ip}', '.foo'];
  assert.deepEqual(suggest(list, '.ip'), ['.ip_addr', 'select(.ip)']);
  assert.deepEqual(suggest(list, 'IP'), list.slice(0, 4));
  assert.deepEqual(suggest(list, 'ip SEL'), ['select(.ip)']);
  assert.deepEqual(suggest(list, ''), list);
  assert.deepEqual(suggest(list, 'missing'), []);
});
