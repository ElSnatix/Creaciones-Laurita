import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { isEmail } from '../../supabase/functions/_shared/checkout.ts';
import { PriceRows } from '../components/PriceSummary';
import { CheckoutError, type OrderStatus } from '../lib/backend';
import { lineName } from '../lib/catalog';
import { cop, whatsappUrl } from '../lib/format';
import { leaveTo } from '../lib/navigate';
import { knownOrder, rememberOrder } from '../lib/session';
import { isWompiCheckout } from '../lib/wompi';
import { useShop } from '../state/shop';
import { ComingSoon } from './Messages';

/** Loads of a pending order, five seconds apart, before waiting for the shopper to ask. */
const MAX_CHECKS = 10;
const CHECK_EVERY_MS = 5000;
type Lookup =
  | { kind: 'ask' | 'loading' | 'not_found' | 'error' }
  /** `stale`: the latest check failed, so this is the order as last seen. */
  | { kind: 'ready'; order: OrderStatus; stale?: boolean };

const unpaid = (o: OrderStatus) => o.paymentStatus === 'pending' || o.paymentStatus === 'declined';
const cancelled = (o: OrderStatus) => unpaid(o) && o.fulfilmentStatus === 'cancelled';
/** What a paid order says at each step the owner records. */
const PAID: Record<OrderStatus['fulfilmentStatus'], { title: string; text: string }> = {
  new: { title: 'Pago aprobado', text: 'Recibimos tu pago. Te avisaremos cuando enviemos tu pedido.' },
  preparing: { title: 'Estamos preparando tu pedido', text: 'Recibimos tu pago y estamos alistando tus productos.' },
  shipped: { title: 'Tu pedido va en camino', text: 'Ya lo entregamos a la transportadora.' },
  delivered: { title: 'Tu pedido fue entregado', text: 'Gracias por comprar en Creaciones Laurita.' },
  cancelled: { title: 'El pedido fue cancelado', text: 'Escríbenos por WhatsApp y revisamos tu pago.' },
};
const payable = (o: OrderStatus) => unpaid(o) && !o.expired && !cancelled(o);
const waiting = (o: OrderStatus) => o.paymentStatus === 'pending' && payable(o);

function outcome(order: OrderStatus): { title: string; text: string } {
  if (order.paymentStatus === 'paid') return PAID[order.fulfilmentStatus];
  if (order.paymentStatus === 'voided')
    return { title: 'El pago fue anulado', text: 'Escríbenos por WhatsApp y revisamos tu pedido.' };
  if (cancelled(order))
    return { title: 'El pedido fue cancelado', text: 'Ya no se puede pagar. Si tienes dudas, escríbenos por WhatsApp.' };
  if (order.expired)
    return {
      title: 'El pedido venció',
      text: 'Pasaron dos horas sin un pago aprobado y liberamos los productos. Si pagaste, escríbenos por WhatsApp.',
    };
  if (order.paymentStatus === 'declined')
    return { title: 'El pago no se aprobó', text: 'Tu pedido sigue reservado por un tiempo. Puedes intentar pagar de nuevo.' };
  return {
    title: 'Estamos confirmando tu pago',
    text: 'Wompi nos confirma el resultado directamente; esta página se actualiza sola.',
  };
}

/**
 * Where Wompi sends the shopper back. The address it adds is never trusted: the status shown is
 * what the server recorded from Wompi's own events.
 */
export function Order() {
  // A sign-out drops the earlier buyer's order, and stops checking it.
  const { purchase, authKnown } = useShop();
  const { code = '' } = useParams();
  // Until the session is known, the order kept in the tab may be someone else's.
  if (!authKnown) return <div className="wrap page"><div className="empty" role="status"><p>Cargando…</p></div></div>;
  return <OrderView key={purchase} code={code} />;
}

/** Any order, from its code and email. They stay out of the address and are dropped on sign-out. */
export function Track() {
  const { backend, purchase } = useShop();
  if (!backend) return <ComingSoon title="Rastrear un pedido" />;
  return <TrackForm key={purchase} />;
}

