import { Link } from 'react-router';
import { whatsappUrl } from '../lib/format';

export function NotFound() {
  return (
    <div className="wrap page">
      <div className="empty">
        <h1>No encontramos esta página</h1>
        <p>Puede que el producto ya no esté disponible.</p>
        <Link className="btn" to="/" viewTransition>Ver productos</Link>
      </div>
    </div>
  );
}

export function ComingSoon({ title }: { title: string }) {
  return (
    <div className="wrap page">
      <div className="empty">
        <h1>{title}</h1>
        <p>Esta sección todavía no está disponible. Mientras tanto, te ayudamos por WhatsApp.</p>
        <a className="btn" href={whatsappUrl()} target="_blank" rel="noreferrer">Escribir por WhatsApp</a>
      </div>
    </div>
  );
}
