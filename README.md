# Messaging Webhook API

A small REST API for a multi-tenant messaging platform.

- A **tenant** (a customer) creates messages through the API.
- An outside **provider** (like WhatsApp) later calls our **webhook** to say if a message was sent, delivered, read or failed.

The hard part is that the provider can send the same event twice, or send events in the wrong order. This API makes sure that:

1. the same event never changes a message twice, and
2. an old event never moves a message backwards (for example READ back to SENT).

Built with Node.js, Express, Sequelize, PostgreSQL and a Redis queue (Bull). There is no frontend and no real provider; webhooks are simulated with curl or Postman.

## How it works

```
Client ──POST /messages──▶ API ──▶ saves the message as QUEUED in PostgreSQL

Provider ──POST /webhooks/provider──▶ API
      1. check the signature
      2. validate the data
      3. save the event as PENDING        (saved first, so it cannot be lost)
      4. put a job on the queue
      5. reply 202 quickly
                                        │
                                        ▼
                              Worker (runs in the background)
      locks the message ▶ checks the status rules ▶ updates the message ▶ marks the event DONE
      if something fails: retry after 1s, 2s, 4s, 8s ▶ after 5 tries the event is marked DEAD
```

Why a queue? The provider waits for our answer. If we are slow it times out and sends the event again. So we only save the event, answer quickly, and let a worker do the real work. If the worker fails, the job is retried instead of being lost.

## Run it

You need Node.js 18+, PostgreSQL and Redis running on your machine.
(Redis has no official Windows version. On Windows use WSL, Memurai, or any Redis build.)

```bash
npm install
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
                            # then open .env and set DB_PASSWORD and WEBHOOK_SECRET
npm run db:create           # creates the database
npm run migrate             # creates the tables (safe to run again)
npm start                   # http://localhost:3000  (API + worker in one process)
```

To run the worker as a separate process, set `RUN_WORKER=false` in `.env`, then run `npm start` in one terminal and `npm run worker` in another.

### Environment variables

| Variable | Meaning |
|---|---|
| `PORT` | HTTP port (default 3000) |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | PostgreSQL connection |
| `TEST_DB_NAME` | Separate database for tests (must end in `_test`) |
| `WEBHOOK_SECRET` | Shared secret used to sign webhooks. **Required**, the server will not start without it |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | Redis connection (used by the queue) |
| `QUEUE_TIMEOUT_MS` | How long the webhook waits to queue a job before answering 503 (default 3000) |
| `RUN_WORKER` | `false` = API only, run the worker yourself |
| `LOG_LEVEL` | `info` (default) or `debug` |

`.env.example` has placeholder values only.

### Run the tests

The tests empty the tables, so they use their own database:

```bash
NODE_ENV=test npm run db:create      # PowerShell: $env:NODE_ENV='test'; npm run db:create
npm test
```

The tests need PostgreSQL but not Redis (the queue is replaced by a fake in the tests).

### Try it

- `bash docs/requests.sh` runs a full sample flow with curl.
- Or import `docs/postman_collection.json` into Postman (the webhook requests sign themselves).

## API

Every response is JSON.
Success: `{ "data": ... }`. Error: `{ "error": { "code", "message", "details", "requestId" } }`.
Every response has an `x-request-id` header. It is also in the logs, so one request can be traced.

| Method | Path | What it does |
|---|---|---|
| POST | `/api/v1/messages` | Create a message (status `QUEUED`). Needs `x-tenant-id` |
| GET | `/api/v1/messages/:messageId` | Get one message with its status and timestamps. Needs `x-tenant-id` |
| GET | `/api/v1/conversations/:conversationId/messages?limit=20&cursor=` | List messages, oldest first, with pagination. Needs `x-tenant-id` |
| POST | `/api/v1/webhooks/provider` | Receive a provider event. Needs `x-webhook-signature` |
| GET | `/health` | Service and database status |

### Create a message

```bash
curl -X POST localhost:3000/api/v1/messages \
  -H 'content-type: application/json' -H 'x-tenant-id: tenant-a' \
  -d '{"tenantId":"tenant-a","conversationId":"conv-100","to":"+919876543210","text":"Your order has shipped"}'
```
```json
{ "data": { "id": "msg_...", "tenantId": "tenant-a", "conversationId": "conv-100",
  "to": "+919876543210", "text": "Your order has shipped", "status": "QUEUED",
  "timestamps": { "createdAt": "...", "updatedAt": "...", "sentAt": null,
                  "deliveredAt": null, "readAt": null, "failedAt": null } } }
```

