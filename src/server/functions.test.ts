// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { expect, test, vi } from 'vitest';
import first from '../../supabase/migrations/0001_catalog_and_accounts.sql?raw';
import second from '../../supabase/migrations/0002_colors_and_variants.sql?raw';
import third from '../../supabase/migrations/0003_orders_and_payments.sql?raw';
import seed from '../../supabase/seed.sql?raw';
import { handleCreateOrder } from '../../supabase/functions/_shared/createOrder.ts';
import { eventChecksum, integritySignature, sha256Hex, timingSafeEqual } from '../../supabase/functions/_shared/signature.ts';
import { handleWompiEvent } from '../../supabase/functions/_shared/wompiEvents.ts';
import { STUB, serviceRpc } from '../test/supabaseStub';

const ENV = {
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-value',
  WOMPI_PUBLIC_KEY: 'pub_test_abc',
  WOMPI_INTEGRITY_SECRET: 'test_integrity_value',
  WOMPI_EVENTS_SECRET: 'test_events_value',
  SITE_URL: 'https://tienda.example/',
  ALLOWED_ORIGINS: 'https://tienda.example, https://www.tienda.example/',
};
const BUYER = {
  name: 'Ana Pérez', email: 'ana@example.com', phone: '3001234567', department: 'Antioquia',
  city: 'Medellín', address: 'Calle 1 # 2-3', details: '', acceptPolicy: true,
};
const ORDER = {
  idempotencyKey: '11111111-1111-4111-8111-000000000001',
  buyer: BUYER,
  lines: [{ productId: 'vestido-globos', color: 'Rojo', size: '8', quantity: 1 }],
};
const ATTEMPT = {
  code: 'ABCDEF0123456789', reference: 'ABCDEF0123456789-1', amount_cents: 9190000,
  currency: 'COP', expires_at: '2030-01-01T10:30:00.000Z', total_cop: 91900,
};

type RpcResult = { data: unknown; error: { message: string; details?: string; code?: string } | null };
const ok = (data: unknown): RpcResult => ({ data, error: null });

function createDeps(env: Record<string, string | undefined> = ENV) {
  return {
    env,
    rpc: vi.fn(async (name: string, _args: Record<string, unknown>): Promise<RpcResult> =>
      ok(name === 'create_order' ? { code: ATTEMPT.code } : ATTEMPT)),
    userId: vi.fn(async (token: string): Promise<string | null> => (token === 'user-token' ? 'user-1' : null)),
    log: vi.fn((_message: string) => {}),
  };
}
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('https://project.supabase.co/functions/v1/create-order', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://tienda.example', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const answer = async (response: Response) => ({ status: response.status, body: await response.json() });

test('the integrity signature matches the Wompi documentation example', async () => {
  const value = 'prod_integrity_Z5mMke9x0k8gpErbDqwrJXMqsI6SFli6';
  expect(await integritySignature({ reference: 'sk8-438k4-xmxm392-sn2m', amountCents: 2490000, currency: 'COP' }, value))
    .toBe('37c8407747e595535433ef8f6a811d853cd943046624a0ec04662b17bbf33bf5');
  const expirationTime = '2023-06-09T20:28:50.000Z';
  expect(await integritySignature({ reference: 'r', amountCents: 5, currency: 'COP', expirationTime }, 's'))
    .toBe(await sha256Hex(`r5COP${expirationTime}s`));
});

test('the event checksum joins the named values, the timestamp and the events value', async () => {
  const event = {
    data: { transaction: { id: '1234-1610641025-49201', status: 'APPROVED', amount_in_cents: 4490000 } },
    signature: { properties: ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'] },
    timestamp: 1530291411,
  };
  expect(await eventChecksum(event, 'abc')).toBe(await sha256Hex('1234-1610641025-49201APPROVED44900001530291411abc'));
});

test('comparison rejects different values and lengths', () => {
  expect(timingSafeEqual('abc', 'abc')).toBe(true);
  for (const other of ['abd', 'ab', 'abcd', '']) expect(timingSafeEqual('abc', other)).toBe(false);
});

test('a new order answers the code and a signed Wompi link built from server settings', async () => {
  const deps = createDeps();
  const response = await handleCreateOrder(post(ORDER, { authorization: 'Bearer user-token' }), deps);
  expect(response.headers.get('access-control-allow-origin')).toBe('https://tienda.example');
  expect(response.headers.get('cache-control')).toBe('no-store');
  const { status, body } = await answer(response);
  expect(status).toBe(200);
  expect(body.code).toBe(ATTEMPT.code);
  expect(body.totalCop).toBe(91900);
  const url = new URL(body.checkoutUrl);
  expect(url.origin + url.pathname).toBe('https://checkout.wompi.co/p/');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    'public-key': 'pub_test_abc',
    currency: 'COP',
    'amount-in-cents': '9190000',
    reference: ATTEMPT.reference,
    'signature:integrity': await sha256Hex(`${ATTEMPT.reference}9190000COP${ATTEMPT.expires_at}test_integrity_value`),
    'redirect-url': `https://tienda.example/pedido/${ATTEMPT.code}`,
    'expiration-time': ATTEMPT.expires_at,
  });
  expect(body.checkoutUrl).not.toContain('example.com');
  expect(deps.rpc.mock.calls).toEqual([
    ['create_order', { p_key: ORDER.idempotencyKey, p_user: 'user-1', p_buyer: BUYER, p_lines: ORDER.lines }],
    ['create_payment_attempt', { p_code: ATTEMPT.code, p_email: BUYER.email }],
  ]);
});

