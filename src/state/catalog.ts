import { useEffect, useState } from 'react';
import type { Backend } from '../lib/backend';
import type { Product } from '../lib/catalog';

export type CatalogStatus = 'loading' | 'ready' | 'error';

/** Products from the server when configured, otherwise the given examples. */
export function useCatalog(backend: Backend | null, examples: Product[]) {
  const [loaded, setLoaded] = useState<{ status: CatalogStatus; products: Product[] }>({ status: 'loading', products: [] });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!backend) return;
    let live = true;
    setLoaded({ status: 'loading', products: [] });
    backend.loadProducts().then(
      (products) => {
        if (live) setLoaded({ status: 'ready', products });
      },
      () => {
        if (live) setLoaded({ status: 'error', products: [] });
      },
    );
    return () => {
      live = false;
    };
  }, [backend, attempt]);

  const catalog = backend ? loaded : { status: 'ready' as const, products: examples };
  return { ...catalog, reload: () => setAttempt((n) => n + 1) };
}
