import { expect, test } from 'vitest';
import { SAMPLE_PRODUCTS, type Product } from './catalog';
import { DRESS_DISCOUNT_COP, DRESS_DISCOUNT_FROM, priceLines } from './pricing';

const dress = SAMPLE_PRODUCTS.find((p) => p.id === 'vestido-globos')!;
const other = SAMPLE_PRODUCTS.find((p) => p.id === 'vestido-elefantita')!;
const set = SAMPLE_PRODUCTS.find((p) => p.id === 'conjunto-denim')!;
const accessory: Product = { ...dress, id: 'balaca', name: 'Balaca', category: 'Accesorios', price: 25000 };

test('the rule is three dresses, ten thousand pesos less each', () => {
  expect([DRESS_DISCOUNT_FROM, DRESS_DISCOUNT_COP]).toEqual([3, 10000]);
});

test('two dresses and any number of accessories pay full price', () => {
  const priced = priceLines([{ product: dress, quantity: 1 }, { product: other, quantity: 1 },
    { product: accessory, quantity: 6 }], 20000);
  expect(priced).toMatchObject({ dressUnits: 2, discount: 0, subtotal: 79900 + 89900 + 6 * 25000 });
  expect(priced.total).toBe(priced.subtotal + 20000);
  expect(priced.lines.map((l) => l.unitPrice)).toEqual([79900, 89900, 25000]);
});

test('sets count as dresses and get the discount too', () => {
  const priced = priceLines([{ product: dress, quantity: 1 }, { product: other, quantity: 1 },
    { product: set, quantity: 1 }, { product: accessory, quantity: 1 }], 20000);
  expect(priced).toMatchObject({ dressUnits: 3, discount: 30000, subtotal: 79900 + 89900 + 84900 + 25000 });
  expect(priced.lines.map((l) => l.unitPrice)).toEqual([69900, 79900, 74900, 25000]);
});

test('three dress units across models get the discount; accessories and shipping do not', () => {
  const priced = priceLines([{ product: dress, quantity: 2 }, { product: other, quantity: 1 }, { product: accessory, quantity: 1 }], 20000);
  expect(priced).toMatchObject({
    dressUnits: 3,
    subtotal: 2 * 79900 + 89900 + 25000,
    discount: 30000,
    shipping: 20000,
    total: 2 * 69900 + 79900 + 25000 + 20000,
  });
  expect(priced.lines.map((l) => [l.unitPrice, l.lineTotal])).toEqual([[69900, 139800], [79900, 79900], [25000, 25000]]);
});

test('a discounted price never goes below zero', () => {
  const cheap = { ...dress, price: 8000 };
  const priced = priceLines([{ product: cheap, quantity: 3 }], 0);
  expect(priced.lines[0].unitPrice).toBe(0);
  expect(priced).toMatchObject({ subtotal: 24000, discount: 24000, total: 0 });
});

test('without a shipping cost there is no total', () => {
  expect(priceLines([{ product: dress, quantity: 1 }], null)).toMatchObject({ shipping: null, total: null, subtotal: 79900 });
});
