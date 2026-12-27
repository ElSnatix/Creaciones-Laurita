import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { AccountOrder } from '../lib/backend';
import { dateText } from '../lib/format';
import { useShop } from '../state/shop';
import { ComingSoon } from './Messages';
import { OrderSummary, OrderView, Shipment, outcome } from './Order';

export function MyOrders() {
  const { backend, user, authKnown } = useShop();
  if (!backend) return <ComingSoon title="Mis pedidos" />;
  if (!authKnown) return <div className="wrap page"><div className="empty" role="status"><p>Cargando…</p></div></div>;
  if (!user)
    return (
      <div className="wrap page">
        <div className="empty">
          <h1>Mis pedidos</h1>
          <p>Ingresa a tu cuenta para ver los pedidos que hiciste con ella.</p>
          <Link className="btn" to="/cuenta" viewTransition>Ingresar</Link>
        </div>
      </div>
    );
  // A different user starts over: nothing of the previous one stays.
  return <UserOrders key={user.id} userId={user.id} />;
}

/** The list, or one of its orders in place: its code and email stay out of the address. */
function UserOrders({ userId }: { userId: string }) {
  const [order, setOrder] = useState<AccountOrder | null>(null);
  if (order)
    return <OrderView code={order.code} from={order.email} leave="Volver a mis pedidos" onLeave={() => setOrder(null)} />;
  return <OrderList userId={userId} onOpen={setOrder} />;
}

type List = { status: 'loading' } | { status: 'error' } | { status: 'ready'; orders: AccountOrder[] };

/** Loaded every time it is shown. */
function OrderList({ userId, onOpen }: { userId: string; onOpen: (order: AccountOrder) => void }) {
  const { backend } = useShop();
  const [list, setList] = useState<List>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setList({ status: 'loading' });
    backend!.loadOrders(userId).then(
      (orders) => live && setList({ status: 'ready', orders }),
      () => live && setList({ status: 'error' }),
    );
    return () => {
      live = false;
    };
  }, [backend, userId, attempt]);

  let content;
  if (list.status === 'loading') content = <div className="empty" role="status"><p>Cargando tus pedidos…</p></div>;
  else if (list.status === 'error')
    content = (
      <div className="empty" role="alert">
        <p>No pudimos consultar tus pedidos.</p>
        <button className="btn" onClick={() => setAttempt((n) => n + 1)}>Reintentar</button>
      </div>
    );
  else if (!list.orders.length)
    content = (
      <div className="empty">
        <p>Todavía no tienes pedidos.</p>
        <Link className="btn" to="/" viewTransition>Ver productos</Link>
      </div>
    );
  else
    content = (
      <div className="orders">
        {list.orders.map((order) => (
          <article key={order.code} className="order-card" aria-labelledby={`order-${order.code}`}>
            <h2 id={`order-${order.code}`}>{outcome(order).title}</h2>
            <p><strong>Código: {order.code}</strong></p>
            <p className="note">{dateText(order.createdAt)}</p>
            {(order.fulfilmentStatus === 'shipped' || order.fulfilmentStatus === 'delivered') && <Shipment order={order} />}
            <OrderSummary order={order} />
            <button className="btn alt" onClick={() => onOpen(order)}>Ver pedido</button>
          </article>
        ))}
      </div>
    );

  return (
    <div className="wrap page">
      <h1>Mis pedidos</h1>
      {content}
    </div>
  );
}
