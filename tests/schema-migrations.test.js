import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { applySchemaMigrations, SCHEMA_MIGRATIONS } from '../server/schema-migrations.js';

function createMigrationPool({ failOn } = {}) {
  const statements = [];
  const applied = new Map();
  return {
    statements,
    applied,
    async execute(sql, values = []) {
      if (sql.startsWith('INSERT INTO schema_migrations')) {
        applied.set(values[0], values[1]);
      }
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql, values = []) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) {
        const checksum = applied.get(values[0]);
        return [checksum ? [{ checksum }] : [], []];
      }
      if (sql === failOn) {
        const error = new Error('Migration failed');
        error.code = 'ER_PARSE_ERROR';
        throw error;
      }
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    }
  };
}

test('property marketplace migrations are part of the startup sequence', () => {
  assert.ok(SCHEMA_MIGRATIONS.includes('property-journeys-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('property-search-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('listing-approximate-location-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('property-verification-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('agent-ecosystem-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('listing-likes-repair-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('role-catalog-repair-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('role-id-capacity-migration.sql'));
  assert.ok(
    SCHEMA_MIGRATIONS.indexOf('role-catalog-repair-migration.sql')
      < SCHEMA_MIGRATIONS.indexOf('role-id-capacity-migration.sql')
  );
  assert.ok(SCHEMA_MIGRATIONS.includes('professional-approval-google-handoff-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('agent-profile-columns-repair-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('listing-category-details-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('listing-category-details-repair-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('listing-duplicate-triage-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('monetization-plans-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('reputation-reviews-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('review-comments-migration.sql'));
  assert.ok(
    SCHEMA_MIGRATIONS.indexOf('reputation-reviews-migration.sql')
      < SCHEMA_MIGRATIONS.indexOf('review-comments-migration.sql')
  );
  assert.ok(SCHEMA_MIGRATIONS.includes('long-term-rental-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('push-notification-devices-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('owner-workspace-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('selcom-payments-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('subscription-audiences-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('subscription-lifecycle-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('subscription-entitlements-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('listing-visibility-plan-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('property-groups-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('owner-agent-access-requests-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('owner-agent-access-requests-repair-migration.sql'));
  assert.ok(
    SCHEMA_MIGRATIONS.indexOf('owner-agent-access-requests-migration.sql')
      < SCHEMA_MIGRATIONS.indexOf('owner-agent-access-requests-repair-migration.sql')
  );
  assert.ok(
    SCHEMA_MIGRATIONS.indexOf('owner-agent-access-requests-repair-migration.sql')
      < SCHEMA_MIGRATIONS.indexOf('owner-public-profile-migration.sql')
  );
  assert.ok(SCHEMA_MIGRATIONS.includes('professional-free-plans-repair-migration.sql'));
  assert.ok(SCHEMA_MIGRATIONS.includes('owner-organizations-repair-migration.sql'));
  assert.ok(
    SCHEMA_MIGRATIONS.indexOf('owner-organizations-migration.sql')
      < SCHEMA_MIGRATIONS.indexOf('owner-organizations-repair-migration.sql')
  );
  assert.ok(
    SCHEMA_MIGRATIONS.indexOf('owner-organizations-repair-migration.sql')
      < SCHEMA_MIGRATIONS.indexOf('organization-membership-migration.sql')
  );
  assert.ok(SCHEMA_MIGRATIONS.includes('organization-agent-access-requests-migration.sql'));
  assert.ok(
    SCHEMA_MIGRATIONS.indexOf('organization-membership-migration.sql')
      < SCHEMA_MIGRATIONS.indexOf('organization-agent-access-requests-migration.sql')
  );
  assert.ok(
    SCHEMA_MIGRATIONS.indexOf('professional-approval-google-handoff-migration.sql')
      > SCHEMA_MIGRATIONS.indexOf('agent-profile-columns-repair-migration.sql')
  );
  assert.ok(
    SCHEMA_MIGRATIONS.indexOf('professional-approval-google-handoff-migration.sql')
      > SCHEMA_MIGRATIONS.indexOf('sub-agent-migration.sql')
  );
});

test('agent review comments remain optional in fresh and migrated databases', async () => {
  const migration = await readFile(
    new URL('../database/review-comments-migration.sql', import.meta.url),
    'utf8',
  );
  const schema = await readFile(new URL('../database/schema.sql', import.meta.url), 'utf8');

  assert.match(migration, /ALTER TABLE agent_reviews\s+MODIFY COLUMN comment TEXT NULL/i);
  assert.doesNotMatch(migration, /\b(?:DELETE|DROP TABLE)\b/i);
  assert.match(schema, /CREATE TABLE agent_reviews[\s\S]*?comment TEXT NULL/i);
});

test('organization access request migration is safe when schema.sql already contains its columns', async () => {
  const migration = await readFile(
    new URL('../database/organization-agent-access-requests-migration.sql', import.meta.url),
    'utf8',
  );
  const columns = new Set([
    'access_request_status',
    'requested_organization_role',
    'requested_can_manage_properties',
    'access_requested_at',
    'access_resolved_at',
    'access_resolved_by_user_id',
  ]);
  const statements = [];
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql, values = []) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return [columns.has(values[1]) ? [{ COLUMN_NAME: values[1] }] : [], []];
      }
      if (sql.includes('INFORMATION_SCHEMA.STATISTICS')) {
        return [[{ INDEX_NAME: 'idx_business_agent_access_requests' }], []];
      }
      const addedColumn = sql.match(/^ALTER TABLE business_agent_invitations\s+ADD COLUMN (\w+)/i)?.[1];
      if (addedColumn && columns.has(addedColumn)) {
        const error = new Error('Duplicate column');
        error.code = 'ER_DUP_FIELDNAME';
        throw error;
      }
      if (addedColumn) columns.add(addedColumn);
      if (/^ALTER TABLE business_agent_invitations\s+ADD INDEX idx_business_agent_access_requests/i.test(sql)) {
        const error = new Error('Duplicate key name');
        error.code = 'ER_DUP_KEYNAME';
        throw error;
      }
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
  };

  await applySchemaMigrations(
    pool,
    'database',
    ['organization-agent-access-requests-migration.sql'],
    async () => migration,
  );

  assert.ok(statements.some((statement) => statement.startsWith('INSERT INTO schema_migrations')));
  assert.ok(!statements.some((statement) => /^ALTER TABLE business_agent_invitations\s+ADD COLUMN/i.test(statement)));
});

test('grouped inventory migration creates owner-scoped groups and a nullable listing link', async () => {
  const migration = await readFile(
    new URL('../database/property-groups-migration.sql', import.meta.url),
    'utf8',
  );
  const schema = await readFile(new URL('../database/schema.sql', import.meta.url), 'utf8');

  assert.ok(
    SCHEMA_MIGRATIONS.indexOf('owner-organizations-migration.sql')
      < SCHEMA_MIGRATIONS.indexOf('property-groups-migration.sql')
  );
  assert.match(migration, /CREATE TABLE IF NOT EXISTS property_groups/);
  assert.match(migration, /owner_user_id BIGINT UNSIGNED NOT NULL/);
  assert.match(migration, /property_type_id SMALLINT UNSIGNED NOT NULL/);
  assert.match(migration, /ADD COLUMN property_group_id BIGINT UNSIGNED NULL/);
  assert.match(migration, /FOREIGN KEY \(property_group_id\) REFERENCES property_groups\(id\) ON DELETE SET NULL/);
  assert.match(schema, /CREATE TABLE property_groups/);
  assert.match(schema, /property_group_id BIGINT UNSIGNED NULL/);
  assert.doesNotMatch(migration, /\b(?:DROP|RENAME|MODIFY)\b/i);
});

test('role migration widens the TiDB auto-increment key and its foreign-key column', async () => {
  const migration = await readFile(
    new URL('../database/role-id-capacity-migration.sql', import.meta.url),
    'utf8',
  );

  assert.match(migration, /ALTER TABLE roles MODIFY COLUMN id INT UNSIGNED NOT NULL AUTO_INCREMENT/i);
  assert.match(migration, /ALTER TABLE user_roles MODIFY COLUMN role_id INT UNSIGNED NOT NULL/i);
  assert.match(migration, /INSERT IGNORE INTO roles[\s\S]*'property_owner'/i);
});

test('owner organization repair restores missing business fields after a recorded migration', async () => {
  const migration = await readFile(
    new URL('../database/owner-organizations-repair-migration.sql', import.meta.url),
    'utf8',
  );
  const statements = [];
  const existingColumns = new Set(['direct_publish_enabled']);
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql, values = []) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return [existingColumns.has(values[1]) ? [{ COLUMN_NAME: values[1] }] : [], []];
      }
      if (/^ALTER TABLE businesses\s+ADD COLUMN direct_publish_enabled/i.test(sql)) {
        const error = new Error('Duplicate column');
        error.code = 'ER_DUP_FIELDNAME';
        throw error;
      }
      statements.push(sql);
      const addedColumn = sql.match(/^ALTER TABLE businesses\s+ADD COLUMN (\w+)/i)?.[1];
      if (addedColumn) existingColumns.add(addedColumn);
      return [{ affectedRows: 1 }, []];
    },
  };

  await applySchemaMigrations(
    pool,
    'database',
    ['owner-organizations-repair-migration.sql'],
    async () => migration,
  );

  assert.ok(existingColumns.has('direct_publish_enabled'));
  assert.ok(existingColumns.has('public_profile_enabled'));
  assert.ok(existingColumns.has('public_description'));
  assert.ok(statements.some((statement) => /^ALTER TABLE businesses\s+ADD COLUMN public_profile_enabled/i.test(statement)));
  assert.ok(statements.some((statement) => /^ALTER TABLE businesses\s+ADD COLUMN public_description/i.test(statement)));
  assert.ok(statements.every((statement) => !/\bDROP\s+(TABLE|COLUMN)\b/i.test(statement)));
});

test('owner-agent access repair adds a missing request column after a partially applied migration', async () => {
  const migration = await readFile(
    new URL('../database/owner-agent-access-requests-repair-migration.sql', import.meta.url),
    'utf8',
  );
  const statements = [];
  const existingColumns = new Set(['request_direction']);
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql, values = []) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return [existingColumns.has(values[1]) ? [{ COLUMN_NAME: values[1] }] : [], []];
      }
      const addedColumn = sql.match(/^ALTER TABLE listing_agent_invitations\s+ADD COLUMN (\w+)/i)?.[1];
      if (addedColumn && existingColumns.has(addedColumn)) {
        const error = new Error('Duplicate column');
        error.code = 'ER_DUP_FIELDNAME';
        throw error;
      }
      if (addedColumn) existingColumns.add(addedColumn);
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
  };

  await applySchemaMigrations(
    pool,
    'database',
    ['owner-agent-access-requests-repair-migration.sql'],
    async () => migration,
  );

  assert.ok(existingColumns.has('request_direction'));
  assert.ok(existingColumns.has('permissions_json'));
  assert.ok(statements.some((statement) => /ADD COLUMN permissions_json\b/.test(statement)));
});

test('owner-agent access migration safely repairs a partial combined ALTER', async () => {
  const migration = await readFile(
    new URL('../database/owner-agent-access-requests-migration.sql', import.meta.url),
    'utf8',
  );
  const statements = [];
  const existingColumns = new Set(['request_direction']);
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql, values = []) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return [existingColumns.has(values[1]) ? [{ COLUMN_NAME: values[1] }] : [], []];
      }
      const addedColumn = sql.match(/^ALTER TABLE listing_agent_invitations\s+ADD COLUMN (\w+)/i)?.[1];
      if (addedColumn && existingColumns.has(addedColumn)) {
        const error = new Error('Duplicate column');
        error.code = 'ER_DUP_FIELDNAME';
        throw error;
      }
      if (addedColumn) existingColumns.add(addedColumn);
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
  };

  await applySchemaMigrations(
    pool,
    'database',
    ['owner-agent-access-requests-migration.sql'],
    async () => migration,
  );

  assert.ok(existingColumns.has('request_direction'));
  assert.ok(existingColumns.has('permissions_json'));
  assert.ok(statements.some((statement) => /ADD COLUMN permissions_json\b/.test(statement)));
});

test('TiDB owner organization migration retries dependent publicity columns separately', async () => {
  const migration = await readFile(
    new URL('../database/owner-organizations-migration.sql', import.meta.url),
    'utf8',
  );
  const statements = [];
  const existingColumns = new Set(['direct_publish_enabled']);
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql, values = []) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return [existingColumns.has(values[1]) ? [{ COLUMN_NAME: values[1] }] : [], []];
      }
      if (/^ALTER TABLE businesses\s+ADD COLUMN public_profile_enabled[\s\S]*ADD COLUMN public_description/i.test(sql)) {
        const error = new Error("Unknown column 'public_profile_enabled' in 'businesses'");
        error.code = 'ER_BAD_FIELD_ERROR';
        throw error;
      }
      const addedColumn = sql.match(/^ALTER TABLE businesses\s+ADD COLUMN (\w+)/i)?.[1];
      if (addedColumn) existingColumns.add(addedColumn);
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
  };

  await applySchemaMigrations(
    pool,
    'database',
    ['owner-organizations-migration.sql'],
    async () => migration,
  );

  assert.ok(existingColumns.has('public_profile_enabled'));
  assert.ok(existingColumns.has('public_description'));
  assert.ok(statements.some((statement) => /^ALTER TABLE businesses ADD COLUMN public_profile_enabled/i.test(statement)));
  assert.ok(statements.some((statement) => /^ALTER TABLE businesses ADD COLUMN public_description/i.test(statement)));
});

