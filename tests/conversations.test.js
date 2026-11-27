// tests/conversations.test.js
// Tests for GET /api/v1/conversations/:conversationId/messages (pagination + tenant isolation)

import './setup.js';
import request from 'supertest';
import { setupTestApp } from './helpers.js';

const { getApp } = setupTestApp();

const TENANT_A = 'tenant-a';
const TENANT_B = 'tenant-b';
const CONV_ID = 'conv-pagination-test';

/** Creates a message for tenant-a in the shared conversation */
async function createMsg(app, overrides = {}) {
  const res = await request(app)
    .post('/api/v1/messages')
    .send({
      tenantId: TENANT_A,
      conversationId: CONV_ID,
      to: '+919876543210',
      text: 'Test message',
      ...overrides,
    })
    .expect(201);
  return res.body.data;
}

describe('GET /api/v1/conversations/:conversationId/messages', () => {
  it('returns 401 when x-tenant-id header is missing', async () => {
    const res = await request(getApp())
      .get(`/api/v1/conversations/${CONV_ID}/messages`)
      .expect(401);

    expect(res.body.error.code).toBe('MISSING_TENANT');
  });

  it('returns empty list for a new conversation', async () => {
    const res = await request(getApp())
      .get('/api/v1/conversations/empty-conv/messages')
      .set('x-tenant-id', TENANT_A)
      .expect(200);

    expect(res.body.data.messages).toHaveLength(0);
    expect(res.body.data.pagination.hasMore).toBe(false);
    expect(res.body.data.pagination.nextCursor).toBeNull();
  });

  it('returns messages in stable chronological order', async () => {
    const m1 = await createMsg(getApp(), { text: 'First' });
    const m2 = await createMsg(getApp(), { text: 'Second' });
    const m3 = await createMsg(getApp(), { text: 'Third' });

    const res = await request(getApp())
      .get(`/api/v1/conversations/${CONV_ID}/messages`)
      .set('x-tenant-id', TENANT_A)
      .expect(200);

    const ids = res.body.data.messages.map((m) => m.id);
    expect(ids).toEqual([m1.id, m2.id, m3.id]);
  });

  it('paginates correctly with limit and cursor', async () => {
    // Create 5 messages
    for (let i = 0; i < 5; i++) {
      await createMsg(getApp(), { text: `Message ${i + 1}` });
    }

    // Page 1: limit=2
    const page1 = await request(getApp())
      .get(`/api/v1/conversations/${CONV_ID}/messages?limit=2`)
      .set('x-tenant-id', TENANT_A)
      .expect(200);

    expect(page1.body.data.messages).toHaveLength(2);
    expect(page1.body.data.pagination.hasMore).toBe(true);
    expect(page1.body.data.pagination.nextCursor).not.toBeNull();

    // Page 2 using cursor
    const cursor = page1.body.data.pagination.nextCursor;
    const page2 = await request(getApp())
      .get(`/api/v1/conversations/${CONV_ID}/messages?limit=2&cursor=${cursor}`)
      .set('x-tenant-id', TENANT_A)
      .expect(200);

    expect(page2.body.data.messages).toHaveLength(2);
    expect(page2.body.data.pagination.hasMore).toBe(true);

    // Page 3
    const cursor2 = page2.body.data.pagination.nextCursor;
    const page3 = await request(getApp())
      .get(`/api/v1/conversations/${CONV_ID}/messages?limit=2&cursor=${cursor2}`)
      .set('x-tenant-id', TENANT_A)
      .expect(200);

    expect(page3.body.data.messages).toHaveLength(1);
    expect(page3.body.data.pagination.hasMore).toBe(false);
    expect(page3.body.data.pagination.nextCursor).toBeNull();

    // Verify no duplicates across all 3 pages
    const allIds = [
      ...page1.body.data.messages.map((m) => m.id),
      ...page2.body.data.messages.map((m) => m.id),
      ...page3.body.data.messages.map((m) => m.id),
    ];
    expect(new Set(allIds).size).toBe(5);
  });

  it('enforces tenant isolation — tenant-b cannot see tenant-a messages', async () => {
    await createMsg(getApp(), { tenantId: TENANT_A });

    // tenant-b queries same conversation
    const res = await request(getApp())
      .get(`/api/v1/conversations/${CONV_ID}/messages`)
      .set('x-tenant-id', TENANT_B)
      .expect(200);

    expect(res.body.data.messages).toHaveLength(0);
  });

  it('returns 400 for invalid cursor', async () => {
    const res = await request(getApp())
      .get(`/api/v1/conversations/${CONV_ID}/messages?cursor=!!!invalid!!!`)
      .set('x-tenant-id', TENANT_A)
      .expect(400);

    expect(res.body.error.code).toBe('INVALID_CURSOR');
  });

  it('returns 400 when limit exceeds 100', async () => {
    const res = await request(getApp())
      .get(`/api/v1/conversations/${CONV_ID}/messages?limit=999`)
      .set('x-tenant-id', TENANT_A)
      .expect(400);

    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
