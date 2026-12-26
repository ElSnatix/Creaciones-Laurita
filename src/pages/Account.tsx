import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { whatsappUrl } from '../lib/format';
import { useShop } from '../state/shop';

const MIN_PASSWORD = 8;
const SHORT_PASSWORD = `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`;

/** Runs one request at a time and keeps its error message. */
function useRequest() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (request: () => Promise<void>, failure: string) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await request();
    } catch {
      setError(failure);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

type FieldsProps = {
  email?: 'username' | 'email';
  password?: { label: string; autoComplete: 'current-password' | 'new-password' };
  submit: string;
  failure: string;
  onSubmit: (email: string, password: string) => Promise<void>;
};

function AccountForm({ email, password, submit, failure, onSubmit }: FieldsProps) {
  const { busy, error, setError, run } = useRequest();
  const isNew = password?.autoComplete === 'new-password';

  const send = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const address = String(data.get('email') ?? '').trim();
    const secret = String(data.get('password') ?? '');
    if (email && !/^\S+@\S+\.\S+$/.test(address)) return setError('Escribe un correo válido.');
    if (password && !secret) return setError('Escribe tu contraseña.');
    if (isNew && secret.length < MIN_PASSWORD) return setError(SHORT_PASSWORD);
    void run(() => onSubmit(address, secret), failure);
  };

  return (
    <form className="account-form" onSubmit={send} noValidate>
      {email && (
        <div className="field">
          <label htmlFor="email">Correo</label>
          <input id="email" name="email" type="email" autoComplete={email} required />
        </div>
      )}
      {password && (
        <div className="field">
          <label htmlFor="password">{password.label}</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete={password.autoComplete}
            minLength={isNew ? MIN_PASSWORD : undefined}
            aria-describedby={isNew ? 'password-hint' : undefined}
            required
          />
          {isNew && <p id="password-hint" className="note">Mínimo {MIN_PASSWORD} caracteres.</p>}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" disabled={busy}>{busy ? 'Un momento…' : submit}</button>
    </form>
  );
}

function SignedIn({ email, notice }: { email: string; notice: string }) {
  const { backend, saveNow } = useShop();
  const { busy, error, run } = useRequest();
  const [unsaved, setUnsaved] = useState(false);

  const signOut = () =>
    run(async () => {
      if (!unsaved && !(await saveNow())) return setUnsaved(true);
      await backend!.signOut();
    }, 'No pudimos cerrar la sesión. Inténtalo de nuevo.');

  return (
    <>
      <h1>Mi cuenta</h1>
      {notice && <p className="success" role="status">{notice}</p>}
      <p>Ingresaste como <strong>{email}</strong>.</p>
      <p>Tus favoritos y tu bolso se guardan en tu cuenta.</p>
      <div className="actions">
        <Link className="btn" to="/favoritos" viewTransition>Ver favoritos</Link>
        <Link className="btn alt" to="/bolso" viewTransition>Ver bolso</Link>
      </div>
      {unsaved && (
        <p className="error" role="alert">Hay cambios sin guardar en tu cuenta. Si cierras sesión, se pierden.</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="link" disabled={busy} onClick={signOut}>
        {unsaved ? 'Cerrar sesión de todas formas' : 'Cerrar sesión'}
      </button>
    </>
  );
}

const TITLES = { enter: 'Ingresar', create: 'Crear una cuenta', forgot: 'Recuperar contraseña' };
type Mode = keyof typeof TITLES;

export function Account() {
  const { backend, user, recovery, authKnown } = useShop();
  const { hash, search } = useLocation();
  const [mode, setMode] = useState<Mode>('enter');
  const [notice, setNotice] = useState('');
  const go = (next: Mode) => {
    setMode(next);
    setNotice('');
  };
  // Nothing said to one session is shown after it ends.
  useEffect(() => {
    if (!user) go('enter');
  }, [user?.id]);
  const expiredLink = /[#?&]error(_code)?=/.test(`${search}${hash}`);

  let content;
  if (!backend)
    content = (
      <>
        <h1>Mi cuenta</h1>
        <p>Las cuentas todavía no están disponibles. Tus favoritos y tu bolso se guardan en este dispositivo.</p>
        <a className="link" href={whatsappUrl()} target="_blank" rel="noreferrer">Escribir por WhatsApp</a>
      </>
    );
  else if (!authKnown) content = <p role="status">Cargando…</p>;
  else if (user && recovery)
    content = (
      <>
        <h1>Crea una contraseña nueva</h1>
        <AccountForm
          key="recovery"
          password={{ label: 'Contraseña nueva', autoComplete: 'new-password' }}
          submit="Guardar contraseña"
          failure="No pudimos guardar la contraseña. Prueba con otra o pide un enlace nuevo."
          onSubmit={async (_, password) => {
            await backend.updatePassword(password);
            setNotice('Tu contraseña quedó guardada.');
          }}
        />
      </>
    );
  else if (user) content = <SignedIn key={user.id} email={user.email} notice={notice} />;
  else
    content = (
      <>
        <h1>{TITLES[mode]}</h1>
        {expiredLink && !notice && <p className="error" role="alert">El enlace ya venció o no es válido. Pide uno nuevo.</p>}
        {notice ? (
          <p className="success" role="status">{notice}</p>
        ) : mode === 'enter' ? (
          <AccountForm
            key="enter"
            email="username"
            password={{ label: 'Contraseña', autoComplete: 'current-password' }}
            submit="Ingresar"
            failure="No pudimos iniciar sesión. Revisa tu correo y contraseña; si la cuenta es nueva, confirma primero tu correo."
            onSubmit={(email, password) => backend.signIn(email, password)}
          />
        ) : mode === 'create' ? (
          <AccountForm
            key="create"
            email="email"
            password={{ label: 'Contraseña', autoComplete: 'new-password' }}
            submit="Crear cuenta"
            failure="No pudimos crear la cuenta. Prueba con otra contraseña o inténtalo más tarde."
            onSubmit={async (email, password) => {
              await backend.signUp(email, password);
              setNotice('Si el correo se puede registrar, te llegará un mensaje para confirmar la cuenta. Revisa también el spam.');
            }}
          />
        ) : (
          <AccountForm
            key="forgot"
            email="email"
            submit="Enviar enlace"
            failure="No pudimos conectar. Revisa tu internet e inténtalo de nuevo."
            onSubmit={async (email) => {
              await backend.requestPasswordReset(email);
              setNotice('Si ese correo tiene una cuenta, te enviamos un enlace para cambiar la contraseña.');
            }}
          />
        )}
        <div className="account-links">
          {mode === 'enter' ? (
            <>
              <button className="link" onClick={() => go('create')}>Crear una cuenta</button>
              <button className="link" onClick={() => go('forgot')}>Olvidé mi contraseña</button>
            </>
          ) : (
            <button className="link" onClick={() => go('enter')}>
              {mode === 'create' ? 'Ya tengo una cuenta' : 'Volver a ingresar'}
            </button>
          )}
        </div>
      </>
    );

  return <div className="wrap page account">{content}</div>;
}
