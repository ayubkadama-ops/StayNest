import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { processRecommendationSearchQueue } from '../server/recommendation-search-queue.js';

const server = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
const migrations = await readFile(new URL('../server/schema-migrations.js', import.meta.url), 'utf8');
const schema = await readFile(new URL('../database/schema.sql', import.meta.url), 'utf8');
const migration = await readFile(
  new URL('../database/recommendation-search-queue-migration.sql', import.meta.url),
  'utf8',
);

function createQueuePool({ failInsert = false } = {}) {
  const calls = [];
  let committed = false;
  let rolledBack = false;
  let released = false;
  const connection = {
    async beginTransaction() { calls.push('begin'); },
    async query(sql, values) {
      calls.push({ sql, values });
      if (sql.includes('SELECT id,user_id')) {
        return [[{
          id: 11,
          userId: 7,
          intentKey: 'coarse-intent-hash',
          searchArea: 'Arusha',
          propertyType: 'apartment',
          transactionType: 'rent',
          searchDay: '2026-12-31',
        }]];
      }
      return [{ affectedRows: 1 }];
    },
    async execute(sql, values) {
      calls.push({ sql, values });
      if (failInsert) throw new Error('test insertion failure');
      return [{ affectedRows: 1 }];
    },
    async commit() { committed = true; },
    async rollback() { rolledBack = true; },
    release() { released = true; },
  };
  return {
    calls,
    connection,
    state: () => ({ committed, rolledBack, released }),
    async getConnection() { return connection; },
  };
}

test('recommendation search jobs are applied and removed in one transaction', async () => {
  const pool = createQueuePool();
  const processed = await processRecommendationSearchQueue(pool, 40);
  const upsert = pool.calls.find(call => call.sql?.includes('INSERT INTO recommendation_search_events'));
  const remove = pool.calls.find(call => call.sql?.includes('DELETE FROM recommendation_search_event_queue'));

  assert.equal(processed, 1);
  assert.match(upsert.sql, /recommendation_preferences/);
  assert.match(upsert.sql, /ON DUPLICATE KEY UPDATE/);
  assert.deepEqual(upsert.values, [7, 'coarse-intent-hash', 'Arusha', 'apartment', 'rent', '2026-12-31', 7]);
  assert.match(remove.sql, /WHERE id IN \(\?\)/);
  assert.deepEqual(pool.state(), { committed: true, rolledBack: false, released: true });
});

test('recommendation search job failures roll back without losing queued events', async () => {
  const pool = createQueuePool({ failInsert: true });
  await assert.rejects(processRecommendationSearchQueue(pool), /test insertion failure/);
  assert.deepEqual(pool.state(), { committed: false, rolledBack: true, released: true });
});

test('search event ingestion is queued, migrated, and cleared with recommendation history', () => {
  assert.match(server, /INSERT INTO recommendation_search_event_queue/);
  assert.match(server, /DELETE FROM recommendation_search_event_queue WHERE user_id=\?/);
  assert.match(server, /startRecommendationSearchQueueWorker\(pool\)/);
  assert.match(migrations, /'recommendation-search-queue-migration\.sql'/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS recommendation_search_event_queue/);
  assert.match(schema, /CREATE TABLE recommendation_search_event_queue/);
});
