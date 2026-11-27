// tests/helpers.js
// Shared test helpers: app factory + DB reset between tests.
import { createApp } from '../src/app.js';
import { getDb, closeDb } from '../src/db/database.js';
import { runMigrations } from '../src/db/migrate.js';

/**
 * Creates a fresh app instance with a clean database for each test suite.
 * Call in beforeAll; call teardown in afterAll.
 */
export function setupTestApp() {
  let app;

  beforeAll(() => {
    // Fresh in-memory DB per test file (DB_PATH=':memory:' set in setup.js)
    // Close any existing singleton before re-creating
    closeDb();
    const db = getDb();
    runMigrations(db);
    app = createApp();
  });

  afterAll(() => {
    closeDb();
  });

  // Clear all data between tests for isolation
  beforeEach(() => {
    const db = getDb();
    db.exec('DELETE FROM webhook_events; DELETE FROM messages;');
  });

  return { getApp: () => app };
}