test('TiDB professional approval migration restores missing agent business_id before adding approval status', async () => {
  const migration = await readFile(
    new URL('../database/professional-approval-google-handoff-migration.sql', import.meta.url),
    'utf8',
  );
  const statements = [];
  const existingColumns = new Set();
  let firstApprovalAttempt = true;
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql, values = []) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        const columnName = values[1] || sql.match(/COLUMN_NAME='(\w+)'/)?.[1];
        return [columnName && existingColumns.has(columnName) ? [{ COLUMN_NAME: columnName }] : [], []];
      }
      if (firstApprovalAttempt && /^ALTER TABLE agent_profiles\s+ADD COLUMN approval_status/i.test(sql)) {
        firstApprovalAttempt = false;
        const error = new Error('column does not exist: business_id');
        error.code = 'ER_BAD_FIELD_ERROR';
        throw error;
      }
      const addedColumn = sql.match(/^ALTER TABLE agent_profiles\s+ADD COLUMN (\w+)/i)?.[1];
      if (addedColumn) existingColumns.add(addedColumn);
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
  };

  await applySchemaMigrations(
    pool,
    'database',
    ['professional-approval-google-handoff-migration.sql'],
    async () => migration,
  );

  assert.ok(existingColumns.has('business_id'));
  assert.ok(existingColumns.has('approval_status'));
  assert.ok(statements.some((statement) => /^ALTER TABLE agent_profiles ADD COLUMN business_id/i.test(statement)));
  assert.ok(statements.some((statement) => /^ALTER TABLE agent_profiles ADD COLUMN approval_status/i.test(statement)));
});

