// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import first from '../../supabase/migrations/0001_catalog_and_accounts.sql?raw';
import second from '../../supabase/migrations/0002_colors_and_variants.sql?raw';
import third from '../../supabase/migrations/0003_orders_and_payments.sql?raw';
import seed from '../../supabase/seed.sql?raw';
import { DEPARTMENTS } from '../../supabase/functions/_shared/checkout.ts';
import { SAMPLE_PRODUCTS, type Product } from '../lib/catalog';
import { priceLines } from '../lib/pricing';
import { ITEM_COLUMNS, ORDER_COLUMNS } from '../lib/supabase';
import { STUB, as, serviceRpc, type Role } from '../test/supabaseStub';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const KEY = (n: number) => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;

const BUYER = {
  name: 'Ana Pérez',
  email: 'ana@example.com',
  phone: '3001234567',
  department: 'Antioquia',
  city: 'Medellín',
  address: 'Calle 1 # 2-3',
  details: 'Apto 301',
  acceptPolicy: true,
};
const COLOR: Record<string, string> = {
  'vestido-elefantita': 'Rojo', 'vestido-globos': 'Rojo', 'conjunto-denim': 'Azul', 'balaca-rosa': 'Rosado',
};
const line = (productId: string, size: string, quantity: number, color = COLOR[productId] ?? 'Rojo') =>
  ({ productId, color, size, quantity });
const GLOBOS = line('vestido-globos', '8', 2);

let db: PGlite;
let rpc: ReturnType<typeof serviceRpc>;

const rows = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows;
const one = async (sql: string) => (await rows(sql))[0];
const run = (role: Role, sql: string, uid = '') => as(db, role, uid, sql);
const stock = async (id = 'vestido-globos', size = '8', color = COLOR[id]) =>
  (await one(`select stock from product_variants where product_id = '${id}' and color = '${color}' and size = '${size}'`)).stock;
const snapshot = async () => ({
  settings: await rows('select * from store_settings'),
  variants: await rows('select * from product_variants order by product_id, color, size'),
  orders: await rows('select * from orders order by id'),
  items: await rows('select * from order_items order by order_id, product_id, color, size'),
  attempts: await rows('select * from payment_attempts order by reference'),
});

type Attempt = { code: string; reference: string; amount_cents: number; currency: string; expires_at: string; total_cop: number };

async function call<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await rpc(name, args);
  if (error) throw Object.assign(new Error(error.message), { details: error.details });
  return data as T;
}
const order = async (key = 1, lines: unknown = [GLOBOS], buyer: Record<string, unknown> = {}, user: string | null = null) =>
  (await call<{ code: string }>('create_order', { p_key: KEY(key), p_user: user, p_buyer: { ...BUYER, ...buyer }, p_lines: lines })).code;
const attempt = (code: string, email = BUYER.email) => call<Attempt>('create_payment_attempt', { p_code: code, p_email: email });
const apply = (id: string, status: string, a: Attempt, over: { amount?: number; currency?: string; reference?: string } = {}) =>
  call<string>('apply_transaction', {
    p_id: id,
    p_status: status,
    p_reference: over.reference ?? a.reference,
    p_amount_cents: over.amount ?? a.amount_cents,
    p_currency: over.currency ?? a.currency,
  });
const stored = (code: string) => one(`select * from orders where code = '${code}'`);
const expire = (code: string) => db.query(`update orders set reserved_until = now() - interval '1 minute' where code = $1`, [code]);
const rejects = async (promise: () => Promise<unknown>, message: string | RegExp) => {
  const before = await snapshot();
  await expect(promise()).rejects.toThrow(message);
  expect(await snapshot()).toEqual(before);
};
const status = async (role: Role, code: string, email: string) =>
  (await as(db, role, role === 'authenticated' ? B : '', 'select public.order_status($1, $2) as result', [code, email]))
    .rows[0].result as Record<string, unknown> | null;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(first);
  await db.exec(second);
  await db.exec(third);
  await db.exec(seed);
  await db.exec(`insert into auth.users values ('${A}'), ('${B}')`);
  await db.exec(`insert into products (id, name, category, audience, price_cop)
      values ('balaca-rosa', 'Balaca Rosa', 'Accesorios', 'Niña', 25000);
    insert into product_colors (product_id, name, swatch, image, image_alt)
      values ('balaca-rosa', 'Rosado', '#f0609a', '/x.jpg', 'x');
    insert into product_variants values ('balaca-rosa', 'Rosado', '8', 5);`);
  rpc = serviceRpc(db);
}, 60_000);
beforeEach(async () => {
  await db.exec(`
    delete from orders;
    update product_variants set stock = 5;
    update products set price_cop = 79900, active = true where id = 'vestido-globos';
    update store_settings set shipping_cop = 20000;
  `);
});
afterAll(async () => {
  await db.close();
});

