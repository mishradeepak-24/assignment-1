// src/index.js
// Entry point: runs migrations then starts the HTTP server.
import { getDb } from './db/database.js';
import { runMigrations } from './db/migrate.js';
import { createApp } from './app.js';
import logger from './utils/logger.js';

const PORT = process.env.PORT || 3000;

async function main() {
  try {
    // Run migrations synchronously before accepting requests
    const db = getDb();
    runMigrations(db);

    const app = createApp();

    app.listen(PORT, () => {
      logger.info(`Messaging platform started`, { port: PORT, env: process.env.NODE_ENV || 'development' });
      logger.info(`Health:    http://localhost:${PORT}/health`);
      logger.info(`Messages:  http://localhost:${PORT}/api/v1/messages`);
      logger.info(`Webhooks:  http://localhost:${PORT}/api/v1/webhooks/provider`);
    });
  } catch (err) {
    logger.error('Failed to start server', { error: err.message, stack: err.stack });
    process.exit(1);
  }
}

main();