test('TiDB owner organization migration adds listing business column before its index and foreign key', async () => {
  const migration = await readFile(
    new URL('../database/owner-organizations-migration.sql', import.meta.url),
    'utf8',
  );
  const statements = [];
  const existingColumns = new Set();
  const existingIndexes = new Set();
  const existingConstraints = new Set();
  let firstListingAlter = true;
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql, values = []) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return [existingColumns.has(values[1]) ? [{ COLUMN_NAME: values[1] }] : [], []];
      }
      if (sql.includes('INFORMATION_SCHEMA.STATISTICS')) {
        return [existingIndexes.has(values[1]) ? [{ INDEX_NAME: values[1] }] : [], []];
      }
      if (sql.includes('INFORMATION_SCHEMA.TABLE_CONSTRAINTS')) {
        return [existingConstraints.has(values[1]) ? [{ CONSTRAINT_NAME: values[1] }] : [], []];
      }
      if (firstListingAlter && /^ALTER TABLE listings\s+ADD COLUMN business_id[\s\S]*ADD INDEX idx_listings_business[\s\S]*ADD CONSTRAINT fk_listing_business/i.test(sql)) {
        firstListingAlter = false;
        const error = new Error('column does not exist: business_id');
        error.code = 'ER_BAD_FIELD_ERROR';
        throw error;
      }
      const addedColumn = sql.match(/^ALTER TABLE listings\s+ADD COLUMN (\w+)/i)?.[1];
      const createdIndex = sql.match(/^CREATE INDEX (\w+)/i)?.[1];
      const addedConstraint = sql.match(/^ALTER TABLE listings\s+ADD CONSTRAINT (\w+)/i)?.[1];
      if (addedColumn) existingColumns.add(addedColumn);
      if (createdIndex) existingIndexes.add(createdIndex);
      if (addedConstraint) existingConstraints.add(addedConstraint);
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
  };

  await applySchemaMigrations(
    pool,
    'database',
    ['owner-organizations-migration.sql'],
    async () => migration,
  );

  assert.ok(existingColumns.has('business_id'));
  assert.ok(existingIndexes.has('idx_listings_business'));
  assert.ok(existingConstraints.has('fk_listing_business'));
  assert.ok(statements.some((statement) => /^ALTER TABLE listings ADD COLUMN business_id/i.test(statement)));
  assert.ok(statements.some((statement) => /^CREATE INDEX idx_listings_business/i.test(statement)));
  assert.ok(statements.some((statement) => /^ALTER TABLE listings ADD CONSTRAINT fk_listing_business/i.test(statement)));
});

