import { useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router';
import { LEGAL_NAME, NIT, PHONE_DISPLAY, PHONE_URL, whatsappUrl } from '../lib/format';
import { useShop } from '../state/shop';
import { Icon, type IconName } from './Icon';

function Tools() {
  const { favorites, bagCount, user } = useShop();
  const tools: { to: string; icon: IconName; label: string; count?: number }[] = [
    { to: '/favoritos', icon: 'heart', label: 'Favoritos', count: favorites.length },
    { to: '/rastrear', icon: 'truck', label: 'Rastrear' },
    { to: '/cuenta', icon: 'user', label: user ? 'Mi cuenta' : 'Ingresar' },
    { to: '/bolso', icon: 'bag', label: 'Bolso', count: bagCount },
  ];
  return tools.map((t) => (
    <NavLink key={t.to} to={t.to} className="tool" viewTransition>
      <Icon name={t.icon} />
      {t.label}
      {!!t.count && <span className="count">{t.count}</span>}
    </NavLink>
  ));
}

/** On the home page results update while typing; elsewhere the search opens on submit. */
function Search() {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const onHome = pathname === '/';
  const query = params.get('q') ?? '';

  useEffect(() => {
    if (input.current && input.current.value !== query) input.current.value = query;
  }, [query, pathname]);

  const search = (value: string) => {
    const next = new URLSearchParams(onHome ? params : undefined);
    if (value) next.set('q', value);
    else next.delete('q');
    navigate({ pathname: '/', search: next.toString() }, { replace: onHome });
  };
  return (
    <form
      className="search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        search(input.current?.value ?? '');
        setTimeout(() => document.getElementById('productos')?.scrollIntoView());
      }}
    >
      <Icon name="search" />
      <input
        ref={input}
        type="search"
        aria-label="Buscar productos"
        placeholder="Buscar vestidos"
        defaultValue={query}
        onChange={(e) => onHome && search(e.target.value)}
      />
    </form>
  );
}

function SyncNotice() {
  const { syncError, retrySync } = useShop();
  if (!syncError) return null;
  return (
    <div className="wrap notice" role="alert">
      <p>
        {syncError === 'load'
          ? 'No pudimos cargar lo guardado en tu cuenta.'
          : 'No pudimos guardar tus cambios en tu cuenta. Siguen en este dispositivo.'}
      </p>
      <button className="link" onClick={retrySync}>Reintentar</button>
    </div>
  );
}

export function Layout() {
  const { pathname } = useLocation();
  const { recovery } = useShop();
  const navigate = useNavigate();
  // A recovery link may land on any page; take the user to the new password form once.
  useEffect(() => {
    if (recovery && pathname !== '/cuenta') navigate('/cuenta', { replace: true });
  }, [recovery]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <>
      <a className="skip" href="#contenido">Ir al contenido</a>
      <header className="top">
        <div className="wrap bar">
          <Link className="logo" to="/" viewTransition>
            <img src="/logo.png" alt="Creaciones Laurita, inicio" />
          </Link>
          <Search />
          <nav className="tools" aria-label="Accesos"><Tools /></nav>
        </div>
      </header>
      <main id="contenido" tabIndex={-1}>
        <SyncNotice />
        <Outlet />
      </main>
      <footer>
        <div className="wrap foot">
          <div>
            <h2>¿Dudas con la talla?</h2>
            <p>Escríbenos o llámanos al {PHONE_DISPLAY}.</p>
            <Link className="note" to="/privacidad" viewTransition>Tratamiento de datos personales</Link>
            <p className="note">{LEGAL_NAME} · NIT {NIT}</p>
          </div>
          <div className="actions">
            <a className="btn" href={whatsappUrl()} target="_blank" rel="noreferrer"><Icon name="whatsapp" />Escribir por WhatsApp</a>
            <a className="btn alt" href={PHONE_URL}><Icon name="phone" />Llamar</a>
          </div>
        </div>
      </footer>
      <aside className="contact" aria-label="Contacto">
        <a href={PHONE_URL} aria-label={`Llamar al ${PHONE_DISPLAY}`}><Icon name="phone" /></a>
        <a href={whatsappUrl()} target="_blank" rel="noreferrer" aria-label="Abrir WhatsApp"><Icon name="whatsapp" /></a>
      </aside>
      <nav className="tabs" aria-label="Accesos en el celular"><Tools /></nav>
    </>
  );
}
