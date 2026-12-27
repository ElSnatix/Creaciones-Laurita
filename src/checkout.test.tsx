import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from './App';
import { CheckoutError, type Backend } from './lib/backend';
import { SAMPLE_PRODUCTS, type Product } from './lib/catalog';
import { leaveTo } from './lib/navigate';
import { ShopProvider } from './state/shop';
import { ANA, BEA, CHECKOUT, deferred, fakeBackend, orderStatus, withStock } from './test/fakeBackend';

const BALACA: Product = {
  id: 'balaca-rosa', name: 'Balaca Rosa', category: 'Accesorios', audience: 'Niña', price: 25000,
  colors: [{ name: 'Rosado', swatch: '#f0609a', image: '/x.jpg', imageAlt: 'Balaca', isSample: false, stock: { '8': 5 } }],
};
const WITH_ACCESSORY = [...SAMPLE_PRODUCTS, BALACA];

vi.mock('./lib/navigate', () => ({ leaveTo: vi.fn() }));

let router: ReturnType<typeof createMemoryRouter>;
function open(path: string, backend: Backend | null) {
  router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  return render(<StrictMode><ShopProvider backend={backend}><RouterProvider router={router} /></ShopProvider></StrictMode>);
}
const COLOR: Record<string, string> = {
  'vestido-elefantita': 'Rojo', 'vestido-globos': 'Rojo', 'conjunto-denim': 'Azul', 'balaca-rosa': 'Rosado',
};
const line = (productId: string, size: string, quantity: number, color = COLOR[productId] ?? 'Rojo') =>
  ({ productId, color, size, quantity });
const onDevice = (...bag: ReturnType<typeof line>[]) => localStorage.setItem('laurita.bag', JSON.stringify(bag));
const deviceBag = () => JSON.parse(localStorage.getItem('laurita.bag') ?? '[]');
const field = (label: string | RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const policy = () => screen.getByRole('checkbox') as HTMLInputElement;
const PAY = 'Pagar con Wompi';

async function fill(over: Record<string, string> = {}) {
  const values: Record<string, string> = {
    'Nombre completo': 'Ana Pérez', Correo: 'ana@example.com', Celular: '+57 300 123 4567',
    Ciudad: 'Medellín', 'Dirección': 'Calle 1 # 2-3', ...over,
  };
  await screen.findByLabelText('Nombre completo');
  for (const [label, value] of Object.entries(values)) {
    await userEvent.clear(field(label));
    if (value) await userEvent.type(field(label), value);
  }
  await userEvent.selectOptions(field('Departamento'), 'Antioquia');
  await userEvent.click(policy());
}
const REQUEST_BUYER = {
  name: 'Ana Pérez', email: 'ana@example.com', phone: '3001234567', department: 'Antioquia',
  city: 'Medellín', address: 'Calle 1 # 2-3', details: '', acceptPolicy: true,
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.mocked(leaveTo).mockClear();
  window.scrollTo = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test('without a configured store the checkout keeps the not-available message', () => {
  onDevice(line('vestido-globos', '8', 1));
  open('/comprar', null);
  screen.getByText(/Esta sección todavía no está disponible/);
  expect(screen.queryByLabelText('Nombre completo')).toBeNull();
});

test('without a shipping cost it offers WhatsApp with the bag in the message', async () => {
  onDevice(line('vestido-globos', '8', 2));
  const { backend } = fakeBackend();
  backend.loadShipping.mockResolvedValue(null);
  open('/comprar', backend);
  const link = await screen.findByRole('link', { name: 'Pedir por WhatsApp' });
  screen.getByText(/El envío todavía no está disponible en línea/);
  expect(decodeURIComponent(link.getAttribute('href')!)).toContain('2 x Vestido Globos, Rojo, talla 8');
  expect(screen.queryByLabelText('Nombre completo')).toBeNull();
});

test('a shipping cost that cannot be loaded can be retried', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  backend.loadShipping.mockRejectedValue(new Error('offline'));
  open('/comprar', backend);
  await screen.findByRole('alert');
  backend.loadShipping.mockResolvedValue(20000);
  await press('Reintentar');
  await screen.findByLabelText('Nombre completo');
});

test('an empty bag has nothing to pay', async () => {
  open('/comprar', fakeBackend().backend);
  await screen.findByRole('heading', { name: 'Tu bolso está vacío' });
});

test('the form has labels, autofill hints, departments, the policy link and the totals', async () => {
  onDevice(line('vestido-globos', '8', 2));
  open('/comprar', fakeBackend().backend);
  await screen.findByLabelText('Nombre completo');
  const hints = (label: string | RegExp) => [field(label).getAttribute('autocomplete'), field(label).getAttribute('inputmode')];
  expect(hints('Nombre completo')).toEqual(['name', null]);
  expect(hints('Correo')).toEqual(['email', 'email']);
  expect(hints('Celular')).toEqual(['tel', 'tel']);
  expect(hints('Departamento')).toEqual(['address-level1', null]);
  expect(hints('Ciudad')).toEqual(['address-level2', null]);
  expect(hints('Dirección')).toEqual(['address-line1', null]);
  expect(hints(/Indicaciones/)).toEqual(['address-line2', null]);
  const departments = within(field('Departamento')).getAllByRole('option').map((o) => o.textContent);
  expect(departments).toHaveLength(34);
  expect(departments).toContain('Bogotá D.C.');
  expect(screen.getByRole('link', { name: 'política de datos personales' }).getAttribute('href')).toBe('/privacidad');
  const summary = screen.getByRole('region', { name: 'Resumen' }).textContent;
  for (const amount of ['$ 159.800', 'Envío$ 20.000', 'Total$ 179.800']) expect(summary).toContain(amount);
  // Two dresses: no discount yet.
  expect(summary).not.toContain('Descuento');
  expect(document.querySelector('[autocomplete^="cc-"]')).toBeNull();
});

test('invalid data is explained on each field and nothing is sent', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  open('/comprar', backend);
  await screen.findByLabelText('Nombre completo');
  await press(PAY);
  expect(screen.getByRole('alert').textContent).toBe('Revisa los campos marcados.');
  for (const label of ['Nombre completo', 'Correo', 'Celular', 'Departamento', 'Ciudad', 'Dirección']) {
    expect(field(label).getAttribute('aria-invalid')).toBe('true');
    const id = field(label).getAttribute('aria-describedby')!;
    expect(document.getElementById(id)!.textContent).toBeTruthy();
  }
  expect(policy().getAttribute('aria-invalid')).toBe('true');
  expect(document.activeElement).toBe(field('Nombre completo'));
  await fill({ Celular: '123 456 7890' });
  await press(PAY);
  screen.getByText('Escribe un celular o fijo colombiano de 10 números.');
  expect(document.activeElement).toBe(field('Celular'));
  expect(backend.createOrder).not.toHaveBeenCalled();
  expect(deviceBag()).toEqual([line('vestido-globos', '8', 1)]);
  expect(leaveTo).not.toHaveBeenCalled();
});

