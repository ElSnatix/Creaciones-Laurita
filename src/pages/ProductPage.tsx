import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { CatalogState } from '../components/CatalogState';
import { Icon } from '../components/Icon';
import { MEASUREMENTS, sizesOf } from '../lib/catalog';
import { cop, whatsappUrl } from '../lib/format';
import { useShop } from '../state/shop';
import { NotFound } from './Messages';

export function ProductPage() {
  const { id } = useParams();
  const { products, catalogStatus, favorites, toggleFavorite, addToBag } = useShop();
  const [size, setSize] = useState<number | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const product = products.find((p) => p.id === id);
  if (catalogStatus !== 'ready') return <div className="wrap page"><CatalogState /></div>;
  if (!product) return <NotFound />;
  const sizes = sizesOf(product);
  const saved = favorites.includes(product.id);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (size === null) return setMessage({ ok: false, text: 'Elige una talla para continuar.' });
    setMessage(
      addToBag(product, size)
        ? { ok: true, text: `Agregaste la talla ${size} a tu bolso.` }
        : { ok: false, text: 'Ya tienes en el bolso todas las unidades disponibles de esta talla.' },
    );
  };

  return (
    <div className="wrap product">
      <Link className="link back" to="/" viewTransition><Icon name="back" />Ver todos los productos</Link>
      <div className="product-pic"><img src={product.image} alt={product.imageAlt} /></div>
      <form className="product-info" onSubmit={submit}>
        <h1>{product.name}</h1>
        <p className="product-price">{cop(product.price)}</p>
        <fieldset>
          <legend>Elige la talla</legend>
          <div className="options">
            {sizes.map((s) => (
              <label key={s}>
                <input
                  type="radio"
                  name="size"
                  value={s}
                  checked={size === s}
                  disabled={!product.stock[s]}
                  onChange={() => {
                    setSize(s);
                    setMessage(null);
                  }}
                />
                <span>{s}{!product.stock[s] && ' (agotada)'}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div role="status">
          {message && (
            <p className={message.ok ? 'success' : 'error'}>
              <span>{message.text}</span> {message.ok && <Link to="/bolso" viewTransition>Ver bolso</Link>}
            </p>
          )}
        </div>
        <button className="btn">Agregar al bolso</button>
        <button type="button" className="btn alt" aria-pressed={saved} onClick={() => toggleFavorite(product.id)}>
          <Icon name="heart" />{saved ? 'Guardado en favoritos' : 'Guardar en favoritos'}
        </button>
        <section className="guide">
          <h2>Guía de tallas</h2>
          <table>
            <thead>
              <tr><th scope="col">Talla</th><th scope="col">Pecho</th><th scope="col">Cintura</th><th scope="col">Estatura</th></tr>
            </thead>
            <tbody>
              {sizes.filter((s) => MEASUREMENTS[s]).map((s) => (
                <tr key={s} className={size === s ? 'current' : ''}>
                  <th scope="row">{s}</th>
                  <td>{MEASUREMENTS[s].chest} cm</td>
                  <td>{MEASUREMENTS[s].waist} cm</td>
                  <td>{MEASUREMENTS[s].height} cm</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">Medidas de ejemplo, pendientes de confirmar.</p>
          <a className="link" href={whatsappUrl(`Hola, tengo una duda con la talla del ${product.name}.`)} target="_blank" rel="noreferrer">
            Preguntar por una talla
          </a>
        </section>
      </form>
    </div>
  );
}