function TrackForm() {
  const [order, setOrder] = useState<{ code: string; email: string } | null>(null);
  const [errors, setErrors] = useState<{ code?: string; email?: string }>({});
  if (order) return <OrderView code={order.code} from={order.email} onLeave={() => setOrder(null)} />;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const code = String(data.get('code') ?? '').replace(/[\s-]/g, '').toUpperCase();
    const email = String(data.get('email') ?? '').trim().toLowerCase();
    const found = {
      ...(!/^[0-9A-F]{16}$/.test(code) && { code: 'El código tiene 16 letras y números.' }),
      ...(!isEmail(email) && { email: 'Escribe un correo válido.' }),
    };
    setErrors(found);
    if (!Object.keys(found).length) setOrder({ code, email });
  }
  const field = (name: 'code' | 'email', label: string, extra: object) => (
    <div className="field">
      <label htmlFor={`track-${name}`}>{label}</label>
      <input id={`track-${name}`} name={name} {...extra}
        aria-invalid={errors[name] ? true : undefined} aria-describedby={errors[name] ? `track-${name}-error` : undefined} />
      {errors[name] && <p id={`track-${name}-error`} className="error">{errors[name]}</p>}
    </div>
  );
  return (
    <div className="wrap page account">
      <h1>Rastrear un pedido</h1>
      <p>Escribe el código de tu pedido y el correo con el que hiciste la compra.</p>
      <form className="account-form" onSubmit={submit} noValidate>
        {field('code', 'Código del pedido', { autoComplete: 'off', autoCapitalize: 'characters', spellCheck: false, maxLength: 40 })}
        {field('email', 'Correo', { type: 'email', autoComplete: 'email', inputMode: 'email' })}
        <button className="btn">Rastrear pedido</button>
      </form>
    </div>
  );
}

