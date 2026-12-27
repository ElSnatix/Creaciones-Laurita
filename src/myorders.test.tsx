import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from './App';
import type { AccountOrder } from './lib/backend';
import { ShopProvider } from './state/shop';
import { ANA, BEA, deferred, fakeBackend, orderStatus } from './test/fakeBackend';

let router: ReturnType<typeof createMemoryRouter>;
function open(path: string, backend: ReturnType<typeof fakeBackend>['backend'] | null) {
  router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  render(<StrictMode><ShopProvider backend={backend}><RouterProvider router={router} /></ShopProvider></StrictMode>);
}
const main = () => within(screen.getByRole('main'));
const mine = (over: Partial<AccountOrder> = {}): AccountOrder =>
  ({ ...orderStatus(), email: 'compra@example.com', ...over });
const OLDER = mine({
  code: '0000000000000001', paymentStatus: 'paid', fulfilmentStatus: 'shipped', carrier: 'Servientrega', trackingNumber: 'G-123',
  // Late evening in Colombia, already the next day in UTC.
  createdAt: '2030-03-05T03:00:00Z', subtotal: 239700, discount: 30000, total: 229700,
  items: [{ name: 'Vestido Globos', color: 'Azul', size: '10', quantity: 3, listPrice: 79900, unitPrice: 69900 }],
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.scrollTo = vi.fn();
});
afterEach(cleanup);

test('S19: each order shows its code, date, status, articles, totals and shipment', async () => {
  const { backend } = fakeBackend({}, ANA);
  backend.loadOrders.mockResolvedValue([mine(), OLDER]);
  open('/cuenta/pedidos', backend);
  screen.getByRole('heading', { level: 1, name: 'Mis pedidos' });
  const [first, second] = await screen.findAllByRole('article');
  expect(backend.loadOrders).toHaveBeenLastCalledWith(ANA.id);
  within(first).getByRole('heading', { name: 'Estamos confirmando tu pago' });
  within(first).getByText('Código: ABCDEF0123456789');
  within(first).getByText('1 de enero de 2030');
  within(first).getByText('1 x Vestido Globos, Rojo, talla 8');
  expect(first.textContent).toContain('$ 99.900');
  expect(first.textContent).toContain('Envío$ 20.000');
  expect(first.textContent).not.toMatch(/Descuento|Transportadora/);
  within(second).getByRole('heading', { name: 'Tu pedido va en camino' });
  within(second).getByText('4 de marzo de 2030');
  within(second).getByText('3 x Vestido Globos, Azul, talla 10');
  within(second).getByText('$ 209.700');
  expect(second.textContent).toContain('−$ 30.000');
  within(second).getByText('Transportadora: Servientrega. Guía: G-123.');
  expect(backend.loadOrder).not.toHaveBeenCalled();
});

test('S20: each article shows the photo of its color, in the list and in the order', async () => {
  const { backend } = fakeBackend({}, ANA);
  const item = { size: '8', quantity: 1, listPrice: 79900, unitPrice: 79900 };
  const items = [
    // Renamed since: the product is found by its id.
    { ...item, productId: 'vestido-globos', name: 'Nombre anterior', color: 'Azul' },
    { ...item, productId: 'ya-no-existe', name: 'Vestido Retirado', color: 'Rojo' },
  ];
  backend.loadOrders.mockResolvedValue([mine({ items })]);
  // The order on its own comes without product ids.
  backend.loadOrder.mockResolvedValue(orderStatus({ items: [{ ...item, name: 'Vestido Globos', color: 'Fucsia' }] }));
  open('/cuenta/pedidos', backend);
  const photos = (lines: HTMLElement[]) => lines.map((li) => li.querySelector('img')?.getAttribute('src'));
  const card = await screen.findByRole('article');
  const lines = within(card).getAllByRole('listitem');
  expect(photos(lines)).toEqual(['/products/vestido-globos-azul.jpg', undefined]);
  // Without a photo the article is still named.
  expect(lines[1].textContent).toContain('1 x Vestido Retirado, Rojo, talla 8');
  await userEvent.click(within(card).getByRole('button', { name: 'Ver pedido' }));
  await screen.findByRole('button', { name: 'Volver a mis pedidos' });
  expect(photos(main().getAllByRole('listitem'))).toEqual(['/products/vestido-globos-fucsia.jpg']);
});

