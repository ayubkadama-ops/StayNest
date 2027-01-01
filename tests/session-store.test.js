import assert from 'node:assert/strict';
import test from 'node:test';

import { MySqlSessionStore } from '../server/session-store.js';

test('user session revocation uses the caller transaction and deletes only matching sessions', async () => {
  const statements = [];
  const transaction = {
    async execute(sql) {
      statements.push({ method: 'execute', sql });
      return [[
        { sid: 'target-session', data: JSON.stringify({ user: { id: 42 } }) },
        { sid: 'other-session', data: JSON.stringify({ user: { id: 7 } }) },
        { sid: 'invalid-session', data: '{' },
      ]];
    },
    async query(sql, params) {
      statements.push({ method: 'query', sql, params });
      return [{ affectedRows: 1 }];
    },
  };

  const revokedCount = await new MySqlSessionStore().destroyUserSessions(42, transaction);

  assert.equal(revokedCount, 1);
  assert.equal(statements[0].method, 'execute');
  assert.equal(statements[1].method, 'query');
  assert.equal(statements[1].sql, 'DELETE FROM web_sessions WHERE sid IN (?)');
  assert.deepEqual(statements[1].params, [['target-session']]);
});

test('user session revocation skips delete when no session matches', async () => {
  let deleteCalled = false;
  const transaction = {
    async execute() {
      return [[{ sid: 'other-session', data: JSON.stringify({ user: { id: 7 } }) }]];
    },
    async query() {
      deleteCalled = true;
      return [{ affectedRows: 0 }];
    },
  };

  const revokedCount = await new MySqlSessionStore().destroyUserSessions(42, transaction);

  assert.equal(revokedCount, 0);
  assert.equal(deleteCalled, false);
});
