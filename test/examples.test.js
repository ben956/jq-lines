const assert = require('node:assert/strict');
const { join } = require('node:path');
const test = require('node:test');
const { execute } = require('../src/jq');
const examples = require('../ui/examples.json');
const file = join(__dirname, '..', 'examples', 'events.jsonl');

test('the cheat sheet contains distinct filters', () => {
  const filters = Object.values(examples).flatMap(group => Object.values(group));
  assert.ok(filters.length > 0);
  assert.equal(new Set(filters).size, filters.length);
});

for (const [group, entries] of Object.entries(examples)) {
  for (const [title, filter] of Object.entries(entries)) {
    test(group + ' / ' + title, async () => {
      const result = await execute({ file, filter });
      assert.equal(result.invalid, 0);
      assert.equal(result.runtime, 0, JSON.stringify(result.issues));
      assert.ok(result.values.length, 'The example should show a result for events.jsonl');
    });
  }
}