test('TiDB organization membership migration adds organization role before its composite index', async () => {
  const migration = await readFile(
    new URL('../database/organization-membership-migration.sql', import.meta.url),
    'utf8',
  );
  const statements = [];
  const existingColumns = new Set();
  const existingIndexes = new Set();
  let firstMembershipAlter = true;
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql, values = []) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return [existingColumns.has(values[1]) ? [{ COLUMN_NAME: values[1] }] : [], []];
      }
      if (sql.includes('INFORMATION_SCHEMA.STATISTICS')) {
        return [existingIndexes.has(values[1]) ? [{ INDEX_NAME: values[1] }] : [], []];
      }
      if (firstMembershipAlter && /^ALTER TABLE business_agent_invitations\s+MODIFY COLUMN status[\s\S]*ADD COLUMN organization_role[\s\S]*ADD INDEX idx_business_agent_membership/i.test(sql)) {
        firstMembershipAlter = false;
        const error = new Error('column does not exist: organization_role');
        error.code = 'ER_BAD_FIELD_ERROR';
        throw error;
      }
      const addedColumn = sql.match(/^ALTER TABLE business_agent_invitations\s+ADD COLUMN (\w+)/i)?.[1];
      const createdIndex = sql.match(/^CREATE INDEX (\w+)/i)?.[1];
      if (addedColumn) existingColumns.add(addedColumn);
      if (createdIndex) existingIndexes.add(createdIndex);
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
  };

  await applySchemaMigrations(
    pool,
    'database',
    ['organization-membership-migration.sql'],
    async () => migration,
  );

  assert.ok(existingColumns.has('organization_role'));
  assert.ok(existingIndexes.has('idx_business_agent_membership'));
  assert.ok(statements.some((statement) => /^ALTER TABLE business_agent_invitations ADD COLUMN organization_role/i.test(statement)));
  assert.ok(statements.some((statement) => /^CREATE INDEX idx_business_agent_membership/i.test(statement)));
});

