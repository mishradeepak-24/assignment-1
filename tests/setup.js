// tests/setup.js
// Shared test setup: creates an in-memory SQLite DB and runs migrations.
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Use an in-memory SQLite database for all tests
process.env.DB_PATH = ':memory:';
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error'; // Suppress logs during tests
