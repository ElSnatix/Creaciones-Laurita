import { parseBag, quantityOf, type BagLine } from './bag';

/** What a shopper keeps: on the device, and in the account once signed in. */
export type Saved = { favorites: string[]; bag: BagLine[] };
export type Changes = { addFavorites: string[]; removeFavorites: string[]; setLines: BagLine[]; removeLines: BagLine[] };

export const EMPTY: Saved = { favorites: [], bag: [] };
const NO_CHANGES: Changes = { addFavorites: [], removeFavorites: [], setLines: [], removeLines: [] };

export const parseFavorites = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];

export const parseSaved = (value: unknown): Saved => {
  const { favorites, bag } = (value ?? {}) as Record<string, unknown>;
  return { favorites: parseFavorites(favorites), bag: parseBag(bag) };
};

export const isEmpty = (saved: Saved) => !saved.favorites.length && !saved.bag.length;

const sameLine = (a: BagLine, b: BagLine) => a.productId === b.productId && a.size === b.size;

/** What has to change to turn `from` into `to`. */
export function diff(from: Saved, to: Saved): Changes {
  return {
    addFavorites: to.favorites.filter((id) => !from.favorites.includes(id)),
    removeFavorites: from.favorites.filter((id) => !to.favorites.includes(id)),
    setLines: to.bag.filter((l) => quantityOf(from.bag, l.productId, l.size) !== l.quantity),
    removeLines: from.bag.filter((l) => !to.bag.some((other) => sameLine(l, other))),
  };
}

export function apply(saved: Saved, changes: Partial<Changes>): Saved {
  const { addFavorites, removeFavorites, setLines, removeLines } = { ...NO_CHANGES, ...changes };
  const favorites = saved.favorites.filter((id) => !removeFavorites.includes(id));
  let bag = saved.bag.filter((l) => !removeLines.some((r) => sameLine(l, r)));
  for (const line of setLines)
    bag = bag.some((l) => sameLine(l, line)) ? bag.map((l) => (sameLine(l, line) ? line : l)) : [...bag, line];
  return { favorites: [...favorites, ...addFavorites.filter((id) => !favorites.includes(id))], bag };
}

/** Sign-in merge: union of favorites and, per product and size, the larger quantity. */
export function merge(device: Saved, account: Saved): Saved {
  return apply(account, {
    addFavorites: device.favorites,
    setLines: device.bag.filter((l) => l.quantity > quantityOf(account.bag, l.productId, l.size)),
  });
}

/** The merge when the device changed from `before` to `now` while the account was loading. */
export function mergeWithEdits(before: Saved, now: Saved, account: Saved): Saved {
  const { removeFavorites, removeLines, setLines } = diff(before, now);
  // Removing or lowering is a deliberate choice; anything else follows the larger-quantity rule.
  const lowered = setLines.filter((l) => l.quantity < quantityOf(before.bag, l.productId, l.size));
  return apply(merge(now, account), { removeFavorites, removeLines, setLines: lowered });
}
