import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from './App';
import { SAMPLE_PRODUCTS, type Product } from './lib/catalog';
import { ShopProvider } from './state/shop';
import { withStock } from './test/fakeBackend';

function open(path = '/', products?: Product[]) {
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  return render(<StrictMode><ShopProvider products={products}><RouterProvider router={router} /></ShopProvider></StrictMode>);
}
const cards = () => within(screen.getByRole('region', { name: 'Productos' })).queryAllByRole('button', { name: /en favoritos/ }).length;
const access = () => within(screen.getByRole('navigation', { name: 'Accesos' }));
const bagLink = () => access().getByRole('link', { name: /Bolso/ }).textContent;
const MONTHS = ['0-6 meses', '6-12 meses', '12-18 meses', '18-24 meses', '24-36 meses'];
const NUMBERS = ['4', '6', '8', '10', '12', '14', '16'];
const group = (name: string) => within(screen.getByRole('group', { name }));
const radio = (name: string) => screen.getByRole('radio', { name }) as HTMLInputElement;
const choose = (name: string) => userEvent.click(radio(name));
const sizeOptions = () => group('Talla').getAllByRole('radio').map((r) => (r as HTMLInputElement).value).filter(Boolean);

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
  open('/', [...SAMPLE_PRODUCTS.slice(0, 4), withStock(SAMPLE_PRODUCTS[4], { '4': 5 })]);
  expect(cards()).toBe(5);
  await userEvent.click(screen.getByRole('radio', { name: 'Niña' }));
  expect(cards()).toBe(3);
  await userEvent.click(screen.getByRole('radio', { name: 'Conjuntos' }));
  expect(cards()).toBe(1);
  expect(screen.getByRole('status').textContent).toBe('1 producto');
  await userEvent.click(screen.getByRole('radio', { name: '16' }));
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

test('baby sizes are in months and girl sizes go from 4 to 16', () => {
  const sizes = () =>
    within(screen.getByRole('group', { name: 'Elige la talla' })).getAllByRole('radio').map((r) => (r as HTMLInputElement).value);
  open('/producto/vestido-elefantita');
  expect(sizes()).toEqual(MONTHS);
  cleanup();
  open('/producto/vestido-globos');
  expect(sizes()).toEqual(NUMBERS);
});

test('a size is required before adding to the bag', async () => {
  open('/producto/vestido-elefantita');
  await userEvent.click(screen.getByRole('button', { name: 'Agregar al bolso' }));
  screen.getByText('Elige una talla para continuar.');
  expect(bagLink()).toBe('Bolso');
});

test('bag survives a reload, totals, and removes', async () => {
  open('/producto/vestido-elefantita');
  await userEvent.click(screen.getByRole('radio', { name: '6-12 meses' }));
  await userEvent.click(screen.getByRole('button', { name: 'Agregar al bolso' }));
  screen.getByText('Agregaste el color Rojo, talla 6-12 meses, a tu bolso.');
  cleanup();
  open('/bolso');
  await userEvent.click(screen.getByRole('button', { name: 'Agregar una unidad de Vestido Elefantita, Rojo, talla 6-12 meses' }));
  expect(screen.getByRole('region', { name: 'Resumen' }).textContent).toContain('$ 179.800');
  await userEvent.click(screen.getByRole('button', { name: 'Eliminar Vestido Elefantita, Rojo, talla 6-12 meses' }));
  screen.getByRole('heading', { name: 'Tu bolso está vacío' });
});

