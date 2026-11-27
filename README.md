# Multi-Tenant Messaging Platform API

A production-ready REST API for a simplified multi-tenant messaging platform with idempotent provider webhooks, cursor-based pagination, and status-transition enforcement.

---

## Table of Contents

1. [Quick Start](#quick-start)
2. [Database Schema](#database-schema)
3. [API Reference](#api-reference)
4. [Status Transition Rules](#status-transition-rules)
5. [Idempotency & Out-of-Order Handling](#idempotency--out-of-order-handling)
6. [Assumptions](#assumptions)
7. [Trade-offs & Limitations](#trade-offs--limitations)
8. [Running Tests](#running-tests)
9. [Docker Setup](#docker-setup)
10. [Scaling Considerations](#scaling-considerations)

---

## Quick Start

**Prerequisites:** Node.js 18+ (tested on v22)

```bash
# 1. Install dependencies
npm install

# 2. Run migrations (auto-runs on start too)
npm run migrate

# 3. Start the server
npm start
# → http://localhost:3000

# 4. (Optional) Run the simulation against a live server
npm run simulate

# 5. (Optional) Development mode with file watching
npm run dev
```

The server **automatically runs migrations on every startup** (idempotent — safe to restart).  
Database is created at `./data/messaging.db` relative to the project root.

---

## Database Schema

### `messages`

| Column           | Type | Description |
|------------------|------|-------------|
| `id`             | TEXT PK | `msg-{uuid}` — prefixed UUID |
| `tenant_id`      | TEXT | Tenant that owns this message |
| `conversation_id`| TEXT | Groups messages into a thread |
| `to`             | TEXT | Recipient phone (E.164 format) |
| `text`           | TEXT | Message body |
| `status`         | TEXT | `QUEUED` \| `SENT` \| `DELIVERED` \| `READ` \| `FAILED` |
| `created_at`     | TEXT | ISO 8601, when the platform received the message |
| `updated_at`     | TEXT | ISO 8601, last status change |
| `queued_at`      | TEXT | Timestamp of QUEUED status (set at creation) |
| `sent_at`        | TEXT | Nullable — set when SENT event applied |
| `delivered_at`   | TEXT | Nullable — set when DELIVERED event applied |
| `read_at`        | TEXT | Nullable — set when READ event applied |
| `failed_at`      | TEXT | Nullable — set when FAILED event applied |

**Indexes:**
- `(tenant_id, conversation_id, created_at)` — conversation listing with tenant isolation
- `(tenant_id)` — tenant-scoped message lookup

### `webhook_events`

| Column       | Type | Description |
|--------------|------|-------------|
| `event_id`   | TEXT PK | Provider-supplied idempotency key |
| `message_id` | TEXT | References `messages.id` |
| `status`     | TEXT | The status carried by this event |
| `occurred_at`| TEXT | Provider-supplied event timestamp |
| `received_at`| TEXT | When this service received the event |
| `applied`    | INT  | `1` = status was applied to message, `0` = stored but not applied |

**Index:**
- `(message_id)` — fast lookup of all events for a message (audit)

### `schema_migrations`

Tracks which migrations have been applied. Each migration is applied in a transaction and recorded here — restarts are always safe.

---

## API Reference

### Authentication Assumption

All endpoints accept an **`x-tenant-id` header** to identify the requesting tenant. This simulates what would be a verified JWT claim or API key lookup in a real system (see [Assumptions](#assumptions)).

---

### `POST /api/v1/messages`

Create a new outbound message.

**Request body:**
```json
{
  "tenantId": "tenant-a",
  "conversationId": "conv-100",
  "to": "+919876543210",
  "text": "Your Order has shipped"
}
```

| Field           | Type   | Constraints |
|-----------------|--------|-------------|
| `tenantId`      | string | Required, max 128 chars |
| `conversationId`| string | Required, max 128 chars |
| `to`            | string | Required, E.164 format (`+[country][number]`) |
| `text`          | string | Required, 1–4096 characters |

**Response `201 Created`:**
```json
{
  "success": true,
  "data": {
    "id": "msg-550e8400-e29b-41d4-a716-446655440000",
    "tenantId": "tenant-a",
    "conversationId": "conv-100",
    "to": "+919876543210",
    "text": "Your Order has shipped",
    "status": "QUEUED",
    "timestamps": {
      "created": "2026-10-16T08:00:00.000Z",
      "updated": "2026-10-16T08:00:00.000Z",
      "queued": "2026-10-16T08:00:00.000Z",
      "sent": null,
      "delivered": null,
      "read": null,
      "failed": null
    }
  }
}
```

**Error responses:**
- `400` — validation failure with field-level details
- `500` — unexpected internal error

---

### `GET /api/v1/messages/:messageId`

Retrieve a single message with its current status and all timestamps.

**Headers:** `x-tenant-id: tenant-a` *(optional — if provided, enforces tenant isolation)*

**Response `200 OK`:** Same shape as the create response.

**Error responses:**
- `404` — message not found (or belongs to a different tenant if header present)

---

### `GET /api/v1/conversations/:conversationId/messages`

List messages in a conversation with **cursor-based pagination**.

**Headers:** `x-tenant-id: tenant-a` *(REQUIRED — tenant isolation enforced)*

**Query parameters:**

| Param    | Default | Description |
|----------|---------|-------------|
| `limit`  | `20`    | Page size, 1–100 |
| `cursor` | —       | Opaque base64 cursor from previous response |

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "messages": [ /* array of message objects */ ],
    "pagination": {
      "limit": 20,
      "nextCursor": "eyJjcmVhdGVkX2F0IjoiMjAyNi0xMC0xNlQwODowMDowMC4wMDBaIiwiaWQiOiJtc2ctNTUwZTg0MDAifQ==",
      "hasMore": true
    }
  }
}
```

**Pagination strategy:** Cursor encodes `{ created_at, id }` as base64 JSON. This guarantees:
- Stable ordering even if new messages arrive during pagination
- No duplicates across pages
- O(log n) query via the composite index

**Error responses:**
- `400` — invalid cursor or limit out of range
- `401` — `x-tenant-id` header missing

---

### `POST /api/v1/webhooks/provider`

Process a provider status update event (idempotent).

**Request body:**
```json
{
  "eventId": "evt-001",
  "messageId": "msg-550e8400-e29b-41d4-a716-446655440000",
  "status": "DELIVERED",
  "occurredAt": "2026-10-16T08:30:00.000Z"
}
```

| Field       | Type   | Constraints |
|-------------|--------|-------------|
| `eventId`   | string | Required, max 256 chars — provider's idempotency key |
| `messageId` | string | Required |
| `status`    | string | Required: `SENT` \| `DELIVERED` \| `READ` \| `FAILED` |
| `occurredAt`| string | Required, ISO 8601 datetime |

**Response outcomes (all return `200`):**

| Outcome | Meaning |
|---------|---------|
| `APPLIED` | Event processed, message status updated |
| `DUPLICATE` | `eventId` already seen — no-op, safe to retry |
| `IGNORED_OUT_OF_ORDER` | Event stored but not applied — message is at a more advanced status |

**`APPLIED` response:**
```json
{
  "success": true,
  "data": {
    "outcome": "APPLIED",
    "eventId": "evt-001",
    "messageId": "msg-...",
    "status": "DELIVERED",
    "message": "Event applied successfully"
  }
}
```

**`DUPLICATE` response:**
```json
{
  "success": true,
  "data": {
    "outcome": "DUPLICATE",
    "message": "Event already processed — no action taken",
    "eventId": "evt-001"
  }
}
```

**`IGNORED_OUT_OF_ORDER` response:**
```json
{
  "success": true,
  "data": {
    "outcome": "IGNORED_OUT_OF_ORDER",
    "message": "Event received but not applied — message is at a more advanced status",
    "eventId": "evt-004-stale",
    "currentStatus": "READ"
  }
}
```

**Error responses:**
- `400` — validation failure
- `404` — `messageId` not found (event is still persisted with `applied=0` for audit)

---

### `GET /health`

Service health check.

**Response `200` (healthy):**
```json
{
  "status": "healthy",
  "timestamp": "2026-10-16T08:00:00.000Z",
  "checks": {
    "service": "ok",
    "database": "ok"
  }
}
```

**Response `503` (degraded):** Same shape with `"status": "degraded"` and failing check set to `"error"`.

---

## Status Transition Rules

```
         QUEUED
           │
         SENT  ◄─── provider webhook
           │
       DELIVERED ◄─── provider webhook
           │
          READ  ◄─── provider webhook (terminal — no further transitions)
           
     FAILED ◄─── provider webhook (from any non-FAILED status; terminal)
```

### Rank table

| Status    | Rank | Notes |
|-----------|------|-------|
| QUEUED    | 0    | Set by platform at creation; not settable via webhook |
| SENT      | 1    | |
| DELIVERED | 2    | |
| READ      | 3    | Terminal — no transitions out |
| FAILED    | 4    | Terminal — set from any non-FAILED status |

**Rule:** A webhook event is applied only if `rank(newStatus) > rank(currentStatus)`.  
If not, the event is stored with `applied=0` but the message is unchanged.

**FAILED is treated as rank 4** so it beats QUEUED/SENT/DELIVERED/READ for blocking purposes — once FAILED, nothing can change the message.

---

## Idempotency & Out-of-Order Handling

### Idempotency

The `eventId` field is the provider's idempotency key and maps to the **primary key** of `webhook_events`. The entire event processing pipeline is wrapped in a **single SQLite transaction**:

1. Check if `eventId` exists → return `DUPLICATE` immediately
2. **Insert the event record** (with `applied=0`) — durably stored before any business logic
3. Fetch the message
4. Evaluate transition validity
5. Apply status update and mark event `applied=1`

This means:
- **Provider retries are safe** — repeated `eventId` always returns `200 DUPLICATE`
- **Event is persisted before ACK** — if the server crashes after DB write but before HTTP response, the provider retries and gets `DUPLICATE` on restart

### Out-of-Order Handling

If `rank(incoming) ≤ rank(current)`, the event is stored (`applied=0`) but the message is not modified. The response body includes `currentStatus` so the provider can inspect the actual state.

**Example:** A message is `READ`. A late `SENT` event arrives → stored, not applied, `currentStatus: READ` returned.

---

## Assumptions

1. **`x-tenant-id` as auth:** In a real system, the tenant would be derived from a verified bearer token or API key. Here, `x-tenant-id` is accepted as-is to simulate the authenticated tenant. The assumption is documented so production hardening is straightforward.

2. **SQLite for persistence:** Chosen for zero-setup reproducibility. The database layer is abstracted behind repository functions — switching to PostgreSQL requires changing only `src/db/database.js` and the SQL dialect in repositories (mostly compatible).

3. **Synchronous SQLite:** `better-sqlite3` is synchronous, which works well for SQLite (which serialises writes anyway). This avoids callback/promise complexity but means a single slow query blocks the event loop.

4. **In-process event processing:** No message broker is used. Webhook events are processed synchronously within the request lifecycle. See [Limitations](#trade-offs--limitations).

5. **No real authentication:** The API has no JWT/API key validation. This would be layer 0 in a production system.

---

## Trade-offs & Limitations

### In-Process vs. Broker

| Aspect | Current (in-process) | With a broker (Kafka/SQS) |
|--------|---------------------|--------------------------|
| Latency to provider | Low — ACK immediately | Low — ACK after enqueue |
| Processing guarantee | At-most-once if crash after DB write but before process | At-least-once with consumer retries |
| Throughput | Limited by single process | Horizontally scalable consumers |
| Complexity | Simple | High |

**Current limitation:** If the process crashes between event DB insert and status update, the event is recorded as `applied=0` and the message won't be advanced. A periodic reconciliation job or dead-letter queue would fix this.

### SQLite vs. PostgreSQL

SQLite WAL mode allows concurrent reads but only **one writer at a time**. At high write throughput this becomes a bottleneck. PostgreSQL with row-level locking and `SELECT FOR UPDATE` would handle concurrent webhook events on the same message correctly without the atomic transaction hack needed in SQLite.

### Concurrency

Two simultaneous webhook events for the same `messageId` are handled safely by SQLite's transaction isolation. The `eventId` PRIMARY KEY uniqueness guarantee means only one insert succeeds; the other gets a UNIQUE constraint violation (which the `better-sqlite3` transaction surfaces as an exception, returning 500 — but in practice, `eventId` values from real providers are unique per event).

A production PostgreSQL implementation would use `INSERT ... ON CONFLICT DO NOTHING` with a `SELECT FOR UPDATE` on the message row to prevent race conditions.

### Pagination

Cursor-based pagination using `(created_at, id)` guarantees no gaps or duplicates. However, the cursor is **opaque base64-encoded JSON** — it is not cryptographically signed, so a malicious client could forge cursors. In production, sign cursors with HMAC.

---

## Running Tests

Tests use an **in-memory SQLite database** — no setup required, nothing written to disk.

```bash
# Run all tests
npm test

# Run with coverage report
npm run test:coverage
```

### Test coverage

| File | Tests |
|------|-------|
| `messages.test.js` | Create message (success, all validation failures, tenant isolation) |
| `webhooks.test.js` | Validation, happy path, full status progression, 10× concurrent duplicates, out-of-order, FAILED terminal, unknown messageId |
| `conversations.test.js` | Missing header, empty conversation, chronological order, 3-page cursor pagination, tenant isolation, invalid cursor, limit cap |
| `health.test.js` | Healthy response, timestamp format, no-secrets-in-response, 404 for unknown routes |

---

## Docker Setup

```bash
# Build and start
docker-compose up --build

# Stop
docker-compose down
```

Data persists in a named Docker volume (`db_data`) — survives container restarts.

---

## Scaling Considerations

For **high-throughput production** the design changes in three main ways:

### 1. Replace SQLite with PostgreSQL (or CockroachDB)
- Row-level locking: `SELECT FOR UPDATE SKIP LOCKED` on message rows during status updates
- `INSERT ... ON CONFLICT DO NOTHING` for event idempotency
- Connection pooling via `pgBouncer`
- Partitioning `messages` and `webhook_events` by `tenant_id` or time

### 2. Introduce a Message Broker (Kafka / Amazon SQS)
```
Provider → POST /webhooks/provider → enqueue to Kafka topic
                                           │
                               Consumer group processes events
                                           │
                               DB update → dead-letter on failure
```
- Provider gets fast ACK (after enqueue), decoupled from DB latency
- Consumer retries with exponential backoff
- Dead-letter queue captures permanently failing events
- Multiple consumer instances scale horizontally

### 3. Distributed Concurrency
- Optimistic locking: add `version` column to `messages`, CAS update `WHERE id = ? AND version = ?`
- Or pessimistic locking: `SELECT ... FOR UPDATE` per message on status transitions
- Event ordering: partition Kafka by `messageId` to guarantee per-message ordering

### 4. Observability
- Structured JSON logs already in place (Winston)
- Add `prom-client` for Prometheus metrics: webhook processing rate, duplicate rate, status distribution
- Correlation IDs already propagated — feed into Jaeger/Zipkin for distributed tracing