test('a successful order sends only products, clears what was bought and goes to Wompi', async () => {
  onDevice(line('vestido-globos', '8', 2), line('no-existe', '8', 1));
  const { backend } = fakeBackend();
  open('/comprar', backend);
  await fill();
  await press(PAY);
  await waitFor(() => expect(leaveTo).toHaveBeenCalledWith(CHECKOUT.checkoutUrl));
  expect(backend.createOrder).toHaveBeenCalledTimes(1);
  expect(backend.createOrder.mock.calls[0][0]).toEqual({
    idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    buyer: REQUEST_BUYER,
    lines: [line('vestido-globos', '8', 2)],
  });
  expect(deviceBag()).toEqual([line('no-existe', '8', 1)]);
  expect(JSON.parse(sessionStorage.getItem('laurita.order')!)).toEqual({ code: CHECKOUT.code, email: 'ana@example.com' });
  screen.getByText(/Te estamos llevando a Wompi/);
  expect(screen.getByRole('link', { name: 'Ir a pagar' }).getAttribute('href')).toBe(CHECKOUT.checkoutUrl);
});

test('a signed-in shopper starts with their email and the account bag is cleared before leaving', async () => {
  const { backend, data } = fakeBackend({ ana: { favorites: [], bag: [line('vestido-globos', '8', 1)] } }, ANA);
  open('/comprar', backend);
  await waitFor(() => expect(field('Correo').value).toBe(ANA.email));
  await fill();
  await press(PAY);
  await waitFor(() => expect(leaveTo).toHaveBeenCalled());
  expect(data.ana.bag).toEqual([]);
});

test('a double click sends one order', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  const pending = deferred<typeof CHECKOUT>();
  backend.createOrder.mockReturnValue(pending.promise);
  open('/comprar', backend);
  await fill();
  const button = screen.getByRole('button', { name: PAY });
  fireEvent.click(button);
  fireEvent.click(button);
  await screen.findByRole('button', { name: 'Un momento…' });
  fireEvent.submit(button.closest('form')!);
  await act(async () => pending.resolve(CHECKOUT));
  expect(backend.createOrder).toHaveBeenCalledTimes(1);
});

test('a retried submission reuses its idempotency value until the data changes', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  backend.createOrder.mockRejectedValue(new CheckoutError('server_error'));
  open('/comprar', backend);
  await fill();
  await press(PAY);
  expect((await screen.findByRole('alert')).textContent).toContain('No pudimos crear tu pedido');
  await press(PAY);
  await userEvent.type(field('Ciudad'), ' Norte');
  await press(PAY);
  const keys = backend.createOrder.mock.calls.map(([request]) => request.idempotencyKey);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
  expect(deviceBag()).toEqual([line('vestido-globos', '8', 1)]);
  expect(leaveTo).not.toHaveBeenCalled();
});

test('less stock than in the bag is explained and only what is left is ordered', async () => {
  onDevice(line('vestido-globos', '8', 4), line('vestido-globos', '10', 2));
  const { backend } = fakeBackend();
  backend.loadProducts.mockResolvedValue([withStock(SAMPLE_PRODUCTS[3], { 8: 2, 10: 0 })]);
  open('/comprar', backend);
  await fill();
  screen.getByText('Vestido Globos, Rojo, talla 8: quedan 2 y tenías 4.');
  screen.getByText('Vestido Globos, Rojo, talla 10: está agotada y no se incluye.');
  await press(PAY);
  await waitFor(() => expect(leaveTo).toHaveBeenCalled());
  expect(backend.createOrder.mock.calls[0][0].lines).toEqual([line('vestido-globos', '8', 2)]);
  // The bought line leaves the bag; the sold-out one was not bought and stays.
  expect(deviceBag()).toEqual([line('vestido-globos', '10', 2)]);
});

