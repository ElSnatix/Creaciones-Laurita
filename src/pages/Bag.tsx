import { Link } from 'react-router';
import { CatalogState } from '../components/CatalogState';
import { OpenOrder } from '../components/OpenOrder';
import { PriceRows } from '../components/PriceSummary';
import { MAX_PER_LINE, availableOf } from '../lib/bag';
import { lineName, stockOf } from '../lib/catalog';
import { cop } from '../lib/format';
import { DRESS_DISCOUNT_COP, DRESS_DISCOUNT_FROM, priceLines } from '../lib/pricing';
import { useShop } from '../state/shop';

export function Bag() {
  const { products, catalogStatus, bag, changeQuantity } = useShop();
  const lines = bag.flatMap((line) => {
    const product = products.find((p) => p.id === line.productId);
    return product ? [{ ...line, quantity: availableOf(line, product), product }] : [];
  });
  // Display only: the server prices the order again when it is placed.
  const priced = priceLines(lines, null);
  const missing = DRESS_DISCOUNT_FROM - priced.dressUnits;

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
          <OpenOrder />
        </div>
      </div>
    );

  return (
    <div className="wrap page">
      <h1>Tu bolso</h1>
      <OpenOrder />
      <div className="bag">
        <ul>
          {priced.lines.map(({ product, color, size, quantity, listPrice, unitPrice, lineTotal }) => {
            const name = lineName(product.name, color, size);
            const photo = (product.colors.find((c) => c.name === color) ?? product.colors[0]).image;
            return (
            <li key={`${product.id}-${color}-${size}`}>
              <img src={photo} alt="" />
              <div>
                <Link to={`/producto/${product.id}?color=${encodeURIComponent(color)}`} viewTransition><strong>{product.name}</strong></Link>
                <p>{color}, talla {size}</p>
                {!quantity && <p className="error">Agotada</p>}
                <div className="stepper">
                  <button aria-label={`Quitar una unidad de ${name}`} onClick={() => changeQuantity(product, color, size, quantity - 1)}>−</button>
                  <span>{quantity}</span>
                  <button
                    aria-label={`Agregar una unidad de ${name}`}
                    disabled={quantity >= Math.min(stockOf(product, color, size), MAX_PER_LINE)}
                    onClick={() => changeQuantity(product, color, size, quantity + 1)}
                  >
                    +
                  </button>
                </div>
              </div>
              <div className="line-end">
                <span>
                  {unitPrice < listPrice && <s className="note">{cop(listPrice * quantity)}</s>} <span>{cop(lineTotal)}</span>
                </span>
                <button className="link" aria-label={`Eliminar ${name}`} onClick={() => changeQuantity(product, color, size, 0)}>Eliminar</button>
              </div>
            </li>
            );
          })}
        </ul>
        <section className="summary" aria-label="Resumen">
          <PriceRows subtotal={priced.subtotal} discount={priced.discount} total={priced.subtotal - priced.discount} totalLabel="Total de productos" />
          {missing > 0 && missing < DRESS_DISCOUNT_FROM && (
            <p className="note">
              Lleva {missing} {missing === 1 ? 'vestido o conjunto' : 'vestidos o conjuntos'} más y cada uno te queda {cop(DRESS_DISCOUNT_COP)} más barato.
            </p>
          )}
          <p className="note">El envío se suma al finalizar la compra.</p>
          <Link className="btn" to="/comprar" viewTransition>Continuar con la compra</Link>
        </section>
      </div>
    </div>
  );
}
