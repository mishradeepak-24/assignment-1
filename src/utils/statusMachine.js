// src/utils/statusMachine.js
// Defines the valid message status values and allowed forward-only transitions.
//
// STATUS TRANSITION RULES
// =======================
// Valid statuses (in ascending severity order):
//   QUEUED → SENT → DELIVERED → READ
//                └→ FAILED (terminal, can be set from any non-terminal status)
//
// Rules:
// 1. Each status has a numeric rank. A webhook event may only advance the
//    status to a higher rank — never backwards.
// 2. FAILED is a terminal state; no further transitions are allowed from it.
// 3. QUEUED is the initial state set by the platform (not a webhook status).
//
// Out-of-order handling:
// - If an event arrives with a status whose rank is <= the current rank,
//   the event is recorded with applied=false (idempotent receipt) but the
//   message status is NOT changed. This avoids READ → SENT regressions.
// - If the current status is FAILED, all subsequent events are stored but not applied.

export const STATUS = {
  QUEUED: 'QUEUED',
  SENT: 'SENT',
  DELIVERED: 'DELIVERED',
  READ: 'READ',
  FAILED: 'FAILED',
};

// Numeric rank — higher = more advanced in lifecycle
export const STATUS_RANK = {
  QUEUED: 0,
  SENT: 1,
  DELIVERED: 2,
  READ: 3,
  FAILED: 4,
};

// Webhook-valid statuses (providers cannot set QUEUED)
export const WEBHOOK_STATUSES = new Set([
  STATUS.SENT,
  STATUS.DELIVERED,
  STATUS.READ,
  STATUS.FAILED,
]);

/**
 * Determines whether transitioning from currentStatus → newStatus is valid.
 * Returns true if the message should be updated, false if the event is stale/redundant.
 *
 * FAILED is treated as rank 4 (highest) so once a message is FAILED,
 * no other event can overwrite it. However, FAILED can be reached from any
 * non-QUEUED status.
 */
export function canTransition(currentStatus, newStatus) {
  // Cannot transition to the same status (idempotent but no-op for the message)
  if (currentStatus === newStatus) return false;

  // If current is already FAILED or READ (terminal/max), block all further changes
  // except we allow FAILED to be set from SENT/DELIVERED (not from READ in business terms,
  // but the spec doesn't restrict FAILED transitions, so we allow it from any non-FAILED)
  if (currentStatus === STATUS.FAILED) return false;

  const currentRank = STATUS_RANK[currentStatus] ?? -1;
  const newRank = STATUS_RANK[newStatus] ?? -1;

  // Only allow forward progression
  return newRank > currentRank;
}

/**
 * Returns the timestamp field name for a given status.
 */
export function timestampFieldFor(status) {
  const map = {
    [STATUS.QUEUED]: 'queued_at',
    [STATUS.SENT]: 'sent_at',
    [STATUS.DELIVERED]: 'delivered_at',
    [STATUS.READ]: 'read_at',
    [STATUS.FAILED]: 'failed_at',
  };
  return map[status] || null;
}
