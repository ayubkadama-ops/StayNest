import assert from 'node:assert/strict';
import test from 'node:test';
import { purgeUserAccount } from '../server/admin-user-purge.js';

test('permanent account cleanup recursively removes required child rows and nulls optional references', async () => {
  const statements = [];
  const relations = [
    { child_table: 'user_profiles', child_column: 'user_id', parent_table: 'users', parent_column: 'id', child_nullable: 'NO', delete_rule: 'RESTRICT' },
    { child_table: 'profile_preferences', child_column: 'user_id', parent_table: 'user_profiles', parent_column: 'user_id', child_nullable: 'NO', delete_rule: 'CASCADE' },
    { child_table: 'audit_logs', child_column: 'actor_user_id', parent_table: 'users', parent_column: 'id', child_nullable: 'YES', delete_rule: 'SET NULL' },
  ];
  const connection = {
    async query(sql, params = []) {
      if (sql.includes('KEY_COLUMN_USAGE')) return [relations];
      if (sql.includes('information_schema.COLUMNS')) {
        const primaryKeys = {
          user_profiles: [{ column_name: 'user_id' }],
          profile_preferences: [{ column_name: 'id' }],
        };
        return [primaryKeys[params[0]] || []];
      }
      if (sql.includes('FROM `user_profiles`')) return [[{ pk_0: 41 }]];
      if (sql.includes('FROM `profile_preferences`')) return [[{ pk_0: 93 }]];
      return [[]];
    },
    async execute(sql, params) {
      statements.push({ sql, params });
      return [{ affectedRows: 1 }];
    },
  };

  await purgeUserAccount(connection, 41);

  assert.ok(statements.some(({ sql, params }) => sql.startsWith('UPDATE `audit_logs` SET `actor_user_id`=NULL') && params[0] === 41));
  assert.ok(statements.some(({ sql, params }) => sql.startsWith('DELETE FROM `profile_preferences`') && params.includes(93)));
  assert.ok(statements.some(({ sql, params }) => sql.startsWith('DELETE FROM `user_profiles`') && params.includes(41)));
  assert.equal(statements.at(-1).sql, 'DELETE FROM users WHERE id=?');
  assert.deepEqual(statements.at(-1).params, [41]);
});

test('permanent account cleanup rejects unsafe identifiers returned by database metadata', async () => {
  const connection = {
    async query(sql) {
      if (sql.includes('KEY_COLUMN_USAGE')) {
        return [[{ child_table: 'users; DROP TABLE users', child_column: 'id', parent_table: 'users', parent_column: 'id', child_nullable: 'NO', delete_rule: 'RESTRICT' }]];
      }
      if (sql.includes('information_schema.COLUMNS')) return [[{ column_name: 'id' }]];
      return [[]];
    },
    async execute() {
      return [{ affectedRows: 1 }];
    },
  };

  await assert.rejects(() => purgeUserAccount(connection, 41), /Unsafe database identifier/);
});
