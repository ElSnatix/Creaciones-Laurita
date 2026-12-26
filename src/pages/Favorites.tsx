import { Link } from 'react-router';
import { CatalogState } from '../components/CatalogState';
import { ProductCard } from '../components/ProductCard';
import { useShop } from '../state/shop';

export function Favorites() {
  const { products, catalogStatus, favorites } = useShop();
  const saved = products.filter((p) => favorites.includes(p.id));
  return (
    <div className="wrap page">
      <h1>Tus favoritos</h1>
      {catalogStatus !== 'ready' && favorites.length ? (
        <CatalogState />
      ) : saved.length ? (
        <ul className="grid">{saved.map((p) => <ProductCard key={p.id} product={p} />)}</ul>
      ) : (
        <div className="empty">
          <p>Toca el corazón de un producto para guardarlo aquí.</p>
          <Link className="btn" to="/" viewTransition>Ver productos</Link>
        </div>
      )}
    </div>
  );
}
