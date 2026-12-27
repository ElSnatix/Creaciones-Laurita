import type { Buyer } from '../../supabase/functions/_shared/checkout.ts';
import type { BagLine, Variant } from './bag';
import type { Product } from './catalog';
import type { Saved } from './saved';

export type { Saved };
export type AuthUser = { id: string; email: string };
/**
 * `recovery` is true while the session comes from a password recovery link. `signedOut` marks a
 * sign-out the user asked for; any other missing session may only be unavailable for a while.
 */
export type AuthState = { user: AuthUser | null; recovery: boolean; signedOut?: boolean };
export type LineKey = Variant;

/** The client sends only products, colors, sizes and quantities: the server prices everything. */
export type CheckoutRequest = { idempotencyKey: string; buyer: Buyer; lines: BagLine[] };
/** `checkoutUrl` is the signed Wompi Web Checkout link; `totalCop` is what the server charges. */
export type Checkout = { code: string; checkoutUrl: string; totalCop: number };
export type OrderStatus = {
  code: string;
  paymentStatus: 'pending' | 'paid' | 'declined' | 'voided';
  fulfilmentStatus: 'new' | 'preparing' | 'shipped' | 'delivered' | 'cancelled';
  /** Unpaid and past its reservation: it can no longer be paid. */
  expired: boolean;
  subtotal: number;
  discount: number;
  shipping: number;
  total: number;
  createdAt: string;
  carrier: string | null;
  trackingNumber: string | null;
  /** `productId` comes only with the orders of an account. */
  items: { productId?: string; name: string; color: string; size: string; quantity: number; listPrice: number; unitPrice: number }[];
};
/** An order of the signed-in user; `email` is the buyer's, which opens it like a tracked one. */
export type AccountOrder = OrderStatus & { email: string };
export type ShortLine = LineKey & { available: number };

/** Why the server did not create the order or the payment; `server_error` covers anything unexpected. */
export class CheckoutError extends Error {
  constructor(readonly reason: string, readonly lines: ShortLine[] = []) {
    super(reason);
  }
}

/** Everything the store needs from the server. Every method rejects on failure. */
export type Backend = {
  loadProducts(): Promise<Product[]>;
  /** Calls the listener with the current session once known, and on every change. */
  subscribeAuth(listener: (state: AuthState) => void): () => void;
  signIn(email: string, password: string): Promise<void>;
  /** Resolves the same way whether or not the email was already registered. */
  signUp(email: string, password: string): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  updatePassword(password: string): Promise<void>;
  signOut(): Promise<void>;
  loadSaved(userId: string): Promise<Saved>;
  addFavorites(userId: string, productIds: string[]): Promise<void>;
  removeFavorites(userId: string, productIds: string[]): Promise<void>;
  saveBagLines(userId: string, lines: BagLine[]): Promise<void>;
  removeBagLines(userId: string, lines: LineKey[]): Promise<void>;
  /** The flat shipping cost per order, or null while the store has none. */
  loadShipping(): Promise<number | null>;
  /** Creates the order (reserving stock) and its first Wompi link. Rejects with CheckoutError. */
  createOrder(request: CheckoutRequest): Promise<Checkout>;
  /** A new Wompi link for an unpaid order. Rejects with CheckoutError. */
  retryPayment(code: string, email: string): Promise<Checkout>;
  /** Null when no order has this code and email. */
  loadOrder(code: string, email: string): Promise<OrderStatus | null>;
  /** The user's own orders, newest first, at most 50. */
  loadOrders(userId: string): Promise<AccountOrder[]>;
};
