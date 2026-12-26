import { vi } from 'vitest';
import type { AuthState, Backend, Saved } from '../lib/backend';
import { SAMPLE_PRODUCTS } from '../lib/catalog';

export const ANA = { id: 'ana', email: 'ana@example.com' };
export const BEA = { id: 'bea', email: 'bea@example.com' };
export const PASSWORD = 'clave-segura';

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
        of(id).bag = [...of(id).bag.filter((l) => l.productId !== line.productId || l.size !== line.size), { ...line }];
    }),
    removeBagLines: vi.fn(async (id: string, lines: { productId: string; size: number }[]) => {
      of(id).bag = of(id).bag.filter((l) => !lines.some((x) => x.productId === l.productId && x.size === l.size));
    }),
  } satisfies Backend;
  return { backend, data, emit };
}