test('without a valid user token the order is a guest order', async () => {
  for (const headers of [{}, { authorization: 'Bearer publishable' }] as Record<string, string>[]) {
    const deps = createDeps();
    expect((await handleCreateOrder(post(ORDER, headers), deps)).status).toBe(200);
    expect(deps.rpc.mock.calls[0][1].p_user).toBeNull();
  }
});

test('a retry asks only for a new attempt', async () => {
  const deps = createDeps();
  const { status, body } = await answer(await handleCreateOrder(post({ code: ATTEMPT.code, email: BUYER.email }), deps));
  expect(status).toBe(200);
  expect(body.checkoutUrl).toContain('checkout.wompi.co');
  expect(deps.rpc.mock.calls).toEqual([['create_payment_attempt', { p_code: ATTEMPT.code, p_email: BUYER.email }]]);
});

test.each<[string, unknown]>([
  ['not JSON', '{'],
  ['a list', []],
  ['nothing', {}],
  ['a user id', { ...ORDER, userId: 'someone' }],
  ['a user id in the buyer', { ...ORDER, buyer: { ...BUYER, userId: 'someone' } }],
  ['a price', { ...ORDER, lines: [{ ...ORDER.lines[0], price: 1 }] }],
  ['a redirect', { ...ORDER, redirectUrl: 'https://evil.example' }],
  ['a total', { ...ORDER, total: 1 }],
  ['no idempotency value', { buyer: BUYER, lines: ORDER.lines }],
  ['a bad idempotency value', { ...ORDER, idempotencyKey: '1' }],
  ['a bad phone', { ...ORDER, buyer: { ...BUYER, phone: '12' } }],
  ['no acceptance', { ...ORDER, buyer: { ...BUYER, acceptPolicy: false } }],
  ['no lines', { ...ORDER, lines: [] }],
  ['eleven units', { ...ORDER, lines: [{ ...ORDER.lines[0], quantity: 11 }] }],
  ['too many lines', { ...ORDER, lines: Array(21).fill(ORDER.lines[0]) }],
  ['a retry with extras', { code: ATTEMPT.code, email: BUYER.email, amount: 1 }],
])('a body with %s is rejected', async (_, body) => {
  const deps = createDeps();
  expect((await handleCreateOrder(post(body), deps)).status).toBe(400);
  expect(deps.rpc).not.toHaveBeenCalled();
});

test('size limit, content type and method are enforced', async () => {
  const deps = createDeps();
  expect((await handleCreateOrder(post(`{"a":"${'x'.repeat(20_000)}"}`), deps)).status).toBe(413);
  expect((await handleCreateOrder(post(ORDER, { 'content-type': 'text/plain' }), deps)).status).toBe(415);
  const get = new Request('https://x', { headers: { origin: 'https://tienda.example' } });
  expect((await handleCreateOrder(get, deps)).status).toBe(405);
  expect(deps.rpc).not.toHaveBeenCalled();
});

