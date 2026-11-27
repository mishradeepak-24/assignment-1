// tests/health.test.js
// Tests for GET /health

import './setup.js';
import request from 'supertest';
import { setupTestApp } from './helpers.js';

const { getApp } = setupTestApp();

describe('GET /health', () => {
  it('returns 200 with healthy status when database is reachable', async () => {
    const res = await request(getApp()).get('/health').expect(200);

    expect(res.body.status).toBe('healthy');
    expect(res.body.checks.service).toBe('ok');
    expect(res.body.checks.database).toBe('ok');
    expect(res.body.timestamp).toBeTruthy();
  });

  it('includes a timestamp in ISO 8601 format', async () => {
    const res = await request(getApp()).get('/health').expect(200);
    expect(() => new Date(res.body.timestamp)).not.toThrow();
  });

  it('does not expose database connection details', async () => {
    const res = await request(getApp()).get('/health').expect(200);
    const bodyStr = JSON.stringify(res.body);
    // Should not contain any connection string details
    expect(bodyStr).not.toContain('password');
    expect(bodyStr).not.toContain('DB_PATH');
    expect(bodyStr).not.toContain(':memory:');
  });
});

describe('Unknown routes', () => {
  it('returns 404 for unmatched routes', async () => {
    const res = await request(getApp()).get('/api/v1/nonexistent').expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
