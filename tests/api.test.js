const { createHmac } = require('node:crypto');

process.env.WEBHOOK_SECRET = 'test-secret';
process.env.QUEUE_TIMEOUT_MS = '200';

jest.mock('../src/queues/webhook.queue.js', () => ({
  JOB_PROCESS_WEBHOOK_EVENT: 'JobProcessWebhookEvent',
  webhookQueue: { add: jest.fn() },
}));

const db = require('../src/db/models/index.js');
const app = require('../src/app.js');
const { webhookQueue } = require('../src/queues/webhook.queue.js');
const { handleWebhookJob, handleWebhookFailure } = require('../src/workers/webhook.worker.js');

const A = { 'x-tenant-id': 'tenant-a' };
const B = { 'x-tenant-id': 'tenant-b' };
const body = (o = {}) => ({ tenantId: 'tenant-a', conversationId: 'conv-100', to: '+919876543210', text: 'Your order has shipped', ...o });
const evt = (o = {}) => ({ eventId: 'evt-1', messageId: 'msg-x', status: 'DELIVERED', occurredAt: '2026-10-16T08:30:00.000Z', ...o });

beforeAll(async () => {
  server = app.listen(0);
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  if (!db.sequelize.config.database.endsWith('_test')) throw new Error('Refusing to run tests on a non-test database');
  await db.sequelize.sync({ force: true });
});
beforeEach(async () => {
  webhookQueue.add.mockReset();
  webhookQueue.add.mockResolvedValue({});
  await db.sequelize.query('TRUNCATE TABLE webhook_events, messages RESTART IDENTITY CASCADE');
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => {
  server.close();
  await db.sequelize.close();
});

let server;
let baseUrl;

async function call(method, path, { headers = {}, body } = {}) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

const createMsg = async (o, headers = A) => (await call('POST', '/api/v1/messages', { headers, body: body(o) })).body.data;
const sign = (raw, secret = 'test-secret') => createHmac('sha256', secret).update(raw).digest('hex');
const post = (raw, headers = {}) => call('POST', '/api/v1/webhooks/provider', { headers, body: raw });
const hook = (o) => {
  const raw = JSON.stringify(o);
  return post(raw, { 'x-webhook-signature': sign(raw) });
};
const status = async (id) => (await call('GET', `/api/v1/messages/${id}`, { headers: A })).body.data;
const countEvents = () => db.WebhookEvent.count();
const drainQueue = async () => {
  const pending = await db.WebhookEvent.findAll({ where: { state: 'PENDING' }, order: [['id', 'ASC']] });
  for (const e of pending) await handleWebhookJob({ data: { eventId: e.eventId } });
};

describe('POST /api/v1/messages', () => {
  it('creates a QUEUED message', async () => {
    const res = await call('POST', '/api/v1/messages', { headers: A, body: body() });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ status: 'QUEUED', tenantId: 'tenant-a', conversationId: 'conv-100' });
    expect(res.body.data.id).toMatch(/^msg_/);
  });

  it.each([
    ['missing text', { text: undefined }],
    ['empty text', { text: '' }],
    ['text too long', { text: 'x'.repeat(1001) }],
    ['bad phone', { to: '12345' }],
    ['missing conversationId', { conversationId: undefined }],
  ])('rejects %s with 400', async (_n, o) => {
    const res = await call('POST', '/api/v1/messages', { headers: A, body: body(o) });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects malformed JSON with 400 (not 500)', async () => {
    const res = await call('POST', '/api/v1/messages', { headers: A, body: '{bad' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('requires x-tenant-id (401) and matching tenantId (403)', async () => {
    expect((await call('POST', '/api/v1/messages', { body: body() })).status).toBe(401);
    expect((await call('POST', '/api/v1/messages', { headers: B, body: body() })).status).toBe(403);
  });
});

describe('GET /api/v1/messages/:id', () => {
  it('returns details and enforces tenant isolation', async () => {
    const m = await createMsg();
    const ok = await call('GET', `/api/v1/messages/${m.id}`, { headers: A });
    expect(ok.status).toBe(200);
    expect(ok.body.data.timestamps.createdAt).toBeTruthy();
    expect((await call('GET', `/api/v1/messages/${m.id}`, { headers: B })).status).toBe(404);
  });
});

describe('webhook signature', () => {
  it('rejects a request with no signature (401) and saves nothing', async () => {
    const m = await createMsg();
    const res = await post(JSON.stringify(evt({ messageId: m.id })));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_SIGNATURE');
    expect(await countEvents()).toBe(0);
    expect(webhookQueue.add).not.toHaveBeenCalled();
  });

  it('rejects a signature made with the wrong secret', async () => {
    const m = await createMsg();
    const raw = JSON.stringify(evt({ messageId: m.id }));
    const res = await post(raw, { 'x-webhook-signature': sign(raw, 'someone-elses-secret') });
    expect(res.status).toBe(401);
    expect(await countEvents()).toBe(0);
  });

  it('rejects a body that was changed after signing', async () => {
    const m = await createMsg();
    const signed = JSON.stringify(evt({ messageId: m.id, status: 'SENT' }));
    const tampered = JSON.stringify(evt({ messageId: m.id, status: 'READ' }));
    const res = await post(tampered, { 'x-webhook-signature': sign(signed) });
    expect(res.status).toBe(401);
    expect(await countEvents()).toBe(0);
  });

  it('accepts the sha256= prefix and stores the raw payload', async () => {
    const m = await createMsg();
    const raw = JSON.stringify(evt({ messageId: m.id }));
    const res = await post(raw, { 'x-webhook-signature': `sha256=${sign(raw)}` });
    expect(res.status).toBe(202);
    expect((await db.WebhookEvent.findOne()).rawPayload).toBe(raw);
  });
});

describe('webhook queue, idempotency and status transitions', () => {
  it('saves the event (202) and the worker applies it', async () => {
    const m = await createMsg();
    const res = await hook(evt({ messageId: m.id }));
    expect(res.status).toBe(202);
    expect(res.body.data).toMatchObject({ duplicate: false, state: 'PENDING', outcome: null });
    expect((await status(m.id)).status).toBe('QUEUED');

    await drainQueue();
    const s = await status(m.id);
    expect(s.status).toBe('DELIVERED');
    expect(s.timestamps.deliveredAt).toBe('2026-10-16T08:30:00.000Z');
    expect((await db.WebhookEvent.findOne()).state).toBe('DONE');
  });

  it('handles a duplicate eventId without a second record or effect', async () => {
    const m = await createMsg();
    await hook(evt({ messageId: m.id }));
    const dup = await hook(evt({ messageId: m.id }));
    expect(dup.status).toBe(200);
    expect(dup.body.data.duplicate).toBe(true);
    await drainQueue();
    expect(await countEvents()).toBe(1);
    expect((await db.Message.findOne({ where: { messageId: m.id } })).version).toBe(1);
  });

  it('is safe under concurrent duplicate deliveries', async () => {
    const m = await createMsg();
    const rs = await Promise.all(Array.from({ length: 10 }, () => hook(evt({ messageId: m.id }))));
    expect(rs.filter((r) => r.status === 202)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 200)).toHaveLength(9);
    expect(await countEvents()).toBe(1);
  });

  it('does not move backwards on an out-of-order event (READ then SENT)', async () => {
    const m = await createMsg();
    await hook(evt({ eventId: 'e1', messageId: m.id, status: 'READ', occurredAt: '2026-10-16T08:35:00.000Z' }));
    await hook(evt({ eventId: 'e2', messageId: m.id, status: 'SENT', occurredAt: '2026-10-16T08:29:00.000Z' }));
    await drainQueue();
    const s = await status(m.id);
    expect(s.status).toBe('READ');
    expect(s.timestamps.sentAt).toBe('2026-10-16T08:29:00.000Z');
    expect((await db.WebhookEvent.findOne({ where: { eventId: 'e2' } })).outcome).toBe('IGNORED_STALE');
  });

  it('rejects FAILED after DELIVERED and anything after FAILED', async () => {
    const m = await createMsg();
    await hook(evt({ eventId: 'e1', messageId: m.id, status: 'DELIVERED' }));
    await hook(evt({ eventId: 'e2', messageId: m.id, status: 'FAILED' }));
    const m2 = await createMsg();
    await hook(evt({ eventId: 'e3', messageId: m2.id, status: 'FAILED' }));
    await hook(evt({ eventId: 'e4', messageId: m2.id, status: 'READ' }));
    await drainQueue();
    expect((await db.WebhookEvent.findOne({ where: { eventId: 'e2' } })).outcome).toBe('IGNORED_INVALID');
    expect((await db.WebhookEvent.findOne({ where: { eventId: 'e4' } })).outcome).toBe('IGNORED_INVALID');
    expect((await status(m.id)).status).toBe('DELIVERED');
    expect((await status(m2.id)).status).toBe('FAILED');
  });

  it('returns 404 for an unknown messageId and does not store the event', async () => {
    const res = await hook(evt({ messageId: 'msg_nope' }));
    expect(res.status).toBe(404);
    expect(await countEvents()).toBe(0);
  });

  it('returns 400 for invalid payloads and 409 when an eventId is reused with a different payload', async () => {
    const m = await createMsg();
    for (const bad of [evt({ messageId: m.id, status: 'BOGUS' }), evt({ messageId: m.id, occurredAt: 'yesterday' }), { eventId: 'x' }]) {
      const r = await hook(bad);
      expect(r.status).toBe(400);
      expect(r.body.error.code).toBe('VALIDATION_ERROR');
    }
    await hook(evt({ messageId: m.id, status: 'SENT' }));
    expect((await hook(evt({ messageId: m.id, status: 'READ' }))).status).toBe(409);
  });

  it('puts a job on the queue using the eventId as jobId (no duplicate jobs)', async () => {
    const m = await createMsg();
    await hook(evt({ messageId: m.id }));
    expect(webhookQueue.add).toHaveBeenCalledWith('JobProcessWebhookEvent', { eventId: 'evt-1' }, { jobId: 'evt-1' });
  });

  it('keeps the event if queueing fails, and a provider retry queues it again', async () => {
    const m = await createMsg();
    webhookQueue.add.mockRejectedValueOnce(new Error('redis down'));
    expect((await hook(evt({ messageId: m.id }))).status).toBe(500);
    expect(await countEvents()).toBe(1);

    const retry = await hook(evt({ messageId: m.id }));
    expect(retry.status).toBe(200);
    expect(webhookQueue.add).toHaveBeenCalledTimes(2);
    await drainQueue();
    expect((await status(m.id)).status).toBe('DELIVERED');
  });

  it('answers 503 quickly when the queue does not respond, and the provider retry queues it later', async () => {
    const m = await createMsg();
    webhookQueue.add.mockReturnValueOnce(new Promise(() => {}));
    const started = Date.now();
    const res = await hook(evt({ messageId: m.id }));
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('QUEUE_UNAVAILABLE');
    expect(Date.now() - started).toBeLessThan(2000);
    expect((await db.WebhookEvent.findOne()).state).toBe('PENDING');

    expect((await hook(evt({ messageId: m.id }))).status).toBe(200);
    expect(webhookQueue.add).toHaveBeenCalledTimes(2);
  });

  it('a failed job throws (so Bull retries) and can succeed on the next attempt', async () => {
    const m = await createMsg();
    await hook(evt({ messageId: m.id }));

    jest.spyOn(db.Message, 'findOne').mockRejectedValueOnce(new Error('db blip'));
    await expect(handleWebhookJob({ data: { eventId: 'evt-1' } })).rejects.toThrow('db blip');
    expect((await db.WebhookEvent.findOne()).state).toBe('PENDING');

    await handleWebhookJob({ data: { eventId: 'evt-1' } });
    expect((await db.WebhookEvent.findOne()).state).toBe('DONE');
    expect((await status(m.id)).status).toBe('DELIVERED');
  });

  it('processing the same job twice does not apply the event twice', async () => {
    const m = await createMsg();
    await hook(evt({ messageId: m.id }));
    await handleWebhookJob({ data: { eventId: 'evt-1' } });
    await handleWebhookJob({ data: { eventId: 'evt-1' } });
    expect((await db.Message.findOne({ where: { messageId: m.id } })).version).toBe(1);
  });

  it('marks the event DEAD only after the last attempt fails', async () => {
    const m = await createMsg();
    await hook(evt({ messageId: m.id }));
    const job = (attemptsMade) => ({ data: { eventId: 'evt-1' }, attemptsMade, opts: { attempts: 5 } });

    await handleWebhookFailure(job(2), new Error('boom'));
    expect((await db.WebhookEvent.findOne()).state).toBe('PENDING');

    await handleWebhookFailure(job(5), new Error('boom'));
    expect(await db.WebhookEvent.findOne()).toMatchObject({ state: 'DEAD', lastError: 'boom' });
  });
});

describe('GET /api/v1/conversations/:id/messages', () => {
  it('paginates in stable chronological order with no gaps or duplicates', async () => {
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push((await createMsg({ text: `m${i}` })).id);
    const seen = [];
    let cursor;
    let pages = 0;
    do {
      const q = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
      const r = await call('GET', `/api/v1/conversations/conv-100/messages?limit=2${q}`, { headers: A });
      expect(r.status).toBe(200);
      seen.push(...r.body.data.map((m) => m.id));
      cursor = r.body.pagination.nextCursor;
      pages++;
      if (pages === 1) await createMsg({ text: 'inserted mid-pagination' });
    } while (cursor);
    expect(seen.slice(0, 5)).toEqual(ids);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('isolates tenants and rejects bad cursors/limits', async () => {
    await createMsg();
    await createMsg({ tenantId: 'tenant-b' }, B);
    const a = await call('GET', '/api/v1/conversations/conv-100/messages', { headers: A });
    expect(a.body.data).toHaveLength(1);
    expect(a.body.data[0].tenantId).toBe('tenant-a');
    expect((await call('GET', '/api/v1/conversations/conv-100/messages?cursor=%%%', { headers: A })).status).toBe(400);
    expect((await call('GET', '/api/v1/conversations/conv-100/messages?limit=1000', { headers: A })).status).toBe(400);
    expect((await call('GET', '/api/v1/conversations/conv-100/messages')).status).toBe(401);
  });
});

describe('persistence and health', () => {
  it('stores messages and events as real rows in PostgreSQL', async () => {
    const m = await createMsg();
    await hook(evt({ messageId: m.id }));
    await drainQueue();
    const [rows] = await db.sequelize.query('SELECT status, version FROM messages');
    expect(rows).toEqual([{ status: 'DELIVERED', version: 1 }]);
  });

  it('GET /health reports database status without leaking details', async () => {
    const res = await call('GET', '/health');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: 'ok', checks: { database: 'up' } });
  });

  it('returns a JSON 404 for unknown routes', async () => {
    const res = await call('GET', '/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });
});
