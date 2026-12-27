import { useEffect, useRef, useState } from 'react';
import { parseBag, type BagLine } from '../lib/bag';
import type { AuthState, Backend } from '../lib/backend';
import type { Product } from '../lib/catalog';
import { claimPurchase, forgetPurchase } from '../lib/session';
import { EMPTY, apply, diff, mergeWithEdits, merge, parseFavorites, parseSaved, type Saved } from '../lib/saved';

/**
 * Whose data is on the device, and what the server is known to hold for them (null until merged).
 * `parked` holds their unsaved data, out of sight, while their session is unavailable.
 */
type Owner = { owner: string; base: Saved | null; parked?: Saved };
/** One per sign-in. Requests that outlive it are ignored. */
type Session = { userId: string; base: Saved | null; writing: Promise<boolean> | null };
export type SyncError = 'load' | 'save' | null;

function readStored(name: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(name) ?? 'null');
  } catch {
    return null;
  }
}

function store(name: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(name);
    else localStorage.setItem(name, JSON.stringify(value));
  } catch {
    // Storage can be blocked or full; the session keeps working in memory.
  }
}

const readDevice = (): Saved => ({
  favorites: parseFavorites(readStored('laurita.favorites')),
  bag: parseBag(readStored('laurita.bag')),
});

/** Whether another tab has already ended this user's session on purpose, or signed someone else in. */
function leftInAnotherTab(userId: string): boolean {
  const device = readOwner();
  return readStored('laurita.signed-out') === userId || (!!device && device.owner !== userId);
}

function readOwner(): Owner | null {
  const value = readStored('laurita.account') as Record<keyof Owner, unknown> | null;
  if (typeof value?.owner !== 'string') return null;
  return {
    owner: value.owner,
    base: value.base ? parseSaved(value.base) : null,
    ...(value.parked ? { parked: parseSaved(value.parked) } : {}),
  };
}

const hasUnsaved = (base: Saved | null, now: Saved) =>
  Object.values(diff(base ?? EMPTY, now)).some((changes) => changes.length > 0);

/**
 * Favorites and bag. They live on the device; while signed in they are also kept in the account.
 * The device remembers what the server last confirmed, so pending changes survive a reload and
 * the sign-in merge happens once.
 */
