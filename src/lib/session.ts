/**
 * What the tab remembers about a purchase, in sessionStorage only: it holds buyer data, so it must
 * not outlive the tab. Every access tolerates a missing or blocked storage.
 */
import type { Buyer } from '../../supabase/functions/_shared/checkout.ts';

import { parseBag, type BagLine } from './bag';

const ORDER = 'laurita.order';
const CHECKOUT = 'laurita.checkout';

/**
 * A submission the server may already have turned into an order. It is resent with the same value
 * and lines while the buyer and the bag are unchanged, whatever the stock says by then: the
 * shopper's own reservation may be what lowered it.
 */
export type Submission = { key: string; bag: string; buyer: string; lines: BagLine[] };
/** `done` marks an order that no longer waits for a payment. */
export type KnownOrder = { code: string; email: string; done?: boolean };

function read(key: string): unknown {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Without storage the data is asked again.
  }
}

/** The last order of this tab. */
export function knownOrder(): KnownOrder | null {
  const value = read(ORDER) as Partial<KnownOrder> | null;
  if (typeof value?.code !== 'string' || typeof value.email !== 'string') return null;
  return { code: value.code, email: value.email, done: value.done === true };
}

export const rememberOrder = (code: string, email: string, done = false) =>
  write(ORDER, done ? { code, email, done } : { code, email });

/** The unfinished checkout form over `empty`, ignoring anything malformed. */
export function savedCheckout(empty: Buyer): { buyer: Buyer; submission: Submission | null } {
  const value = read(CHECKOUT) as { buyer?: Record<string, unknown>; submission?: Partial<Submission> } | null;
  const buyer = Object.fromEntries(
    Object.entries(empty).map(([field, initial]) => {
      const stored = value?.buyer?.[field];
      return [field, typeof stored === typeof initial ? stored : initial];
    }),
  ) as Buyer;
  const { key, bag, buyer: sentBuyer, lines: stored } = value?.submission ?? {};
  const lines = parseBag(stored);
  const submission =
    typeof key === 'string' && typeof bag === 'string' && typeof sentBuyer === 'string' && lines.length
      ? { key, bag, buyer: sentBuyer, lines }
      : null;
  return { buyer, submission };
}

export const saveCheckout = (buyer: Buyer, submission: Submission | null) => write(CHECKOUT, { buyer, submission });
export const clearCheckout = () => write(CHECKOUT, null);
/** On sign-out: the next person on this device must not see the buyer's data or order. */
export function forgetPurchase() {
  clearCheckout();
  write(ORDER, null);
}