test('only configured and packaged-app origins are allowed', async () => {
  const deps = createDeps();
  for (const origin of ['https://tienda.example', 'https://www.tienda.example', 'https://localhost', 'capacitor://localhost']) {
    const preflight = await handleCreateOrder(new Request('https://x', { method: 'OPTIONS', headers: { origin } }), deps);
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(origin);
    expect(preflight.headers.get('access-control-allow-headers')).toContain('authorization');
  }
  for (const origin of ['https://evil.example', 'https://tienda.example.evil.com', 'http://localhost', 'null']) {
    for (const request of [new Request('https://x', { method: 'OPTIONS', headers: { origin } }), post(ORDER, { origin })]) {
      const response = await handleCreateOrder(request, deps);
      expect(response.status).toBe(403);
      expect(response.headers.get('access-control-allow-origin')).toBeNull();
    }
  }
  expect(deps.rpc).not.toHaveBeenCalled();
});

test.each([
  'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'WOMPI_PUBLIC_KEY', 'WOMPI_INTEGRITY_SECRET',
  'WOMPI_EVENTS_SECRET', 'SITE_URL',
])('create-order fails closed without %s', async (name) => {
  const deps = createDeps({ ...ENV, [name]: '' });
  expect(await answer(await handleCreateOrder(post(ORDER), deps))).toEqual({ status: 500, body: { error: 'not_configured' } });
  expect(deps.rpc).not.toHaveBeenCalled();
  expect(deps.log.mock.calls.flat().join()).not.toMatch(/_value|pub_test/);
});

test('a public key with an unknown prefix or a non-https site is not configured', async () => {
  for (const env of [{ ...ENV, WOMPI_PUBLIC_KEY: 'abc' }, { ...ENV, SITE_URL: 'javascript:alert(1)' }])
    expect((await handleCreateOrder(post(ORDER), createDeps(env))).status).toBe(500);
});

test.each([
  ['insufficient_stock', 409],
  ['shipping_not_configured', 409],
  ['nothing_to_pay', 409],
  ['idempotency_conflict', 409],
  ['already_paid', 409],
  ['order_expired', 409],
  ['not_payable', 409],
  ['too_many_attempts', 429],
  ['too_many_open_orders', 429],
  ['order_not_found', 404],
  ['invalid_buyer', 400],
  ['invalid_lines', 400],
])('the database refusal %s is passed on', async (message, status) => {
  const deps = createDeps();
  const lines = [{ productId: 'vestido-globos', color: 'Rojo', size: '8', available: 0 }];
  deps.rpc.mockResolvedValue({ data: null, error: { message, details: JSON.stringify(lines) } });
  expect(await answer(await handleCreateOrder(post(ORDER), deps))).toEqual({
    status,
    body: { error: message, ...(message === 'insufficient_stock' ? { lines } : {}) },
  });
});

test('other failures answer a generic error and log no buyer data', async () => {
  const deps = createDeps();
  deps.rpc.mockResolvedValue({ data: null, error: { message: `failed for ${BUYER.email}`, code: '23505' } });
  expect(await answer(await handleCreateOrder(post(ORDER), deps))).toEqual({ status: 500, body: { error: 'server_error' } });
  deps.rpc.mockRejectedValue(new Error(BUYER.phone));
  expect((await handleCreateOrder(post(ORDER), deps)).status).toBe(500);
  const logged = deps.log.mock.calls.flat().join();
  expect(logged).toContain('23505');
  expect(logged).not.toContain(BUYER.email);
  expect(logged).not.toContain(BUYER.phone);
});

const TRANSACTION = {
  id: '1-2-3', status: 'APPROVED', reference: ATTEMPT.reference, amount_in_cents: 9190000, currency: 'COP',
  customer_email: BUYER.email,
};