test('role catalog and listing-like repairs are additive and registered', async () => {
  const pool = createMigrationPool();

  await applySchemaMigrations(pool, 'database', [
    'listing-likes-repair-migration.sql',
    'role-catalog-repair-migration.sql',
  ]);

  assert.ok(pool.statements.some((statement) => statement.includes('CREATE TABLE IF NOT EXISTS listing_likes')));
  assert.ok(pool.statements.some((statement) => statement.includes("('property_owner')")));
  assert.ok(pool.statements.every((statement) => !/\bDROP\s+(TABLE|COLUMN)\b/i.test(statement)));
});

test('professional approval migration adds account review state and expiring Google handoffs', async () => {
  const pool = createMigrationPool();

  await applySchemaMigrations(pool, 'database', ['professional-approval-google-handoff-migration.sql']);

  assert.ok(pool.statements.some(statement => statement.includes("approval_status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'approved'")));
  assert.ok(pool.statements.some(statement => statement.includes('CREATE TABLE IF NOT EXISTS google_auth_handoffs')));
  assert.ok(pool.statements.some(statement => statement.includes('token_hash BINARY(32) PRIMARY KEY')));
  assert.ok(pool.statements.some(statement => statement.includes('FOREIGN KEY (user_id) REFERENCES users(id)')));
});

test('owner workspace migration persists review documents and defaults direct publishing off', async () => {
  const pool = createMigrationPool();

  await applySchemaMigrations(pool, 'database', ['owner-workspace-migration.sql']);

  assert.ok(pool.statements.some(statement => statement.includes('direct_publish_enabled BOOLEAN NOT NULL DEFAULT FALSE')));
  assert.ok(pool.statements.some(statement => statement.includes('CREATE TABLE IF NOT EXISTS business_documents')));
  assert.ok(pool.statements.some(statement => statement.includes('CREATE TABLE IF NOT EXISTS business_document_download_tokens')));
  assert.ok(pool.statements.some(statement => statement.startsWith('INSERT INTO schema_migrations')));
});

test('approximate listing coordinates are added independently for TiDB upgrades', async () => {
  const statements = [];
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    }
  };

  await applySchemaMigrations(pool, 'database', ['listing-approximate-location-migration.sql']);

  assert.ok(statements.includes('ALTER TABLE listings ADD COLUMN approximate_latitude DECIMAL(10,7) NULL'));
  assert.ok(statements.includes('ALTER TABLE listings ADD COLUMN approximate_longitude DECIMAL(10,7) NULL'));
  assert.ok(statements.some(sql => sql.startsWith('INSERT INTO schema_migrations')));
});

test('monetization plan migration creates only an unseeded configurable catalog', async () => {
  const pool = createMigrationPool();

  await applySchemaMigrations(pool, 'database', ['monetization-plans-migration.sql']);

  assert.ok(pool.statements.some(statement => statement.includes('CREATE TABLE IF NOT EXISTS monetization_plans')));
  assert.ok(pool.statements.some(statement => statement.startsWith('INSERT INTO schema_migrations')));
  assert.equal(pool.statements.some(statement => /INSERT INTO monetization_plans/i.test(statement)), false);
});

test('Selcom migration supports booking and subscription payments without seeding plans', async () => {
  const pool = createMigrationPool();

  await applySchemaMigrations(pool, 'database', ['selcom-payments-migration.sql']);

  assert.ok(pool.statements.some(statement => statement.includes('CREATE TABLE IF NOT EXISTS professional_subscriptions')));
  assert.ok(pool.statements.some(statement => statement.includes('MODIFY COLUMN booking_id BIGINT UNSIGNED NULL')));
  assert.ok(pool.statements.some(statement => statement.includes("purpose ENUM('booking','subscription')")));
  assert.ok(pool.statements.some(statement => statement.includes('ADD CONSTRAINT fk_payment_subscription')));
  assert.ok(pool.statements.some(statement => statement.includes('ADD INDEX idx_payment_subscription')));
  assert.ok(pool.statements.some(statement => statement.startsWith('INSERT INTO schema_migrations')));
});

