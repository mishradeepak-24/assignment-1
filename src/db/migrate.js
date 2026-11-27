// src/db/migrate.js
// Runs idempotent schema migrations in order.
// Each migration is wrapped in a BEGIN/COMMIT transaction; already-applied ones are skipped.
// Uses node:sqlite (Node.js built-in >= 22.5.0).

import { getDb } from './database.js';
import logger from '../utils/logger.js';

const MIGRATIONS = [
  {
    version: 1,
    name: 'create_schema_migrations_table',
    sql: `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version     INTEGER PRIMARY KEY,
        name        TEXT NOT NULL,
        applied_at  TEXT NOT NULL
      );
    `,
  },
  {
    version: 2,
    name: 'create_messages_table',
    sql: `
      CREATE TABLE IF NOT EXISTS messages (
        id              TEXT PRIMARY KEY,
        tenant_id       TEXT NOT NULL,
        conversation_id TEXT NOT NULL,
        "to"            TEXT NOT NULL,
        text            TEXT NOT NULL,
        status          TEXT NOT NULL DEFAULT 'QUEUED',
        created_at      TEXT NOT NULL,
        updated_at      TEXT NOT NULL,
        queued_at       TEXT,
        sent_at         TEXT,
        delivered_at    TEXT,
        read_at         TEXT,
        failed_at       TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_messages_conversation
        ON messages (tenant_id, conversation_id, created_at);

      CREATE INDEX IF NOT EXISTS idx_messages_tenant
        ON messages (tenant_id);
    `,
  },
  {
    version: 3,
    name: 'create_webhook_events_table',
    sql: `
      CREATE TABLE IF NOT EXISTS webhook_events (
        event_id    TEXT PRIMARY KEY,
        message_id  TEXT NOT NULL,
        status      TEXT NOT NULL,
        occurred_at TEXT NOT NULL,
        received_at TEXT NOT NULL,
        applied     INTEGER NOT NULL DEFAULT 1
      );

      CREATE INDEX IF NOT EXISTS idx_webhook_message
        ON webhook_events (message_id);
    `,
  },
];

export function runMigrations(db) {
  // Bootstrap: ensure the migrations table itself exists
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version     INTEGER PRIMARY KEY,
      name        TEXT NOT NULL,
      applied_at  TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all();
  const applied = new Set(appliedRows.map((r) => r.version));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) {
      logger.debug(`Migration ${migration.version} (${migration.name}) already applied — skipping`);
      continue;
    }

    logger.info(`Applying migration ${migration.version}: ${migration.name}`);
    db.exec('BEGIN');
    try {
      db.exec(migration.sql);
      db.prepare(
        'INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
      ).run(migration.version, migration.name, new Date().toISOString());
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    logger.info(`Migration ${migration.version} applied successfully`);
  }
}

// Allow running directly:  node src/db/migrate.js
if (process.argv[1] && process.argv[1].endsWith('migrate.js')) {
  const db = getDb();
  runMigrations(db);
  logger.info('All migrations complete');
}
