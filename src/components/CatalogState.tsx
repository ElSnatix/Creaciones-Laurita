import { useShop } from '../state/shop';

/** Shown in place of products while they load or when they could not be loaded. */
export function CatalogState() {
  const { catalogStatus, reloadCatalog } = useShop();
  if (catalogStatus === 'error')
    return (
      <div className="empty" role="alert">
        <p>No pudimos cargar los productos.</p>
        <button className="btn" onClick={reloadCatalog}>Reintentar</button>
      </div>
    );
  return (
    <div className="empty" role="status">
      <p>Cargando productos…</p>
    </div>
  );
}
