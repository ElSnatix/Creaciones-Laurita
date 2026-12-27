import { stockOf, type Product } from './catalog';

/** What one line or unit of stock is: a product in a color and a size. */
export type Variant = { productId: string; color: string; size: string };
export type BagLine = Variant & { quantity: number };
export const MAX_PER_LINE = 10;

export const sameVariant = (a: Variant, b: Variant) =>
  a.productId === b.productId && a.color === b.color && a.size === b.size;

export const quantityOf = (bag: BagLine[], variant: Variant) => bag.find((l) => sameVariant(l, variant))?.quantity ?? 0;

/** Units of a line that can be bought now; the stored quantity is kept when the product is unknown. */
export const availableOf = (line: BagLine, product?: Product) =>
  product ? Math.min(line.quantity, stockOf(product, line.color, line.size), MAX_PER_LINE) : line.quantity;

/** Sets a line's quantity, capped by stock; zero removes the line. */
export function setQuantity(bag: BagLine[], product: Product, color: string, size: string, quantity: number): BagLine[] {
  const variant = { productId: product.id, color, size };
  const capped = Math.max(0, Math.min(quantity, stockOf(product, color, size), MAX_PER_LINE));
  if (!capped) return bag.filter((l) => !sameVariant(l, variant));
  if (!quantityOf(bag, variant)) return [...bag, { ...variant, quantity: capped }];
  return bag.map((l) => (sameVariant(l, variant) ? { ...l, quantity: capped } : l));
}

/** Reads stored lines, dropping anything malformed, such as lines saved before colors existed. */
export function parseBag(value: unknown): BagLine[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (l): l is BagLine =>
      typeof l?.productId === 'string' &&
      typeof l.color === 'string' &&
      typeof l.size === 'string' &&
      Number.isInteger(l.quantity) &&
      l.quantity > 0 &&
      l.quantity <= MAX_PER_LINE,
  );
}
