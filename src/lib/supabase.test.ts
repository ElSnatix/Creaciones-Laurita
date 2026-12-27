import type { SupabaseClient } from '@supabase/supabase-js';
import { expect, test, vi } from 'vitest';
import { ITEM_COLUMNS, ORDER_COLUMNS, supabaseBackend } from './supabase';

const answering = (error: unknown) =>
  supabaseBackend({
    auth: {
      onAuthStateChange: () => {},
      signUp: async () => ({ error }),
      signInWithPassword: async () => ({ error }),
      resetPasswordForEmail: async () => ({ error }),
    },
  } as unknown as SupabaseClient);

test('answers that would reveal a registered email look like success', async () => {
  for (const code of ['user_already_exists', 'email_exists', 'over_email_send_rate_limit']) {
    await answering({ code }).signUp('a@example.com', 'clave-segura');
    await answering({ code }).requestPasswordReset('a@example.com');
  }
});

test('only a sign-out the user asked for is reported as one', async () => {
  let notify!: (event: string, session: unknown) => void;
  const backend = supabaseBackend({
    auth: {
      onAuthStateChange: (callback: typeof notify) => {
        notify = callback;
      },
      signOut: async () => {
        notify('SIGNED_OUT', null);
        return { error: null };
      },
    },
  } as unknown as SupabaseClient);
  const seen: unknown[] = [];
  backend.subscribeAuth((state) => seen.push(state.signedOut));
  notify('INITIAL_SESSION', null);
  await backend.signOut();
  notify('SIGNED_OUT', null);
  expect(seen).toEqual([false, true, false]);
});

test('connection failures and rejected credentials are reported', async () => {
  const offline = { name: 'AuthRetryableFetchError' };
  await expect(answering(offline).requestPasswordReset('a@example.com')).rejects.toBe(offline);
  await expect(answering(offline).signUp('a@example.com', 'clave-segura')).rejects.toBe(offline);
  const bad = { code: 'invalid_credentials' };
  await expect(answering(bad).signIn('a@example.com', 'x')).rejects.toBe(bad);
  const weak = { code: 'weak_password' };
  await expect(answering(weak).signUp('a@example.com', 'clave-segura')).rejects.toBe(weak);
});

test('checkout calls go to the functions and report why they were refused', async () => {
  const invoke = vi.fn(async (): Promise<unknown> => ({ data: { code: 'C', checkoutUrl: 'u', totalCop: 1 }, error: null }));
  const backend = supabaseBackend({ auth: { onAuthStateChange: () => {} }, functions: { invoke } } as unknown as SupabaseClient);
  const request = { idempotencyKey: 'k', buyer: {} as never, lines: [] };
  expect(await backend.createOrder(request)).toEqual({ code: 'C', checkoutUrl: 'u', totalCop: 1 });
  expect(invoke).toHaveBeenLastCalledWith('create-order', { body: request });
  await backend.retryPayment('C', 'a@example.com');
  expect(invoke).toHaveBeenLastCalledWith('create-order', { body: { code: 'C', email: 'a@example.com' } });
  const lines = [{ productId: 'p', size: 8, available: 0 }];
  const context = new Response(JSON.stringify({ error: 'insufficient_stock', lines }), { status: 409 });
  invoke.mockResolvedValue({ data: null, error: { context } });
  await expect(backend.createOrder(request)).rejects.toMatchObject({ reason: 'insufficient_stock', lines });
  invoke.mockResolvedValue({ data: null, error: { context: new TypeError('offline') } });
  await expect(backend.createOrder(request)).rejects.toMatchObject({ reason: 'server_error', lines: [] });
});

test('shipping cost and order status are read from the database', async () => {
  const single = vi.fn(async () => ({ data: { shipping_cop: null }, error: null }));
  const rpc = vi.fn(async (): Promise<unknown> => ({ data: null, error: null }));
  const backend = supabaseBackend({
    auth: { onAuthStateChange: () => {} },
    from: () => ({ select: () => ({ single }) }),
    rpc,
  } as unknown as SupabaseClient);
  expect(await backend.loadShipping()).toBeNull();
  expect(await backend.loadOrder('C', 'a@example.com')).toBeNull();
  expect(rpc).toHaveBeenCalledWith('order_status', { p_code: 'C', p_email: 'a@example.com' });
  rpc.mockResolvedValue({ data: null, error: { code: 'X' } });
  await expect(backend.loadOrder('C', 'a@example.com')).rejects.toEqual({ code: 'X' });
});