test('S19: an order opens in place to be paid again, and going back reloads the list', async () => {
  const { backend } = fakeBackend({}, ANA);
  backend.loadOrders.mockResolvedValue([mine({ paymentStatus: 'declined' })]);
  backend.loadOrder.mockResolvedValue(orderStatus({ paymentStatus: 'declined' }));
  open('/cuenta/pedidos', backend);
  await userEvent.click(await screen.findByRole('button', { name: 'Ver pedido' }));
  await screen.findByRole('button', { name: 'Intentar pagar de nuevo' });
  expect(backend.loadOrder).toHaveBeenLastCalledWith('ABCDEF0123456789', 'compra@example.com');
  expect(router.state.location.pathname + router.state.location.search).toBe('/cuenta/pedidos');
  const before = backend.loadOrders.mock.calls.length;
  backend.loadOrders.mockResolvedValue([mine({ paymentStatus: 'paid' })]);
  await userEvent.click(screen.getByRole('button', { name: 'Volver a mis pedidos' }));
  await screen.findByRole('heading', { name: 'Pago aprobado' });
  expect(backend.loadOrders.mock.calls.length).toBeGreaterThan(before);
});

test('S19: an order that cannot be opened still has a way back', async () => {
  const { backend } = fakeBackend({}, ANA);
  backend.loadOrders.mockResolvedValue([mine()]);
  backend.loadOrder.mockRejectedValue(new Error('offline'));
  open('/cuenta/pedidos', backend);
  await userEvent.click(await screen.findByRole('button', { name: 'Ver pedido' }));
  await screen.findByText('No pudimos consultar tu pedido.');
  await userEvent.click(screen.getByRole('button', { name: 'Volver a mis pedidos' }));
  await screen.findByRole('article');
});

test('S19: loading, a failure with retry, and no orders yet', async () => {
  const { backend } = fakeBackend({}, ANA);
  const pending = deferred<AccountOrder[]>();
  backend.loadOrders.mockReturnValue(pending.promise);
  open('/cuenta/pedidos', backend);
  screen.getByText('Cargando tus pedidos…');
  await act(async () => pending.reject(new Error('offline')));
  screen.getByText('No pudimos consultar tus pedidos.');
  backend.loadOrders.mockResolvedValue([]);
  await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
  await screen.findByText('Todavía no tienes pedidos.');
  expect(main().getByRole('link', { name: 'Ver productos' }).getAttribute('href')).toBe('/');
});

test('S19: without a session nothing is asked until it is known, then signing in is offered', async () => {
  const { backend } = fakeBackend();
  const subscribe = backend.subscribeAuth;
  backend.subscribeAuth = () => () => {};
  open('/cuenta/pedidos', backend);
  screen.getByText('Cargando…');
  cleanup();
  backend.subscribeAuth = subscribe;
  open('/cuenta/pedidos', backend);
  screen.getByText('Ingresa a tu cuenta para ver los pedidos que hiciste con ella.');
  expect(main().getByRole('link', { name: 'Ingresar' }).getAttribute('href')).toBe('/cuenta');
  expect(backend.loadOrders).not.toHaveBeenCalled();
});

test('S19: without a server the page points to WhatsApp', () => {
  open('/cuenta/pedidos', null);
  screen.getByRole('heading', { name: 'Mis pedidos' });
  main().getByRole('link', { name: 'Escribir por WhatsApp' });
});

test.each(['the list', 'an open order'])('S19: a sign-out or another user leaves nothing of %s on screen', async (where) => {
  const { backend, emit } = fakeBackend({}, ANA);
  backend.loadOrders.mockResolvedValue([mine()]);
  open('/cuenta/pedidos', backend);
  await screen.findByRole('article');
  if (where === 'an open order') {
    await userEvent.click(screen.getByRole('button', { name: 'Ver pedido' }));
    await screen.findByRole('button', { name: 'Volver a mis pedidos' });
  }
  const forBea = deferred<AccountOrder[]>();
  backend.loadOrders.mockReturnValue(forBea.promise);
  act(() => emit({ user: BEA, recovery: false }));
  expect(main().queryByText(/Vestido Globos|ABCDEF0123456789/)).toBeNull();
  await act(async () => forBea.resolve([]));
  screen.getByText('Todavía no tienes pedidos.');
  act(() => emit({ user: null, recovery: false, signedOut: true }));
  main().getByRole('link', { name: 'Ingresar' });
  expect(screen.queryByText('Todavía no tienes pedidos.')).toBeNull();
});

test('S19: an answer that arrives late for the previous user is ignored', async () => {
  const { backend, emit } = fakeBackend({}, ANA);
  const forAna = deferred<AccountOrder[]>();
  backend.loadOrders.mockImplementation((id) => (id === ANA.id ? forAna.promise : Promise.resolve([])));
  open('/cuenta/pedidos', backend);
  act(() => emit({ user: BEA, recovery: false }));
  await screen.findByText('Todavía no tienes pedidos.');
  await act(async () => forAna.resolve([mine()]));
  expect(screen.queryByRole('article')).toBeNull();
});

test('S19: the account links to the orders', async () => {
  const { backend } = fakeBackend({}, ANA);
  open('/cuenta', backend);
  await userEvent.click(await screen.findByRole('link', { name: 'Mis pedidos' }));
  await screen.findByText('Todavía no tienes pedidos.');
});