test('stock refused by the server is explained with a way back to the bag', async () => {
  onDevice(line('vestido-globos', '8', 3));
  const { backend } = fakeBackend();
  backend.createOrder.mockRejectedValue(
    new CheckoutError('insufficient_stock', [{ productId: 'vestido-globos', color: 'Rojo', size: '8', available: 1 }]),
  );
  open('/comprar', backend);
  await fill();
  await press(PAY);
  expect((await screen.findByRole('alert')).textContent).toContain('Vestido Globos, Rojo, talla 8: quedan 1.');
  expect(deviceBag()).toEqual([line('vestido-globos', '8', 3)]);
  expect(leaveTo).not.toHaveBeenCalled();
  await press('Volver al bolso');
  await screen.findByRole('heading', { name: 'Tu bolso' });
});

test('a total different from the one shown waits for confirmation', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  backend.createOrder.mockResolvedValue({ ...CHECKOUT, totalCop: 104900 });
  open('/comprar', backend);
  await fill();
  await press(PAY);
  await screen.findByText(/El total cambió/);
  screen.getByText(/\$ 104\.900/);
  expect(leaveTo).not.toHaveBeenCalled();
  expect(screen.getByRole('link', { name: 'Ir a pagar' }).getAttribute('href')).toBe(CHECKOUT.checkoutUrl);
});

test('a link that does not lead to Wompi is never followed', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  backend.createOrder.mockResolvedValue({ ...CHECKOUT, checkoutUrl: 'https://evil.example/p/' });
  open('/comprar', backend);
  await fill();
  await press(PAY);
  await screen.findByRole('alert');
  expect(leaveTo).not.toHaveBeenCalled();
  expect(deviceBag()).toEqual([line('vestido-globos', '8', 1)]);
});

test('three dresses get 10.000 off each in the checkout summary; accessories and shipping do not', async () => {
  onDevice(line('vestido-globos', '8', 2), line('vestido-elefantita', '0-6 meses', 1), line('balaca-rosa', '8', 2));
  const { backend } = fakeBackend();
  backend.loadProducts.mockResolvedValue(WITH_ACCESSORY);
  backend.createOrder.mockResolvedValue({ ...CHECKOUT, totalCop: 2 * 69900 + 79900 + 2 * 25000 + 20000 });
  open('/comprar', backend);
  await fill();
  const summary = screen.getByRole('region', { name: 'Resumen' });
  const text = summary.textContent!;
  expect(text).toContain(`Productos$ ${(2 * 79900 + 89900 + 50000).toLocaleString('es-CO')}`);
  expect(text).toContain('Descuento por 3 vestidos o conjuntos−$ 30.000');
  expect(text).toContain('Envío$ 20.000');
  expect(text).toContain(`Total$ ${(2 * 69900 + 79900 + 50000 + 20000).toLocaleString('es-CO')}`);
  within(summary).getByText('2 x Balaca Rosa, Rosado, talla 8');
  // The shown total matches the server's, so the shopper goes straight to Wompi.
  await press(PAY);
  await waitFor(() => expect(leaveTo).toHaveBeenCalledWith(CHECKOUT.checkoutUrl));
  expect(backend.createOrder.mock.calls[0][0].lines).toEqual([
    line('vestido-globos', '8', 2), line('vestido-elefantita', '0-6 meses', 1), line('balaca-rosa', '8', 2),
  ]);
});

test('accessories do not count towards the dress discount', async () => {
  onDevice(line('vestido-globos', '8', 2), line('balaca-rosa', '8', 3));
  const { backend } = fakeBackend();
  backend.loadProducts.mockResolvedValue(WITH_ACCESSORY);
  open('/comprar', backend);
  await screen.findByLabelText('Nombre completo');
  const text = screen.getByRole('region', { name: 'Resumen' }).textContent!;
  expect(text).not.toContain('Descuento');
  expect(text).toContain(`Total$ ${(2 * 79900 + 3 * 25000 + 20000).toLocaleString('es-CO')}`);
});

test('the bag shows the dress discount from the third dress on', async () => {
  onDevice(line('vestido-globos', '8', 2), line('balaca-rosa', '8', 1));
  const { backend } = fakeBackend();
  backend.loadProducts.mockResolvedValue(WITH_ACCESSORY);
  open('/bolso', backend);
  await screen.findByRole('heading', { name: 'Tu bolso' });
  const summary = () => screen.getByRole('region', { name: 'Resumen' }).textContent!;
  expect(summary()).not.toContain('Descuento por');
  expect(summary()).toContain('Lleva 1 vestido o conjunto más y cada uno te queda $ 10.000 más barato.');
  expect(summary()).toContain('Total de productos$ 184.800');
  await press('Agregar una unidad de Vestido Globos, Rojo, talla 8');
  await waitFor(() => expect(summary()).toContain('Descuento por 3 vestidos o conjuntos−$ 30.000'));
  expect(summary()).toContain(`Total de productos$ ${(3 * 69900 + 25000).toLocaleString('es-CO')}`);
  expect(summary()).toContain('El envío se suma al finalizar la compra.');
  // Each dress line shows what it costs now.
  screen.getByText('$ 209.700');
});

test('nothing to pay is explained', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  backend.createOrder.mockRejectedValue(new CheckoutError('nothing_to_pay'));
  open('/comprar', backend);
  await fill();
  await press(PAY);
  expect((await screen.findByRole('alert')).textContent).toContain('Escríbenos por WhatsApp');
  expect(leaveTo).not.toHaveBeenCalled();
  expect(deviceBag()).toEqual([line('vestido-globos', '8', 1)]);
});

test('shipping refused by the server switches to WhatsApp', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  backend.createOrder.mockRejectedValue(new CheckoutError('shipping_not_configured'));
  open('/comprar', backend);
  await fill();
  await press(PAY);
  await screen.findByRole('link', { name: 'Pedir por WhatsApp' });
  expect(leaveTo).not.toHaveBeenCalled();
  expect(deviceBag()).toEqual([line('vestido-globos', '8', 1)]);
});

