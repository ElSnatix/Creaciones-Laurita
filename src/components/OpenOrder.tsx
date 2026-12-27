import { Link } from 'react-router';
import { knownOrder } from '../lib/session';

/** The way back to this tab's order while it may still be waiting for its payment. */
export function OpenOrder() {
  const order = knownOrder();
  if (!order || order.done) return null;
  return (
    <p className="note">
      Tienes un pedido pendiente de pago.{' '}
      <Link className="link" to={`/pedido/${order.code}`} viewTransition>Ver mi pedido {order.code}</Link>
    </p>
  );
}
