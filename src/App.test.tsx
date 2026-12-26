import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from './App';
import { SAMPLE_PRODUCTS, type Product } from './lib/catalog';
import { ShopProvider } from './state/shop';

function open(path = '/', products?: Product[]) {
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  return render(<StrictMode><ShopProvider products={products}><RouterProvider router={router} /></ShopProvider></StrictMode>);
}
const cards = () => within(screen.getByRole('region', { name: 'Productos' })).queryAllByRole('button', { name: /en favoritos/ }).length;
const access = () => within(screen.getByRole('navigation', { name: 'Accesos' }));
const bagLink = () => access().getByRole('link', { name: /Bolso/ }).textContent;

beforeEach(() => {
  localStorage.clear();
  // Recent Chrome returns a promise here; effects must not leak it to React as a cleanup.
  window.scrollTo = vi.fn(() => Promise.resolve()) as never;
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

test('header offers logo, search, favorites, tracking, account and bag', () => {
  open();
  screen.getByRole('link', { name: 'Creaciones Laurita, inicio' });
  screen.getByRole('searchbox', { name: 'Buscar productos' });
  expect(access().getAllByRole('link').map((l) => l.textContent)).toEqual(['Favoritos', 'Rastrear', 'Ingresar', 'Bolso']);
});

test('contact links use the shop number', () => {
  open();
  expect(screen.getByRole('link', { name: 'Llamar al 310 326 5383' }).getAttribute('href')).toBe('tel:+573103265383');
  expect(screen.getByRole('link', { name: 'Abrir WhatsApp' }).getAttribute('href')).toBe('https://wa.me/573103265383');
});

test('filters combine, report the count and can be cleared', async () => {
  open();
  expect(cards()).toBe(5);
  await userEvent.click(screen.getByRole('radio', { name: 'Niña' }));
  expect(cards()).toBe(3);
  await userEvent.click(screen.getByRole('radio', { name: 'Rojo' }));
  expect(cards()).toBe(1);
  expect(screen.getByRole('status').textContent).toBe('1 producto');
  await userEvent.click(screen.getByRole('radio', { name: '0' }));
  screen.getByRole('heading', { name: 'No encontramos productos' });
  await userEvent.click(screen.getByRole('button', { name: 'Quitar filtros' }));
  expect(cards()).toBe(5);
});

test('search ignores accents and keeps focus while typing', async () => {
  open();
  await userEvent.type(screen.getByRole('searchbox'), 'bebe gris');
  const box = screen.getByRole('searchbox') as HTMLInputElement;
  expect(cards()).toBe(1);
  expect(box.value).toBe('bebe gris');
  expect(document.activeElement).toBe(box);
});

test('search from another page opens the results', async () => {
  open('/bolso');
  await userEvent.type(screen.getByRole('searchbox'), 'globos{Enter}');
  expect(cards()).toBe(1);
});

test('baby sizes go from 0 to 6 and girl sizes from 8 to 16, two by two', () => {
  const sizes = () => screen.getAllByRole('radio').map((r) => (r as HTMLInputElement).value);
  open('/producto/vestido-elefantita');
  expect(sizes()).toEqual(['0', '2', '4', '6']);
  cleanup();
  open('/producto/vestido-globos');
  expect(sizes()).toEqual(['8', '10', '12', '14', '16']);
});

test('a size is required before adding to the bag', async () => {
  open('/producto/vestido-elefantita');
  await userEvent.click(screen.getByRole('button', { name: 'Agregar al bolso' }));
  screen.getByText('Elige una talla para continuar.');
  expect(bagLink()).toBe('Bolso');
});

test('bag survives a reload, totals, and removes', async () => {
  open('/producto/vestido-elefantita');
  await userEvent.click(screen.getByRole('radio', { name: '4' }));
  await userEvent.click(screen.getByRole('button', { name: 'Agregar al bolso' }));
  screen.getByText('Agregaste la talla 4 a tu bolso.');
  cleanup();
  open('/bolso');
  await userEvent.click(screen.getByRole('button', { name: 'Agregar una unidad de Vestido Elefantita, talla 4' }));
  expect(screen.getByRole('region', { name: 'Resumen' }).textContent).toContain('$ 179.800');
  await userEvent.click(screen.getByRole('button', { name: 'Eliminar Vestido Elefantita, talla 4' }));
  screen.getByRole('heading', { name: 'Tu bolso está vacío' });
});

test('stock limits the bag and sold-out sizes cannot be chosen', async () => {
  open('/producto/vestido-elefantita', [{ ...SAMPLE_PRODUCTS[0], stock: { 0: 0, 2: 1 } }]);
  expect((screen.getByRole('radio', { name: '0 (agotada)' }) as HTMLInputElement).disabled).toBe(true);
  await userEvent.click(screen.getByRole('radio', { name: '2' }));
  await userEvent.click(screen.getByRole('button', { name: 'Agregar al bolso' }));
  await userEvent.click(screen.getByRole('button', { name: 'Agregar al bolso' }));
  screen.getByText('Ya tienes en el bolso todas las unidades disponibles de esta talla.');
  expect(bagLink()).toBe('Bolso1');
});

test('the heart saves a product and favorites keeps it after a reload', async () => {
  open();
  const heart = screen.getByRole('button', { name: 'Guardar Vestido Globos en favoritos' });
  await userEvent.click(heart);
  expect(heart.getAttribute('aria-pressed')).toBe('true');
  cleanup();
  open('/favoritos');
  await userEvent.click(screen.getByRole('button', { name: 'Guardar Vestido Globos en favoritos' }));
  screen.getByText('Toca el corazón de un producto para guardarlo aquí.');
});

test('corrupted saved data does not break the store', () => {
  localStorage.setItem('laurita.bag', '[{"productId":1,"quantity":-4}]');
  localStorage.setItem('laurita.favorites', '{bad');
  open('/bolso');
  screen.getByRole('heading', { name: 'Tu bolso está vacío' });
});