const known = () => sessionStorage.setItem('laurita.order', JSON.stringify({ code: CHECKOUT.code, email: 'ana@example.com' }));
const ORDER_PATH = `/pedido/${CHECKOUT.code}`;

test.each([
  ['paid', orderStatus({ paymentStatus: 'paid' }), 'Pago aprobado'],
  ['declined', orderStatus({ paymentStatus: 'declined' }), 'El pago no se aprobó'],
  ['expired', orderStatus({ expired: true }), 'El pedido venció'],
  ['voided', orderStatus({ paymentStatus: 'voided' }), 'El pago fue anulado'],
  ['pending', orderStatus(), 'Estamos confirmando tu pago'],
])('a %s order says so, whatever the address claims', async (_, result, heading) => {
  known();
  const { backend } = fakeBackend();
  backend.loadOrder.mockResolvedValue(result);
  open(`${ORDER_PATH}?id=approved-123&status=APPROVED`, backend);
  await screen.findByRole('heading', { name: heading });
  expect(backend.loadOrder).toHaveBeenCalledWith(CHECKOUT.code, 'ana@example.com');
  screen.getByText(/Vestido Globos/);
  screen.getByText('$ 99.900');
  expect(screen.queryByRole('button', { name: 'Intentar pagar de nuevo' }) !== null).toBe(heading === 'El pago no se aprobó');
});

test('a declined order can be paid again, once per click', async () => {
  known();
  const { backend } = fakeBackend();
  backend.loadOrder.mockResolvedValue(orderStatus({ paymentStatus: 'declined' }));
  const pending = deferred<typeof CHECKOUT>();
  backend.retryPayment.mockReturnValue(pending.promise);
  open(ORDER_PATH, backend);
  const button = await screen.findByRole('button', { name: 'Intentar pagar de nuevo' });
  fireEvent.click(button);
  fireEvent.click(button);
  await act(async () => pending.resolve(CHECKOUT));
  expect(backend.retryPayment).toHaveBeenCalledTimes(1);
  expect(backend.retryPayment).toHaveBeenCalledWith(CHECKOUT.code, 'ana@example.com');
  expect(leaveTo).toHaveBeenCalledWith(CHECKOUT.checkoutUrl);
});

test('a retry that fails is explained', async () => {
  known();
  const { backend } = fakeBackend();
  backend.loadOrder.mockResolvedValue(orderStatus({ paymentStatus: 'declined' }));
  backend.retryPayment.mockRejectedValue(new CheckoutError('server_error'));
  open(ORDER_PATH, backend);
  await userEvent.click(await screen.findByRole('button', { name: 'Intentar pagar de nuevo' }));
  expect((await screen.findByRole('alert')).textContent).toContain('No pudimos abrir el pago');
  expect(leaveTo).not.toHaveBeenCalled();
});

test('the email is asked when unknown, and a wrong one shows no order', async () => {
  const { backend } = fakeBackend();
  backend.loadOrder.mockResolvedValue(null);
  open(ORDER_PATH, backend);
  expect(backend.loadOrder).not.toHaveBeenCalled();
  await userEvent.type(field('Correo'), 'mal');
  await press('Ver mi pedido');
  screen.getByText('Escribe un correo válido.');
  expect(backend.loadOrder).not.toHaveBeenCalled();
  await userEvent.clear(field('Correo'));
  await userEvent.type(field('Correo'), 'otra@example.com');
  await press('Ver mi pedido');
  await screen.findByText('No encontramos un pedido con ese código y ese correo.');
  expect(screen.queryByText(/Vestido Globos/)).toBeNull();
  expect(sessionStorage.getItem('laurita.order')).toBeNull();
  backend.loadOrder.mockResolvedValue(orderStatus());
  await userEvent.clear(field('Correo'));
  await userEvent.type(field('Correo'), 'ana@example.com');
  await press('Ver mi pedido');
  await screen.findByRole('heading', { name: 'Estamos confirmando tu pago' });
});

test('a failed lookup can be retried', async () => {
  known();
  const { backend } = fakeBackend();
  backend.loadOrder.mockRejectedValue(new Error('offline'));
  open(ORDER_PATH, backend);
  await screen.findByText('No pudimos consultar tu pedido.');
  backend.loadOrder.mockResolvedValue(orderStatus({ paymentStatus: 'paid' }));
  await press('Reintentar');
  await screen.findByRole('heading', { name: 'Pago aprobado' });
});

test('a pending payment is checked a limited number of times, then on request', async () => {
  vi.useFakeTimers();
  known();
  const { backend } = fakeBackend();
  open(ORDER_PATH, backend);
  const wait = (ms: number) => act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  for (let i = 0; i < 40; i++) await wait(5000);
  const calls = backend.loadOrder.mock.calls.length;
  // StrictMode runs the first effect twice.
  expect(calls).toBeGreaterThanOrEqual(10);
  expect(calls).toBeLessThanOrEqual(11);
  await wait(60_000);
  expect(backend.loadOrder).toHaveBeenCalledTimes(calls);
  backend.loadOrder.mockResolvedValue(orderStatus({ paymentStatus: 'paid' }));
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
  await wait(0);
  screen.getByRole('heading', { name: 'Pago aprobado' });
});

