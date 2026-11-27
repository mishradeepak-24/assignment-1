// src/routes/health.js
// GET /health — service health check with optional DB connectivity probe.
// Never exposes connection strings or secrets in the response.

import { Router } from 'express';
import { getDb } from '../db/database.js';
import logger from '../utils/logger.js';

const router = Router();

router.get('/', (req, res) => {
  const checks = {
    service: 'ok',
    database: 'unknown',
  };

  let dbStatus = 'ok';
  try {
    const db = getDb();
    // Simple query to verify connectivity without exposing schema details
    db.prepare('SELECT 1').get();
  } catch (err) {
    dbStatus = 'error';
    logger.error('Health check: database connectivity failure', {
      correlationId: req.correlationId,
      error: err.message,
    });
  }

  checks.database = dbStatus;

  const allOk = Object.values(checks).every((v) => v === 'ok');
  const statusCode = allOk ? 200 : 503;

  res.status(statusCode).json({
    status: allOk ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    checks,
  });
});

export default router;
