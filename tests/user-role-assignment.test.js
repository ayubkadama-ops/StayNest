import assert from 'node:assert/strict';
import test from 'node:test';
import { assignUserRoles } from '../server/user-role-assignment.js';

function createRoleDatabase(initialRoles = ['tenant']) {
  const roles = new Map(initialRoles.map((name, index) => [name, index + 1]));
  const assignments = new Set();
  let nextRoleId = roles.size + 1;

  return {
    roles,
    assignments,
    async execute(sql, parameters) {
      if (sql.startsWith('INSERT IGNORE INTO roles')) {
        if (!roles.has(parameters[0])) roles.set(parameters[0], nextRoleId++);
        return [{ affectedRows: 1 }, []];
      }
      if (sql.startsWith('SELECT id FROM roles')) {
        const roleId = roles.get(parameters[0]);
        return [roleId ? [{ id: roleId }] : [], []];
      }
      if (sql.startsWith('INSERT IGNORE INTO user_roles')) {
        const roleId = roles.get(parameters[2]);
        if (roleId) assignments.add(`${parameters[0]}:${roleId}`);
        return [{ affectedRows: 1 }, []];
      }
      throw new Error(`Unexpected SQL in role assignment test: ${sql}`);
    },
  };
}

test('property-owner role assignment repairs a missing role catalog row and grants tenant access too', async () => {
  const database = createRoleDatabase(['tenant']);

  await assignUserRoles(database, 42, ['tenant', 'property_owner'], 7);

  assert.ok(database.roles.has('property_owner'));
  assert.deepEqual([...database.assignments].sort(), [
    `42:${database.roles.get('property_owner')}`,
    `42:${database.roles.get('tenant')}`,
  ].sort());
});

test('role assignment rejects unknown roles without writing to the database', async () => {
  let writes = 0;
  const database = {
    async execute() {
      writes += 1;
      return [[], []];
    },
  };

  await assert.rejects(assignUserRoles(database, 42, ['owner']), /not supported/);
  assert.equal(writes, 0);
});