test('a pending order offers a new payment only once the checks are over, with a warning', async () => {
  vi.useFakeTimers();
  known();
  const { backend } = fakeBackend();
  open(ORDER_PATH, backend);
  const wait = (ms: number) => act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await wait(0);
  expect(screen.queryByRole('button', { name: 'Intentar pagar de nuevo' })).toBeNull();
  for (let i = 0; i < 12; i++) await wait(5000);
  screen.getByRole('button', { name: 'Intentar pagar de nuevo' });
  screen.getByText(/Si ya pagaste, no pagues de nuevo/);
});

test('the privacy page says what is collected and that the card stays with Wompi', () => {
  open('/privacidad', null);
  screen.getByRole('heading', { name: 'Tratamiento de datos personales' });
  const text = document.querySelector('main')!.textContent!;
  for (const piece of ['nombre', 'correo', 'celular', 'dirección', 'Wompi', 'nunca vemos los datos de tu tarjeta', '310 326 5383'])
    expect(text).toContain(piece);
});

const keys = (backend: ReturnType<typeof fakeBackend>['backend']) =>
  backend.createOrder.mock.calls.map(([request]) => request.idempotencyKey);
const go = (path: string) => act(async () => {
  await router.navigate(path);
});
const orderLink = () => screen.queryByRole('link', { name: `Ver mi pedido ${CHECKOUT.code}` });

test('S16e: buyer fields and the submission value survive the policy page and a reload, until the order is done', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  backend.createOrder.mockRejectedValueOnce(new CheckoutError('server_error'));
  open('/comprar', backend);
  await fill();
  await press(PAY);
  await screen.findByRole('alert');
  await userEvent.click(screen.getByRole('link', { name: 'política de datos personales' }));
  await screen.findByRole('heading', { name: 'Tratamiento de datos personales' });
  await go('/comprar');
  expect((await screen.findByLabelText('Nombre completo') as HTMLInputElement).value).toBe('Ana Pérez');
  cleanup();
  open('/comprar', backend);
  await screen.findByLabelText('Nombre completo');
  expect(field('Correo').value).toBe('ana@example.com');
  expect(field('Departamento').value).toBe('Antioquia');
  expect(policy().checked).toBe(true);
  expect(JSON.stringify({ ...localStorage })).not.toContain('Ana Pérez');
  await press(PAY);
  await waitFor(() => expect(leaveTo).toHaveBeenCalled());
  expect(keys(backend)[1]).toBe(keys(backend)[0]);
  expect(sessionStorage.getItem('laurita.checkout')).toBeNull();
});

test('S16f: an unpaid order stays reachable from the checkout and the bag until it is paid', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  backend.createOrder.mockResolvedValue({ ...CHECKOUT, totalCop: 104900 });
  open('/comprar', backend);
  await fill();
  expect(orderLink()).toBeNull();
  await press(PAY);
  await screen.findByText(/El total cambió/);
  // Declining the new total, or coming back from Wompi.
  expect(orderLink()!.getAttribute('href')).toBe(`/pedido/${CHECKOUT.code}`);
  await go('/bolso');
  await screen.findByRole('heading', { name: 'Tu bolso está vacío' });
  expect(orderLink()).not.toBeNull();
  await go('/comprar');
  expect(orderLink()).not.toBeNull();
  backend.loadOrder.mockResolvedValue(orderStatus({ paymentStatus: 'paid' }));
  await userEvent.click(orderLink()!);
  await screen.findByRole('heading', { name: 'Pago aprobado' });
  await go('/bolso');
  expect(orderLink()).toBeNull();
});

const SIGN_IN = 'Inicia sesión antes de comprar para ver este pedido en Mis pedidos.';
const signInNote = () => [...document.querySelectorAll('main p')].find((p) => p.textContent === SIGN_IN);

test('S19: only a shopper who is not signed in is told to sign in before buying', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend, emit } = fakeBackend();
  open('/comprar', backend);
  await screen.findByLabelText('Nombre completo');
  expect(signInNote()).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Inicia sesión' }).getAttribute('href')).toBe('/cuenta');
  act(() => emit({ user: ANA, recovery: false }));
  expect(signInNote()).toBeUndefined();
});

// A full reload: fresh modules, and the session known only after the page is up, as with Supabase.
test('S16f: a signed-in shopper still finds the pending order after a full page reload', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const first = fakeBackend({}, ANA);
  open('/comprar', first.backend);
  await fill();
  await press(PAY);
  await waitFor(() => expect(leaveTo).toHaveBeenCalled());
  cleanup();
  vi.resetModules();
  const fresh = { App: (await import('./App')).App, ShopProvider: (await import('./state/shop')).ShopProvider };
  const later = fakeBackend({}, ANA);
  let listener: Parameters<Backend['subscribeAuth']>[0] = () => {};
  later.backend.subscribeAuth = (l) => {
    listener = l;
    return () => {};
  };
  router = createMemoryRouter([{ path: '*', element: <fresh.App /> }], { initialEntries: ['/bolso'] });
  render(<StrictMode><fresh.ShopProvider backend={later.backend}><RouterProvider router={router} /></fresh.ShopProvider></StrictMode>);
  await act(async () => listener({ user: ANA, recovery: false, signedOut: false }));
  expect(orderLink()!.getAttribute('href')).toBe(ORDER_PATH);
});

test('S16b: too many unpaid orders is explained and the bag is kept', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  backend.createOrder.mockRejectedValue(new CheckoutError('too_many_open_orders'));
  open('/comprar', backend);
  await fill();
  await press(PAY);
  expect((await screen.findByRole('alert')).textContent).toContain('Ya tienes 3 pedidos sin pagar');
  expect(deviceBag()).toEqual([line('vestido-globos', '8', 1)]);
  expect(leaveTo).not.toHaveBeenCalled();
});

