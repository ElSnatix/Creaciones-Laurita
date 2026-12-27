import { cop } from '../lib/format';
import { DRESS_DISCOUNT_FROM } from '../lib/pricing';

type Props = { subtotal: number; discount: number; shipping?: number; total: number; totalLabel?: string };

/** Totals as the server computes them: list prices, the dress discount, shipping, total. */
export function PriceRows({ subtotal, discount, shipping, total, totalLabel = 'Total' }: Props) {
  return (
    <>
      {(discount > 0 || shipping !== undefined) && <p><span>Productos</span><strong>{cop(subtotal)}</strong></p>}
      {discount > 0 && (
        <p className="discount"><span>Descuento por {DRESS_DISCOUNT_FROM} vestidos o conjuntos</span><strong>−{cop(discount)}</strong></p>
      )}
      {shipping !== undefined && <p><span>Envío</span><strong>{cop(shipping)}</strong></p>}
      <p className="total"><span>{totalLabel}</span><strong>{cop(total)}</strong></p>
    </>
  );
}
