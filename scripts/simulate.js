// scripts/simulate.js
// Demonstrates the full workflow locally without any real webhook provider.
// Run with:  npm run simulate
// (Server must be running: npm start)

const BASE = 'http://localhost:3000';
const TENANT = 'tenant-a';
const CONV = 'conv-100';

async function request(method, path, body, headers = {}) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json', 'x-tenant-id': TENANT, ...headers },
  };
  if (body) opts.body = JSON.stringify(body);
  const res = await fetch(`${BASE}${path}`, opts);
  const data = await res.json();
  console.log(`\n[${method} ${path}] → ${res.status}`);
  console.log(JSON.stringify(data, null, 2));
  return { status: res.status, data };
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log('=== Multi-Tenant Messaging Platform Simulation ===\n');

  // 1. Health check
  await request('GET', '/health');

  // 2. Create a message
  const { data: createResp } = await request('POST', '/api/v1/messages', {
    tenantId: TENANT,
    conversationId: CONV,
    to: '+919876543210',
    text: 'Your Order has shipped',
  });

  const msgId = createResp.data?.id;
  if (!msgId) {
    console.error('Failed to create message — aborting simulation');
    process.exit(1);
  }

  console.log(`\n✅ Message created: ${msgId}`);

  // 3. Retrieve the message
  await request('GET', `/api/v1/messages/${msgId}`);

  // 4. Simulate webhook: SENT
  await request('POST', '/api/v1/webhooks/provider', {
    eventId: 'evt-001',
    messageId: msgId,
    status: 'SENT',
    occurredAt: new Date().toISOString(),
  });

  // 5. Simulate webhook: DELIVERED
  await sleep(100);
  await request('POST', '/api/v1/webhooks/provider', {
    eventId: 'evt-002',
    messageId: msgId,
    status: 'DELIVERED',
    occurredAt: new Date().toISOString(),
  });

  // 6. Simulate webhook: READ
  await sleep(100);
  await request('POST', '/api/v1/webhooks/provider', {
    eventId: 'evt-003',
    messageId: msgId,
    status: 'READ',
    occurredAt: new Date().toISOString(),
  });

  // 7. DUPLICATE: same eventId → should return DUPLICATE outcome
  console.log('\n--- Duplicate event test ---');
  await request('POST', '/api/v1/webhooks/provider', {
    eventId: 'evt-001',
    messageId: msgId,
    status: 'SENT',
    occurredAt: new Date().toISOString(),
  });

  // 8. OUT-OF-ORDER: try to send SENT after READ → should be IGNORED_OUT_OF_ORDER
  console.log('\n--- Out-of-order event test ---');
  await request('POST', '/api/v1/webhooks/provider', {
    eventId: 'evt-004-stale',
    messageId: msgId,
    status: 'SENT',
    occurredAt: new Date(Date.now() - 60000).toISOString(),
  });

  // 9. Create a second message in same conversation
  const { data: createResp2 } = await request('POST', '/api/v1/messages', {
    tenantId: TENANT,
    conversationId: CONV,
    to: '+919876543210',
    text: 'Your delivery is confirmed',
  });
  console.log(`\n✅ Second message created: ${createResp2.data?.id}`);

  // 10. List conversation messages (pagination)
  await request('GET', `/api/v1/conversations/${CONV}/messages?limit=10`);

  // 11. Unknown message ID
  console.log('\n--- Unknown messageId test ---');
  await request('POST', '/api/v1/webhooks/provider', {
    eventId: 'evt-unknown-99',
    messageId: 'msg-does-not-exist',
    status: 'DELIVERED',
    occurredAt: new Date().toISOString(),
  });

  // 12. Invalid payload test
  console.log('\n--- Invalid payload test ---');
  await request('POST', '/api/v1/messages', {
    tenantId: 'x',
    // missing conversationId, to, text
  });

  console.log('\n=== Simulation complete ===');
}

main().catch((err) => {
  console.error('Simulation error:', err.message);
  process.exit(1);
});