test.each([
  ['order_expired', 'Tu pedido anterior venció'],
  ['already_paid', 'Tu pedido anterior ya está pagado'],
  ['not_payable', 'Tu pedido anterior ya no se puede pagar'],
])('S16g: after %s the next submission uses a new value', async (reason, text) => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  backend.createOrder.mockRejectedValueOnce(new CheckoutError(reason));
  open('/comprar', backend);
  await fill();
  await press(PAY);
  expect((await screen.findByRole('alert')).textContent).toContain(text);
  cleanup();
  open('/comprar', backend);
  await screen.findByLabelText('Nombre completo');
  await press(PAY);
  await waitFor(() => expect(leaveTo).toHaveBeenCalled());
  expect(keys(backend)[1]).not.toBe(keys(backend)[0]);
});

test('S16h: a failed background check keeps the order on screen and keeps checking within the limit', async () => {
  vi.useFakeTimers();
  known();
  const { backend } = fakeBackend();
  open(ORDER_PATH, backend);
  const wait = (ms: number) => act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await wait(0);
  backend.loadOrder.mockRejectedValue(new Error('offline'));
  for (let i = 0; i < 3; i++) await wait(5000);
  screen.getByRole('heading', { name: 'Estamos confirmando tu pago' });
  screen.getByText(/Vestido Globos/);
  for (let i = 0; i < 40; i++) await wait(5000);
  const calls = backend.loadOrder.mock.calls.length;
  expect(calls).toBeGreaterThanOrEqual(10);
  expect(calls).toBeLessThanOrEqual(11);
  screen.getByRole('heading', { name: 'Estamos confirmando tu pago' });
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
  await wait(0);
  screen.getByText(/No pudimos actualizar/);
  backend.loadOrder.mockResolvedValue(orderStatus({ paymentStatus: 'paid' }));
  fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }));
  await wait(0);
  screen.getByRole('heading', { name: 'Pago aprobado' });
  expect(screen.queryByText(/No pudimos actualizar/)).toBeNull();
});

