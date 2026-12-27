import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { DEPARTMENTS, buyerErrors, cleanBuyer, type Buyer, type BuyerErrors } from '../../supabase/functions/_shared/checkout.ts';
import { CatalogState } from '../components/CatalogState';
import { OpenOrder } from '../components/OpenOrder';
import { PriceRows } from '../components/PriceSummary';
import { availableOf, sameVariant, type BagLine } from '../lib/bag';
import { CheckoutError, type Checkout as Placed, type ShortLine } from '../lib/backend';
import { lineName } from '../lib/catalog';
import { cop, whatsappUrl } from '../lib/format';
import { leaveTo } from '../lib/navigate';
import { isWompiCheckout } from '../lib/wompi';
import { priceLines } from '../lib/pricing';
import {
  clearCheckout, purchaseGeneration, rememberOrder, saveCheckout, savedCheckout, type Submission,
} from '../lib/session';
import { useShop } from '../state/shop';
import { ComingSoon } from './Messages';

const EMPTY_BUYER: Buyer = {
  name: '', email: '', phone: '', department: '', city: '', address: '', details: '', acceptPolicy: false,
};
const ORDER: (keyof Buyer)[] = ['name', 'email', 'phone', 'department', 'city', 'address', 'details', 'acceptPolicy'];

type Shipping = { status: 'loading' | 'error' } | { status: 'ready'; cost: number | null };

/** A random v4 identifier, also where `crypto.randomUUID` is missing. */
function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The stored submission value belongs to an order that can no longer be paid from here. */
const STALE: Record<string, string> = {
  order_expired: 'Tu pedido anterior venció y liberamos los productos.',
  already_paid: 'Tu pedido anterior ya está pagado.',
  not_payable: 'Tu pedido anterior ya no se puede pagar.',
};

/** Refusals that prove no order exists for the value sent: the server looks for one first. */
const NO_ORDER = [
  'insufficient_stock', 'invalid_buyer', 'invalid_request', 'invalid_lines', 'shipping_not_configured',
  'nothing_to_pay', 'too_many_open_orders',
];

/** The bag as the shopper left it, before stock caps it. */
const bagKeyOf = (bag: BagLine[]) =>
  JSON.stringify(bag.map((l) => JSON.stringify([l.productId, l.color, l.size, l.quantity])).sort());

/** `canPay` is false where the pay button is not on screen. */
function failureText(failure: CheckoutError, name: (l: ShortLine) => string, canPay = true): ReactNode {
  switch (failure.reason) {
    case 'insufficient_stock':
      return (
        <>
          <p>Algunos productos ya no tienen las unidades que pediste:</p>
          <ul>
            {failure.lines.map((l) => (
              <li key={`${l.productId}-${l.color}-${l.size}`}>
                {name(l)}: {l.available ? `quedan ${l.available}.` : 'está agotada.'}
              </li>
            ))}
          </ul>
        </>
      );
    case 'invalid_buyer':
    case 'invalid_request':
    case 'invalid_lines':
      return <p>Revisa tus datos y los productos e intenta de nuevo.</p>;
    case 'nothing_to_pay':
      return <p>Este pedido no tiene un valor a pagar en línea. Escríbenos por WhatsApp y te ayudamos.</p>;
    case 'too_many_open_orders':
      return (
        <p>
          Ya tienes 3 pedidos sin pagar. Paga uno de ellos, espera a que venza o{' '}
          <a href={whatsappUrl('Hola, tengo 3 pedidos sin pagar y quiero hacer otro.')} target="_blank" rel="noreferrer">
            escríbenos por WhatsApp
          </a>.
        </p>
      );
    case 'order_expired':
    case 'already_paid':
    case 'not_payable':
      return (
        <p>
          {STALE[failure.reason]} Si quieres comprar de nuevo,{' '}
          {canPay ? 'presiona otra vez «Pagar con Wompi».' : 'revisa tu bolso.'}
        </p>
      );
    case 'wompi_link':
      return <p>No pudimos abrir el pago. Escríbenos por WhatsApp y te ayudamos.</p>;
    default:
      return <p>No pudimos crear tu pedido. Intenta de nuevo en un momento.</p>;
  }
}

