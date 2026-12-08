import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

function splitTopLevelList(source) {
  const items = [];
  let start = 0;
  let depth = 0;
  let quote = null;
  let escaped = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === '\'' || character === '"' || character === '`') {
      quote = character;
    } else if (character === '(' || character === '[' || character === '{') {
      depth += 1;
    } else if (character === ')' || character === ']' || character === '}') {
      depth -= 1;
    } else if (character === ',' && depth === 0) {
      items.push(source.slice(start, index).trim());
      start = index + 1;
    }
  }

  items.push(source.slice(start).trim());
  return items;
}

test('agent listing insert values and bindings match its column list', async () => {
  const api = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  const insertion = api.match(
    /\[result\]\s*=\s*await connection\.execute\(\s*`(INSERT INTO listings[\s\S]*?)`,\s*(\[[\s\S]*?\])\s*\);/
  );
  assert.ok(insertion, 'agent listing insert query should be present');

  const query = insertion[1];
  const bindings = insertion[2].slice(1, -1);
  const statement = query.match(/INSERT INTO listings\s*\(([\s\S]*?)\)\s*VALUES\s*\(([\s\S]*)\)\s*$/);
  assert.ok(statement, 'agent listing insert should have columns and values');

  const columns = splitTopLevelList(statement[1]);
  const values = splitTopLevelList(statement[2]);
  const placeholders = (statement[2].match(/\?/g) || []).length;

  assert.ok(columns.includes('property_group_id'), 'new listings must persist their optional property group');
  assert.equal(values.length, columns.length, 'each listing column must have one value');
  assert.equal(placeholders, splitTopLevelList(bindings).length, 'each SQL placeholder must have one binding');
});