test('stock limits the bag and sold-out sizes cannot be chosen', async () => {
  open('/producto/vestido-elefantita', [withStock(SAMPLE_PRODUCTS[0], { '0-6 meses': 0, '6-12 meses': 1 })]);
  expect((screen.getByRole('radio', { name: '0-6 meses (agotada)' }) as HTMLInputElement).disabled).toBe(true);
  await userEvent.click(screen.getByRole('radio', { name: '6-12 meses' }));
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

test('S10: Bebé shows only month sizes, Niña and Conjuntos only numbers, and Conjuntos locks Bebé', async () => {
  open();
  expect(sizeOptions()).toEqual([...MONTHS, ...NUMBERS]);
  expect(screen.queryByRole('group', { name: 'Color' })).toBeNull();
  await choose('Bebé');
  expect(sizeOptions()).toEqual(MONTHS);
  await choose('Niña');
  expect(sizeOptions()).toEqual(NUMBERS);
  await userEvent.click(group('Para').getByRole('radio', { name: 'Todas' }));
  await choose('Conjuntos');
  expect(sizeOptions()).toEqual(NUMBERS);
  expect(radio('Bebé').disabled).toBe(true);
  expect(radio('Niña').disabled).toBe(false);
  await userEvent.click(group('Categoría').getByRole('radio', { name: 'Todo' }));
  expect(radio('Bebé').disabled).toBe(false);
});

test('S10: a choice that conflicts with the new one is cleared', async () => {
  open();
  await choose('4');
  await choose('Bebé');
  expect(group('Talla').getByRole<HTMLInputElement>('radio', { name: 'Todas' }).checked).toBe(true);
  expect(cards()).toBe(2);
  await choose('6-12 meses');
  await choose('Conjuntos');
  expect(group('Talla').getByRole<HTMLInputElement>('radio', { name: 'Todas' }).checked).toBe(true);
  expect(group('Para').getByRole<HTMLInputElement>('radio', { name: 'Todas' }).checked).toBe(true);
  expect(cards()).toBe(1);
});

test.each<[string, number, string]>([
  ['/?para=Bebé&talla=4', 2, 'Todas'],
  ['/?para=Niña&talla=0-6 meses', 3, 'Todas'],
  ['/?categoria=Conjuntos&para=Bebé&talla=0-6 meses', 1, 'Todas'],
  ['/?para=Bebé&talla=6-12 meses', 2, '6-12 meses'],
])('S10: the address %s behaves without the impossible choices', (path, count, size) => {
  open(path);
  expect(cards()).toBe(count);
  expect(group('Talla').getByRole<HTMLInputElement>('radio', { name: size }).checked).toBe(true);
});

test('S17: a leftover color in the address is ignored and search still finds colors', () => {
  open('/?color=Gris');
  expect(cards()).toBe(5);
  expect(screen.queryByRole('button', { name: 'Quitar filtros' })).toBeNull();
  cleanup();
  open('/?q=fucsia');
  expect(cards()).toBe(1);
});

const photo = () => document.querySelector<HTMLImageElement>('.product img')!;
const SAMPLE_NOTE = 'Color de muestra: la foto real llega pronto.';
const globos = SAMPLE_PRODUCTS[3];
const twoColors: Product = {
  ...globos,
  colors: [
    { ...globos.colors[0], stock: { '4': 5, '6': 5, '8': 1 } },
    { ...globos.colors[1], stock: { '4': 0, '6': 2, '8': 3 } },
    { ...globos.colors[2], stock: { '4': 0 } },
  ],
};

test('S17: choosing a color shows its photo and its own stock, keeping the size only if it has it', async () => {
  open('/producto/vestido-globos', [twoColors]);
  expect(group('Elige el color').getAllByRole('radio').map((r) => (r as HTMLInputElement).value)).toEqual(['Rojo', 'Azul', 'Fucsia']);
  expect(radio('Rojo').checked).toBe(true);
  expect(photo().getAttribute('src')).toBe('/products/vestido4.jpg');
  expect(screen.queryByText(SAMPLE_NOTE)).toBeNull();
  await choose('6');
  await choose('Azul');
  expect(photo().getAttribute('src')).toBe('/products/vestido-globos-azul.jpg');
  expect(photo().getAttribute('alt')).toBe(globos.colors[1].imageAlt);
  screen.getByText(SAMPLE_NOTE);
  expect(radio('6').checked).toBe(true);
  expect(radio('4 (agotada)').disabled).toBe(true);
  expect(screen.getByRole('link', { name: 'Preguntar por una talla' }).getAttribute('href'))
    .toContain(encodeURIComponent('color Azul'));
  await choose('Fucsia');
  expect(photo().getAttribute('src')).toBe('/products/vestido-globos-fucsia.jpg');
  expect(group('Elige la talla').queryAllByRole<HTMLInputElement>('radio').every((r) => r.disabled && !r.checked)).toBe(true);
});

test('S17: the address can preselect a color, and the card shows the first one', () => {
  open('/producto/vestido-globos?color=Azul');
  expect(radio('Azul').checked).toBe(true);
  expect(photo().getAttribute('src')).toBe('/products/vestido-globos-azul.jpg');
  cleanup();
  open('/');
  expect(screen.getByRole('img', { name: globos.colors[0].imageAlt }).getAttribute('src')).toBe('/products/vestido4.jpg');
});

test('S17: two colors of one dress and size are two bag lines with their own photo and link', async () => {
  open('/producto/vestido-globos', [twoColors]);
  await choose('8');
  await userEvent.click(screen.getByRole('button', { name: 'Agregar al bolso' }));
  screen.getByText('Agregaste el color Rojo, talla 8, a tu bolso.');
  await choose('Azul');
  await userEvent.click(screen.getByRole('button', { name: 'Agregar al bolso' }));
  screen.getByText('Agregaste el color Azul, talla 8, a tu bolso.');
  cleanup();
  open('/bolso', [twoColors]);
  screen.getByRole('button', { name: 'Agregar una unidad de Vestido Globos, Azul, talla 8' });
  // Each color is limited by its own stock.
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Agregar una unidad de Vestido Globos, Rojo, talla 8' }).disabled).toBe(true);
  expect([...document.querySelectorAll('.bag li img')].map((i) => i.getAttribute('src')))
    .toEqual(['/products/vestido4.jpg', '/products/vestido-globos-azul.jpg']);
  expect(screen.getAllByRole('link', { name: 'Vestido Globos' }).map((l) => l.getAttribute('href')))
    .toEqual(['/producto/vestido-globos?color=Rojo', '/producto/vestido-globos?color=Azul']);
  await userEvent.click(screen.getByRole('button', { name: 'Eliminar Vestido Globos, Rojo, talla 8' }));
  screen.getByRole('button', { name: 'Eliminar Vestido Globos, Azul, talla 8' });
  expect(bagLink()).toBe('Bolso1');
});

test('S17: a bag saved before colors existed is dropped and favorites stay', () => {
  localStorage.setItem('laurita.bag', JSON.stringify([{ productId: 'vestido-globos', size: 8, quantity: 2 }]));
  localStorage.setItem('laurita.favorites', JSON.stringify(['vestido-globos']));
  open('/bolso');
  screen.getByRole('heading', { name: 'Tu bolso está vacío' });
  expect(access().getByRole('link', { name: /Favoritos/ }).textContent).toBe('Favoritos1');
});

test('S18: the footer and the privacy page show the legal name and NIT', () => {
  open('/privacidad');
  for (const part of ['main', 'footer']) {
    const text = document.querySelector(part)!.textContent!;
    expect(text).toContain('Creaciones Laurita');
    expect(text).toContain('NIT 63517158');
  }
});

test('with a size filter, a card shows and opens the first color that has it', async () => {
  const globos = SAMPLE_PRODUCTS.find((p) => p.id === 'vestido-globos')!;
  const [red, blue] = globos.colors;
  open('/?talla=8', [{ ...globos, colors: [{ ...red, stock: { '8': 0, '10': 1 } }, blue] }]);
  await userEvent.click(screen.getByRole('link', { name: new RegExp(blue.imageAlt) }));
  await screen.findByRole('heading', { name: globos.name });
  expect((screen.getByRole('radio', { name: 'Azul' }) as HTMLInputElement).checked).toBe(true);
  expect((screen.getByRole('radio', { name: '8' }) as HTMLInputElement).disabled).toBe(false);
});