test('S17: the catalogue is read with its colors and stock; a product without colors is left out', async () => {
  const color = (name: string, sort_order: number) => ({
    name, swatch: '#000000', image: `/${name}.jpg`, image_alt: name, image_is_sample: name === 'Azul', sort_order,
    product_variants: [{ size: '8', stock: 2 }],
  });
  const row = { name: 'n', category: 'Vestidos', audience: 'Niña', price_cop: 1000 };
  const data = [
    { ...row, id: 'con-colores', product_colors: [color('Azul', 2), color('Rojo', 1)] },
    { ...row, id: 'sin-colores', product_colors: [] },
  ];
  const query = { select: vi.fn(() => query), eq: () => query, order: () => query, then: (ok: (r: unknown) => void) => ok({ data, error: null }) };
  const backend = supabaseBackend({ auth: { onAuthStateChange: () => {} }, from: () => query } as unknown as SupabaseClient);
  const loaded = (name: string, isSample: boolean) =>
    ({ name, swatch: '#000000', image: `/${name}.jpg`, imageAlt: name, isSample, stock: { '8': 2 } });
  expect(await backend.loadProducts()).toEqual([
    { id: 'con-colores', name: 'n', category: 'Vestidos', audience: 'Niña', price: 1000, colors: [loaded('Rojo', false), loaded('Azul', true)] },
  ]);
  expect(query.select).toHaveBeenCalledWith(expect.stringContaining('product_colors'));
});

test('S19: own orders are read with the granted columns only, newest first, and say whether they expired', async () => {
  expect(ORDER_COLUMNS).toBe(
    'code, email, payment_status, fulfilment_status, stock_state, reserved_until, ' +
      'subtotal_cop, discount_cop, shipping_cop, total_cop, created_at, carrier, tracking_number',
  );
  expect(ITEM_COLUMNS).toBe('product_id, name, color, size, quantity, list_price_cop, unit_price_cop');
  const item = (name: string, color: string, size: string) =>
    ({ product_id: 'p', name, color, size, quantity: 1, list_price_cop: 2000, unit_price_cop: 1000 });
  const later = new Date(Date.now() + 3_600_000).toISOString();
  const row = (code: string, payment_status: string, stock_state: string, reserved_until: string) => ({
    code, email: 'a@example.com', payment_status, fulfilment_status: 'new', stock_state, reserved_until,
    subtotal_cop: 4000, discount_cop: 2000, shipping_cop: 500, total_cop: 2500, created_at: '2030-01-01T10:00:00+00:00',
    carrier: null, tracking_number: null,
    order_items: [item('B', 'Azul', '8'), item('A', 'Rojo', '10'), item('A', 'Rojo', '8'), item('A', 'Azul', '12')],
  });
  const past = '2020-01-01T00:00:00.123456+00:00';
  const data = [
    row('open', 'pending', 'reserved', later),
    row('late', 'pending', 'reserved', past),
    row('released', 'declined', 'released', later),
    row('paid', 'paid', 'sold', past),
    row('voided', 'voided', 'released', past),
  ];
  const calls: unknown[][] = [];
  const query: Record<string, unknown> = { then: (ok: (r: unknown) => void) => ok({ data, error: null }) };
  for (const method of ['select', 'eq', 'order', 'limit'])
    query[method] = (...args: unknown[]) => (calls.push([method, ...args]), query);
  const from = vi.fn(() => query);
  const backend = supabaseBackend({ auth: { onAuthStateChange: () => {} }, from } as unknown as SupabaseClient);
  const orders = await backend.loadOrders('ana');
  expect(from).toHaveBeenCalledWith('orders');
  expect(calls).toEqual([
    ['select', `${ORDER_COLUMNS}, order_items (${ITEM_COLUMNS})`],
    ['eq', 'user_id', 'ana'],
    ['order', 'created_at', { ascending: false }],
    ['limit', 50],
  ]);
  expect(orders.map((o) => [o.code, o.expired])).toEqual(
    [['open', false], ['late', true], ['released', true], ['paid', false], ['voided', false]],
  );
  const line = (name: string, color: string, size: string) => ({ productId: 'p', name, color, size, quantity: 1, listPrice: 2000, unitPrice: 1000 });
  expect(orders[0]).toEqual({
    code: 'open', email: 'a@example.com', paymentStatus: 'pending', fulfilmentStatus: 'new', expired: false,
    subtotal: 4000, discount: 2000, shipping: 500, total: 2500, createdAt: '2030-01-01T10:00:00+00:00',
    carrier: null, trackingNumber: null,
    items: [line('A', 'Azul', '12'), line('A', 'Rojo', '8'), line('A', 'Rojo', '10'), line('B', 'Azul', '8')],
  });
});
