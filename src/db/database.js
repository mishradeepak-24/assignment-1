// src/db/database.js
// Singleton SQLite database connection using Node.js built-in node:sqlite
// Requires Node.js >= 22.5.0 (no native compilation or external packages needed)
import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import { fileURLToPath } from 'url';
import { mkdirSync } from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Allow overriding DB path via environment variable (useful for tests)
const DB_PATH = process.env.DB_PATH ||
  path.resolve(__dirname, '..', '..', 'data', 'messaging.db');

// Ensure the data directory exists (not needed for :memory:)
if (DB_PATH !== ':memory:') {
  mkdirSync(path.dirname(DB_PATH), { recursive: true });
}

let _db = null;

/**
 * Returns the singleton DatabaseSync instance.
 * Uses WAL mode for better concurrent read performance.
 */
export function getDb() {
  if (!_db) {
    _db = new DatabaseSync(DB_PATH);
    _db.exec("PRAGMA journal_mode = WAL");
    _db.exec("PRAGMA foreign_keys = ON");
  }
  return _db;
}

/**
 * Closes and nullifies the singleton. Primarily used in tests.
 */
export function closeDb() {
  if (_db) {
    _db.close();
    _db = null;
  }
}