async function signed(over: Record<string, unknown> = {}, value = ENV.WOMPI_EVENTS_SECRET) {
  const event = {
    event: 'transaction.updated',
    environment: 'test',
    data: { transaction: { ...TRANSACTION } },
    signature: { properties: ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'], checksum: '' },
    timestamp: 1530291411,
    ...over,
  };
  const t = TRANSACTION;
  event.signature.checksum ||= await sha256Hex(`${t.id}${t.status}${t.amount_in_cents}${event.timestamp}${value}`);
  return event;
}
function eventDeps(api: unknown = { data: TRANSACTION }, env: Record<string, string | undefined> = ENV) {
  return {
    env,
    rpc: vi.fn(async (_name: string, _args: Record<string, unknown>): Promise<RpcResult> => ok('applied')),
    fetch: vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(api), { status: 200 })),
    log: vi.fn((_message: string) => {}),
    timeoutMs: 20,
  };
}
const event = (body: unknown) =>
  new Request('https://x/wompi-events', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
const APPLIED = ['apply_transaction', {
  p_id: '1-2-3', p_status: 'APPROVED', p_reference: ATTEMPT.reference, p_amount_cents: 9190000, p_currency: 'COP',
}];

test('a valid event applies what the Wompi API says', async () => {
  const deps = eventDeps();
  expect((await handleWompiEvent(event(await signed()), deps)).status).toBe(200);
  expect(deps.fetch.mock.calls[0][0]).toBe('https://sandbox.wompi.co/v1/transactions/1-2-3');
  expect(deps.rpc.mock.calls).toEqual([APPLIED]);
  expect(deps.log.mock.calls.flat().join()).not.toContain(BUYER.email);
});

test('the checksum is compared without case', async () => {
  const body = await signed();
  body.signature.checksum = body.signature.checksum.toUpperCase();
  expect((await handleWompiEvent(event(body), eventDeps())).status).toBe(200);
});

test('production settings use the production API', async () => {
  const deps = eventDeps(undefined, { ...ENV, WOMPI_PUBLIC_KEY: 'pub_prod_abc' });
  expect((await handleWompiEvent(event(await signed({ environment: 'prod' })), deps)).status).toBe(200);
  expect(deps.fetch.mock.calls[0][0]).toBe('https://production.wompi.co/v1/transactions/1-2-3');
});

test('the API data wins over what the event says', async () => {
  const deps = eventDeps({ data: { ...TRANSACTION, status: 'DECLINED', reference: 'other-1', amount_in_cents: 100 } });
  expect((await handleWompiEvent(event(await signed()), deps)).status).toBe(200);
  expect(deps.rpc.mock.calls[0][1]).toEqual({
    p_id: '1-2-3', p_status: 'DECLINED', p_reference: 'other-1', p_amount_cents: 100, p_currency: 'COP',
  });
});

const rejected = async (body: unknown, status: number, deps = eventDeps()) => {
  expect((await handleWompiEvent(event(body), deps)).status).toBe(status);
  expect(deps.fetch).not.toHaveBeenCalled();
  expect(deps.rpc).not.toHaveBeenCalled();
};

test('forged checksums and changed fields are rejected', async () => {
  await rejected(await signed({}, 'other'), 401);
  for (const change of [{ status: 'VOIDED' }, { amount_in_cents: 1 }, { id: '9' }])
    await rejected(await signed({ data: { transaction: { ...TRANSACTION, ...change } } }), 401);
  await rejected({ ...(await signed()), timestamp: 1 }, 401);
});

test.each<[string, string[]]>([
  ['missing', ['transaction.nope']],
  ['nested-invalid', ['transaction.id.length']],
  ['not a value', ['transaction']],
  ['prototype', ['transaction.__proto__']],
  ['constructor', ['constructor.name']],
  ['inherited', ['transaction.toString']],
  ['empty', []],
])('%s signature properties are rejected', async (_, properties) => {
  await rejected(await signed({ signature: { properties, checksum: 'a'.repeat(64) } }), 400);
});

test('malformed, oversized and wrong-environment events are rejected', async () => {
  await rejected('{', 400);
  await rejected(null, 400);
  await rejected({}, 400);
  await rejected(await signed({ timestamp: 'x' }), 400);
  await rejected('x'.repeat(70_000), 413);
  await rejected(await signed({ environment: 'prod' }), 400);
  const deps = eventDeps();
  expect((await handleWompiEvent(new Request('https://x'), deps)).status).toBe(405);
});

test.each(['WOMPI_EVENTS_SECRET', 'WOMPI_PUBLIC_KEY', 'SUPABASE_SERVICE_ROLE_KEY'])('events fail closed without %s', async (name) => {
  await rejected(await signed(), 500, eventDeps(undefined, { ...ENV, [name]: undefined }));
});

test('other events and unknown references are safely ignored', async () => {
  const other = eventDeps();
  expect((await handleWompiEvent(event(await signed({ event: 'nequi_token.updated' })), other)).status).toBe(200);
  expect(other.rpc).not.toHaveBeenCalled();
  const deps = eventDeps();
  deps.rpc.mockResolvedValue(ok('unknown_reference'));
  expect((await handleWompiEvent(event(await signed()), deps)).status).toBe(200);
});

test('API and database failures ask Wompi to retry', async () => {
  const body = await signed();
  const failures = [
    async () => new Response('no', { status: 500 }),
    async () => new Response('{}', { status: 404 }),
    async () => new Response('not json', { status: 200 }),
    async () => new Response(JSON.stringify({ data: { ...TRANSACTION, id: 'other' } })),
    async () => new Response(JSON.stringify({ data: { ...TRANSACTION, amount_in_cents: '9190000' } })),
    async () => {
      throw new Error('offline');
    },
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('timeout')))),
  ];
  for (const failure of failures) {
    const deps = eventDeps();
    deps.fetch.mockImplementation(failure);
    expect((await handleWompiEvent(event(body), deps)).status).toBe(502);
    expect(deps.rpc).not.toHaveBeenCalled();
  }
  const deps = eventDeps();
  deps.rpc.mockResolvedValue({ data: null, error: { message: 'down' } });
  expect((await handleWompiEvent(event(body), deps)).status).toBe(500);
});

