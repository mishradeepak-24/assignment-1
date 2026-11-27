// tests/messages.test.js
// Tests for POST /api/v1/messages and GET /api/v1/messages/:messageId

import './setup.js';
import request from 'supertest';
import { setupTestApp } from './helpers.js';

const { getApp } = setupTestApp();

const VALID_PAYLOAD = {
  tenantId: 'tenant-a',
  conversationId: 'conv-100',
  to: '+919876543210',
  text: 'Your Order has shipped',
};

describe('POST /api/v1/messages', () => {
  it('creates a message and returns 201 with correct shape', async () => {
    const res = await request(getApp())
      .post('/api/v1/messages')
      .send(VALID_PAYLOAD)
      .expect(201);

    expect(res.body.success).toBe(true);
    const msg = res.body.data;
    expect(msg.id).toMatch(/^msg-/);
    expect(msg.tenantId).toBe(VALID_PAYLOAD.tenantId);
    expect(msg.conversationId).toBe(VALID_PAYLOAD.conversationId);
    expect(msg.to).toBe(VALID_PAYLOAD.to);
    expect(msg.text).toBe(VALID_PAYLOAD.text);
    expect(msg.status).toBe('QUEUED');
    expect(msg.timestamps.created).toBeTruthy();
    expect(msg.timestamps.queued).toBeTruthy();
    expect(msg.timestamps.sent).toBeNull();
  });

  it('returns 400 when tenantId is missing', async () => {
    const { tenantId: _, ...payload } = VALID_PAYLOAD;
    const res = await request(getApp())
      .post('/api/v1/messages')
      .send(payload)
      .expect(400);

    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.some((d) => d.field === 'tenantId')).toBe(true);
  });

  it('returns 400 when conversationId is missing', async () => {
    const { conversationId: _, ...payload } = VALID_PAYLOAD;
    const res = await request(getApp())
      .post('/api/v1/messages')
      .send(payload)
      .expect(400);

    expect(res.body.error.details.some((d) => d.field === 'conversationId')).toBe(true);
  });

  it('returns 400 for invalid E.164 phone number', async () => {
    const res = await request(getApp())
      .post('/api/v1/messages')
      .send({ ...VALID_PAYLOAD, to: '9876543210' }) // missing leading +
      .expect(400);

    expect(res.body.error.details.some((d) => d.field === 'to')).toBe(true);
  });

  it('returns 400 when text exceeds 4096 characters', async () => {
    const res = await request(getApp())
      .post('/api/v1/messages')
      .send({ ...VALID_PAYLOAD, text: 'x'.repeat(4097) })
      .expect(400);

    expect(res.body.error.details.some((d) => d.field === 'text')).toBe(true);
  });

  it('returns 400 when text is empty', async () => {
    const res = await request(getApp())
      .post('/api/v1/messages')
      .send({ ...VALID_PAYLOAD, text: '' })
      .expect(400);

    expect(res.body.error.details.some((d) => d.field === 'text')).toBe(true);
  });

  it('returns 400 when all required fields are missing', async () => {
    const res = await request(getApp())
      .post('/api/v1/messages')
      .send({})
      .expect(400);

    expect(res.body.error.details.length).toBeGreaterThanOrEqual(4);
  });
});

describe('GET /api/v1/messages/:messageId', () => {
  it('retrieves an existing message', async () => {
    const createRes = await request(getApp())
      .post('/api/v1/messages')
      .send(VALID_PAYLOAD)
      .expect(201);

    const msgId = createRes.body.data.id;

    const getRes = await request(getApp())
      .get(`/api/v1/messages/${msgId}`)
      .expect(200);

    expect(getRes.body.success).toBe(true);
    expect(getRes.body.data.id).toBe(msgId);
    expect(getRes.body.data.status).toBe('QUEUED');
  });

  it('returns 404 for a non-existent message', async () => {
    const res = await request(getApp())
      .get('/api/v1/messages/msg-does-not-exist')
      .expect(404);

    expect(res.body.error.code).toBe('MESSAGE_NOT_FOUND');
  });

  it('enforces tenant isolation — returns 404 for wrong tenant', async () => {
    const createRes = await request(getApp())
      .post('/api/v1/messages')
      .send(VALID_PAYLOAD)
      .expect(201);

    const msgId = createRes.body.data.id;

    // Different tenant cannot see this message
    const getRes = await request(getApp())
      .get(`/api/v1/messages/${msgId}`)
      .set('x-tenant-id', 'tenant-b')
      .expect(404);

    expect(getRes.body.error.code).toBe('MESSAGE_NOT_FOUND');
  });
});