test('entitlement migration adds a grace end date, promotion ledger, and listing indexes', async () => {
  const pool = createMigrationPool();

  await applySchemaMigrations(pool, 'database', ['subscription-entitlements-migration.sql']);

  assert.ok(pool.statements.some(statement => statement.includes('ADD COLUMN grace_ends_at DATETIME NULL')));
  assert.ok(pool.statements.some(statement => statement.includes('CREATE INDEX idx_listings_owner_active_plan')));
  assert.ok(pool.statements.some(statement => statement.includes('CREATE INDEX idx_listings_agent_active_plan')));
  assert.ok(pool.statements.some(statement => statement.includes('CREATE TABLE IF NOT EXISTS listing_featured_promotions')));
  assert.ok(pool.statements.some(statement => statement.startsWith('INSERT INTO schema_migrations')));
});

test('subscription migration adds audience snapshots and seeds editable tenant and owner plans', async () => {
  const pool = createMigrationPool();

  await applySchemaMigrations(pool, 'database', ['subscription-audiences-migration.sql']);

  assert.ok(pool.statements.some((statement) => statement.includes("ENUM('tenants','agents','agencies','developers','owners')")));
  assert.ok(pool.statements.some((statement) => statement.includes('ADD COLUMN features_snapshot_json JSON NULL')));
  assert.ok(pool.statements.some((statement) => statement.includes("('tenant-free','Freemium','tenants'")));
  assert.ok(pool.statements.some((statement) => statement.includes("('owner-free','Freemium Owner','owners'")));
  assert.ok(pool.statements.some((statement) => statement.startsWith('INSERT INTO schema_migrations')));
});

test('professional Free plans are restored without overwriting existing plan configuration', async () => {
  const migration = await readFile(
    new URL('../database/professional-free-plans-repair-migration.sql', import.meta.url),
    'utf8',
  );
  const statements = [];
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
  };

  await applySchemaMigrations(
    pool,
    'database',
    ['professional-free-plans-repair-migration.sql'],
    async () => migration,
  );

  const seed = statements.find(statement => statement.includes('INSERT IGNORE INTO monetization_plans'));
  assert.ok(seed);
  assert.match(seed, /'owner-free-v2','Owner Free','owners'/);
  assert.match(seed, /'agent-free-v2','Agent Free','agents'/);
  assert.doesNotMatch(seed, /ON DUPLICATE KEY UPDATE/);
});

test('reputation migration separates property review status and agent review table changes', async () => {
  const pool = createMigrationPool();

  await applySchemaMigrations(pool, 'database', ['reputation-reviews-migration.sql']);

  assert.ok(pool.statements.some(statement => /^ALTER TABLE reviews[\r\n]MODIFY COLUMN status/.test(statement)));
  assert.ok(pool.statements.some(statement => statement.startsWith('CREATE TABLE IF NOT EXISTS agent_reviews')));
  assert.ok(pool.statements.some(statement => statement.startsWith('INSERT INTO schema_migrations')));
});

test('review comments migration preserves existing agent reviews and makes comments optional', async () => {
  const migration = await readFile(
    new URL('../database/review-comments-migration.sql', import.meta.url),
    'utf8',
  );
  const pool = createMigrationPool();

  await applySchemaMigrations(pool, 'database', ['review-comments-migration.sql'], async () => migration);

  assert.ok(pool.statements.some(statement => /ALTER TABLE agent_reviews\s+MODIFY COLUMN comment TEXT NULL/i.test(statement)));
  assert.doesNotMatch(migration, /\b(?:DROP|DELETE|TRUNCATE)\b/i);
  assert.ok(pool.statements.some(statement => statement.startsWith('INSERT INTO schema_migrations')));
});

test('rental bookings and push devices are included in startup migrations', async () => {
  const pool = createMigrationPool();

  await applySchemaMigrations(pool, 'database', [
    'long-term-rental-migration.sql',
    'push-notification-devices-migration.sql',
  ]);

  assert.ok(pool.statements.some(statement => statement.includes("'rental'")));
  assert.ok(pool.statements.some(statement => statement.includes('ADD COLUMN rental_period ENUM')));
  assert.ok(pool.statements.some(statement => statement.includes('CREATE TABLE IF NOT EXISTS notification_devices')));
});

test('username column migration keeps its unique index separate for TiDB compatibility', async () => {
  const statements = [];
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    }
  };

  await applySchemaMigrations(pool, 'database', ['admin-username-migration.sql']);
  assert.ok(statements.includes('ALTER TABLE users ADD COLUMN username VARCHAR(120) NULL'));
  assert.ok(statements.includes('CREATE UNIQUE INDEX uq_users_username ON users (username)'));
  assert.ok(statements.every(sql => !/ADD COLUMN username[^;]*UNIQUE/i.test(sql)));
});

