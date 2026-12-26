import type { Product } from './catalog';

export type BagLine = { productId: string; size: number; quantity: number };
export const MAX_PER_LINE = 10;

const matches = (line: BagLine, productId: string, size: number) => line.productId === productId && line.size === size;

export const quantityOf = (bag: BagLine[], productId: string, size: number) =>
  bag.find((l) => matches(l, productId, size))?.quantity ?? 0;

/** Units of a line that can be bought now; the stored quantity is kept when the product is unknown. */
export const availableOf = (line: BagLine, product?: Product) =>
  product ? Math.min(line.quantity, product.stock[line.size] ?? 0, MAX_PER_LINE) : line.quantity;

/** Sets a line's quantity, capped by stock; zero removes the line. */
export function setQuantity(bag: BagLine[], product: Product, size: number, quantity: number): BagLine[] {
  const capped = Math.max(0, Math.min(quantity, product.stock[size] ?? 0, MAX_PER_LINE));
  if (!capped) return bag.filter((l) => !matches(l, product.id, size));
  if (!quantityOf(bag, product.id, size)) return [...bag, { productId: product.id, size, quantity: capped }];
  return bag.map((l) => (matches(l, product.id, size) ? { ...l, quantity: capped } : l));
}

/** Reads stored lines, dropping anything malformed. */
export function parseBag(value: unknown): BagLine[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (l): l is BagLine =>
      typeof l?.productId === 'string' &&
      Number.isInteger(l.size) &&
      Number.isInteger(l.quantity) &&
      l.quantity > 0 &&
      l.quantity <= MAX_PER_LINE,
  );
}
