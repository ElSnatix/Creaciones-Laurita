import { vi } from 'vitest';
import type { AccountOrder, AuthState, Backend, Checkout, CheckoutRequest, OrderStatus, Saved } from '../lib/backend';
import { sameVariant, type Variant } from '../lib/bag';
import { SAMPLE_PRODUCTS, type Product } from '../lib/catalog';
import { priceLines } from '../lib/pricing';

export const ANA = { id: 'ana', email: 'ana@example.com' };
export const BEA = { id: 'bea', email: 'bea@example.com' };
export const PASSWORD = 'clave-segura';

export const SHIPPING = 20000;
export const CHECKOUT: Checkout = {
  code: 'ABCDEF0123456789',
  checkoutUrl: 'https://checkout.wompi.co/p/?reference=ABCDEF0123456789-1',
  totalCop: 99900,
};

/** What the server would charge for these lines of the example catalogue, with the flat shipping. */
export const serverTotal = (lines: CheckoutRequest['lines']) =>
  priceLines(lines.map((l) => ({ product: SAMPLE_PRODUCTS.find((p) => p.id === l.productId)!, quantity: l.quantity })), SHIPPING)
    .total!;

/** The product in its first color only, with this stock. */
export const withStock = (product: Product, stock: Record<string, number>): Product =>
  ({ ...product, colors: [{ ...product.colors[0], stock }] });

/** One Vestido Globos plus 20.000 of shipping. */
export const orderStatus = (over: Partial<OrderStatus> = {}): OrderStatus => ({
  code: CHECKOUT.code,
  paymentStatus: 'pending',
  fulfilmentStatus: 'new',
  expired: false,
  subtotal: 79900,
  discount: 0,
  shipping: SHIPPING,
  total: 99900,
  createdAt: '2030-01-01T10:00:00Z',
  carrier: null,
  trackingNumber: null,
  items: [{ name: 'Vestido Globos', color: 'Rojo', size: '8', quantity: 1, listPrice: 79900, unitPrice: 79900 }],
  ...over,
});

export function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** In-memory stand-in for the Supabase project. */
export function fakeBackend(accounts: Record<string, Saved> = {}, signedIn: AuthState['user'] = null) {
  const data: Record<string, Saved> = structuredClone(accounts);
  const of = (id: string) => (data[id] ??= { favorites: [], bag: [] });
  let state: AuthState = { user: signedIn, recovery: false };
  const listeners = new Set<(s: AuthState) => void>();
  const emit = (next: AuthState) => {
    state = next;
    listeners.forEach((l) => l(state));
  };
  const backend = {
    loadProducts: vi.fn(async () => SAMPLE_PRODUCTS),
    loadShipping: vi.fn(async (): Promise<number | null> => SHIPPING),
    createOrder: vi.fn(async (request: CheckoutRequest): Promise<Checkout> => ({ ...CHECKOUT, totalCop: serverTotal(request.lines) })),
    retryPayment: vi.fn(async (_code: string, _email: string): Promise<Checkout> => CHECKOUT),
    loadOrder: vi.fn(async (_code: string, _email: string): Promise<OrderStatus | null> => orderStatus()),
    loadOrders: vi.fn(async (_userId: string): Promise<AccountOrder[]> => []),
    subscribeAuth: (listener: (s: AuthState) => void) => {
      listeners.add(listener);
      listener(state);
      return () => {
        listeners.delete(listener);
      };
    },
    signIn: vi.fn(async (email: string, password: string) => {
      const user = [ANA, BEA].find((u) => u.email === email);
      if (!user || password !== PASSWORD) throw new Error('Invalid login credentials');
      emit({ user, recovery: false });
    }),
    signUp: vi.fn(async (_email: string, _password: string) => {}),
    requestPasswordReset: vi.fn(async (_email: string) => {}),
    updatePassword: vi.fn(async (_password: string) => {
      emit({ ...state, recovery: false });
    }),
    signOut: vi.fn(async () => {
      emit({ user: null, recovery: false, signedOut: true });
    }),
    loadSaved: vi.fn(async (id: string) => structuredClone(of(id))),
    addFavorites: vi.fn(async (id: string, ids: string[]) => {
      of(id).favorites = [...new Set([...of(id).favorites, ...ids])];
    }),
    removeFavorites: vi.fn(async (id: string, ids: string[]) => {
      of(id).favorites = of(id).favorites.filter((f) => !ids.includes(f));
    }),
    saveBagLines: vi.fn(async (id: string, lines: Saved['bag']) => {
      for (const line of lines)
        of(id).bag = [...of(id).bag.filter((l) => !sameVariant(l, line)), { ...line }];
    }),
    removeBagLines: vi.fn(async (id: string, lines: Variant[]) => {
      of(id).bag = of(id).bag.filter((l) => !lines.some((x) => sameVariant(x, l)));
    }),
  } satisfies Backend;
  return { backend, data, emit };
}
