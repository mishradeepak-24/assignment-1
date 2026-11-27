// src/utils/idGen.js
// Deterministic-prefix ID generators for messages and correlations.
import { randomUUID } from 'crypto';

/** Generates a msg-prefixed message ID, e.g. msg-550e8400-e29b-... */
export function generateMessageId() {
  return `msg-${randomUUID()}`;
}

/** Generates a correlation ID for request tracing */
export function generateCorrelationId() {
  return randomUUID();
}
