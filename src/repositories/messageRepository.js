// src/repositories/messageRepository.js
// All database interactions for the messages table.
// Uses node:sqlite (Node.js built-in) — synchronous API, explicit transactions.
import { getDb } from '../db/database.js';
import { STATUS, timestampFieldFor } from '../utils/statusMachine.js';

/**
 * Formats a raw DB row into the public message shape.
 * node:sqlite returns null-prototype objects; convert to plain objects.
 */
function formatMessage(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenantId: row.tenant_id,
    conversationId: row.conversation_id,
    to: row.to,
    text: row.text,
    status: row.status,
    timestamps: {
      created: row.created_at,
      updated: row.updated_at,
      queued: row.queued_at || null,
      sent: row.sent_at || null,
      delivered: row.delivered_at || null,
      read: row.read_at || null,
      failed: row.failed_at || null,
    },
  };
}

/**
 * Inserts a new message record. Returns the formatted message object.
 */
export function createMessage({ id, tenantId, conversationId, to, text }) {
  const db = getDb();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO messages (id, tenant_id, conversation_id, "to", text, status, created_at, updated_at, queued_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, tenantId, conversationId, to, text, STATUS.QUEUED, now, now, now);

  return formatMessage(db.prepare('SELECT * FROM messages WHERE id = ?').get(id));
}

/**
 * Fetches a single message by ID. Returns null if not found.
 */
export function getMessageById(id) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
  return formatMessage(row);
}

/**
 * Fetches a single message by ID scoped to a tenant.
 */
export function getMessageByIdAndTenant(id, tenantId) {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM messages WHERE id = ? AND tenant_id = ?')
    .get(id, tenantId);
  return formatMessage(row);
}

/**
 * Fetches paginated messages for a conversation.
 *
 * Pagination strategy: cursor-based using (created_at, id) composite key.
 * Cursor is base64-encoded JSON: { created_at, id }
 * This gives stable ordering even when multiple messages share the same timestamp.
 */
export function getConversationMessages({ tenantId, conversationId, limit, cursor }) {
  const db = getDb();
  const pageSize = Math.min(Math.max(parseInt(limit) || 20, 1), 100);

  let rows;

  if (cursor) {
    let decoded;
    try {
      decoded = JSON.parse(Buffer.from(cursor, 'base64').toString('utf8'));
      if (!decoded.created_at || !decoded.id) throw new Error('missing fields');
    } catch {
      throw Object.assign(new Error('Invalid cursor format'), { status: 400, code: 'INVALID_CURSOR' });
    }

    rows = db.prepare(`
      SELECT * FROM messages
      WHERE tenant_id = ?
        AND conversation_id = ?
        AND (created_at > ? OR (created_at = ? AND id > ?))
      ORDER BY created_at ASC, id ASC
      LIMIT ?
    `).all(tenantId, conversationId, decoded.created_at, decoded.created_at, decoded.id, pageSize + 1);
  } else {
    rows = db.prepare(`
      SELECT * FROM messages
      WHERE tenant_id = ?
        AND conversation_id = ?
      ORDER BY created_at ASC, id ASC
      LIMIT ?
    `).all(tenantId, conversationId, pageSize + 1);
  }

  const hasMore = rows.length > pageSize;
  const pageRows = hasMore ? rows.slice(0, pageSize) : rows;

  let nextCursor = null;
  if (hasMore) {
    const last = pageRows[pageRows.length - 1];
    nextCursor = Buffer.from(
      JSON.stringify({ created_at: last.created_at, id: last.id })
    ).toString('base64');
  }

  return {
    messages: pageRows.map(formatMessage),
    nextCursor,
  };
}

/**
 * Updates message status and the corresponding timestamp field.
 * Called within the webhook transaction in webhookRepository.
 * db is passed in so we share the same connection/transaction context.
 */
export function updateMessageStatus(db, { messageId, newStatus, occurredAt }) {
  const tsField = timestampFieldFor(newStatus);
  const now = new Date().toISOString();

  if (tsField) {
    db.prepare(`
      UPDATE messages
      SET status = ?, ${tsField} = ?, updated_at = ?
      WHERE id = ?
    `).run(newStatus, occurredAt, now, messageId);
  } else {
    db.prepare(`
      UPDATE messages SET status = ?, updated_at = ? WHERE id = ?
    `).run(newStatus, now, messageId);
  }

  return db.prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
}
