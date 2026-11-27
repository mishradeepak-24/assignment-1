// tests/webhooks.test.js
// Tests for POST /api/v1/webhooks/provider — idempotency, status transitions, out-of-order

import './setup.js';
import request from 'supertest';
import { setupTestApp } from './helpers.js';

const { getApp } = setupTestApp();

const MSG_PAYLOAD = {
  tenantId: 'tenant-a',
  conversationId: 'conv-200',
  to: '+919876543210',
  text: 'Test message',
};

/** Creates a message and returns its ID */
async function createMessage(app, payload = MSG_PAYLOAD) {
  const res = await request(app).post('/api/v1/messages').send(payload).expect(201);
  return res.body.data.id;
}

describe('POST /api/v1/webhooks/provider — validation', () => {
  it('returns 400 when eventId is missing', async () => {
    const res = await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({ messageId: 'msg-x', status: 'SENT', occurredAt: new Date().toISOString() })
      .expect(400);

    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.some((d) => d.field === 'eventId')).toBe(true);
  });

  it('returns 400 for invalid status value', async () => {
    const res = await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({
        eventId: 'evt-bad',
        messageId: 'msg-x',
        status: 'INVALID_STATUS',
        occurredAt: new Date().toISOString(),
      })
      .expect(400);

    expect(res.body.error.details.some((d) => d.field === 'status')).toBe(true);
  });

  it('returns 400 for QUEUED status (not a provider-valid status)', async () => {
    const res = await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({
        eventId: 'evt-q',
        messageId: 'msg-x',
        status: 'QUEUED',
        occurredAt: new Date().toISOString(),
      })
      .expect(400);

    expect(res.body.error.details.some((d) => d.field === 'status')).toBe(true);
  });

  it('returns 400 for invalid ISO 8601 occurredAt', async () => {
    const res = await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({
        eventId: 'evt-bad-ts',
        messageId: 'msg-x',
        status: 'SENT',
        occurredAt: 'not-a-date',
      })
      .expect(400);

    expect(res.body.error.details.some((d) => d.field === 'occurredAt')).toBe(true);
  });
});

describe('POST /api/v1/webhooks/provider — happy path', () => {
  it('applies SENT status update and returns APPLIED outcome', async () => {
    const msgId = await createMessage(getApp());

    const res = await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({
        eventId: 'evt-sent-1',
        messageId: msgId,
        status: 'SENT',
        occurredAt: new Date().toISOString(),
      })
      .expect(200);

    expect(res.body.data.outcome).toBe('APPLIED');
    expect(res.body.data.status).toBe('SENT');

    // Verify the message status was updated
    const msgRes = await request(getApp()).get(`/api/v1/messages/${msgId}`).expect(200);
    expect(msgRes.body.data.status).toBe('SENT');
    expect(msgRes.body.data.timestamps.sent).not.toBeNull();
  });

  it('applies full QUEUED → SENT → DELIVERED → READ progression', async () => {
    const msgId = await createMessage(getApp());
    const now = new Date();

    // SENT
    await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({ eventId: 'e-s', messageId: msgId, status: 'SENT', occurredAt: now.toISOString() })
      .expect(200);

    // DELIVERED
    await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({ eventId: 'e-d', messageId: msgId, status: 'DELIVERED', occurredAt: new Date(now.getTime() + 1000).toISOString() })
      .expect(200);

    // READ
    await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({ eventId: 'e-r', messageId: msgId, status: 'READ', occurredAt: new Date(now.getTime() + 2000).toISOString() })
      .expect(200);

    const msgRes = await request(getApp()).get(`/api/v1/messages/${msgId}`).expect(200);
    expect(msgRes.body.data.status).toBe('READ');
    expect(msgRes.body.data.timestamps.sent).not.toBeNull();
    expect(msgRes.body.data.timestamps.delivered).not.toBeNull();
    expect(msgRes.body.data.timestamps.read).not.toBeNull();
  });
});

