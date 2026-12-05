function identifier(value) {
  if (!/^[A-Za-z0-9_]+$/.test(value || '')) {
    throw new Error('Unsafe database identifier in account cleanup');
  }
  return `\`${value}\``;
}

export async function purgeUserAccount(connection, userId) {
  const [relations] = await connection.query(
    `SELECT kcu.TABLE_NAME child_table, kcu.COLUMN_NAME child_column,
            kcu.REFERENCED_TABLE_NAME parent_table, kcu.REFERENCED_COLUMN_NAME parent_column,
            column_info.IS_NULLABLE child_nullable, referential.DELETE_RULE delete_rule
     FROM information_schema.KEY_COLUMN_USAGE kcu
     JOIN information_schema.COLUMNS column_info
       ON column_info.TABLE_SCHEMA=kcu.TABLE_SCHEMA
      AND column_info.TABLE_NAME=kcu.TABLE_NAME
      AND column_info.COLUMN_NAME=kcu.COLUMN_NAME
     JOIN information_schema.REFERENTIAL_CONSTRAINTS referential
       ON referential.CONSTRAINT_SCHEMA=kcu.CONSTRAINT_SCHEMA
      AND referential.CONSTRAINT_NAME=kcu.CONSTRAINT_NAME
     WHERE kcu.CONSTRAINT_SCHEMA=DATABASE() AND kcu.REFERENCED_TABLE_NAME IS NOT NULL`,
  );
  const primaryKeyCache = new Map();
  const visited = new Set();

  async function primaryKeyColumns(tableName) {
    if (!primaryKeyCache.has(tableName)) {
      const [columns] = await connection.query(
        `SELECT COLUMN_NAME column_name FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_KEY='PRI'
         ORDER BY ORDINAL_POSITION`,
        [tableName],
      );
      primaryKeyCache.set(tableName, columns.map((column) => column.column_name));
    }
    const columns = primaryKeyCache.get(tableName);
    if (!columns.length) {
      throw new Error(`Cannot permanently delete rows without a primary key: ${tableName}`);
    }
    return columns;
  }

  async function purgeRow(tableName, keyValues) {
    const marker = `${tableName}:${Object.entries(keyValues)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([column, value]) => `${column}=${String(value)}`)
      .join('|')}`;
    if (visited.has(marker)) return;
    visited.add(marker);

    for (const relation of relations) {
      if (relation.parent_table !== tableName || !Object.hasOwn(keyValues, relation.parent_column)) continue;
      const childTable = relation.child_table;
      const childColumn = relation.child_column;
      const parentValue = keyValues[relation.parent_column];
      const deleteRule = String(relation.delete_rule).toUpperCase();
      if (deleteRule === 'SET NULL' || (relation.child_nullable === 'YES' && deleteRule !== 'CASCADE')) {
        await connection.execute(
          `UPDATE ${identifier(childTable)} SET ${identifier(childColumn)}=NULL WHERE ${identifier(childColumn)}=?`,
          [parentValue],
        );
        continue;
      }

      const keyColumns = await primaryKeyColumns(childTable);
      const selectedKeys = keyColumns
        .map((column, index) => `${identifier(column)} AS ${identifier(`pk_${index}`)}`)
        .join(',');
      const [childRows] = await connection.query(
        `SELECT ${selectedKeys} FROM ${identifier(childTable)} WHERE ${identifier(childColumn)}=?`,
        [parentValue],
      );
      for (const childRow of childRows) {
        const childValues = Object.fromEntries(
          keyColumns.map((column, index) => [column, childRow[`pk_${index}`]]),
        );
        await purgeRow(childTable, childValues);
        const predicates = [`${identifier(childColumn)}=?`];
        const parameters = [parentValue];
        for (const [column, value] of Object.entries(childValues)) {
          predicates.push(`${identifier(column)}=?`);
          parameters.push(value);
        }
        await connection.execute(
          `DELETE FROM ${identifier(childTable)} WHERE ${predicates.join(' AND ')}`,
          parameters,
        );
      }
    }
  }

  await purgeRow('users', { id: userId });
  await connection.execute('DELETE FROM users WHERE id=?', [userId]);
}
