import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from './App';
import type { OrderStatus } from './lib/backend';
import { ShopProvider } from './state/shop';
import { ANA, CHECKOUT, fakeBackend, orderStatus } from './test/fakeBackend';

function open(path: string, backend: ReturnType<typeof fakeBackend>['backend'] | null) {
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  render(<StrictMode><ShopProvider backend={backend}><RouterProvider router={router} /></ShopProvider></StrictMode>);
}
async function track(code: string, email: string) {
  await userEvent.type(await screen.findByLabelText('Código del pedido'), code);
  await userEvent.type(screen.getByLabelText('Correo'), email);
  await userEvent.click(screen.getByRole('button', { name: 'Rastrear pedido' }));
}
const paid = (over: Partial<OrderStatus>) => orderStatus({ paymentStatus: 'paid', ...over });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.scrollTo = vi.fn();
});
afterEach(cleanup);

test('an order is tracked with its code, however it is typed, and its email', async () => {
  const { backend } = fakeBackend();
  backend.loadOrder.mockResolvedValue(paid({ fulfilmentStatus: 'shipped', carrier: 'Servientrega', trackingNumber: 'G-123' }));
  open('/rastrear', backend);
  await track(' abcdef01 23456789 ', ' Ana@Example.com ');
  await screen.findByRole('heading', { name: 'Tu pedido va en camino' });
  expect(backend.loadOrder).toHaveBeenLastCalledWith(CHECKOUT.code, 'ana@example.com');
  screen.getByText('Transportadora: Servientrega. Guía: G-123.');
  await userEvent.click(screen.getByRole('button', { name: 'Consultar otro pedido' }));
  screen.getByRole('heading', { name: 'Rastrear un pedido' });
});

test('a wrong code or email is explained without asking the server', async () => {
  const { backend } = fakeBackend();
  open('/rastrear', backend);
  await track('123', 'ana');
  screen.getByText('El código tiene 16 letras y números.');
  screen.getByText('Escribe un correo válido.');
  expect(backend.loadOrder).not.toHaveBeenCalled();
});

test('an order that is not found can be looked up again with another code', async () => {
  const { backend } = fakeBackend();
  backend.loadOrder.mockResolvedValue(null);
  open('/rastrear', backend);
  await track(CHECKOUT.code, 'ana@example.com');
  expect((await screen.findByRole('alert')).textContent).toBe('No encontramos un pedido con ese código y ese correo.');
  await userEvent.click(screen.getByRole('button', { name: 'Consultar otro pedido' }));
  screen.getByLabelText('Código del pedido');
});

test.each<[string, Partial<OrderStatus>]>([
  ['Pago aprobado', { fulfilmentStatus: 'new' }],
  ['Estamos preparando tu pedido', { fulfilmentStatus: 'preparing' }],
  ['Tu pedido va en camino', { fulfilmentStatus: 'shipped' }],
  ['Tu pedido fue entregado', { fulfilmentStatus: 'delivered' }],
  ['El pedido fue cancelado', { fulfilmentStatus: 'cancelled' }],
])('a paid order shows "%s"', async (title, over) => {
  const { backend } = fakeBackend();
  backend.loadOrder.mockResolvedValue(paid(over));
  open('/rastrear', backend);
  await track(CHECKOUT.code, 'ana@example.com');
  await screen.findByRole('heading', { name: title });
  expect(screen.queryByText(/Transportadora/)).toBeNull();
  expect(screen.queryByRole('button', { name: /pagar/ })).toBeNull();
});

test('a sign-out clears the order on screen', async () => {
  const { backend, emit } = fakeBackend({}, ANA);
  backend.loadOrder.mockResolvedValue(paid({}));
  open('/rastrear', backend);
  await track(CHECKOUT.code, 'ana@example.com');
  await screen.findByRole('heading', { name: 'Pago aprobado' });
  await act(async () => emit({ user: null, recovery: false, signedOut: true }));
  await screen.findByRole('heading', { name: 'Rastrear un pedido' });
  expect((screen.getByLabelText('Correo') as HTMLInputElement).value).toBe('');
});

test('S19: a note by the code field points to Mis pedidos and stays linked beside its error', async () => {
  open('/rastrear', fakeBackend().backend);
  const input = await screen.findByLabelText('Código del pedido');
  const described = () => input.getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)!.textContent);
  const note = '(Puedes consultar el código en Mi cuenta → Mis pedidos)';
  expect(described()).toEqual([note]);
  expect(screen.getByRole('link', { name: 'Mi cuenta → Mis pedidos' }).getAttribute('href')).toBe('/cuenta/pedidos');
  await userEvent.click(screen.getByRole('button', { name: 'Rastrear pedido' }));
  expect(described()).toEqual([note, 'El código tiene 16 letras y números.']);
});

test('without a server the page points to WhatsApp', () => {
  open('/rastrear', null);
  // The footer has the same link.
  expect(within(screen.getByRole('main')).getByRole('link', { name: 'Escribir por WhatsApp' })).toBeTruthy();
  expect(screen.queryByLabelText('Código del pedido')).toBeNull();
});
