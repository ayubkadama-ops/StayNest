import { isSupportedRole } from './role-matrix.js';

export async function ensureRoleCatalogEntry(database, role) {
  if (!isSupportedRole(role)) throw new TypeError('The requested user role is not supported.');

  await database.execute(
    'INSERT INTO roles (name) VALUES (?) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)',
    [role]
  );
  const [roleRows] = await database.execute('SELECT id FROM roles WHERE name=?', [role]);
  const roleId = roleRows[0]?.id;
  if (!roleId) throw new Error(`The ${role} role could not be created or loaded.`);
  return roleId;
}

export async function assignUserRoles(database, userId, roles, assignedBy = null) {
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) < 1) {
    throw new TypeError('A valid user ID is required to assign roles.');
  }
  if (!Array.isArray(roles) || roles.length === 0 || roles.some(role => !isSupportedRole(role))) {
    throw new TypeError('One or more requested user roles are not supported.');
  }

  const uniqueRoles = [...new Set(roles)];
  for (const role of uniqueRoles) {
    await ensureRoleCatalogEntry(database, role);

    await database.execute(
      'INSERT IGNORE INTO user_roles (user_id, role_id, assigned_by) SELECT ?, id, ? FROM roles WHERE name=?',
      [Number(userId), assignedBy, role]
    );
  }

  return uniqueRoles;
}
