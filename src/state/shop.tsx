import { createContext, useContext, type ReactNode } from 'react';
import { availableOf, quantityOf, setQuantity, type BagLine } from '../lib/bag';
import type { Backend } from '../lib/backend';
import { SAMPLE_PRODUCTS, type Product } from '../lib/catalog';
import { useAccount } from './account';
import { useCatalog, type CatalogStatus } from './catalog';

type Account = ReturnType<typeof useAccount>;

type Shop = Pick<Account, 'purchase' | 'user' | 'recovery' | 'authKnown' | 'syncError' | 'retrySync' | 'saveNow'> & {
  /** Null when accounts are not configured. */
  backend: Backend | null;
  products: Product[];
  catalogStatus: CatalogStatus;
  reloadCatalog: () => void;
  favorites: string[];
  toggleFavorite: (id: string) => void;
  bag: BagLine[];
  bagCount: number;
  /** Returns false when stock does not allow another unit. */
  addToBag: (product: Product, size: number) => boolean;
  changeQuantity: (product: Product, size: number, quantity: number) => void;
};

const ShopContext = createContext<Shop | null>(null);

type Props = { children: ReactNode; products?: Product[]; backend?: Backend | null };

export function ShopProvider({ children, products: examples = SAMPLE_PRODUCTS, backend = null }: Props) {
  const { status, products, reload } = useCatalog(backend, examples);
  const account = useAccount(backend, products, status === 'ready');
  const { favorites, bag } = account.saved;

  const shop: Shop = {
    backend,
    products,
    catalogStatus: status,
    reloadCatalog: reload,
    user: account.user,
    purchase: account.purchase,
    recovery: account.recovery,
    authKnown: account.authKnown,
    syncError: account.syncError,
    retrySync: account.retrySync,
    saveNow: account.saveNow,
    favorites,
    bag,
    bagCount: bag.reduce((sum, l) => sum + availableOf(l, products.find((p) => p.id === l.productId)), 0),
    toggleFavorite: (id) =>
      account.update((s) => ({
        ...s,
        favorites: s.favorites.includes(id) ? s.favorites.filter((x) => x !== id) : [...s.favorites, id],
      })),
    addToBag: (product, size) => {
      const now = account.latest().bag;
      const units = quantityOf(now, product.id, size);
      const next = setQuantity(now, product, size, units + 1);
      // A line holding more than the current stock is left as it is.
      if (quantityOf(next, product.id, size) <= units) return false;
      account.update((s) => ({ ...s, bag: next }));
      return true;
    },
    changeQuantity: (product, size, quantity) =>
      account.update((s) => ({ ...s, bag: setQuantity(s.bag, product, size, quantity) })),
  };
  return <ShopContext value={shop}>{children}</ShopContext>;
}

export function useShop(): Shop {
  const shop = useContext(ShopContext);
  if (!shop) throw new Error('useShop must be used inside ShopProvider');
  return shop;
}
