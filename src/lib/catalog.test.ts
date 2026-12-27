import { expect, test } from 'vitest';
import { BABY_SIZES, GIRL_SIZES, SAMPLE_PRODUCTS, sizeRange, sizesOf } from './catalog';
import { withStock } from '../test/fakeBackend';

const dress = SAMPLE_PRODUCTS[0];

test('the sizes are written exactly as the shop uses them', () => {
  expect(BABY_SIZES).toEqual(['0-6 meses', '6-12 meses', '12-18 meses', '18-24 meses', '24-36 meses']);
  expect(GIRL_SIZES).toEqual(['4', '6', '8', '10', '12', '14', '16']);
});

test('sizes follow the catalogue order and the range is read from its ends', () => {
  const baby = withStock(dress, { '24-36 meses': 1, '6-12 meses': 1, '0-6 meses': 1, '12-18 meses': 1 });
  expect(sizesOf(baby)).toEqual(['0-6 meses', '6-12 meses', '12-18 meses', '24-36 meses']);
  expect(sizeRange(baby)).toBe('0 a 36 meses');
  expect(sizeRange(withStock(dress, { '6-12 meses': 1 }))).toBe('6 a 12 meses');
  expect(sizeRange(withStock(dress, { '10': 1, '4': 1, '16': 1 }))).toBe('tallas 4 a 16');
  expect(sizeRange(withStock(dress, { '8': 1 }))).toBe('talla 8');
  expect(sizeRange(withStock(dress, {}))).toBe('sin tallas disponibles');
});
