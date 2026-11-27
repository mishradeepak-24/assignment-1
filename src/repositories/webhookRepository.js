// src/repositories/webhookRepository.js
// All database interactions for webhook_events.
// Core processWebhookEvent uses a single ATOMIC transaction to:
//   1. Check duplicate eventId (idempotency)
//   2. Persist the event BEFORE any business logic (durability)
//   3. Fetch the target message
//   4. Validate status transition
//   5. Apply status update and mark event applied
//
// Uses node:sqlite built-in (Node.js >= 22.5.0).

import { getDb } from '../db/database.js';
import { canTransition } from '../utils/statusMachine.js';
import { updateMessageStatus } from './messageRepository.js';
import logger from '../utils/logger.js';

/**
 * Processes a webhook event atomically.
 *
 * @returns {{ outcome, message }}
 *   outcome: 'DUPLICATE' | 'APPLIED' | 'IGNORED_OUT_OF_ORDER' | 'MESSAGE_NOT_FOUND'
 */
export function processWebhookEvent({ eventId, messageId, status, occurredAt }) {
  const db = getDb();
  const receivedAt = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    // --- Step 1: Idempotency check ---
    const existing = db
      .prepare('SELECT event_id, applied FROM webhook_events WHERE event_id = ?')
      .get(eventId);

    if (existing) {
      db.exec('ROLLBACK');
      logger.info('Duplicate webhook event received — ignoring', { eventId, messageId });
      return { outcome: 'DUPLICATE', message: null };
    }

    // --- Step 2: Persist the event BEFORE any business logic ---
    // applied=0 initially; updated to 1 if we successfully apply it.
    db.prepare(`
      INSERT INTO webhook_events (event_id, message_id, status, occurred_at, received_at, applied)
      VALUES (?, ?, ?, ?, ?, 0)
    `).run(eventId, messageId, status, occurredAt, receivedAt);

    // --- Step 3: Fetch the message ---
    const msgRow = db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);

    if (!msgRow) {
      // Event is stored (applied=0) for audit; commit the event record
      db.exec('COMMIT');
      logger.warn('Webhook event for unknown message ID', { eventId, messageId });
      return { outcome: 'MESSAGE_NOT_FOUND', message: null };
    }

    // --- Step 4: Check status transition validity ---
    const currentStatus = msgRow.status;
    const shouldApply = canTransition(currentStatus, status);

    if (!shouldApply) {
      db.exec('COMMIT'); // Event stored with applied=0
      logger.info('Out-of-order or redundant webhook event — stored but not applied', {
        eventId,
        messageId,
        currentStatus,
        incomingStatus: status,
      });
      return { outcome: 'IGNORED_OUT_OF_ORDER', message: msgRow };
    }

    // --- Step 5: Apply the status update ---
    const updatedMsg = updateMessageStatus(db, { messageId, newStatus: status, occurredAt });

    // Mark the event as applied
    db.prepare('UPDATE webhook_events SET applied = 1 WHERE event_id = ?').run(eventId);

    db.exec('COMMIT');

    logger.info('Webhook event applied', {
      eventId,
      messageId,
      previousStatus: currentStatus,
      newStatus: status,
    });

    return { outcome: 'APPLIED', message: updatedMsg };

  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/**
 * Retrieves all webhook events for a given message (audit/debugging).
 */
export function getEventsByMessageId(messageId) {
  const db = getDb();
  return db
    .prepare('SELECT * FROM webhook_events WHERE message_id = ? ORDER BY occurred_at ASC')
    .all(messageId);
}