export function Checkout() {
  // A sign-out, here or in another tab, starts the form over without the earlier buyer's data.
  const { purchase, authKnown } = useShop();
  // Until the session is known, the data kept in the tab may be someone else's.
  if (!authKnown) return <div className="wrap page"><div className="empty" role="status"><p>Cargando…</p></div></div>;
  return <CheckoutForm key={purchase} />;
}

function CheckoutForm() {
  const { backend, products, catalogStatus, bag, user, changeQuantity, saveNow, reloadCatalog } = useShop();
  const navigate = useNavigate();
  const [shipping, setShipping] = useState<Shipping>({ status: 'loading' });
  const [shippingAttempt, setShippingAttempt] = useState(0);
  const [saved] = useState(() => savedCheckout(EMPTY_BUYER));
  const [buyer, setBuyer] = useState<Buyer>(saved.buyer);
  const [errors, setErrors] = useState<BuyerErrors | null>(null);
  const [failure, setFailure] = useState<CheckoutError | null>(null);
  const [busy, setBusy] = useState(false);
  const [placed, setPlaced] = useState<(Placed & { changed: boolean }) | null>(null);
  const sending = useRef(false);
  // Submissions the server has not answered for, oldest first.
  const submissions = useRef<Submission[]>(saved.submissions);

  useEffect(() => {
    if (!backend) return;
    let live = true;
    setShipping({ status: 'loading' });
    backend.loadShipping().then(
      (cost) => live && setShipping({ status: 'ready', cost }),
      () => live && setShipping({ status: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [backend, shippingAttempt]);

  useEffect(() => {
    if (user?.email) setBuyer((b) => (b.email ? b : { ...b, email: user.email }));
  }, [user?.email]);

  if (!backend) return <ComingSoon title="Finalizar la compra" />;

  if (placed)
    return (
      <div className="wrap page">
        <div className="empty" role="status">
          {placed.changed ? (
            <>
              <h1>Revisa el total</h1>
              <p>El total cambió: ahora es {cop(placed.totalCop)}. Si estás de acuerdo, continúa al pago.</p>
            </>
          ) : (
            <>
              <h1>Te estamos llevando a Wompi…</h1>
              <p>Tu pedido {placed.code} está reservado. Si la página no cambia, usa este botón.</p>
            </>
          )}
          <a className="btn" href={placed.checkoutUrl}>Ir a pagar</a>
          <OpenOrder />
        </div>
      </div>
    );

  const known = bag.flatMap((line) => {
    const product = products.find((p) => p.id === line.productId);
    return product ? [{ ...line, requested: line.quantity, quantity: availableOf(line, product), product }] : [];
  });
  const buyable = known.filter((l) => l.quantity > 0);
  const bagKey = bagKeyOf(bag);
  const unanswered = submissions.current.filter((s) => s.bag === bagKey);
  const buyerKey = JSON.stringify(cleanBuyer(buyer));
  const resend = unanswered.find((s) => s.buyer === buyerKey) ?? null;
  // What a pending submission holds stays on screen even if nothing seems to be left.
  const held = resend ?? (buyable.length ? null : (unanswered.at(-1) ?? null));
  const items = held
    ? held.lines.flatMap((line) => {
        const product = products.find((p) => p.id === line.productId);
        return product ? [{ ...line, product }] : [];
      })
    : buyable;
  const nameOf = (l: ShortLine) => lineName(products.find((p) => p.id === l.productId)?.name ?? l.productId, l.color, l.size);

  if (catalogStatus !== 'ready' && bag.length)
    return (
      <div className="wrap page">
        <h1>Finalizar la compra</h1>
        <CatalogState />
      </div>
    );

  if (!items.length && failure)
    return (
      <div className="wrap page">
        <h1>Finalizar la compra</h1>
        <div className="empty">
          <div className="error" role="alert">{failureText(failure, nameOf, false)}</div>
          <Link className="btn" to="/bolso" viewTransition>Volver al bolso</Link>
          <OpenOrder />
        </div>
      </div>
    );

  if (!items.length)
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

  if (shipping.status !== 'ready')
    return (
      <div className="wrap page">
        <h1>Finalizar la compra</h1>
        {shipping.status === 'error' ? (
          <div className="empty" role="alert">
            <p>No pudimos cargar el costo del envío.</p>
            <button className="btn" onClick={() => setShippingAttempt((n) => n + 1)}>Reintentar</button>
          </div>
        ) : (
          <div className="empty" role="status"><p>Cargando…</p></div>
        )}
      </div>
    );

  const message = ['Hola, quiero comprar:', ...items.map((l) => `${l.quantity} x ${lineName(l.product.name, l.color, l.size)}`)].join('\n');
  if (shipping.cost === null)
    return (
      <div className="wrap page">
        <div className="empty">
          <h1>Finalizar la compra</h1>
          <p>El envío todavía no está disponible en línea. Escríbenos por WhatsApp y te ayudamos con tu pedido.</p>
          <a className="btn" href={whatsappUrl(message)} target="_blank" rel="noreferrer">Pedir por WhatsApp</a>
          <OpenOrder />
        </div>
      </div>
    );

  const priced = priceLines(items, shipping.cost);
  const shown = errors ?? {};

  const change = <K extends keyof Buyer>(key: K, value: Buyer[K]) => {
    const next = { ...buyer, [key]: value };
    setBuyer(next);
    saveCheckout(next, submissions.current);
    if (errors) setErrors(buyerErrors(next));
  };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;
    const found = buyerErrors(buyer);
    setErrors(found);
    setFailure(null);
    const first = ORDER.find((key) => found[key]);
    if (first) {
      document.getElementById(`buyer-${first}`)?.focus();
      return;
    }
    const clean = cleanBuyer(buyer);
    const sent: Submission = resend ?? {
      key: newKey(),
      bag: bagKey,
      buyer: buyerKey,
      lines: items.map(({ productId, color, size, quantity }) => ({ productId, color, size, quantity })),
    };
    const without = () => submissions.current.filter((s) => s.key !== sent.key);
    submissions.current = [...without(), sent];
    // Kept before sending: a reload while waiting must not lead to a second order.
    saveCheckout(buyer, submissions.current);
    // After a sign-out this form is discarded: whatever comes back is neither kept nor followed.
    const generation = purchaseGeneration();
    const discarded = () => generation !== purchaseGeneration();
    sending.current = true;
    setBusy(true);
    try {
      const result = await backend!.createOrder({ idempotencyKey: sent.key, buyer: clean, lines: sent.lines });
      if (discarded()) return;
      if (!isWompiCheckout(result.checkoutUrl)) throw new CheckoutError('wompi_link');
      // The order exists and holds the stock: what was bought leaves the bag.
      for (const l of items) changeQuantity(l.product, l.color, l.size, 0);
      submissions.current = [];
      rememberOrder(result.code, clean.email);
      clearCheckout();
      const changed = result.totalCop !== priced.total;
      setPlaced({ ...result, changed });
      await saveNow();
      if (!changed && !discarded()) leaveTo(result.checkoutUrl);
    } catch (error) {
      if (discarded()) return;
      const refusal = error instanceof CheckoutError ? error : new CheckoutError('server_error');
      if (refusal.reason === 'idempotency_conflict' || Object.hasOwn(STALE, refusal.reason) || NO_ORDER.includes(refusal.reason)) {
        submissions.current = without();
        saveCheckout(buyer, submissions.current);
      }
      if (refusal.reason === 'shipping_not_configured') setShipping({ status: 'ready', cost: null });
      else setFailure(refusal);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const describe = (key: keyof Buyer) =>
    shown[key] ? { 'aria-invalid': true as const, 'aria-describedby': `buyer-${key}-error` } : {};
  const fieldError = (key: keyof Buyer) =>
    shown[key] && <p id={`buyer-${key}-error`} className="error">{shown[key]}</p>;
  const text = (key: 'name' | 'email' | 'phone' | 'city' | 'address' | 'details', label: string, extra: object) => (
    <div className="field">
      <label htmlFor={`buyer-${key}`}>{label}</label>
      <input id={`buyer-${key}`} name={key} value={buyer[key]} onChange={(e) => change(key, e.target.value)} {...extra} {...describe(key)} />
      {fieldError(key)}
    </div>
  );
  const short = known.filter((l) => l.quantity < l.requested);
  const includes = (lines: BagLine[], l: BagLine) => lines.some((x) => sameVariant(x, l));
  // A resend keeps its own units, so only the lines outside it are announced.
  const notices = resend ? short.filter((l) => !includes(resend.lines, l)) : short;

  const included = (l: BagLine) => includes(items, l);

  return (
    <div className="wrap page">
      <h1>Finalizar la compra</h1>
      {!user && (
        <p className="note">
          <Link to="/cuenta" viewTransition>Inicia sesión</Link> antes de comprar para ver este pedido en Mis pedidos.
        </p>
      )}
      <OpenOrder />
      <div className="checkout">
        <form className="account-form" onSubmit={submit} noValidate>
          {resend && short.some((l) => includes(resend.lines, l)) && (
            <p className="note">Vamos a continuar con el pedido que ya enviaste, con las mismas unidades.</p>
          )}
          {!!notices.length && (
            <ul className="notice-list">
              {notices.map((l) => (
                <li key={`${l.productId}-${l.color}-${l.size}`}>
                  {lineName(l.product.name, l.color, l.size)}: {l.quantity ? `quedan ${l.quantity} y tenías ${l.requested}.` : included(l) ? 'está agotada.' : 'está agotada y no se incluye.'}
                </li>
              ))}
            </ul>
          )}
          <fieldset className="account-form">
            <legend>Datos de quien compra</legend>
            {text('name', 'Nombre completo', { autoComplete: 'name', maxLength: 120 })}
            {text('email', 'Correo', { type: 'email', autoComplete: 'email', inputMode: 'email', maxLength: 254 })}
            {text('phone', 'Celular', { type: 'tel', autoComplete: 'tel', inputMode: 'tel', maxLength: 20 })}
          </fieldset>
          <fieldset className="account-form">
            <legend>Dirección de entrega</legend>
            <div className="field">
              <label htmlFor="buyer-department">Departamento</label>
              <select id="buyer-department" name="department" autoComplete="address-level1" value={buyer.department}
                onChange={(e) => change('department', e.target.value)} {...describe('department')}>
                <option value="">Elige el departamento</option>
                {DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}
              </select>
              {fieldError('department')}
            </div>
            {text('city', 'Ciudad', { autoComplete: 'address-level2', maxLength: 80 })}
            {text('address', 'Dirección', { autoComplete: 'address-line1', maxLength: 200 })}
            {text('details', 'Indicaciones para la entrega (opcional)', { autoComplete: 'address-line2', maxLength: 300 })}
          </fieldset>
          <div className="field">
            <label className="check">
              <input id="buyer-acceptPolicy" type="checkbox" checked={buyer.acceptPolicy}
                onChange={(e) => change('acceptPolicy', e.target.checked)} {...describe('acceptPolicy')} />
              <span>
                Autorizo el tratamiento de mis datos según la <Link to="/privacidad">política de datos personales</Link> (Ley 1581 de 2012).
              </span>
            </label>
            {fieldError('acceptPolicy')}
          </div>
          {errors && Object.keys(errors).length > 0 && <p className="error" role="alert">Revisa los campos marcados.</p>}
          {failure && (
            <div className="error" role="alert">
              {failureText(failure, nameOf)}
            </div>
          )}
          {failure?.reason === 'insufficient_stock' && (
            <button type="button" className="btn alt" onClick={() => {
              reloadCatalog();
              navigate('/bolso');
            }}>Volver al bolso</button>
          )}
          <p className="note">Pagas en Wompi, la pasarela de Bancolombia: nunca vemos los datos de tu tarjeta.</p>
          <button className="btn" disabled={busy}>{busy ? 'Un momento…' : 'Pagar con Wompi'}</button>
        </form>
        <section className="summary" aria-label="Resumen">
          <ul className="summary-lines">
            {priced.lines.map((l) => (
              <li key={`${l.productId}-${l.color}-${l.size}`}>
                <span>{`${l.quantity} x ${lineName(l.product.name, l.color, l.size)}`}</span>
                <span>{cop(l.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <PriceRows subtotal={priced.subtotal} discount={priced.discount} shipping={priced.shipping!} total={priced.total!} />
          <p className="note">El pedido se reserva por 2 horas; el enlace de pago vence en 30 minutos.</p>
        </section>
      </div>
    </div>
  );
}
