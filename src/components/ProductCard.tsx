import { Link } from 'react-router';
import { sizeRange, type Product } from '../lib/catalog';
import { cop } from '../lib/format';
import { useShop } from '../state/shop';
import { Icon } from './Icon';

export function ProductCard({ product, size }: { product: Product; /** The filtered size, if any. */ size?: string | null }) {
  const { favorites, toggleFavorite } = useShop();
  // With a size filter, the first color that has it; the product page would open on the first one.
  const color = (size && product.colors.find((c) => c.stock[size])) || product.colors[0];
  const address = `/producto/${product.id}${color === product.colors[0] ? '' : `?color=${encodeURIComponent(color.name)}`}`;
  return (
    <li className="card">
      <Link to={address} viewTransition>
        <span className="pic"><img src={color.image} alt={color.imageAlt} loading="lazy" /></span>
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
