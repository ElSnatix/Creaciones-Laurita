import { useSearchParams } from 'react-router';
import { CatalogState } from '../components/CatalogState';
import { Filters } from '../components/Filters';
import { ProductCard } from '../components/ProductCard';
import { filterProducts, possibleFilters } from '../lib/catalog';
import { whatsappUrl } from '../lib/format';
import { useShop } from '../state/shop';

export function Home() {
  const { products, catalogStatus } = useShop();
  const [params, setParams] = useSearchParams();
  const size = possibleFilters(params).get('talla');
  const results = filterProducts(products, params);
  const reset = () => setParams({}, { replace: true, preventScrollReset: true });
  const noAccessoriesYet = params.get('categoria') === 'Accesorios' && !products.some((p) => p.category === 'Accesorios');
  return (
    <>
      <section className="cover">
        <div className="wrap">
          <h1>Vestidos con estilos únicos y diseños exclusivos</h1>
          <img src="/portada.jpg" alt="Una bebé y una niña con vestidos de flores, sentadas en un jardín" />
        </div>
      </section>
      <section className="wrap shop" id="productos" aria-label="Productos">
        <Filters />
        {catalogStatus !== 'ready' ? (
          <CatalogState />
        ) : (
        <div>
          <div className="status">
            <span role="status">{results.length} {results.length === 1 ? 'producto' : 'productos'}</span>
            {possibleFilters(params).size > 0 && <button className="link" onClick={reset}>Quitar filtros</button>}
          </div>
          {results.length > 0 ? (
            <ul className="grid">{results.map((p) => <ProductCard key={p.id} product={p} size={size} />)}</ul>
          ) : noAccessoriesYet ? (
            <div className="empty">
              <h2>Balacas y toreros</h2>
              <p>Estamos preparando las fotos. Mientras tanto, pregúntanos por los modelos disponibles.</p>
              <a className="btn" href={whatsappUrl('Hola, quiero ver las balacas y los toreros disponibles.')} target="_blank" rel="noreferrer">
                Preguntar por WhatsApp
              </a>
            </div>
          ) : (
            <div className="empty">
              <h2>No encontramos productos</h2>
              <p>Prueba con otra talla o quita los filtros.</p>
              <button className="btn" onClick={reset}>Ver todos los productos</button>
            </div>
          )}
        </div>
        )}
      </section>
    </>
  );
}
