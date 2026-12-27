import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { whatsappUrl } from '../lib/format';
import { forgetPurchase } from '../lib/session';
import { useShop } from '../state/shop';

const MIN_PASSWORD = 6;
/** Supabase's symbol set for the "lower, upper, digits and symbols" password requirement. */
const SYMBOLS = `!@#$%^&*()_+-=[]{};'\\:"|<>?,./\`~`;

/** Same rules Supabase enforces (Authentication, Email: length 6 and letters, digits, symbols). */
const PASSWORD_RULES: { label: string; met: (value: string) => boolean }[] = [
  { label: `mínimo ${MIN_PASSWORD} caracteres`, met: (v) => v.length >= MIN_PASSWORD },
  { label: 'una mayúscula', met: (v) => /[A-Z]/.test(v) },
  { label: 'una minúscula', met: (v) => /[a-z]/.test(v) },
  { label: 'un número', met: (v) => /[0-9]/.test(v) },
  { label: 'un carácter especial (! # $ % & * ? …)', met: (v) => [...v].some((c) => SYMBOLS.includes(c)) },
];

const missingRules = (value: string) => PASSWORD_RULES.filter((rule) => !rule.met(value)).map((rule) => rule.label);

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

function PasswordField({ label, autoComplete, isNew }: { label: string; autoComplete: string; isNew: boolean }) {
  const [visible, setVisible] = useState(false);
  const [value, setValue] = useState('');
  return (
    <div className="field">
      <label htmlFor="password">{label}</label>
      <div className="password-input">
        <input
          id="password"
          name="password"
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          minLength={isNew ? MIN_PASSWORD : undefined}
          aria-describedby={isNew ? 'password-hint' : undefined}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          required
        />
        <button
          type="button"
          className="password-toggle"
          aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
            <circle cx="12" cy="12" r="3" />
            {visible && <path d="M4 4l16 16" />}
          </svg>
        </button>
      </div>
      {isNew && (
        <ul id="password-hint" className="password-rules" aria-label="La contraseña necesita">
          {PASSWORD_RULES.map((rule) => {
            const met = rule.met(value);
            return (
              <li key={rule.label} data-met={met}>
                <span aria-hidden="true">{met ? '✓' : '○'}</span> {rule.label}
                <span className="visually-hidden">{met ? ' (listo)' : ' (falta)'}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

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
    const missing = isNew ? missingRules(secret) : [];
    if (missing.length) return setError(`La contraseña necesita: ${missing.join(', ')}.`);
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
        <PasswordField label={password.label} autoComplete={password.autoComplete} isNew={isNew} />
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" disabled={busy}>{busy ? 'Un momento…' : submit}</button>
    </form>
  );
}

/** Supabase refuses another recovery email to the same account within a minute. */
const RESEND_AFTER_MS = 60_000;
const OFFLINE = 'No pudimos conectar. Revisa tu internet e inténtalo de nuevo.';

/** The answer to "forgot password", the same for any email, and the way to ask again. */
function ResetSent({ sentAt, onResend }: { sentAt: number; onResend: () => Promise<void> }) {
  const { busy, error, run } = useRequest();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [sentAt]);
  const wait = Math.ceil((sentAt + RESEND_AFTER_MS - now) / 1000);
  return (
    <>
      <p className="success" role="status">
        Si ese correo tiene una cuenta, te enviamos un enlace para cambiar la contraseña. Puede tardar unos minutos:
        revisa también el spam y ábrelo en este mismo navegador.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn alt" disabled={busy || wait > 0} onClick={() => run(onResend, OFFLINE)}>
        {wait > 0 ? `Enviar de nuevo en ${wait} s` : 'Enviar de nuevo'}
      </button>
    </>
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
      forgetPurchase();
    }, 'No pudimos cerrar la sesión. Inténtalo de nuevo.');

  return (
    <>
      <h1>Mi cuenta</h1>
      {notice && <p className="success" role="status">{notice}</p>}
      <p>Ingresaste como <strong>{email}</strong>.</p>
      <p>Tus favoritos y tu bolso se guardan en tu cuenta.</p>
      <div className="actions">
        <Link className="btn" to="/cuenta/pedidos" viewTransition>Mis pedidos</Link>
        <Link className="btn alt" to="/favoritos" viewTransition>Ver favoritos</Link>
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
  /** The recovery email on screen. */
  const [reset, setReset] = useState<{ email: string; sentAt: number } | null>(null);
  // Kept after leaving the form: asking again too soon would be refused without telling the shopper.
  const sent = useRef(new Map<string, number>());
  const sendReset = async (address: string) => {
    const email = address.toLowerCase();
    let sentAt = sent.current.get(email);
    if (sentAt === undefined || Date.now() - sentAt >= RESEND_AFTER_MS) {
      await backend!.requestPasswordReset(email);
      sentAt = Date.now();
      sent.current.set(email, sentAt);
    }
    setReset({ email, sentAt });
  };
  const go = (next: Mode) => {
    setMode(next);
    setReset(null);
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
        {expiredLink && !notice && !reset && <p className="error" role="alert">El enlace ya venció o no es válido. Pide uno nuevo.</p>}
        {notice ? (
          <p className="success" role="status">{notice}</p>
        ) : reset ? (
          <ResetSent sentAt={reset.sentAt} onResend={() => sendReset(reset.email)} />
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
            failure={OFFLINE}
            onSubmit={sendReset}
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