Validation: `tenantId` and `conversationId` are required (max 64 characters). `to` must be a phone number like `+919876543210`. `text` is 1 to 1000 characters. The `tenantId` in the body must match the `x-tenant-id` header, otherwise 403.

### List messages (pagination)

```json
{ "data": [ ...messages ], "pagination": { "limit": 20, "hasMore": true, "nextCursor": "eyJpIjo0Mn0" } }
```

Send `nextCursor` back as `?cursor=` to get the next page. A bad cursor gives 400.

### Send a webhook

The provider signs the **exact body** it sends: HMAC-SHA256 with `WEBHOOK_SECRET`, as hex, in the `x-webhook-signature` header.

```bash
BODY='{"eventId":"evt-001","messageId":"msg_...","status":"DELIVERED","occurredAt":"2026-10-16T08:30:00.000Z"}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$WEBHOOK_SECRET" | sed 's/^.* //')
curl -X POST localhost:3000/api/v1/webhooks/provider \
  -H 'content-type: application/json' -H "x-webhook-signature: $SIG" -d "$BODY"
```
```json
{ "data": { "eventId": "evt-001", "messageId": "msg_...", "duplicate": false, "state": "PENDING", "outcome": null } }
```

| Situation | Response |
|---|---|
| New event | **202**, `state: PENDING` (saved and queued, the worker applies it a moment later) |
| Same `eventId` sent again | **200**, `duplicate: true`, nothing is applied twice |
| Same `eventId` but a different message or status | 409 `EVENT_ID_REUSED` |
| Missing or wrong signature | 401 `INVALID_SIGNATURE`, nothing is saved |
| Bad data (wrong status, bad date, missing field, bad JSON) | 400 `VALIDATION_ERROR` or `INVALID_JSON` |
| Unknown `messageId` | 404 `NOT_FOUND`, the event is not stored |
| Redis down or not answering | 503 `QUEUE_UNAVAILABLE` (the event is already saved, the provider's retry queues it) |

Old or invalid events (see the status rules below) still get a normal 2xx answer. The provider did its job, and an error would only make it retry for nothing. They are saved for audit.

## Database

Created by the migration in `src/db/migrations/`.

**messages**: `id` (used for pagination order), `message_id` (public id like `msg_...`, unique), `tenant_id`, `conversation_id`, `recipient`, `body`, `status` (QUEUED, SENT, DELIVERED, READ, FAILED), `version`, `sent_at`, `delivered_at`, `read_at`, `failed_at`, `created_at`, `updated_at`. There is an index on `(tenant_id, conversation_id, id)`.

**webhook_events**: `id`, `event_id` (**unique**, this is what stops duplicates), `message_id`, `status`, `occurred_at`, `raw_payload` (the original request body), `outcome` (APPLIED, IGNORED_STALE or IGNORED_INVALID, empty until processed), `state` (PENDING, DONE or DEAD), `last_error`, `created_at`, `updated_at`.

## Design notes

### Duplicates (idempotency)

Idempotent means: sending the same request many times has the same effect as sending it once.

- `event_id` is unique in the database, so the same event cannot be stored twice, even if two identical requests arrive at the same moment.
- A repeat gets a 200 answer and nothing else happens.
- The queue job uses the `eventId` as its job id, so the same event cannot be queued twice.
- The worker skips events that are already `DONE`, so even a job that runs twice has no second effect.

### Status rules and out-of-order events

```
QUEUED ──▶ SENT ──▶ DELIVERED ──▶ READ        (only forward, steps may be skipped)
QUEUED or SENT ──▶ FAILED                     (FAILED is final)
```

| Incoming event | What happens |
|---|---|
| Moves the message forward | `APPLIED`: status, timestamp and version are updated |
| Same or older step (for example SENT after READ) | `IGNORED_STALE`: the status stays the same, but the missing timestamp (`sent_at`) is filled in so the history is correct |
| FAILED after DELIVERED or READ, or anything after FAILED | `IGNORED_INVALID`: no change |

The order is decided by the **status step**, not by `occurredAt`, because the provider's clock can be wrong. `occurredAt` is only used as the timestamp.

### Concurrency

The worker does its work in one database transaction. It locks the message row (`SELECT ... FOR UPDATE`), so two events for the same message are never applied at the same time. It commits when everything worked and rolls back if anything fails, so a message is never half updated.

### Queue, retries and dead letter

- Each job gets **5 attempts**, waiting 1s, 2s, 4s and 8s between them.
- After the last failed attempt the event is marked `DEAD` and the error is saved in `last_error`. The job also stays in Bull's failed list. To find dead events: `SELECT * FROM webhook_events WHERE state = 'DEAD'`.
- The event is saved **before** the job is queued. If Redis is down, the API answers 503 and the event stays `PENDING`; when the provider retries, the event is queued again.
- Because a worker applies the status, it changes a moment after the 202 answer. This is called eventual consistency.

### Webhook signature

The server recomputes the HMAC over the raw bytes it received and compares it in constant time. If it does not match, the answer is 401 and nothing is saved. This runs before validation and before the database is touched.

### Tenant isolation

Every message query filters by `tenant_id`. A tenant asking for another tenant's message gets the same 404 as for a message that does not exist, so it cannot tell that the message exists.

### Logging

Logs are structured JSON (pino) with a request id on every line. Message text and phone numbers are never logged, and the logger hides the `authorization`, `cookie` and `x-webhook-signature` headers. The original webhook body is stored in `raw_payload` (it only has ids, a status and a time) so an event can be checked later. Set `LOG_LEVEL=debug` to log it as well.

## Assumptions

- **`x-tenant-id` stands for the logged-in tenant.** Real login is out of scope. In production the tenant would come from a verified JWT or API key, never from a plain header.
- **The provider is simulated.** Nothing actually sends messages; a message just stays `QUEUED` until a webhook says otherwise.
- **The webhook is protected by a shared secret** (the signature), not by a tenant header, because the provider is not one of our tenants.
- **Unknown `messageId` gives 404.** I chose a clear error over storing "unmatched" events.

## Trade-offs and limitations

- **Unknown message returns 404 and is not stored.** Simple, but if a webhook ever arrives before its message exists, the provider has to retry. An "unmatched events" table would fix that.
- **Redis is an extra service to run.** If Redis is lost after an event was saved, that event is only queued again when the provider retries. A job that regularly re-queues old `PENDING` events would fix that.
- **Status updates are slightly delayed** (eventual consistency, see above).
- **The signature has no timestamp,** so a captured request could be replayed. This is harmless here because a replay hits the duplicate check, but a timestamp with a short time window would be safer. Changing the secret without downtime is not implemented either.
- **No rate limiting.**
- **One PostgreSQL instance** and one Redis, so not built for huge scale.

## If traffic grows

- Replace Bull and Redis with a real broker (Kafka, SQS or RabbitMQ), split by `message_id` so the events of one message stay in order, and run many workers. The row lock and the duplicate checks already make that safe.
- Use `INSERT ... ON CONFLICT (event_id) DO NOTHING` for the duplicate check, add read replicas for the GET endpoints, and partition the data by tenant if needed.
- Add rate limits per tenant and shared metrics.

## Project layout

```
src/
  config/        settings (env + database)
  db/models/     Sequelize models (message, webhookEvent)
  db/migrations/ database migrations
  routes/        URL routes
  controllers/   handle HTTP requests and responses
  services/      the business logic (message, webhook, processEvent)
  queues/        the Bull queue
  workers/       the code that processes queue jobs
  middleware/    tenant check, signature check, validation, error handling
  validators/    Joi schemas
  utils/         logger, errors, constants, response helpers
tests/           automated tests (Jest)
docs/            curl script and Postman collection
```

## Tests

`npm test` runs 31 tests (Jest). They cover:

- creating messages, validation errors, malformed JSON, tenant header and tenant mismatch
- tenant isolation when reading and listing
- webhook signature: missing, wrong secret, changed body
- the worker applying a status
- **duplicate events**, including 10 identical requests at once
- **out-of-order events** (READ then a late SENT) and the FAILED rules
- unknown message, invalid payload, reused `eventId`
- queue behaviour: job id, Redis not answering, failed job retried, same job run twice, dead letter after the last attempt
- stable pagination (even when a message is added while paging), bad cursor, bad limit
- data really stored in PostgreSQL, health check, unknown route