test('both functions work against the real database functions', async () => {
  const db = new PGlite();
  await db.exec(STUB);
  await db.exec(first);
  await db.exec(second);
  await db.exec(third);
  await db.exec(seed);
  const rpc = serviceRpc(db);
  // Three dresses with the seeded 20.000 shipping: each dress 10.000 less, shipping unchanged.
  const lines = [{ productId: 'vestido-globos', color: 'Rojo', size: '8', quantity: 2 }, { productId: 'vestido-elefantita', color: 'Rojo', size: '0-6 meses', quantity: 1 }];
  const created = await answer(await handleCreateOrder(post({ ...ORDER, lines }), { ...createDeps(), rpc }));
  expect(created.status).toBe(200);
  expect(created.body.totalCop).toBe(2 * 69900 + 79900 + 20000);
  const link = new URL(created.body.checkoutUrl);
  const transaction = {
    ...TRANSACTION,
    reference: link.searchParams.get('reference'),
    amount_in_cents: Number(link.searchParams.get('amount-in-cents')),
  };
  expect(transaction.amount_in_cents).toBe((2 * 69900 + 79900 + 20000) * 100);
  const deps = { ...eventDeps({ data: transaction }), rpc };
  expect((await handleWompiEvent(event(await signed()), deps)).status).toBe(200);
  expect((await db.query('select payment_status, stock_state from orders')).rows).toEqual([
    { payment_status: 'paid', stock_state: 'sold' },
  ]);
  await db.close();
}, 60_000);

test('S16c: the production environment needs an https site address', async () => {
  const prod = { ...ENV, WOMPI_PUBLIC_KEY: 'pub_prod_abc', WOMPI_PRIVATE_KEY: 'prv_prod_value' };
  const status = async (env: typeof ENV) => (await handleCreateOrder(post(ORDER), createDeps(env))).status;
  expect(await status({ ...prod, SITE_URL: 'http://tienda.example' })).toBe(500);
  expect(await status(prod)).toBe(200);
  // The sandbox may run against a local site.
  expect(await status({ ...ENV, SITE_URL: 'http://localhost:5173' })).toBe(200);
});

const jwt = (role: string) => `head.${btoa(JSON.stringify({ role, email: BUYER.email }))}.sign`;

test.each<[string, () => Promise<string | null>]>([
  ['is refused', async () => null],
  ['fails', async () => Promise.reject(new Error(BUYER.email))],
])('S16d: a signed-in user token whose check %s is logged without personal data', async (_, check) => {
  const deps = createDeps();
  deps.userId.mockImplementation(check);
  const token = jwt('authenticated');
  expect((await handleCreateOrder(post(ORDER, { authorization: `Bearer ${token}` }), deps)).status).toBe(200);
  expect(deps.rpc.mock.calls[0][1].p_user).toBeNull();
  expect(deps.log.mock.calls).toEqual([['create-order: signed-in token check failed']]);
});