test('the settings table holds exactly one row, with the flat shipping cost of 20.000', async () => {
  const fresh = new PGlite();
  await fresh.exec(STUB);
  await fresh.exec(first);
  await fresh.exec(second);
  await fresh.exec(third);
  const all = async () => (await fresh.query('select shipping_cop from store_settings')).rows;
  expect(await all()).toEqual([{ shipping_cop: 20000 }]);
  for (const sql of [
    'insert into store_settings (id) values (true)',
    'insert into store_settings (id) values (false)',
    'delete from store_settings',
    'truncate store_settings',
    'update store_settings set shipping_cop = -1',
  ])
    await expect(fresh.query(sql)).rejects.toThrow();
  expect(await all()).toEqual([{ shipping_cop: 20000 }]);
  await fresh.close();
}, 60_000);

test('every new table has row-level security', async () => {
  expect(await rows(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
    and not relrowsecurity`)).toEqual([]);
});

test('clients cannot write orders or settings, nor read payment attempts', async () => {
  const code = await order(1, [GLOBOS], {}, A);
  await attempt(code);
  const before = await snapshot();
  for (const role of ['anon', 'authenticated'] as const) {
    for (const sql of [
      'update store_settings set shipping_cop = 0',
      'delete from store_settings',
      'insert into store_settings default values',
      "insert into orders (code) values ('x')",
      "update orders set payment_status = 'paid'",
      'update orders set total_cop = 1',
      'delete from orders',
      'truncate orders cascade',
      "insert into order_items values (gen_random_uuid(), 'x', 'x', '8', 'x', 1, 1)",
      'update order_items set unit_price_cop = 1',
      'delete from order_items',
      'select * from payment_attempts',
      'update payment_attempts set amount_cents = 1',
      'delete from payment_attempts',
    ])
      await expect(run(role, sql, A)).rejects.toThrow(/permission denied/);
    expect((await run(role, 'select shipping_cop from store_settings', A)).rows).toEqual([{ shipping_cop: 20000 }]);
  }
  await expect(run('anon', 'select code from orders')).rejects.toThrow(/permission denied/);
  await expect(run('anon', 'select name from order_items')).rejects.toThrow(/permission denied/);
  expect(await snapshot()).toEqual(before);
});

test('only order_status can be executed by clients', async () => {
  const executable = async (role: Role) =>
    (await rows(`select proname from pg_proc where pronamespace = 'public'::regnamespace
      and has_function_privilege('${role}', oid, 'execute') order by 1`)).map((r) => r.proname);
  expect(await executable('anon')).toEqual(['order_status']);
  expect(await executable('authenticated')).toEqual(['order_status']);
  expect(await executable('service_role')).toEqual(
    ['apply_transaction', 'create_order', 'create_payment_attempt', 'order_status', 'release_expired_reservations'],
  );
  // Security definer functions never resolve names through a caller's search path.
  expect(await rows(`select proname from pg_proc where pronamespace = 'public'::regnamespace
    and (proconfig is null or not 'search_path=""' = any (proconfig))`)).toEqual([]);
  const before = await snapshot();
  for (const role of ['anon', 'authenticated'] as const)
    for (const sql of [
      `select public.create_order('${KEY(1)}', null, '{}', '[]')`,
      "select public.create_payment_attempt('x', 'y')",
      "select public.apply_transaction('1', 'APPROVED', 'x', 1, 'COP')",
      'select public.release_expired_reservations()',
    ])
      await expect(run(role, sql)).rejects.toThrow(/permission denied/);
  expect(await snapshot()).toEqual(before);
});

test('a user reads only their own orders and items, without internal columns', async () => {
  const mine = await order(1, [GLOBOS], {}, A);
  await order(2, [line('conjunto-denim', '8', 1)], { email: 'bea@example.com' }, B);
  await order(3, [line('conjunto-denim', '10', 1)]);
  expect((await run('authenticated', 'select code from orders', A)).rows).toEqual([{ code: mine }]);
  expect((await run('authenticated', 'select product_id from order_items', A)).rows).toEqual([{ product_id: 'vestido-globos' }]);
  for (const column of ['needs_attention', 'attention_reason', 'idempotency_key', 'request_hash'])
    await expect(run('authenticated', `select ${column} from orders`, A)).rejects.toThrow(/permission denied/);
});

test('S19: the columns the store reads for Mis pedidos are granted, for the own orders only', async () => {
  const mineCode = await order(1, [GLOBOS], {}, A);
  const other = await order(2, [line('conjunto-denim', '8', 1)], { email: 'bea@example.com' }, B);
  const read = async (uid: string, filter: string) =>
    (await run('authenticated', `select ${ORDER_COLUMNS} from orders where user_id = '${filter}' order by created_at desc limit 50`, uid)).rows;
  const items = async (uid: string) =>
    (await run('authenticated', `select o.code, ${ITEM_COLUMNS.split(', ').map((c) => `i.${c}`).join(', ')}
      from order_items i join orders o on o.id = i.order_id`, uid)).rows;
  expect((await read(A, A)).map((r) => r.code)).toEqual([mineCode]);
  expect(await read(A, B)).toEqual([]);
  expect((await read(B, B)).map((r) => r.code)).toEqual([other]);
  expect((await items(A)).map((r) => r.code)).toEqual([mineCode]);
  await expect(run('anon', `select ${ORDER_COLUMNS} from orders`)).rejects.toThrow(/permission denied/);
});

test('an order is priced by the server, keeps a snapshot, reserves stock and has an unguessable code', async () => {
  const code = await order(1, [
    { ...line('vestido-globos', '8', 1), price: 1, name: 'x' },
    line('conjunto-denim', '8', 1),
    line('vestido-globos', '8', 2),
  ]);
  expect(code).toMatch(/^[0-9A-F]{16}$/);
  // Three dresses and a set: four units, each costs 10.000 less (sets count as dresses).
  expect(await stored(code)).toMatchObject({
    subtotal_cop: 3 * 79900 + 84900,
    discount_cop: 40000,
    shipping_cop: 20000,
    total_cop: 3 * 69900 + 74900 + 20000,
    payment_status: 'pending',
    fulfilment_status: 'new',
    stock_state: 'reserved',
    needs_attention: false,
    user_id: null,
    full_name: BUYER.name,
  });
  expect(await one(`select (reserved_until - created_at)::text as ttl, policy_accepted_at is not null as accepted from orders`))
    .toEqual({ ttl: '02:00:00', accepted: true });
  expect(await rows('select product_id, color, size, name, quantity, list_price_cop, unit_price_cop from order_items order by product_id')).toEqual([
    { product_id: 'conjunto-denim', color: 'Azul', size: '8', name: 'Conjunto Denim', quantity: 1, list_price_cop: 84900, unit_price_cop: 74900 },
    { product_id: 'vestido-globos', color: 'Rojo', size: '8', name: 'Vestido Globos', quantity: 3, list_price_cop: 79900, unit_price_cop: 69900 },
  ]);
  expect([await stock(), await stock('conjunto-denim')]).toEqual([2, 4]);
  expect(await order(2)).not.toBe(code);
});

test('without a shipping cost no order is created', async () => {
  await db.exec('update store_settings set shipping_cop = null');
  await rejects(() => order(), 'shipping_not_configured');
});

test('free shipping is a configured cost', async () => {
  await db.exec('update store_settings set shipping_cop = 0');
  expect(await stored(await order())).toMatchObject({ shipping_cop: 0, total_cop: 159800 });
});

const ELEFANTITA = (size: string, quantity: number) => line('vestido-elefantita', size, quantity);
const BALACA = (quantity: number) => line('balaca-rosa', '8', quantity);

test.each<[string, number, ReturnType<typeof line>[]]>([
  ['two dresses', 0, [GLOBOS]],
  ['two dresses of two models', 0, [line('vestido-globos', '8', 1), ELEFANTITA('0-6 meses', 1)]],
  ['two dresses and many accessories', 0, [GLOBOS, BALACA(5)]],
  ['two dresses and a set (sets count as dresses)', 30000, [GLOBOS, line('conjunto-denim', '8', 1)]],
  ['three sets', 30000, [line('conjunto-denim', '8', 3)]],
  ['three units of one dress', 30000, [line('vestido-globos', '8', 3)]],
  ['three dresses across models and sizes', 30000, [line('vestido-globos', '8', 1), line('vestido-globos', '10', 1), ELEFANTITA('0-6 meses', 1)]],
  ['three dresses and accessories', 30000, [line('vestido-globos', '8', 3), BALACA(2)]],
  ['four dresses', 40000, [line('vestido-globos', '8', 2), ELEFANTITA('6-12 meses', 2)]],
])('%s: the dress discount is %i', async (_, discount, lines) => {
  const code = await order(1, lines);
  const saved = await stored(code);
  const list = Number(saved.subtotal_cop);
  expect(saved).toMatchObject({ discount_cop: discount, shipping_cop: 20000, total_cop: list - discount + 20000 });
  // Dresses and sets get the discount; accessories never do.
  for (const item of await rows(`select i.list_price_cop, i.unit_price_cop, p.category from order_items i
      join products p on p.id = i.product_id`))
    expect(Number(item.list_price_cop) - Number(item.unit_price_cop)).toBe(['Vestidos', 'Conjuntos'].includes(String(item.category)) && discount ? 10000 : 0);
  // The bag shows what the server charges.
  const catalogue = (await rows('select id, category, price_cop from products')).map(
    (p) => ({ ...SAMPLE_PRODUCTS[0], id: p.id, category: p.category, price: p.price_cop }) as Product,
  );
  const shown = priceLines(lines.map((l) => ({ product: catalogue.find((p) => p.id === l.productId)!, quantity: l.quantity })), 20000);
  expect({ subtotal: shown.subtotal, discount: shown.discount, total: shown.total }).toEqual(
    { subtotal: list, discount, total: saved.total_cop },
  );
});

test('the dress discount never takes a price below zero', async () => {
  await db.exec("update products set price_cop = 8000 where id = 'vestido-globos'");
  const code = await order(1, [line('vestido-globos', '8', 3), BALACA(1)]);
  expect(await stored(code)).toMatchObject({ subtotal_cop: 24000 + 25000, discount_cop: 24000, total_cop: 25000 + 20000 });
  expect(await rows('select product_id, unit_price_cop from order_items order by product_id')).toEqual([
    { product_id: 'balaca-rosa', unit_price_cop: 25000 },
    { product_id: 'vestido-globos', unit_price_cop: 0 },
  ]);
  // Nothing left to pay cannot become an order.
  await db.exec('update store_settings set shipping_cop = 0');
  await rejects(() => order(2, [line('vestido-globos', '10', 3)]), 'nothing_to_pay');
});

test('stored prices and totals cannot contradict each other', async () => {
  const code = await order(1, [line('vestido-globos', '8', 3)]);
  const before = await snapshot();
  for (const sql of [
    `update orders set discount_cop = -1 where code = '${code}'`,
    `update orders set total_cop = total_cop + 1 where code = '${code}'`,
    `update orders set discount_cop = subtotal_cop + 1, total_cop = shipping_cop - 1 where code = '${code}'`,
    'update order_items set unit_price_cop = -1',
    'update order_items set unit_price_cop = list_price_cop + 1',
  ])
    await expect(db.query(sql)).rejects.toThrow(/check constraint/);
  expect(await snapshot()).toEqual(before);
});

test.each([
  ['no lines', []],
  ['not a list', { productId: 'vestido-globos' }],
  ['zero units', [line('vestido-globos', '8', 0)]],
  ['negative units', [line('vestido-globos', '8', -1)]],
  ['eleven units', [line('vestido-globos', '8', 11)]],
  ['eleven units across duplicates', [line('vestido-globos', '8', 6), line('vestido-globos', '8', 5)]],
  ['a fraction', [line('vestido-globos', '8', 1.5)]],
  ['text quantity', [{ ...line('vestido-globos', '8', 1), quantity: '1' }]],
  ['missing size', [{ productId: 'vestido-globos', color: 'Rojo', quantity: 1 }]],
  ['a numeric size', [{ ...line('vestido-globos', '8', 1), size: 8 }]],
  ['a size that does not exist', [line('vestido-globos', '3', 1)]],
  ['missing color', [{ productId: 'vestido-globos', size: '8', quantity: 1 }]],
  ['a color that is not text', [{ ...line('vestido-globos', '8', 1), color: 5 }]],
  ['too many lines', Array.from({ length: 21 }, () => line('vestido-globos', '8', 1))],
])('lines with %s are rejected', async (_, lines) => {
  await rejects(() => order(1, lines), 'invalid_lines');
});

test.each<[string, Record<string, unknown>]>([
  ['name', { name: 'A' }],
  ['long name', { name: 'a'.repeat(121) }],
  ['email', { email: 'ana@' }],
  ['phone', { phone: '1234567890' }],
  ['department', { department: 'Narnia' }],
  ['city', { city: ' ' }],
  ['address', { address: 'x' }],
  ['details', { details: 'x'.repeat(301) }],
  ['policy', { acceptPolicy: false }],
  ['policy as text', { acceptPolicy: 'true' }],
  ['missing name', { name: null }],
])('an invalid buyer %s is rejected', async (_, buyer) => {
  await rejects(() => order(1, [GLOBOS], buyer), 'invalid_buyer');
});

test('the database accepts every department the form offers', async () => {
  expect(DEPARTMENTS).toHaveLength(33);
  for (const [i, department] of DEPARTMENTS.entries())
    await order(100 + i, [line('conjunto-denim', '8', 1)], { department, email: `d${i}@example.com`, phone: String(3000000100 + i) }).then(() => db.exec('update product_variants set stock = 5'));
});

test('insufficient stock says what is left and takes nothing', async () => {
  await db.exec("update product_variants set stock = 1 where product_id = 'vestido-globos' and color = 'Rojo' and size = '8'");
  const lines = [line('conjunto-denim', '8', 1), GLOBOS];
  const before = await snapshot();
  const error = await order(1, lines).catch((e) => e);
  expect(error.message).toBe('insufficient_stock');
  expect(JSON.parse(error.details)).toEqual([{ productId: 'vestido-globos', color: 'Rojo', size: '8', available: 1 }]);
  expect(await snapshot()).toEqual(before);
  for (const unknown of [line('no-existe', '8', 1), line('vestido-globos', '0-6 meses', 1)])
    await rejects(() => order(2, [unknown]), 'insufficient_stock');
  await db.exec("update products set active = false where id = 'vestido-globos'");
  await rejects(() => order(3, [line('vestido-globos', '8', 1)]), 'insufficient_stock');
});

test('the last unit can be bought once', async () => {
  await db.exec("update product_variants set stock = 1 where product_id = 'vestido-globos' and color = 'Rojo' and size = '8'");
  await order(1, [line('vestido-globos', '8', 1)]);
  await rejects(() => order(2, [line('vestido-globos', '8', 1)], { email: 'bea@example.com' }), 'insufficient_stock');
  expect(await stock()).toBe(0);
});

test('a repeated submission returns the same order without reserving again', async () => {
  const code = await order(1);
  const before = await snapshot();
  // Stock, price and shipping may have changed since; the order already exists.
  await db.exec('update store_settings set shipping_cop = null');
  expect(await order(1, [line('vestido-globos', '8', 1), line('vestido-globos', '8', 1)])).toBe(code);
  await db.exec('update store_settings set shipping_cop = 20000');
  expect(await order(1, [GLOBOS], { email: 'ANA@example.com ' })).toBe(code);
  expect(await snapshot()).toEqual(before);
});

test("an idempotency value does not give away another buyer's order", async () => {
  await order(1);
  for (const [lines, buyer] of [
    [[GLOBOS], { email: 'eve@example.com' }],
    [[GLOBOS], { address: 'Otra 123' }],
    [[line('vestido-globos', '8', 1)], {}],
  ] as const)
    await rejects(() => order(1, lines, buyer), /^idempotency_conflict$/);
});

test('expired unpaid reservations are released before reserving, once', async () => {
  await db.exec("update product_variants set stock = 2 where product_id = 'vestido-globos' and color = 'Rojo' and size = '8'");
  const old = await order(1);
  await expire(old);
  const next = await order(2, [GLOBOS], { email: 'bea@example.com' });
  expect(await stored(old)).toMatchObject({ stock_state: 'released', payment_status: 'pending' });
  expect(await stored(next)).toMatchObject({ stock_state: 'reserved' });
  expect(await stock()).toBe(0);
  expect(await call('release_expired_reservations', {})).toBe(0);
  await expire(next);
  expect(await call('release_expired_reservations', {})).toBe(1);
  expect(await call('release_expired_reservations', {})).toBe(0);
  expect(await stock()).toBe(2);
});

test('each payment attempt has its own reference, the order total and 30 minutes', async () => {
  const code = await order();
  const before = Date.now();
  const one_ = await attempt(code);
  const two = await attempt(code, ' Ana@Example.com');
  expect(one_).toMatchObject({ code, amount_cents: (159800 + 20000) * 100, currency: 'COP', total_cop: 179800 });
  expect(two.reference).not.toBe(one_.reference);
  expect(one_.expires_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  const minutes = (Date.parse(one_.expires_at) - before) / 60000;
  expect(minutes).toBeGreaterThan(29);
  expect(minutes).toBeLessThan(31);
  expect(await rows('select reference, status, transaction_id from payment_attempts order by number')).toEqual(
    [one_, two].map((a) => ({ reference: a.reference, status: null, transaction_id: null })),
  );
});

test('an attempt needs the matching email and an unpaid, unexpired order', async () => {
  const code = await order();
  await rejects(() => attempt(code, 'eve@example.com'), 'order_not_found');
  await rejects(() => attempt('0000000000000000'), 'order_not_found');
  const a = await attempt(code);
  await apply('t1', 'APPROVED', a);
  await rejects(() => attempt(code), 'already_paid');
  await apply('t1', 'VOIDED', a);
  await rejects(() => attempt(code), 'not_payable');
  const late = await order(2);
  await expire(late);
  await rejects(() => attempt(late), 'order_expired');
});

test('attempts per order are limited', async () => {
  const code = await order();
  for (let i = 0; i < 20; i++) await attempt(code);
  await rejects(() => attempt(code), 'too_many_attempts');
});

test('approval marks the order paid once, however often it is repeated', async () => {
  const code = await order();
  const a = await attempt(code);
  expect(await apply('t1', 'PENDING', a)).toBe('applied');
  expect(await stored(code)).toMatchObject({ payment_status: 'pending', stock_state: 'reserved' });
  expect(await apply('t1', 'APPROVED', a)).toBe('applied');
  expect(await stored(code)).toMatchObject({
    payment_status: 'paid', stock_state: 'sold', paid_transaction_id: 't1', needs_attention: false,
  });
  expect(await one('select status, transaction_id from payment_attempts')).toEqual({ status: 'APPROVED', transaction_id: 't1' });
  const before = await snapshot();
  for (const late of ['APPROVED', 'PENDING', 'DECLINED', 'ERROR']) expect(await apply('t1', late, a)).toBe('ignored');
  expect(await apply('t2', 'DECLINED', a)).toBe('ignored');
  expect(await snapshot()).toEqual(before);
  // A paid order is never released.
  await expire(code);
  expect(await call('release_expired_reservations', {})).toBe(0);
  expect(await stock()).toBe(3);
});

test.each(['DECLINED', 'ERROR'])('%s declines the order until a new attempt', async (result) => {
  const code = await order();
  const a = await attempt(code);
  expect(await apply('t1', result, a)).toBe('applied');
  expect(await stored(code)).toMatchObject({ payment_status: 'declined', stock_state: 'reserved' });
  const b = await attempt(code);
  expect(await stored(code)).toMatchObject({ payment_status: 'pending' });
  // A late answer about the earlier attempt does not decline the new one.
  await apply('t1', result, a);
  expect(await stored(code)).toMatchObject({ payment_status: 'pending' });
  await apply('t2', 'APPROVED', b);
  expect(await stored(code)).toMatchObject({ payment_status: 'paid', paid_transaction_id: 't2', needs_attention: false });
});

test.each([
  ['amount', { amount: 100 }],
  ['currency', { currency: 'USD' }],
])('a different %s is flagged and never marks the order paid', async (_, over) => {
  const code = await order();
  const a = await attempt(code);
  expect(await apply('t1', 'APPROVED', a, over)).toBe('flagged');
  expect(await stored(code)).toMatchObject({ payment_status: 'pending', stock_state: 'reserved', needs_attention: true });
  expect(String((await stored(code)).attention_reason)).toContain('t1');
  const before = await snapshot();
  expect(await apply('t1', 'APPROVED', a, over)).toBe('flagged');
  expect((await snapshot()).orders.map((o) => o.attention_reason)).toEqual(before.orders.map((o) => o.attention_reason));
});

test('an unknown reference changes nothing', async () => {
  const a = await attempt(await order());
  const before = await snapshot();
  expect(await apply('t1', 'APPROVED', a, { reference: 'nope-1' })).toBe('unknown_reference');
  expect(await snapshot()).toEqual(before);
});

test('an unknown status is an error', async () => {
  const a = await attempt(await order());
  await rejects(() => apply('t1', 'WHATEVER', a), 'invalid_transaction');
});

test.each(['another attempt', 'the same reference'])('a second approved payment through %s is flagged', async (through) => {
  const code = await order();
  const a = await attempt(code);
  const b = through === 'another attempt' ? await attempt(code) : a;
  await apply('t1', 'APPROVED', a);
  expect(await apply('t2', 'APPROVED', b)).toBe('flagged');
  expect(await stored(code)).toMatchObject({ payment_status: 'paid', paid_transaction_id: 't1', needs_attention: true });
  expect(String((await stored(code)).attention_reason)).toContain('t2');
  const before = await snapshot();
  await apply('t2', 'APPROVED', b);
  expect((await stored(code)).attention_reason).toBe(before.orders[0].attention_reason);
  expect(await stock()).toBe(3);
});

test('voiding the payment is flagged and a late approval does not revive it', async () => {
  const code = await order();
  const a = await attempt(code);
  await apply('t1', 'APPROVED', a);
  expect(await apply('t1', 'VOIDED', a)).toBe('flagged');
  expect(await stored(code)).toMatchObject({ payment_status: 'voided', needs_attention: true });
  const before = await snapshot();
  expect(await apply('t1', 'APPROVED', a)).toBe('ignored');
  expect(await apply('t1', 'VOIDED', a)).toBe('ignored');
  expect(await snapshot()).toEqual(before);
});

test('a void that arrives before its approval wins', async () => {
  const code = await order();
  const a = await attempt(code);
  await apply('t1', 'VOIDED', a);
  await apply('t1', 'APPROVED', a);
  expect(await stored(code)).toMatchObject({ payment_status: 'voided', needs_attention: true });
});

test('voiding one of two payments keeps the order paid by the other', async () => {
  const code = await order();
  const a = await attempt(code);
  const b = await attempt(code);
  await apply('t1', 'APPROVED', a);
  await apply('t2', 'APPROVED', b);
  await apply('t1', 'VOIDED', a);
  expect(await stored(code)).toMatchObject({ payment_status: 'paid', paid_transaction_id: 't2', needs_attention: true });
});

test('a payment approved after the release takes stock again', async () => {
  const code = await order();
  const a = await attempt(code);
  await expire(code);
  await call('release_expired_reservations', {});
  expect(await stock()).toBe(5);
  expect(await apply('t1', 'APPROVED', a)).toBe('applied');
  expect(await stored(code)).toMatchObject({ payment_status: 'paid', stock_state: 'sold', needs_attention: false });
  expect(await stock()).toBe(3);
});

test('a payment approved after the release with no stock left is kept and flagged', async () => {
  await db.exec("update product_variants set stock = 2 where product_id = 'vestido-globos' and color = 'Rojo' and size = '8'");
  const code = await order(1, [GLOBOS, line('conjunto-denim', '8', 1)]);
  const a = await attempt(code);
  await expire(code);
  await order(2, [line('vestido-globos', '8', 1)], { email: 'bea@example.com' });
  expect(await apply('t1', 'APPROVED', a)).toBe('flagged');
  expect(await stored(code)).toMatchObject({ payment_status: 'paid', stock_state: 'released', needs_attention: true });
  // Nothing is taken partially.
  expect([await stock(), await stock('conjunto-denim')]).toEqual([1, 5]);
});

test('order_status needs both code and email and hides private data', async () => {
  const code = await order(1, [GLOBOS], {}, A);
  await db.exec("update orders set needs_attention = true, attention_reason = 'interno', carrier = 'Servi', tracking_number = 'G1'");
  for (const role of ['anon', 'authenticated'] as const) {
    expect(await status(role, ` ${code.toLowerCase()} `, 'ANA@example.com')).toEqual({
      code,
      paymentStatus: 'pending',
      fulfilmentStatus: 'new',
      expired: false,
      subtotal: 159800,
      discount: 0,
      shipping: 20000,
      total: 179800,
      createdAt: expect.any(String),
      carrier: 'Servi',
      trackingNumber: 'G1',
      items: [{ name: 'Vestido Globos', color: 'Rojo', size: '8', quantity: 2, listPrice: 79900, unitPrice: 79900 }],
    });
    expect(await status(role, code, 'eve@example.com')).toBeNull();
    expect(await status(role, '0000000000000000', BUYER.email)).toBeNull();
  }
  await expire(code);
  expect(await status('anon', code, BUYER.email)).toMatchObject({ expired: true, paymentStatus: 'pending' });
});

test('order_status shows the dress discount per item', async () => {
  const code = await order(1, [line('vestido-globos', '8', 3), BALACA(1)]);
  expect(await status('anon', code, BUYER.email)).toMatchObject({
    subtotal: 3 * 79900 + 25000,
    discount: 30000,
    shipping: 20000,
    total: 3 * 69900 + 25000 + 20000,
    items: [
      { name: 'Balaca Rosa', color: 'Rosado', size: '8', quantity: 1, listPrice: 25000, unitPrice: 25000 },
      { name: 'Vestido Globos', color: 'Rojo', size: '8', quantity: 3, listPrice: 79900, unitPrice: 69900 },
    ],
  });
});

test('deleting an account keeps its orders', async () => {
  const C = '00000000-0000-4000-8000-00000000000c';
  await db.exec(`insert into auth.users values ('${C}')`);
  const code = await order(1, [GLOBOS], {}, C);
  await db.exec(`delete from auth.users where id = '${C}'`);
  expect(await stored(code)).toMatchObject({ user_id: null });
});

test('functions created later are not executable by client roles', async () => {
  await db.exec(`create function public.zz_future() returns int language sql as 'select 1'`);
  const r = (
    await db.query<{ a: boolean; u: boolean }>(
      `select has_function_privilege('anon','public.zz_future()','execute') a,
              has_function_privilege('authenticated','public.zz_future()','execute') u`,
    )
  ).rows[0];
  await db.exec('drop function public.zz_future()');
  expect(r).toEqual({ a: false, u: false });
});

test('S16a: a payment link never outlives the stock reservation', async () => {
  const code = await order();
  // Inside the last 30 minutes of the reservation.
  await db.query(`update orders set reserved_until = now() + interval '10 minutes' where code = $1`, [code]);
  const late = await attempt(code);
  const reserved = new Date((await stored(code)).reserved_until as string).getTime();
  expect(Date.parse(late.expires_at)).toBe(reserved);
  expect(await one('select a.expires_at <= o.reserved_until as inside from payment_attempts a join orders o on o.id = a.order_id'))
    .toEqual({ inside: true });
});

const SMALL = [line('vestido-globos', '8', 1)];

test.each<[string, (n: number) => Record<string, string>]>([
  ['email', (n) => ({ phone: `300000000${n}` })],
  ['phone', (n) => ({ email: `p${n}@example.com` })],
])('S16b: a fourth open order for the same %s is refused without touching stock', async (_, other) => {
  for (const n of [1, 2, 3]) await order(n, SMALL, other(n));
  await rejects(() => order(4, SMALL, other(4)), /^too_many_open_orders$/);
  // A replay is not a new order.
  expect(await order(3, SMALL, other(3))).toMatch(/^[0-9A-F]{16}$/);
  expect(await stock()).toBe(2);
  // Other contacts still buy.
  await order(5, SMALL, { email: 'otra@example.com', phone: '3009999999' });
});

test('S16b: paid, expired and released orders are not open', async () => {
  const [a, b] = [await order(1, SMALL), await order(2, SMALL)];
  await order(3, SMALL);
  await apply('t1', 'APPROVED', await attempt(a));
  await order(4, SMALL);
  await rejects(() => order(5, SMALL), 'too_many_open_orders');
  await expire(b);
  await order(5, SMALL);
  expect(await stored(b)).toMatchObject({ stock_state: 'released' });
});

test('S16b: submissions for one email or phone wait for each other', async () => {
  // PGlite has one connection, so what can be observed is the locks a submission holds until it commits.
  const locks = await db.transaction(async (tx) => {
    await tx.query('select public.create_order($1, null, $2, $3)', [KEY(1), JSON.stringify(BUYER), JSON.stringify(SMALL)]);
    return (await tx.query(`select 1 from pg_locks where locktype = 'advisory'`)).rows.length;
  });
  // The idempotency value, the email and the phone.
  expect(locks).toBe(3);
});

test('S16b: email case and space variants, and a phone on its own, share the limit of 3', async () => {
  const one_ = [line('vestido-globos', '8', 1)];
  const emails = ['  Ana@Example.com ', 'ANA@EXAMPLE.COM', 'ana@example.com'];
  for (const [i, email] of emails.entries()) await order(i + 1, one_, { email, phone: `300000000${i}` });
  await rejects(() => order(4, one_, { email: ' aNa@example.COM', phone: '3000000009' }), /^too_many_open_orders$/);
  for (const n of [5, 6, 7]) await order(n, [line('conjunto-denim', '8', 1)], { email: `q${n}@example.com`, phone: '3111111111' });
  await rejects(() => order(8, one_, { email: 'q8@example.com', phone: '3111111111' }), /^too_many_open_orders$/);
  expect([await stock(), await stock('conjunto-denim')]).toEqual([2, 2]);
});

test('S17: two colors of a dress and size are two lines, each with its own stock, released to the right one', async () => {
  const lines = [line('vestido-globos', '8', 1), line('vestido-globos', '8', 2, 'Azul'), line('vestido-globos', '8', 1, 'Azul')];
  const code = await order(1, lines);
  expect(await rows('select color, size, quantity from order_items order by color')).toEqual([
    { color: 'Azul', size: '8', quantity: 3 },
    { color: 'Rojo', size: '8', quantity: 1 },
  ]);
  const left = async () => [await stock(), await stock('vestido-globos', '8', 'Azul'), await stock('vestido-globos', '8', 'Fucsia')];
  expect(await left()).toEqual([4, 2, 5]);
  expect(await status('anon', code, BUYER.email)).toMatchObject({
    items: [{ color: 'Azul', size: '8', quantity: 3 }, { color: 'Rojo', size: '8', quantity: 1 }],
  });
  await expire(code);
  await call('release_expired_reservations', {});
  expect(await left()).toEqual([5, 5, 5]);
});

test('S17: a color the product does not have has nothing available', async () => {
  const before = await snapshot();
  const error = await order(1, [line('vestido-globos', '8', 1, 'Verde')]).catch((e) => e);
  expect(error.message).toBe('insufficient_stock');
  expect(JSON.parse(error.details)).toEqual([{ productId: 'vestido-globos', color: 'Verde', size: '8', available: 0 }]);
  expect(await snapshot()).toEqual(before);
});

test('S17: a late approval takes stock again from the ordered color only', async () => {
  const code = await order(1, [line('vestido-globos', '8', 2, 'Azul')]);
  const a = await attempt(code);
  await expire(code);
  await call('release_expired_reservations', {});
  expect(await apply('t1', 'APPROVED', a)).toBe('applied');
  expect([await stock(), await stock('vestido-globos', '8', 'Azul')]).toEqual([5, 3]);
});

test('a color or size with an unpaid open order cannot be renamed or deleted', async () => {
  const code = await order(1, [line('vestido-globos', '8', 2, 'Azul')]);
  for (const sql of [
    "update product_colors set name = 'Celeste' where product_id = 'vestido-globos' and name = 'Azul'",
    "delete from product_colors where product_id = 'vestido-globos' and name = 'Azul'",
    "delete from product_variants where product_id = 'vestido-globos' and color = 'Azul' and size = '8'",
    "delete from products where id = 'vestido-globos'",
  ])
    await rejects(() => db.query(sql), /has an open order/);
  // Its stock, and any other color, can still change.
  await db.exec(`begin;
    update product_variants set stock = 9 where product_id = 'vestido-globos' and color = 'Azul' and size = '8';
    update product_colors set name = 'Cereza' where product_id = 'vestido-globos' and name = 'Rojo'; rollback;`);
  await expire(code);
  await call('release_expired_reservations', {});
  expect(await stock('vestido-globos', '8', 'Azul')).toBe(5);
  await db.exec("begin; update product_colors set name = 'Celeste' where product_id = 'vestido-globos' and name = 'Azul'; rollback;");
});

test('a late payment takes only its own color', async () => {
  const code = await order(1, [line('vestido-globos', '8', 2, 'Azul')]);
  const paid = await attempt(code);
  await expire(code);
  await call('release_expired_reservations', {});
  expect(await apply('late', 'APPROVED', paid)).toBe('applied');
  expect([await stock('vestido-globos', '8', 'Azul'), await stock('vestido-globos', '8', 'Rojo')]).toEqual([3, 5]);
});
