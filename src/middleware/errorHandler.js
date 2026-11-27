// src/middleware/errorHandler.js
// Centralised error handler — returns consistent JSON error shapes.
// Never exposes stack traces or internal details in production.
import logger from '../utils/logger.js';

export function errorHandler(err, req, res, _next) {
  const correlationId = req.correlationId;

  // Log the full error internally (stack included)
  logger.error('Unhandled error', {
    correlationId,
    message: err.message,
    stack: process.env.NODE_ENV !== 'production' ? err.stack : undefined,
  });

  const status = err.status || err.statusCode || 500;
  const isClientError = status >= 400 && status < 500;

  res.status(status).json({
    success: false,
    error: {
      code: err.code || (isClientError ? 'CLIENT_ERROR' : 'INTERNAL_ERROR'),
      message: isClientError
        ? err.message
        : 'An unexpected error occurred. Please try again.',
      correlationId,
    },
  });
}
