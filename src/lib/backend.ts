import type { BagLine } from './bag';
import type { Product } from './catalog';
import type { Saved } from './saved';

export type { Saved };
export type AuthUser = { id: string; email: string };
/**
 * `recovery` is true while the session comes from a password recovery link. `signedOut` marks a
 * sign-out the user asked for; any other missing session may only be unavailable for a while.
 */
export type AuthState = { user: AuthUser | null; recovery: boolean; signedOut?: boolean };
export type LineKey = Pick<BagLine, 'productId' | 'size'>;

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
};
