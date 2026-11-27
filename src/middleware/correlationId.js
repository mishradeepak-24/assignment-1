// src/middleware/correlationId.js
// Attaches a correlation ID to every request for end-to-end tracing.
// Reads X-Correlation-ID from incoming headers or generates a new one.
import { generateCorrelationId } from '../utils/idGen.js';

export function correlationIdMiddleware(req, res, next) {
  const correlationId =
    req.headers['x-correlation-id'] || generateCorrelationId();
  req.correlationId = correlationId;
  res.setHeader('X-Correlation-ID', correlationId);
  next();
}