export function useAccount(backend: Backend | null, products: Product[], catalogReady: boolean) {
  const [saved, setSaved] = useState(readDevice);
  const [auth, setAuth] = useState<AuthState & { known: boolean; session: number }>({
    user: null,
    recovery: false,
    known: !backend,
    session: 0,
  });
  const [syncError, setSyncError] = useState<SyncError>(null);
  const [attempt, setAttempt] = useState(0);
  const [purchase, setPurchase] = useState(0);

  // Refs are updated at once, so quick successive events never work from stale values.
  const current = useRef(saved);
  const [initialOwner] = useState(readOwner);
  const owner = useRef(initialOwner);
  const session = useRef<Session | null>(null);
  const sessions = useRef(0);
  const catalog = useRef(products);
  catalog.current = products;

  function commit(next: Saved) {
    current.current = next;
    setSaved(next);
    store('laurita.favorites', next.favorites);
    store('laurita.bag', next.bag);
  }

  function remember(next: Owner | null) {
    owner.current = next;
    store('laurita.account', next);
  }

  /** Someone left on purpose: the checkout data of this tab goes with them. */
  function forget() {
    forgetPurchase();
    setPurchase((n) => n + 1);
  }

  /**
   * The session is missing but may come back: unsaved changes wait, hidden, for their owner.
   * Tabs share the device, so this starts from what is stored there and adds this tab's changes.
   */
  function park(own: Owner) {
    const device = readOwner();
    const kept = device ? apply(device.parked ?? readDevice(), diff(own.base ?? EMPTY, current.current)) : current.current;
    const base = device ? device.base : own.base;
    // Once another tab has parked or cleared the data, the device holds the visitor's picks.
    commit(device && !device.parked ? EMPTY : readDevice());
    remember(hasUnsaved(base, kept) ? { owner: own.owner, base, parked: kept } : null);
  }

  /** Sends one kind of change at a time until the server matches what the user sees. */
  async function write(active: Session): Promise<boolean> {
    setSyncError(null);
    const done = (changes: Parameters<typeof apply>[1]) => {
      if (session.current !== active) return;
      active.base = apply(active.base!, changes);
      remember({ owner: active.userId, base: active.base });
    };
    const sold = (id: string, line?: BagLine) =>
      catalog.current.some(
        (p) => p.id === id && (!line || p.colors.some((c) => c.name === line.color && line.size in c.stock)),
      );
    try {
      while (session.current === active) {
        const { addFavorites, removeFavorites, setLines, removeLines } = diff(active.base!, current.current);
        // Rows for products the server does not offer would be rejected, so they are not sent.
        if (addFavorites.length) {
          const ids = addFavorites.filter((id) => sold(id));
          if (ids.length) await backend!.addFavorites(active.userId, ids);
          done({ addFavorites });
        } else if (removeFavorites.length) {
          await backend!.removeFavorites(active.userId, removeFavorites);
          done({ removeFavorites });
        } else if (setLines.length) {
          const lines = setLines.filter((l) => sold(l.productId, l));
          if (lines.length) await backend!.saveBagLines(active.userId, lines);
          done({ setLines });
        } else if (removeLines.length) {
          await backend!.removeBagLines(active.userId, removeLines);
          done({ removeLines });
        } else return true;
      }
    } catch {
      if (session.current === active) setSyncError('save');
    }
    return false;
  }

  /** Resolves true when nothing is left to save. */
  function flush(): Promise<boolean> {
    const active = session.current;
    if (!active) return Promise.resolve(true);
    if (!active.base) return Promise.resolve(!hasUnsaved(owner.current?.base ?? null, current.current));
    active.writing ??= write(active).finally(() => {
      active.writing = null;
    });
    return active.writing;
  }

  useEffect(() => {
    if (!backend) return;
    return backend.subscribeAuth(({ user, recovery, signedOut }) => {
      const own = owner.current;
      // Counted on the device, so a tab that missed a sign-out can still tell there was one.
      const signOuts = Number(readStored('laurita.sign-outs') ?? 0) + (signedOut ? 1 : 0);
      if (signedOut) {
        store('laurita.sign-outs', signOuts);
        forget();
      }
      if (own && own.owner === user?.id && own.parked) {
        // The owner is back: their unsaved data returns, plus what was picked meanwhile.
        commit(merge(current.current, own.parked));
        remember({ owner: own.owner, base: own.base });
      } else if (own && own.owner !== user?.id) {
        // Account data is never shown to a visitor or to someone else.
        if (user || signedOut) {
          if (!signedOut) forget();
          // While parked, what is on screen belongs to the visitor and stays.
          if (!own.parked) commit(EMPTY);
          remember(null);
          store('laurita.signed-out', own.owner);
        } else if (leftInAnotherTab(own.owner)) {
          forget();
          owner.current = null;
          commit(readDevice());
        } else if (!own.parked) park(own);
      }
      if (user && !owner.current) {
        remember({ owner: user.id, base: null });
        store('laurita.signed-out', null);
      }
      if (session.current?.userId !== user?.id) {
        session.current = user ? { userId: user.id, base: null, writing: null } : null;
        sessions.current += 1;
        setSyncError(null);
      }
      if (claimPurchase(user?.id, signOuts)) setPurchase((n) => n + 1);
      setAuth({ user, recovery, known: true, session: sessions.current });
    });
  }, [backend]);

  useEffect(() => {
    const active = session.current;
    if (!backend || !catalogReady || !active || active.base) return;
    let live = true;
    const before = current.current;
    setSyncError(null);
    backend.loadSaved(active.userId).then(
      (remote) => {
        if (!live || session.current !== active) return;
        const known = owner.current?.base;
        const now = current.current;
        // Already merged: replay what is still unsaved. Otherwise merge, keeping edits made meanwhile.
        const next = known ? apply(remote, diff(known, now)) : mergeWithEdits(before, now, remote);
        active.base = remote;
        commit(next);
        remember({ owner: active.userId, base: remote });
        void flush();
      },
      () => {
        if (live && session.current === active) setSyncError('load');
      },
    );
    return () => {
      live = false;
    };
  }, [backend, catalogReady, auth.session, attempt]);

  return {
    saved,
    /** Changes whenever the tab's purchase data is dropped, so open forms start over. */
    purchase,
    /** The latest value, even before React has rendered it. */
    latest: () => current.current,
    update(change: (now: Saved) => Saved) {
      commit(change(current.current));
      void flush();
    },
    user: auth.user,
    recovery: auth.recovery,
    authKnown: auth.known,
    syncError,
    retrySync() {
      if (session.current?.base) void flush();
      else setAttempt((n) => n + 1);
    },
    saveNow: flush,
  };
}