test.each([
  ['already_paid', orderStatus({ paymentStatus: 'paid' }), 'Pago aprobado'],
  ['order_expired', orderStatus({ paymentStatus: 'declined', expired: true }), 'El pedido venció'],
  ['not_payable', orderStatus({ paymentStatus: 'declined', fulfilmentStatus: 'cancelled' }), 'El pedido fue cancelado'],
])('S16i: a retry refused with %s shows the reloaded state', async (reason, reloaded, heading) => {
  known();
  const { backend } = fakeBackend();
  backend.loadOrder.mockResolvedValue(orderStatus({ paymentStatus: 'declined' }));
  backend.retryPayment.mockRejectedValue(new CheckoutError(reason));
  open(ORDER_PATH, backend);
  const button = await screen.findByRole('button', { name: 'Intentar pagar de nuevo' });
  backend.loadOrder.mockResolvedValue(reloaded);
  await userEvent.click(button);
  await screen.findByRole('heading', { name: heading });
  expect(screen.queryByText(/No pudimos abrir el pago/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Intentar pagar de nuevo' })).toBeNull();
});

const stocked = (units: number) => [withStock(SAMPLE_PRODUCTS[3], { 8: units, 10: 5 })];
const sent = (backend: ReturnType<typeof fakeBackend>['backend']) => backend.createOrder.mock.calls.map(([request]) => request);

/** A first submission whose answer never arrives, then a reload with `after` units left. */
async function lostThenReload(before: number, after: number) {
  onDevice(line('vestido-globos', '8', 2));
  const { backend } = fakeBackend();
  backend.loadProducts.mockResolvedValue(stocked(before));
  backend.createOrder.mockRejectedValueOnce(new CheckoutError('server_error'));
  open('/comprar', backend);
  await fill();
  await press(PAY);
  await screen.findByRole('alert');
  cleanup();
  backend.loadProducts.mockResolvedValue(stocked(after));
  open('/comprar', backend);
  return backend;
}

test.each([[3, 1], [2, 0]])('S16j: with stock %i then %i the lost submission is resent unchanged', async (before, after) => {
  const backend = await lostThenReload(before, after);
  await screen.findByLabelText('Nombre completo');
  expect(screen.getByRole('region', { name: 'Resumen' }).textContent).toContain('2 x Vestido Globos, Rojo, talla 8');
  screen.getByText(/Vamos a continuar con el pedido que ya enviaste/);
  expect(screen.queryByText(/está agotada|quedan 1/)).toBeNull();
  await press(PAY);
  await waitFor(() => expect(leaveTo).toHaveBeenCalled());
  expect(sent(backend)[1]).toEqual(sent(backend)[0]);
  expect(deviceBag()).toEqual([]);
});

test('S16j: a bag the shopper really changed is a new submission', async () => {
  const backend = await lostThenReload(3, 3);
  await screen.findByLabelText('Nombre completo');
  cleanup();
  onDevice(line('vestido-globos', '8', 1));
  open('/comprar', backend);
  await screen.findByLabelText('Nombre completo');
  await press(PAY);
  await waitFor(() => expect(leaveTo).toHaveBeenCalled());
  expect(sent(backend)[1].lines).toEqual([line('vestido-globos', '8', 1)]);
  expect(keys(backend)[1]).not.toBe(keys(backend)[0]);
});

test('S16j: once the server says there was no order, the bag as it is now can be ordered', async () => {
  const backend = await lostThenReload(3, 1);
  backend.createOrder.mockRejectedValueOnce(
    new CheckoutError('insufficient_stock', [{ productId: 'vestido-globos', color: 'Rojo', size: '8', available: 1 }]),
  );
  await screen.findByLabelText('Nombre completo');
  await press(PAY);
  expect((await screen.findByRole('alert')).textContent).toContain('quedan 1.');
  await press(PAY);
  await waitFor(() => expect(leaveTo).toHaveBeenCalled());
  expect(sent(backend)[2].lines).toEqual([line('vestido-globos', '8', 1)]);
  expect(keys(backend)[2]).not.toBe(keys(backend)[0]);
});

test('S16j: a sold-out refusal of a resent order is explained with a way back to the bag', async () => {
  const backend = await lostThenReload(2, 0);
  backend.createOrder.mockRejectedValueOnce(
    new CheckoutError('insufficient_stock', [{ productId: 'vestido-globos', color: 'Rojo', size: '8', available: 0 }]),
  );
  await screen.findByLabelText('Nombre completo');
  await press(PAY);
  expect((await screen.findByRole('alert')).textContent).toContain('está agotada.');
  await userEvent.click(screen.getByRole('link', { name: 'Volver al bolso' }));
  await screen.findByRole('heading', { name: 'Tu bolso' });
});

const purchaseData = () => {
  sessionStorage.setItem('laurita.checkout', JSON.stringify({ buyer: { ...REQUEST_BUYER }, submission: null }));
  known();
};

test('S16k: a sign-out clears the purchase data of this tab; a lost session does not', async () => {
  onDevice(line('vestido-globos', '8', 1));
  purchaseData();
  const { backend, emit } = fakeBackend({}, ANA);
  open('/bolso', backend);
  await screen.findByRole('link', { name: `Ver mi pedido ${CHECKOUT.code}` });
  act(() => emit({ user: null, recovery: false }));
  expect(sessionStorage.length).toBe(2);
  act(() => emit({ user: ANA, recovery: false }));
  act(() => emit({ user: null, recovery: false, signedOut: true }));
  expect(sessionStorage.length).toBe(0);
  expect(orderLink()).toBeNull();
});

test('S16k: a sign-out made in another tab empties the open checkout form too', async () => {
  onDevice(line('vestido-globos', '8', 1));
  purchaseData();
  const { backend, emit } = fakeBackend({ ana: { favorites: [], bag: [line('vestido-globos', '8', 1)] } }, ANA);
  open('/comprar', backend);
  await screen.findByLabelText('Nombre completo');
  expect(field('Nombre completo').value).toBe('Ana Pérez');
  // What the other tab left behind; here the session is only seen to be gone.
  localStorage.setItem('laurita.signed-out', JSON.stringify('ana'));
  localStorage.removeItem('laurita.account');
  onDevice(line('vestido-globos', '8', 1));
  act(() => emit({ user: null, recovery: false }));
  expect(sessionStorage.length).toBe(0);
  expect(screen.queryByDisplayValue('Ana Pérez')).toBeNull();
  expect(screen.queryByDisplayValue(ANA.email)).toBeNull();
});

test('S16l: viewing an older settled order keeps the link to the pending one', async () => {
  known();
  const { backend } = fakeBackend();
  backend.loadOrder.mockResolvedValue(orderStatus({ code: '0000000000000001', paymentStatus: 'paid' }));
  open('/pedido/0000000000000001', backend);
  await userEvent.type(field('Correo'), 'ana@example.com');
  await press('Ver mi pedido');
  await screen.findByRole('heading', { name: 'Pago aprobado' });
  await go('/bolso');
  expect(orderLink()!.getAttribute('href')).toBe(ORDER_PATH);
});

test('S16n: the too-many-orders message offers WhatsApp', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  backend.createOrder.mockRejectedValue(new CheckoutError('too_many_open_orders'));
  open('/comprar', backend);
  await fill();
  await press(PAY);
  const link = within(await screen.findByRole('alert')).getByRole('link', { name: 'escríbenos por WhatsApp' });
  expect(link.getAttribute('href')).toContain('wa.me');
});

const stored = () => sessionStorage.getItem('laurita.checkout') ?? '';
const nameValue = async () => ((await screen.findByLabelText('Nombre completo')) as HTMLInputElement).value;
/** Ana signed in, with a filled form and an order remembered in the tab. */
async function signedInWithData() {
  const fake = fakeBackend({ ana: { favorites: [], bag: [line('vestido-globos', '8', 1)] } }, ANA);
  known();
  open('/comprar', fake.backend);
  await waitFor(() => expect(field('Correo').value).toBe(ANA.email));
  await fill();
  return fake;
}

test('S16k: after a lost session, another user finds no purchase data; the same user keeps it', async () => {
  const { emit } = await signedInWithData();
  act(() => emit({ user: null, recovery: false }));
  act(() => emit({ user: ANA, recovery: false }));
  expect(await nameValue()).toBe('Ana Pérez');
  act(() => emit({ user: null, recovery: false }));
  cleanup();
  const again = fakeBackend({ bea: { favorites: [], bag: [line('vestido-globos', '8', 1)] } });
  open('/comprar', again.backend);
  act(() => again.emit({ user: BEA, recovery: false }));
  await waitFor(() => expect(field('Correo').value).toBe(BEA.email));
  expect(field('Nombre completo').value).toBe('');
  expect(sessionStorage.length).toBe(0);
});

test('S16k: a reload after a sign-out made elsewhere shows no purchase data', async () => {
  await signedInWithData();
  cleanup();
  onDevice(line('vestido-globos', '8', 1));
  // What the tab where Ana signed out, and someone who came and went after her, left behind.
  localStorage.removeItem('laurita.account');
  localStorage.setItem('laurita.signed-out', JSON.stringify('bea'));
  localStorage.setItem('laurita.sign-outs', '2');
  open('/comprar', fakeBackend().backend);
  expect(await nameValue()).toBe('');
  expect(sessionStorage.length).toBe(0);
  expect(orderLink()).toBeNull();
});

test('S16k: nothing kept in the tab is shown before the session is known', async () => {
  onDevice(line('vestido-globos', '8', 1));
  purchaseData();
  const { backend } = fakeBackend();
  backend.subscribeAuth = () => () => {};
  open('/comprar', backend);
  await act(async () => {});
  expect(screen.queryByDisplayValue('Ana Pérez')).toBeNull();
  expect(orderLink()).toBeNull();
  await go('/bolso');
  expect(orderLink()).toBeNull();
  await go(ORDER_PATH);
  expect(backend.loadOrder).not.toHaveBeenCalled();
});

test('S16k: data typed as a guest survives signing in', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend, emit } = fakeBackend();
  open('/comprar', backend);
  await fill();
  act(() => emit({ user: ANA, recovery: false }));
  expect(await nameValue()).toBe('Ana Pérez');
  expect(stored()).toContain('Ana Pérez');
});

