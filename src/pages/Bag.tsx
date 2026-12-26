import { Link } from 'react-router';
import { CatalogState } from '../components/CatalogState';
import { MAX_PER_LINE, availableOf } from '../lib/bag';
import { cop } from '../lib/format';
import { useShop } from '../state/shop';

export function Bag() {
  const { products, catalogStatus, bag, changeQuantity } = useShop();
  const lines = bag.flatMap((line) => {
    const product = products.find((p) => p.id === line.productId);
    return product ? [{ ...line, quantity: availableOf(line, product), product }] : [];
  });
  const total = lines.reduce((sum, l) => sum + l.product.price * l.quantity, 0);

  if (catalogStatus !== 'ready' && bag.length)
    return (
      <div className="wrap page">
        <h1>Tu bolso</h1>
        <CatalogState />
      </div>
    );

  if (!lines.length)
    return (
      <div className="wrap page">
        <div className="empty">
          <h1>Tu bolso está vacío</h1>
          <p>Elige un producto y su talla para empezar.</p>
          <Link className="btn" to="/" viewTransition>Ver productos</Link>
        </div>
      </div>
    );

  return (
    <div className="wrap page">
      <h1>Tu bolso</h1>
      <div className="bag">
        <ul>
          {lines.map(({ product, size, quantity }) => (
            <li key={`${product.id}-${size}`}>
              <img src={product.image} alt="" />
              <div>
                <Link to={`/producto/${product.id}`} viewTransition><strong>{product.name}</strong></Link>
                <p>Talla {size}</p>
                {!quantity && <p className="error">Agotada</p>}
                <div className="stepper">
                  <button aria-label={`Quitar una unidad de ${product.name}, talla ${size}`} onClick={() => changeQuantity(product, size, quantity - 1)}>−</button>
                  <span>{quantity}</span>
                  <button
                    aria-label={`Agregar una unidad de ${product.name}, talla ${size}`}
                    disabled={quantity >= Math.min(product.stock[size] ?? 0, MAX_PER_LINE)}
                    onClick={() => changeQuantity(product, size, quantity + 1)}
                  >
                    +
                  </button>
                </div>
              </div>
              <div className="line-end">
                <span>{cop(product.price * quantity)}</span>
                <button className="link" aria-label={`Eliminar ${product.name}, talla ${size}`} onClick={() => changeQuantity(product, size, 0)}>Eliminar</button>
              </div>
            </li>
          ))}
        </ul>
        <section className="summary" aria-label="Resumen">
          <p><span>Total de productos</span><strong>{cop(total)}</strong></p>
          <p className="note">El envío no está incluido.</p>
          <Link className="btn" to="/comprar" viewTransition>Continuar con la compra</Link>
        </section>
      </div>
    </div>
  );
}