test('TiDB retries the journey type change and index as separate operations', async () => {
  const statements = [];
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (/MODIFY COLUMN transaction_type/i.test(sql) && /ADD INDEX idx_listings_journey/i.test(sql)) {
        const error = new Error("Unsupported operate same column 'transaction_type'");
        error.code = 'ER_NOT_SUPPORTED_YET';
        throw error;
      }
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    }
  };
  const migration = `ALTER TABLE listings
    MODIFY COLUMN transaction_type ENUM('sale','rent','stay','both') NOT NULL DEFAULT 'stay',
    ADD INDEX idx_listings_journey (transaction_type, status, property_type_id, city);`;

  await applySchemaMigrations(pool, '.', ['journey.sql'], async () => migration);

  assert.ok(statements.includes(
    "ALTER TABLE listings MODIFY COLUMN transaction_type ENUM('sale','rent','stay','both') NOT NULL DEFAULT 'stay'"
  ));
  assert.ok(statements.includes(
    'CREATE INDEX idx_listings_journey ON listings (transaction_type, status, property_type_id, city)'
  ));
});

test('TiDB agent-profile migration retries dependent column additions separately', async () => {
  const statements = [];
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (/ALTER TABLE agent_profiles\s+ADD COLUMN specializations/i.test(sql)
        && /ADD COLUMN service_areas/i.test(sql)) {
        const error = new Error("Unknown column 'specializations' in 'agent_profiles'");
        error.code = 'ER_BAD_FIELD_ERROR';
        throw error;
      }
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return [[], []];
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    }
  };
  const migration = `ALTER TABLE agent_profiles
    ADD COLUMN specializations JSON NULL AFTER agency_name,
    ADD COLUMN service_areas JSON NULL AFTER specializations,
    ADD COLUMN business_id BIGINT UNSIGNED NULL AFTER service_areas;`;

  await applySchemaMigrations(pool, '.', ['agent-ecosystem.sql'], async () => migration);

  assert.ok(statements.includes('ALTER TABLE agent_profiles ADD COLUMN specializations JSON NULL AFTER agency_name'));
  assert.ok(statements.includes('ALTER TABLE agent_profiles ADD COLUMN service_areas JSON NULL AFTER specializations'));
  assert.ok(statements.includes('ALTER TABLE agent_profiles ADD COLUMN business_id BIGINT UNSIGNED NULL AFTER service_areas'));
  assert.equal(statements.some(sql => /ADD COLUMN service_areas.*ADD COLUMN business_id/s.test(sql)), false);
});

test('agent-profile repair migration completes partially applied columns and reuses an existing index', async () => {
  const statements = [];
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql, values = []) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (sql === 'ALTER TABLE agent_profiles ADD COLUMN specializations JSON NULL') {
        const error = new Error('Duplicate column');
        error.code = 'ER_DUP_FIELDNAME';
        throw error;
      }
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return values[1] === 'specializations' ? [[{ COLUMN_NAME: 'specializations' }], []] : [[], []];
      }
      if (sql === 'CREATE INDEX idx_agent_profiles_business ON agent_profiles (business_id)') {
        const error = new Error('Duplicate key name');
        error.code = 'ER_DUP_KEYNAME';
        throw error;
      }
      if (sql.includes('INFORMATION_SCHEMA.STATISTICS')) {
        return [[{ INDEX_NAME: 'idx_agent_profiles_business' }], []];
      }
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    }
  };

  await applySchemaMigrations(pool, 'database', ['agent-profile-columns-repair-migration.sql']);

  assert.ok(statements.includes('ALTER TABLE agent_profiles ADD COLUMN service_areas JSON NULL'));
  assert.ok(statements.includes('ALTER TABLE agent_profiles ADD COLUMN business_id BIGINT UNSIGNED NULL'));
  assert.equal(statements.some(sql => sql.includes('CREATE INDEX idx_agent_profiles_business')), false);
  assert.ok(statements.some(sql => sql.startsWith('INSERT INTO schema_migrations')));
});

test('TiDB retries category-detail columns sequentially after dependent-column failure', async () => {
  const statements = [];
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (/ALTER TABLE listings\s+ADD COLUMN category_details/i.test(sql)
        && /ADD COLUMN advertising_authorization/i.test(sql)) {
        const error = new Error("Unknown column 'category_details' in 'listings'");
        error.code = 'ER_BAD_FIELD_ERROR';
        throw error;
      }
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return [[], []];
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    }
  };
  const migration = `ALTER TABLE listings
    ADD COLUMN category_details JSON NULL AFTER commercial_use,
    ADD COLUMN advertising_authorization ENUM('owner','authorized_agent','agency','other') NULL AFTER category_details,
    ADD COLUMN authorization_notes VARCHAR(500) NULL AFTER advertising_authorization,
    ADD COLUMN authorization_attested_at DATETIME NULL AFTER authorization_notes;`;

  await applySchemaMigrations(pool, '.', ['listing-category-details.sql'], async () => migration);

  assert.ok(statements.includes('ALTER TABLE listings ADD COLUMN category_details JSON NULL AFTER commercial_use'));
  assert.ok(statements.includes("ALTER TABLE listings ADD COLUMN advertising_authorization ENUM('owner','authorized_agent','agency','other') NULL AFTER category_details"));
  assert.ok(statements.includes('ALTER TABLE listings ADD COLUMN authorization_notes VARCHAR(500) NULL AFTER advertising_authorization'));
  assert.ok(statements.includes('ALTER TABLE listings ADD COLUMN authorization_attested_at DATETIME NULL AFTER authorization_notes'));
});

