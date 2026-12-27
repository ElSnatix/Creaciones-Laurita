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
/** The signed-in user data was written under, and how many sign-outs the device had seen. */
type Owner = { user: string; signOuts: number };
let signedIn: Owner | undefined;
let forgotten = 0;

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
    else {
      // What a signed-in user wrote stays theirs, also while their session is unavailable.
      const by = signedIn ?? (read(key) as { by?: Owner } | null)?.by;
      sessionStorage.setItem(key, JSON.stringify(by ? { ...(value as object), by } : value));
    }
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

function parseSubmission(value: unknown): Submission[] {
  const { key, bag, buyer, lines: stored } = (value ?? {}) as Partial<Submission>;
  const lines = parseBag(stored);
  return typeof key === 'string' && typeof bag === 'string' && typeof buyer === 'string' && lines.length
    ? [{ key, bag, buyer, lines }]
    : [];
}

/** The unfinished checkout form over `empty`, ignoring anything malformed. */
export function savedCheckout(empty: Buyer): { buyer: Buyer; submissions: Submission[] } {
  const value = read(CHECKOUT) as { buyer?: Record<string, unknown>; submissions?: unknown } | null;
  const buyer = Object.fromEntries(
    Object.entries(empty).map(([field, initial]) => {
      const stored = value?.buyer?.[field];
      return [field, typeof stored === typeof initial ? stored : initial];
    }),
  ) as Buyer;
  const submissions = Array.isArray(value?.submissions) ? value.submissions.flatMap(parseSubmission) : [];
  return { buyer, submissions };
}

/** `submissions` are the unanswered ones, oldest first. */
export const saveCheckout = (buyer: Buyer, submissions: Submission[]) => write(CHECKOUT, { buyer, submissions });
export const clearCheckout = () => write(CHECKOUT, null);
/** On sign-out: the next person on this device must not see the buyer's data or order. */
export function forgetPurchase() {
  forgotten += 1;
  clearCheckout();
  write(ORDER, null);
}

/** Changes on every forgetPurchase: work started before it must no longer write or redirect. */
export const purchaseGeneration = () => forgotten;

/**
 * Called with every auth state. Drops data written by someone signed in when a different user
 * arrives, or when there is no session and the device has seen a sign-out since. Guest data has no
 * owner and becomes the property of whoever signs in. True when data was dropped.
 */
export function claimPurchase(userId: string | undefined, signOuts: number): boolean {
  signedIn = userId ? { user: userId, signOuts } : undefined;
  const kept = [ORDER, CHECKOUT].map((key) => ({ key, value: read(key) as { by?: Owner } | null }));
  if (kept.some(({ value }) => value?.by && (userId ? value.by.user !== userId : value.by.signOuts !== signOuts))) {
    forgetPurchase();
    return true;
  }
  if (signedIn) for (const { key, value } of kept) if (value) write(key, value);
  return false;
}