test.each<[string, (request: ReturnType<typeof deferred<typeof CHECKOUT>>) => void]>([
  ['succeeds', (request) => request.resolve(CHECKOUT)],
  ['is lost', (request) => request.reject(new CheckoutError('server_error'))],
  ['is refused', (request) => request.reject(new CheckoutError('insufficient_stock'))],
])('S16k: a request in flight that %s after a sign-out writes nothing and goes nowhere', async (_, answer) => {
  const { backend, emit } = await signedInWithData();
  const pending = deferred<typeof CHECKOUT>();
  backend.createOrder.mockReturnValue(pending.promise);
  await press(PAY);
  act(() => emit({ user: null, recovery: false, signedOut: true }));
  await act(async () => answer(pending));
  expect(sessionStorage.length).toBe(0);
  expect(leaveTo).not.toHaveBeenCalled();
});

test('S16k: leaving for the policy page while the order is being created keeps it recoverable', async () => {
  onDevice(line('vestido-globos', '8', 1));
  const { backend } = fakeBackend();
  const pending = deferred<typeof CHECKOUT>();
  backend.createOrder.mockReturnValue(pending.promise);
  open('/comprar', backend);
  await fill();
  await press(PAY);
  await go('/privacidad');
  await act(async () => pending.resolve(CHECKOUT));
  await go('/bolso');
  expect(orderLink()!.getAttribute('href')).toBe(ORDER_PATH);
});

const soldOut = () => new CheckoutError('insufficient_stock', [{ productId: 'vestido-globos', color: 'Rojo', size: '8', available: 0 }]);
const CONTINUE = /Vamos a continuar con el pedido que ya enviaste/;

test('S16j: a refused edited submission keeps the unanswered one, and undoing the edit resends it', async () => {
  const backend = await lostThenReload(2, 0);
  backend.createOrder.mockRejectedValueOnce(soldOut());
  await screen.findByLabelText('Nombre completo');
  screen.getByText(CONTINUE);
  await userEvent.type(field('Ciudad'), 'x');
  expect(screen.queryByText(CONTINUE)).toBeNull();
  screen.getByText('Vestido Globos, Rojo, talla 8: está agotada.');
  await press(PAY);
  await screen.findByRole('alert');
  expect(keys(backend)[1]).not.toBe(keys(backend)[0]);
  expect(stored()).toContain(keys(backend)[0]);
  expect(stored()).not.toContain(keys(backend)[1]);
  await userEvent.type(field('Ciudad'), '{Backspace}');
  screen.getByText(CONTINUE);
  await press(PAY);
  await waitFor(() => expect(leaveTo).toHaveBeenCalled());
  expect(sent(backend)[2]).toEqual(sent(backend)[0]);
});

test.each([
  ['order_expired', 'Tu pedido anterior venció'],
  ['already_paid', 'Tu pedido anterior ya está pagado'],
])('S16j: a resend refused as %s with nothing left does not ask to press a missing button', async (reason, text) => {
  const backend = await lostThenReload(2, 0);
  backend.createOrder.mockRejectedValueOnce(new CheckoutError(reason));
  await screen.findByLabelText('Nombre completo');
  await press(PAY);
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain(text);
  expect(alert.textContent).not.toContain(PAY);
  expect(screen.queryByRole('button', { name: PAY })).toBeNull();
  screen.getByRole('link', { name: 'Volver al bolso' });
});

test('S16j: a sold-out line outside the held submission is still announced', async () => {
  onDevice(line('vestido-globos', '8', 2), line('vestido-globos', '10', 1));
  const { backend } = fakeBackend();
  const stock = (eight: number) => [withStock(SAMPLE_PRODUCTS[3], { 8: eight, 10: 0 })];
  backend.loadProducts.mockResolvedValue(stock(2));
  backend.createOrder.mockRejectedValueOnce(new CheckoutError('server_error'));
  open('/comprar', backend);
  await fill();
  await press(PAY);
  await screen.findByRole('alert');
  cleanup();
  backend.loadProducts.mockResolvedValue(stock(0));
  open('/comprar', backend);
  await screen.findByLabelText('Nombre completo');
  screen.getByText(CONTINUE);
  screen.getByText('Vestido Globos, Rojo, talla 10: está agotada y no se incluye.');
  expect(screen.queryByText(/talla 8: está agotada/)).toBeNull();
});
