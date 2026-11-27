// src/middleware/requestLogger.js
// Logs incoming requests and outgoing responses with timing and correlation ID.
// Sensitive fields (body content) are intentionally not logged.
import logger from '../utils/logger.js';

export function requestLogger(req, res, next) {
  const start = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - start;
    logger.info('HTTP request', {
      correlationId: req.correlationId,
      method: req.method,
      path: req.path,
      statusCode: res.statusCode,
      durationMs: duration,
    });
  });

  next();
}