test('category-detail repair migration safely skips columns already present in TiDB', async () => {
  const statements = [];
  const existingColumns = new Set(['category_details', 'authorization_notes']);
  const pool = {
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql, values = []) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (/^ALTER TABLE listings ADD COLUMN/.test(sql)) {
        const [, columnName] = sql.match(/ADD COLUMN (\w+)/i);
        if (existingColumns.has(columnName)) {
          const error = new Error('Duplicate column');
          error.code = 'ER_DUP_FIELDNAME';
          throw error;
        }
      }
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return existingColumns.has(values[1]) ? [[{ COLUMN_NAME: values[1] }], []] : [[], []];
      }
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    }
  };

  await applySchemaMigrations(pool, 'database', ['listing-category-details-repair-migration.sql']);

  assert.ok(statements.includes("ALTER TABLE listings ADD COLUMN advertising_authorization ENUM('owner','authorized_agent','agency','other') NULL"));
  assert.ok(statements.includes('ALTER TABLE listings ADD COLUMN authorization_attested_at DATETIME NULL'));
  assert.ok(statements.some(sql => sql.startsWith('INSERT INTO schema_migrations')));
});

test('schema migrations apply once and skip unchanged applied files', async () => {
  const pool = createMigrationPool();
  const load = async () => 'CREATE TABLE sample (id INT);\nALTER TABLE sample ADD COLUMN title VARCHAR(20);\n';

  await applySchemaMigrations(pool, '.', ['001.sql'], load);
  await applySchemaMigrations(pool, '.', ['001.sql'], load);

  assert.equal(pool.applied.size, 1);
  assert.equal(pool.statements.filter(sql => sql.startsWith('CREATE TABLE sample')).length, 1);
  assert.equal(pool.statements.filter(sql => sql.startsWith('ALTER TABLE sample')).length, 1);
});

test('schema migrations reject a changed applied migration', async () => {
  const pool = createMigrationPool();
  await applySchemaMigrations(pool, '.', ['001.sql'], async () => 'CREATE TABLE sample (id INT);');

  await assert.rejects(
    applySchemaMigrations(pool, '.', ['001.sql'], async () => 'CREATE TABLE sample (id BIGINT);'),
    /Applied database migration was modified: 001\.sql/
  );
});

test('failed schema migrations are not recorded as applied', async () => {
  const statement = 'ALTER TABLE sample ADD COLUMN title VARCHAR(20)';
  const pool = createMigrationPool({ failOn: statement });

  await assert.rejects(
    applySchemaMigrations(pool, '.', ['001.sql'], async () => `${statement};`),
    /Migration failed/
  );
  assert.equal(pool.applied.size, 0);
});

test('duplicate columns are skipped only when every requested column exists', async () => {
  const statements = [];
  const pool = {
    statements,
    async execute(sql, values = []) {
      statements.push(sql);
      if (sql.startsWith('INSERT INTO schema_migrations')) return [{ affectedRows: 1 }, []];
      return [{ affectedRows: 1 }, []];
    },
    async query(sql, values = []) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return values[1] === 'district' ? [[{ COLUMN_NAME: 'district' }], []] : [[], []];
      }
      if (sql.startsWith('ALTER TABLE listings')) {
        const error = new Error('Duplicate column');
        error.code = 'ER_DUP_FIELDNAME';
        throw error;
      }
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    }
  };

  await assert.rejects(
    applySchemaMigrations(
      pool,
      '.',
      ['partial.sql'],
      async () => 'ALTER TABLE listings ADD COLUMN district VARCHAR(100), ADD COLUMN ward VARCHAR(100);'
    ),
    /partially applied/
  );
  assert.equal(statements.some(sql => sql.startsWith('INSERT INTO schema_migrations')), false);
});

test('an already-existing single column is confirmed through schema metadata', async () => {
  const pool = {
    applied: new Map(),
    async execute(sql, values = []) {
      if (sql.startsWith('INSERT INTO schema_migrations')) this.applied.set(values[0], values[1]);
      return [{ affectedRows: 1 }, []];
    },
    async query(sql, values = []) {
      if (sql.startsWith('SELECT checksum FROM schema_migrations')) return [[], []];
      if (sql.startsWith('ALTER TABLE listings')) {
        const error = new Error('Duplicate column');
        error.code = 'ER_DUP_FIELDNAME';
        throw error;
      }
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return [[{ COLUMN_NAME: values[1] }], []];
      return [{ affectedRows: 1 }, []];
    }
  };

  await applySchemaMigrations(pool, '.', ['existing.sql'], async () => (
    'ALTER TABLE listings ADD COLUMN district VARCHAR(100);'
  ));
  assert.equal(pool.applied.size, 1);
});