test('S16d: guests, who send the public key, are not logged', async () => {
  for (const token of [jwt('anon'), 'sb_publishable_abc', 'a.b.c']) {
    const deps = createDeps();
    expect((await handleCreateOrder(post(ORDER, { authorization: `Bearer ${token}` }), deps)).status).toBe(200);
    expect(deps.log).not.toHaveBeenCalled();
  }
});

test('S16m: an http site address blocks prod orders but signed events are still recorded', async () => {
  const env = { ...ENV, WOMPI_PUBLIC_KEY: 'pub_prod_abc', SITE_URL: 'http://tienda.example' };
  const create = createDeps(env);
  for (const body of [ORDER, { code: ATTEMPT.code, email: BUYER.email }])
    expect(await answer(await handleCreateOrder(post(body), create))).toEqual({ status: 500, body: { error: 'not_configured' } });
  expect(create.rpc).not.toHaveBeenCalled();
  const deps = eventDeps(undefined, env);
  expect((await handleWompiEvent(event(await signed({ environment: 'prod' })), deps)).status).toBe(200);
  expect(deps.rpc.mock.calls).toEqual([APPLIED]);
});

test('a store on this computer sends no return address: Wompi refuses links with a local one', async () => {
  const link = async (site: string) =>
    new URL((await answer(await handleCreateOrder(post(ORDER), createDeps({ ...ENV, SITE_URL: site })))).body.checkoutUrl);
  for (const site of ['http://127.0.0.1:5173', 'http://localhost:5173/']) {
    const url = await link(site);
    expect(url.searchParams.has('redirect-url')).toBe(false);
    expect(url.searchParams.get('signature:integrity')).toMatch(/^[0-9a-f]{64}$/);
  }
  expect((await link('https://tienda.example')).searchParams.get('redirect-url')).toBe(`https://tienda.example/pedido/${ATTEMPT.code}`);
});

test('the private key goes only to Wompi, to read the transaction', async () => {
  const deps = eventDeps(undefined, { ...ENV, WOMPI_PRIVATE_KEY: 'prv_test_value' });
  const response = await handleWompiEvent(event(await signed()), deps);
  expect(response.status).toBe(200);
  expect(await response.text()).not.toContain('prv_test_value');
  const [url, init] = deps.fetch.mock.calls[0];
  expect(url).toBe('https://sandbox.wompi.co/v1/transactions/1-2-3');
  expect(new Headers(init.headers).get('authorization')).toBe('Bearer prv_test_value');
  // A redirect would carry the key elsewhere.
  expect(init.redirect).toBe('error');
  expect(JSON.stringify(deps.log.mock.calls)).not.toContain('prv_test_value');
});

test('a private key of the other environment is never sent, and paid events are still recorded', async () => {
  const deps = eventDeps(undefined, { ...ENV, WOMPI_PRIVATE_KEY: 'prv_prod_value' });
  expect((await handleWompiEvent(event(await signed()), deps)).status).toBe(200);
  expect(deps.rpc.mock.calls).toEqual([APPLIED]);
  expect(new Headers(deps.fetch.mock.calls[0][1].headers).has('authorization')).toBe(false);
});

test('a read that Wompi refuses is retried and its status logged', async () => {
  const deps = eventDeps(undefined, { ...ENV, WOMPI_PRIVATE_KEY: 'prv_test_value' });
  deps.fetch.mockImplementation(async () => new Response('{}', { status: 404 }));
  expect((await handleWompiEvent(event(await signed()), deps)).status).toBe(502);
  expect(deps.log.mock.calls).toEqual([['wompi-events: could not read transaction 1-2-3 (404)']]);
});

test('the sandbox works without the private key', async () => {
  const deps = eventDeps();
  expect((await handleWompiEvent(event(await signed()), deps)).status).toBe(200);
  expect(new Headers(deps.fetch.mock.calls[0][1].headers).has('authorization')).toBe(false);
});

test('production does not sell without its private key, and keys of two environments never mix', async () => {
  const prod = { ...ENV, WOMPI_PUBLIC_KEY: 'pub_prod_abc' };
  const status = async (env: Record<string, string | undefined>) => (await handleCreateOrder(post(ORDER), createDeps(env))).status;
  expect(await status(prod)).toBe(500);
  expect(await status({ ...prod, WOMPI_PRIVATE_KEY: 'prv_test_value' })).toBe(500);
  expect(await status({ ...prod, WOMPI_PRIVATE_KEY: 'prv_prod_value' })).toBe(200);
});