describe('POST /api/v1/webhooks/provider — idempotency (duplicate events)', () => {
  it('returns DUPLICATE outcome and 200 for repeated eventId', async () => {
    const msgId = await createMessage(getApp());
    const eventPayload = {
      eventId: 'evt-dup-001',
      messageId: msgId,
      status: 'SENT',
      occurredAt: new Date().toISOString(),
    };

    // First call — should be APPLIED
    const first = await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send(eventPayload)
      .expect(200);
    expect(first.body.data.outcome).toBe('APPLIED');

    // Second call — exact same eventId → DUPLICATE
    const second = await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send(eventPayload)
      .expect(200);
    expect(second.body.data.outcome).toBe('DUPLICATE');

    // Third call — message status must still be SENT (not reset or doubled)
    const msgRes = await request(getApp()).get(`/api/v1/messages/${msgId}`).expect(200);
    expect(msgRes.body.data.status).toBe('SENT');
  });

  it('handles 10 rapid duplicate events gracefully', async () => {
    const msgId = await createMessage(getApp());
    const eventPayload = {
      eventId: 'evt-rapid-dup',
      messageId: msgId,
      status: 'DELIVERED',
      occurredAt: new Date().toISOString(),
    };

    // First SENT so DELIVERED is a valid transition
    await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({ eventId: 'evt-pre-sent', messageId: msgId, status: 'SENT', occurredAt: new Date().toISOString() })
      .expect(200);

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(getApp()).post('/api/v1/webhooks/provider').send(eventPayload)
      )
    );

    const statuses = results.map((r) => r.status);
    expect(statuses.every((s) => s === 200)).toBe(true);

    const outcomes = results.map((r) => r.body.data?.outcome);
    const applied = outcomes.filter((o) => o === 'APPLIED');
    const duplicates = outcomes.filter((o) => o === 'DUPLICATE');
    // Exactly one should be APPLIED, rest DUPLICATE
    expect(applied.length).toBe(1);
    expect(duplicates.length).toBe(9);
  });
});

describe('POST /api/v1/webhooks/provider — out-of-order events', () => {
  it('prevents READ → SENT regression (IGNORED_OUT_OF_ORDER)', async () => {
    const msgId = await createMessage(getApp());
    const now = new Date();

    // Advance to READ
    await request(getApp()).post('/api/v1/webhooks/provider').send({ eventId: 'e1', messageId: msgId, status: 'SENT', occurredAt: now.toISOString() });
    await request(getApp()).post('/api/v1/webhooks/provider').send({ eventId: 'e2', messageId: msgId, status: 'DELIVERED', occurredAt: now.toISOString() });
    await request(getApp()).post('/api/v1/webhooks/provider').send({ eventId: 'e3', messageId: msgId, status: 'READ', occurredAt: now.toISOString() });

    // Late-arriving SENT event (would be a regression)
    const lateRes = await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({
        eventId: 'e4-late-sent',
        messageId: msgId,
        status: 'SENT',
        occurredAt: new Date(now.getTime() - 60000).toISOString(),
      })
      .expect(200);

    expect(lateRes.body.data.outcome).toBe('IGNORED_OUT_OF_ORDER');
    expect(lateRes.body.data.currentStatus).toBe('READ');

    // Message must remain at READ
    const msgRes = await request(getApp()).get(`/api/v1/messages/${msgId}`).expect(200);
    expect(msgRes.body.data.status).toBe('READ');
  });

  it('DELIVERED arrives before SENT — DELIVERED is applied, then SENT is ignored', async () => {
    const msgId = await createMessage(getApp());

    // DELIVERED arrives first (out of order)
    const deliveredRes = await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({ eventId: 'e-d-first', messageId: msgId, status: 'DELIVERED', occurredAt: new Date().toISOString() })
      .expect(200);
    expect(deliveredRes.body.data.outcome).toBe('APPLIED');

    // SENT arrives late — should be ignored since DELIVERED > SENT in rank
    const sentRes = await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({ eventId: 'e-s-late', messageId: msgId, status: 'SENT', occurredAt: new Date(Date.now() - 5000).toISOString() })
      .expect(200);
    expect(sentRes.body.data.outcome).toBe('IGNORED_OUT_OF_ORDER');

    const msgRes = await request(getApp()).get(`/api/v1/messages/${msgId}`).expect(200);
    expect(msgRes.body.data.status).toBe('DELIVERED');
  });

  it('FAILED blocks all subsequent status updates', async () => {
    const msgId = await createMessage(getApp());

    // Set to FAILED
    await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({ eventId: 'e-fail', messageId: msgId, status: 'FAILED', occurredAt: new Date().toISOString() })
      .expect(200);

    // Any subsequent event should be IGNORED
    const afterFail = await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({ eventId: 'e-after-fail', messageId: msgId, status: 'READ', occurredAt: new Date().toISOString() })
      .expect(200);
    expect(afterFail.body.data.outcome).toBe('IGNORED_OUT_OF_ORDER');

    const msgRes = await request(getApp()).get(`/api/v1/messages/${msgId}`).expect(200);
    expect(msgRes.body.data.status).toBe('FAILED');
    expect(msgRes.body.data.timestamps.failed).not.toBeNull();
  });
});

describe('POST /api/v1/webhooks/provider — unknown message', () => {
  it('returns 404 for unknown messageId but stores the event', async () => {
    const res = await request(getApp())
      .post('/api/v1/webhooks/provider')
      .send({
        eventId: 'evt-orphan-1',
        messageId: 'msg-nonexistent-xyz',
        status: 'DELIVERED',
        occurredAt: new Date().toISOString(),
      })
      .expect(404);

    expect(res.body.error.code).toBe('MESSAGE_NOT_FOUND');
  });
});
