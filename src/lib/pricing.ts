import type { Product } from './catalog';

/**
 * S13 dress discount, for display only: the server prices every order on its own
 * (create_order in supabase/migrations/0002_orders_and_payments.sql). With this many dress
 * units in one order, any model or size, each dress unit costs DRESS_DISCOUNT_COP less.
 * Other categories neither count nor get it; shipping is never discounted.
 */
export const DRESS_DISCOUNT_FROM = 3;
export const DRESS_DISCOUNT_COP = 10_000;
const DRESSES: Product['category'] = 'Vestidos';

type Line = { product: Pick<Product, 'category' | 'price'>; quantity: number };

export function priceLines<L extends Line>(lines: L[], shipping: number | null) {
  const dressUnits = lines.reduce((sum, l) => sum + (l.product.category === DRESSES ? l.quantity : 0), 0);
  const discounted = dressUnits >= DRESS_DISCOUNT_FROM;
  const priced = lines.map((l) => {
    const listPrice = l.product.price;
    // Never below zero, whatever the list price.
    const unitPrice = discounted && l.product.category === DRESSES ? Math.max(0, listPrice - DRESS_DISCOUNT_COP) : listPrice;
    return { ...l, listPrice, unitPrice, lineTotal: unitPrice * l.quantity };
  });
  const subtotal = priced.reduce((sum, l) => sum + l.listPrice * l.quantity, 0);
  const discount = priced.reduce((sum, l) => sum + (l.listPrice - l.unitPrice) * l.quantity, 0);
  return {
    lines: priced,
    dressUnits,
    subtotal,
    discount,
    shipping,
    total: shipping === null ? null : subtotal - discount + shipping,
  };
}
