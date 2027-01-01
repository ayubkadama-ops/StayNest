import crypto from 'node:crypto';
import path from 'node:path';
import { readFile } from 'node:fs/promises';

export const SCHEMA_MIGRATIONS = Object.freeze([
  'admin-access-migration.sql',
  'admin-username-migration.sql',
  'admin-control-migration.sql',
  'email-verification-migration.sql',
  'footer-social-migration.sql',
  'agent-migration.sql',
  'listing-likes-repair-migration.sql',
  'agent-search-migration.sql',
  'founder-approval-migration.sql',
  'google-oauth-migration.sql',
  'listing-beds-migration.sql',
  'listing-wizard-migration.sql',
  'password-recovery-migration.sql',
  'account-security-migration.sql',
  'owner-agent-migration.sql',
  'identity-verification-extension-migration.sql',
  'venue-migration.sql',
  'posts-badges-migration.sql',
  'posts-migration.sql',
  'property-categories-migration.sql',
  'security-hardening-migration.sql',
  'sub-agent-migration.sql',
  'tenant-experience-migration.sql',
  'private-document-access-migration.sql',
  'property-journeys-migration.sql',
  'property-search-migration.sql',
  'home-recommendations-migration.sql',
  'recommendation-preferences-migration.sql',
  'recommendation-search-queue-migration.sql',
  'listing-approximate-location-migration.sql',
  'property-verification-migration.sql',
  'agent-ecosystem-migration.sql',
  'role-catalog-repair-migration.sql',
  'role-id-capacity-migration.sql',
  'agent-profile-columns-repair-migration.sql',
  'professional-approval-google-handoff-migration.sql',
  'listing-category-details-migration.sql',
  'listing-category-details-repair-migration.sql',
  'listing-duplicate-triage-migration.sql',
  'monetization-plans-migration.sql',
  'reputation-reviews-migration.sql',
  'review-comments-migration.sql',
  'long-term-rental-migration.sql',
  'push-notification-devices-migration.sql',
  'owner-workspace-migration.sql',
  'selcom-payments-migration.sql',
  'subscription-audiences-migration.sql',
  'professional-free-plans-repair-migration.sql',
  'owner-organizations-migration.sql',
  'owner-organizations-repair-migration.sql',
  'owner-organization-profile-image-migration.sql',
  'organization-membership-migration.sql',
  'organization-agent-access-requests-migration.sql',
  'subscription-lifecycle-migration.sql',
  'subscription-entitlements-migration.sql',
  'notification-email-queue-migration.sql',
  'listing-visibility-plan-migration.sql',
  'property-groups-migration.sql',
  'owner-agent-access-requests-migration.sql',
  'owner-agent-access-requests-repair-migration.sql',
  'owner-public-profile-migration.sql',
  'booking-approval-policy-migration.sql',
  'consented-analytics-migration.sql',
  'security-alerts-migration.sql'
]);