/** `from` is the email already given; `onLeave` goes back to look up another order. */
function OrderView({ code, from, onLeave }: { code: string; from?: string; onLeave?: () => void }) {
  const { backend } = useShop();
  const another = onLeave && <button type="button" className="link" onClick={onLeave}>Consultar otro pedido</button>;
  const [email, setEmail] = useState<string | null>(() => {
    if (from) return from;
    const known = knownOrder();
    return known?.code === code ? known.email : null;
  });
  const [lookup, setLookup] = useState<Lookup>({ kind: email ? 'loading' : 'ask' });
  const [reload, setReload] = useState(0);
  const [checks, setChecks] = useState(0);
  const [formError, setFormError] = useState('');
  const [retryError, setRetryError] = useState('');
  const [retrying, setRetrying] = useState(false);
  const busy = useRef(false);

  useEffect(() => {
    if (!backend || !email) return;
    let live = true;
    backend.loadOrder(code, email).then(
      (order) => {
        if (!live) return;
        if (!order) return setLookup({ kind: 'not_found' });
        // An older settled order never takes the place of another one still waiting for its payment.
        const known = knownOrder();
        if (payable(order) || !known || known.code === code || known.done) rememberOrder(code, email, !payable(order));
        setLookup({ kind: 'ready', order });
      },
      // A failed check keeps the order on screen. The new object schedules the next one.
      () => live && setLookup((last) => (last.kind === 'ready' ? { ...last, stale: true } : { kind: 'error' })),
    );
    return () => {
      live = false;
    };
  }, [backend, code, email, reload]);

  const polling = lookup.kind === 'ready' && waiting(lookup.order) && checks < MAX_CHECKS - 1;
  useEffect(() => {
    if (!polling) return;
    const timer = setTimeout(() => {
      setChecks((n) => n + 1);
      setReload((n) => n + 1);
    }, CHECK_EVERY_MS);
    return () => clearTimeout(timer);
  }, [lookup, polling]);

  if (!backend) return <ComingSoon title="Tu pedido" />;

  function ask(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get('email') ?? '').trim().toLowerCase();
    if (!isEmail(value)) return setFormError('Escribe un correo válido.');
    setFormError('');
    setLookup({ kind: 'loading' });
    setEmail(value);
    setReload((n) => n + 1);
  }

  async function payAgain() {
    if (busy.current || !email) return;
    busy.current = true;
    setRetrying(true);
    setRetryError('');
    try {
      const result = await backend!.retryPayment(code, email);
      if (!isWompiCheckout(result.checkoutUrl)) throw new CheckoutError('wompi_link');
      leaveTo(result.checkoutUrl);
    } catch (error) {
      const reason = error instanceof CheckoutError ? error.reason : 'server_error';
      // These mean the order changed: showing it again says more than an error.
      if (['already_paid', 'order_expired', 'not_payable'].includes(reason)) setReload((n) => n + 1);
      else setRetryError('No pudimos abrir el pago. Intenta de nuevo en un momento.');
    } finally {
      busy.current = false;
      setRetrying(false);
    }
  }

  if (lookup.kind === 'ask' || lookup.kind === 'not_found')
    return (
      <div className="wrap page account">
        <h1>Tu pedido {code}</h1>
        <p>Escribe el correo con el que hiciste la compra para ver el pedido.</p>
        {lookup.kind === 'not_found' && <p className="error" role="alert">No encontramos un pedido con ese código y ese correo.</p>}
        <form className="account-form" onSubmit={ask} noValidate>
          <div className="field">
            <label htmlFor="order-email">Correo</label>
            <input id="order-email" name="email" type="email" autoComplete="email" inputMode="email" required
              aria-invalid={formError ? true : undefined} aria-describedby={formError ? 'order-email-error' : undefined} />
            {formError && <p id="order-email-error" className="error">{formError}</p>}
          </div>
          <button className="btn">Ver mi pedido</button>
        </form>
        {another}
      </div>
    );

  if (lookup.kind === 'loading')
    return <div className="wrap page"><div className="empty" role="status"><p>Consultando tu pedido…</p></div></div>;

  if (lookup.kind !== 'ready')
    return (
      <div className="wrap page">
        <div className="empty" role="alert">
          <p>No pudimos consultar tu pedido.</p>
          <button className="btn" onClick={() => setReload((n) => n + 1)}>Reintentar</button>
        </div>
      </div>
    );

  const { order } = lookup;
  const { title, text } = outcome(order);
  const pendingDone = waiting(order) && !polling;
  const canRetry = (order.paymentStatus === 'declined' && payable(order)) || pendingDone;

  return (
    <div className="wrap page">
      <div className="checkout">
        <div className="account">
          <h1>{title}</h1>
          <p>{text}</p>
          <p className="note">Pedido {order.code}. Guarda este código y tu correo para consultarlo.</p>
          {order.fulfilmentStatus === 'shipped' && (order.carrier || order.trackingNumber) && (
            <p>
              {[order.carrier && `Transportadora: ${order.carrier}.`, order.trackingNumber && `Guía: ${order.trackingNumber}.`]
                .filter(Boolean).join(' ')}
            </p>
          )}
          {lookup.stale && !polling && (
            <p className="note" role="status">No pudimos actualizar el estado; este es el último que consultamos.</p>
          )}
          {pendingDone && (
            <>
              <p className="note">Si ya pagaste, no pagues de nuevo: la confirmación puede tardar unos minutos.</p>
              <button className="btn alt" onClick={() => setReload((n) => n + 1)}>Actualizar</button>
            </>
          )}
          {canRetry && (
            <button className="btn" disabled={retrying} onClick={payAgain}>
              {retrying ? 'Un momento…' : 'Intentar pagar de nuevo'}
            </button>
          )}
          {retryError && <p className="error" role="alert">{retryError}</p>}
          {(order.paymentStatus === 'voided' || order.expired || order.fulfilmentStatus === 'cancelled') && (
            <a className="btn alt" href={whatsappUrl(`Hola, tengo una pregunta sobre mi pedido ${order.code}.`)} target="_blank" rel="noreferrer">
              Escribir por WhatsApp
            </a>
          )}
          {another}
          <Link className="link" to="/" viewTransition>Seguir comprando</Link>
        </div>
        <section className="summary" aria-label="Resumen">
          <ul className="summary-lines">
            {order.items.map((i) => (
              <li key={`${i.name}-${i.color}-${i.size}`}>
                <span>{`${i.quantity} x ${lineName(i.name, i.color, i.size)}`}</span>
                <span>{cop(i.unitPrice * i.quantity)}</span>
              </li>
            ))}
          </ul>
          <PriceRows subtotal={order.subtotal} discount={order.discount} shipping={order.shipping} total={order.total} />
        </section>
      </div>
    </div>
  );
}
