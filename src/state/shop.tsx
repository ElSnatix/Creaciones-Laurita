import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { parseBag, quantityOf, setQuantity, type BagLine } from '../lib/bag';
import { SAMPLE_PRODUCTS, type Product } from '../lib/catalog';

type Shop = {
  products: Product[];
  favorites: string[];
  toggleFavorite: (id: string) => void;
  bag: BagLine[];
  bagCount: number;
  /** Returns false when stock does not allow another unit. */
  addToBag: (product: Product, size: number) => boolean;
  changeQuantity: (product: Product, size: number, quantity: number) => void;
};

const ShopContext = createContext<Shop | null>(null);

function readStored(name: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(name) ?? 'null');
  } catch {
    return null;
  }
}

function store(name: string, value: unknown) {
  try {
    localStorage.setItem(name, JSON.stringify(value));
  } catch {
    // Storage can be blocked or full; the session keeps working in memory.
  }
}

export function ShopProvider({ children, products = SAMPLE_PRODUCTS }: { children: ReactNode; products?: Product[] }) {
  const [favorites, setFavorites] = useState<string[]>(() => {
    const stored = readStored('laurita.favorites');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  });
  const [bag, setBag] = useState<BagLine[]>(() => parseBag(readStored('laurita.bag')));

  useEffect(() => store('laurita.favorites', favorites), [favorites]);
  useEffect(() => store('laurita.bag', bag), [bag]);

  const shop = useMemo<Shop>(
    () => ({
      products,
      favorites,
      bag,
      bagCount: bag.reduce((sum, l) => sum + l.quantity, 0),
      toggleFavorite: (id) => setFavorites((f) => (f.includes(id) ? f.filter((x) => x !== id) : [...f, id])),
      addToBag: (product, size) => {
        const current = quantityOf(bag, product.id, size);
        const next = setQuantity(bag, product, size, current + 1);
        setBag(next);
        return quantityOf(next, product.id, size) > current;
      },
      changeQuantity: (product, size, quantity) => setBag((b) => setQuantity(b, product, size, quantity)),
    }),
    [products, favorites, bag],
  );
  return <ShopContext value={shop}>{children}</ShopContext>;
}

export function useShop(): Shop {
  const shop = useContext(ShopContext);
  if (!shop) throw new Error('useShop must be used inside ShopProvider');
  return shop;
}