async function columnExists(pool, tableName, columnName) {
  const [rows] = await pool.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?`,
    [tableName, columnName]
  );
  return rows.length > 0;
}

async function indexExists(pool, tableName, indexName) {
  const [rows] = await pool.query(
    `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND INDEX_NAME=?`,
    [tableName, indexName]
  );
  return rows.length > 0;
}

async function constraintExists(pool, tableName, constraintName) {
  const [rows] = await pool.query(
    `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND CONSTRAINT_NAME=?`,
    [tableName, constraintName]
  );
  return rows.length > 0;
}

async function tableExists(pool, tableName) {
  const [rows] = await pool.query(
    `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=?`,
    [tableName]
  );
  return rows.length > 0;
}

async function addColumnIfMissing(pool, tableName, columnName, statement) {
  try {
    await pool.query(statement);
  } catch (error) {
    if (error.code !== 'ER_DUP_FIELDNAME' || !(await columnExists(pool, tableName, columnName))) throw error;
  }
}

async function applyLegacyStatement(pool, statement) {
  if (/^ALTER TABLE business_agent_invitations\s+ADD COLUMN (?:access_request_status|requested_organization_role|requested_can_manage_properties|access_requested_at|access_resolved_at|access_resolved_by_user_id)\b/i.test(statement)) {
    await addColumnIfMissing(
      pool,
      'business_agent_invitations',
      statement.match(/\bADD COLUMN (\w+)/i)[1],
      statement,
    );
    return;
  }
  if (/^ALTER TABLE business_agent_invitations\s+ADD INDEX idx_business_agent_access_requests\b/i.test(statement)) {
    try {
      await pool.query(statement);
    } catch (error) {
      if (!/ER_DUP_KEYNAME|duplicate key name/i.test(error.code || error.message || '')
        || !(await indexExists(pool, 'business_agent_invitations', 'idx_business_agent_access_requests'))) throw error;
    }
    return;
  }
  if (/^ALTER TABLE listing_agent_invitations\s+ADD COLUMN request_direction\b/i.test(statement)
    && /\bADD COLUMN permissions_json\b/i.test(statement)) {
    for (const column of [
      "ALTER TABLE listing_agent_invitations ADD COLUMN request_direction ENUM('owner_invited','agent_requested') NOT NULL DEFAULT 'owner_invited' AFTER status",
      'ALTER TABLE listing_agent_invitations ADD COLUMN permissions_json JSON NULL AFTER request_direction'
    ]) {
      await addColumnIfMissing(pool, 'listing_agent_invitations', column.match(/\bADD COLUMN (\w+)/i)[1], column);
    }
    return;
  }
  if (/^ALTER TABLE listing_agent_invitations\s+ADD COLUMN (?:request_direction|permissions_json)\b/i.test(statement)) {
    await addColumnIfMissing(
      pool,
      'listing_agent_invitations',
      statement.match(/\bADD COLUMN (\w+)/i)[1],
      statement
    );
    return;
  }
  try {
    await pool.query(statement);
  } catch (error) {
    if (error.code === 'ER_CANT_DROP_FIELD_OR_KEY') {
      const [, tableName, constraintName] = statement.match(/^ALTER TABLE (\w+) DROP FOREIGN KEY `?(\w+)`?/i) || [];
      if (tableName && constraintName && !(await constraintExists(pool, tableName, constraintName))) return;
    }
    if (/ER_DUP_KEYNAME|duplicate key name/i.test(error.code || error.message || '')
      && /ALTER TABLE business_agent_invitations\s+ADD INDEX idx_business_agent_membership/i.test(statement)
      && await indexExists(pool, 'business_agent_invitations', 'idx_business_agent_membership')) {
      return;
    }
    if (/unknown column ['`]?public_profile_enabled['`]? in ['`]?businesses/i.test(error.message || '')
      && /ALTER TABLE businesses\s+ADD COLUMN public_profile_enabled\b/i.test(statement)
      && /\bADD COLUMN public_description\b/i.test(statement)) {
      for (const column of [
        'ALTER TABLE businesses ADD COLUMN public_profile_enabled BOOLEAN NOT NULL DEFAULT FALSE',
        'ALTER TABLE businesses ADD COLUMN public_description VARCHAR(500) NULL'
      ]) {
        const [, tableName, columnName] = column.match(/^ALTER TABLE (\w+) ADD COLUMN (\w+)/i) || [];
        await addColumnIfMissing(pool, tableName, columnName, column);
      }
      return;
    }
    if (/unknown column ['`]?business_id['`]? in ['`]?agent_profiles|column does not exist:\s*business_id/i.test(error.message || '')
      && /ALTER TABLE agent_profiles\s+ADD COLUMN approval_status\b/i.test(statement)) {
      await addColumnIfMissing(
        pool,
        'agent_profiles',
        'business_id',
        'ALTER TABLE agent_profiles ADD COLUMN business_id BIGINT UNSIGNED NULL'
      );
      await addColumnIfMissing(
        pool,
        'agent_profiles',
        'approval_status',
        "ALTER TABLE agent_profiles ADD COLUMN approval_status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'approved' AFTER business_id"
      );
      return;
    }
    if (/unknown column ['`]?business_id['`]? in ['`]?listings|column does not exist:\s*business_id/i.test(error.message || '')
      && /ALTER TABLE listings\s+ADD COLUMN business_id\b/i.test(statement)
      && /\bADD INDEX idx_listings_business\b/i.test(statement)
      && /\bADD CONSTRAINT fk_listing_business\b/i.test(statement)) {
      await addColumnIfMissing(
        pool,
        'listings',
        'business_id',
        'ALTER TABLE listings ADD COLUMN business_id BIGINT UNSIGNED NULL AFTER owner_user_id'
      );
      await applyLegacyStatement(pool, 'CREATE INDEX idx_listings_business ON listings (business_id, status, deleted_at)');
      await applyLegacyStatement(
        pool,
        'ALTER TABLE listings ADD CONSTRAINT fk_listing_business FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE SET NULL'
      );
      return;
    }
    if (/unknown column ['`]?organization_role['`]? in ['`]?business_agent_invitations|column does not exist:\s*organization_role/i.test(error.message || '')
      && /ALTER TABLE business_agent_invitations\s+MODIFY COLUMN status\b/i.test(statement)
      && /\bADD COLUMN organization_role\b/i.test(statement)
      && /\bADD INDEX idx_business_agent_membership\b/i.test(statement)) {
      await applyLegacyStatement(
        pool,
        "ALTER TABLE business_agent_invitations MODIFY COLUMN status ENUM('pending','accepted','declined','revoked','suspended') NOT NULL DEFAULT 'pending'"
      );
      await addColumnIfMissing(
        pool,
        'business_agent_invitations',
        'organization_role',
        "ALTER TABLE business_agent_invitations ADD COLUMN organization_role ENUM('manager','agent') NOT NULL DEFAULT 'agent' AFTER status"
      );
      await applyLegacyStatement(
        pool,
        'CREATE INDEX idx_business_agent_membership ON business_agent_invitations (business_id, status, organization_role)'
      );
      return;
    }
    if (/unknown column ['`]?specializations['`]? in ['`]?agent_profiles/i.test(error.message || '')
      && /ALTER TABLE agent_profiles\s+ADD COLUMN specializations\b/i.test(statement)
      && /\bADD COLUMN service_areas\b/i.test(statement)
      && /\bADD COLUMN business_id\b/i.test(statement)) {
      for (const column of [
        'ALTER TABLE agent_profiles ADD COLUMN specializations JSON NULL AFTER agency_name',
        'ALTER TABLE agent_profiles ADD COLUMN service_areas JSON NULL AFTER specializations',
        'ALTER TABLE agent_profiles ADD COLUMN business_id BIGINT UNSIGNED NULL AFTER service_areas'
      ]) {
        const [, tableName, columnName] = column.match(/^ALTER TABLE (\w+) ADD COLUMN (\w+)/i) || [];
        await addColumnIfMissing(pool, tableName, columnName, column);
      }
      return;
    }
    if (/unknown column ['`]?category_details['`]? in ['`]?listings/i.test(error.message || '')
      && /ALTER TABLE listings\s+ADD COLUMN category_details\b/i.test(statement)
      && /\bADD COLUMN advertising_authorization\b/i.test(statement)
      && /\bADD COLUMN authorization_notes\b/i.test(statement)
      && /\bADD COLUMN authorization_attested_at\b/i.test(statement)) {
      for (const column of [
        'ALTER TABLE listings ADD COLUMN category_details JSON NULL AFTER commercial_use',
        "ALTER TABLE listings ADD COLUMN advertising_authorization ENUM('owner','authorized_agent','agency','other') NULL AFTER category_details",
        'ALTER TABLE listings ADD COLUMN authorization_notes VARCHAR(500) NULL AFTER advertising_authorization',
        'ALTER TABLE listings ADD COLUMN authorization_attested_at DATETIME NULL AFTER authorization_notes'
      ]) {
        const [, tableName, columnName] = column.match(/^ALTER TABLE (\w+) ADD COLUMN (\w+)/i) || [];
        await addColumnIfMissing(pool, tableName, columnName, column);
      }
      return;
    }
    if (/unsupported operate same column/i.test(error.message || '')
      && /ALTER TABLE listings\s+MODIFY COLUMN transaction_type\b/i.test(statement)
      && /\bADD INDEX idx_listings_journey\b/i.test(statement)) {
      await applyLegacyStatement(
        pool,
        "ALTER TABLE listings MODIFY COLUMN transaction_type ENUM('sale','rent','stay','both') NOT NULL DEFAULT 'stay'"
      );
      await applyLegacyStatement(
        pool,
        'CREATE INDEX idx_listings_journey ON listings (transaction_type, status, property_type_id, city)'
      );
      return;
    }
    if (/ALTER TABLE listings\s+ADD COLUMN structure_type/i.test(statement)) {
      for (const column of [
        'ALTER TABLE listings ADD COLUMN structure_type VARCHAR(40) NULL',
        'ALTER TABLE listings ADD COLUMN privacy_type VARCHAR(30) NULL'
      ]) {
        const [, tableName, columnName] = column.match(/^ALTER TABLE (\w+) ADD COLUMN (\w+)/i) || [];
        await addColumnIfMissing(pool, tableName, columnName, column);
      }
      return;
    }
    if (/ALTER TABLE listings\s+ADD COLUMN beds/i.test(statement)) {
      await addColumnIfMissing(pool, 'listings', 'beds', 'ALTER TABLE listings ADD COLUMN beds TINYINT UNSIGNED NULL');
      return;
    }
    if (/ALTER TABLE bookings\s+ADD COLUMN booking_kind/i.test(statement)) {
      for (const column of [
        'ALTER TABLE bookings ADD COLUMN booking_kind ENUM(\'stay\',\'viewing\') NOT NULL DEFAULT \'stay\'',
        'ALTER TABLE bookings ADD COLUMN appointment_at DATETIME NULL'
      ]) {
        const [, tableName, columnName] = column.match(/^ALTER TABLE (\w+) ADD COLUMN (\w+)/i) || [];
        await addColumnIfMissing(pool, tableName, columnName, column);
      }
      return;
    }
    if (/ALTER TABLE users\s+ADD COLUMN google_id/i.test(statement) && /unsupported add column|unique key/i.test(error.message || '')) {
      await addColumnIfMissing(pool, 'users', 'google_id', 'ALTER TABLE users ADD COLUMN google_id VARCHAR(255) NULL');
      try {
        await pool.query('CREATE UNIQUE INDEX uq_users_google_id_runtime ON users (google_id)');
      } catch (indexError) {
        if (indexError.code !== 'ER_DUP_KEYNAME' || !(await indexExists(pool, 'users', 'uq_users_google_id_runtime'))) {
          throw indexError;
        }
      }
      return;
    }
    if (error.code === 'ER_DUP_FIELDNAME') {
      const [, tableName] = statement.match(/^ALTER TABLE (\w+)/i) || [];
      const columnNames = [...statement.matchAll(/\bADD COLUMN\s+`?(\w+)`?/gi)].map(match => match[1]);
      if (!tableName || !columnNames.length) throw error;
      const existing = await Promise.all(columnNames.map(columnName => columnExists(pool, tableName, columnName)));
      if (existing.every(Boolean)) return;
      throw new Error(`Migration statement partially applied; existing columns: ${columnNames.filter((_, index) => existing[index]).join(', ') || 'none'}`, { cause: error });
    }
    if (error.code === 'ER_DUP_KEYNAME') {
      const match = statement.match(/^CREATE\s+(?:UNIQUE\s+)?INDEX\s+`?\w+`?\s+ON\s+(\w+)|^ALTER TABLE (\w+)/i);
      const tableName = match?.[1] || match?.[2];
      const [, indexName] = statement.match(/(?:CREATE\s+(?:UNIQUE\s+)?INDEX|ADD\s+(?:UNIQUE\s+)?(?:INDEX|KEY))\s+`?(\w+)`?/i) || [];
      if (!tableName || !indexName || !(await indexExists(pool, tableName, indexName))) throw error;
      return;
    }
    if (error.code === 'ER_FK_DUP_NAME') {
      const [, tableName] = statement.match(/^ALTER TABLE (\w+)/i) || [];
      const [, constraintName] = statement.match(/\bADD CONSTRAINT\s+`?(\w+)`?/i) || [];
      if (!tableName || !constraintName || !(await constraintExists(pool, tableName, constraintName))) throw error;
      return;
    }
    if (error.code === 'ER_TABLE_EXISTS_ERROR') {
      const [, tableName] = statement.match(/^CREATE TABLE(?: IF NOT EXISTS)?\s+`?(\w+)`?/i) || [];
      if (!tableName || !(await tableExists(pool, tableName))) throw error;
      return;
    }
    throw error;
  }
}

export async function applySchemaMigrations(
  pool,
  databaseDirectory = path.resolve(process.cwd(), 'database'),
  migrationFiles = SCHEMA_MIGRATIONS,
  loadMigration = file => readFile(path.resolve(databaseDirectory, file), 'utf8')
) {
  await pool.execute(`CREATE TABLE IF NOT EXISTS schema_migrations (
    migration_name VARCHAR(160) NOT NULL PRIMARY KEY,
    checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    applied_at DATETIME NOT NULL
  ) ENGINE=InnoDB`);

  for (const file of migrationFiles) {
    const source = await loadMigration(file);
    const checksum = crypto.createHash('sha256').update(source).digest('hex');
    const [[applied]] = await pool.query(
      'SELECT checksum FROM schema_migrations WHERE migration_name=?',
      [file]
    );
    if (applied) {
      if (applied.checksum !== checksum) throw new Error(`Applied database migration was modified: ${file}`);
      continue;
    }

    const statements = source
      .split(/;\s*(?:\r?\n|$)/)
      .map(statement => statement.replace(/^(?:--.*\r?\n|\s)+/gm, '').trim())
      .filter(Boolean);
    for (const statement of statements) await applyLegacyStatement(pool, statement);
    await pool.execute(
      'INSERT INTO schema_migrations (migration_name, checksum, applied_at) VALUES (?, ?, UTC_TIMESTAMP())',
      [file, checksum]
    );
  }

  await pool.query("INSERT IGNORE INTO property_types (name) VALUES ('apartment'), ('house'), ('room'), ('commercial'), ('short_stay'), ('land'), ('hotel')");
}
