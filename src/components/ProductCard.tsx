import { Link } from 'react-router';
import { sizeRange, type Product } from '../lib/catalog';
import { cop } from '../lib/format';
import { useShop } from '../state/shop';
import { Icon } from './Icon';

export function ProductCard({ product }: { product: Product }) {
  const { favorites, toggleFavorite } = useShop();
  return (
    <li className="card">
      <Link to={`/producto/${product.id}`} viewTransition>
        <span className="pic"><img src={product.colors[0].image} alt={product.colors[0].imageAlt} loading="lazy" /></span>
        <span className="name">{product.name}</span>
        <span className="meta">{product.audience}, {sizeRange(product)}</span>
        <span className="price">{cop(product.price)}</span>
      </Link>
      <button
        className="heart"
        aria-pressed={favorites.includes(product.id)}
        aria-label={`Guardar ${product.name} en favoritos`}
        onClick={() => toggleFavorite(product.id)}
      >
        <Icon name="heart" />
      </button>
    </li>
  );
}
