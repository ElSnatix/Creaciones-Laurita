import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from './App';
import type { Backend, Saved } from './lib/backend';
import { SAMPLE_PRODUCTS } from './lib/catalog';
import { ShopProvider } from './state/shop';
import { ANA, BEA, PASSWORD, deferred, fakeBackend, withStock } from './test/fakeBackend';

let router: ReturnType<typeof createMemoryRouter>;
function open(path = '/', backend: Backend | null = null) {
  router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] });
  return render(<StrictMode><ShopProvider backend={backend}><RouterProvider router={router} /></ShopProvider></StrictMode>);
}
const go = (path: string) => act(async () => {
  await router.navigate(path);
});
const access = () => within(screen.getByRole('navigation', { name: 'Accesos' }));
const link = (name: RegExp) => access().getByRole('link', { name }).textContent;
const heart = (name: string) => screen.getByRole('button', { name: `Guardar ${name} en favoritos` });
const stored = () => ({
  favorites: JSON.parse(localStorage.getItem('laurita.favorites') ?? '[]'),
  bag: JSON.parse(localStorage.getItem('laurita.bag') ?? '[]'),
});
const onDevice = (value: Saved) => {
  localStorage.setItem('laurita.favorites', JSON.stringify(value.favorites));
  localStorage.setItem('laurita.bag', JSON.stringify(value.bag));
};
const COLOR: Record<string, string> = {
  'vestido-elefantita': 'Rojo', 'vestido-globos': 'Rojo', 'conjunto-denim': 'Azul', 'balaca-rosa': 'Rosado',
};
const line = (productId: string, size: string, quantity: number, color = COLOR[productId] ?? 'Rojo') =>
  ({ productId, color, size, quantity });
const type = (label: string, value: string) => userEvent.type(screen.getByLabelText(label), value);
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
async function signIn(email = ANA.email, password = PASSWORD) {
  await type('Correo', email);
  await type('Contraseña', password);
  await press('Ingresar');
}
const EMPTY = { favorites: [], bag: [] };

beforeEach(() => {
  localStorage.clear();
  window.scrollTo = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

test('without Supabase settings the store works and accounts are announced as unavailable', () => {
  open('/cuenta');
  screen.getByText(/Las cuentas todavía no están disponibles/);
  expect(screen.queryByLabelText('Contraseña')).toBeNull();
  expect(link(/Ingresar/)).toBe('Ingresar');
});

test('the catalogue shows loading, then an error that can be retried', async () => {
  const { backend } = fakeBackend();
  const first = deferred<typeof SAMPLE_PRODUCTS>();
  backend.loadProducts.mockReturnValue(first.promise);
  open('/', backend);
  screen.getByText('Cargando productos…');
  expect(screen.queryByRole('button', { name: /en favoritos/ })).toBeNull();
  await act(async () => first.reject(new Error('offline')));
  expect(screen.getByRole('alert').textContent).toContain('No pudimos cargar los productos.');
  backend.loadProducts.mockResolvedValue([SAMPLE_PRODUCTS[3]]);
  await press('Reintentar');
  await screen.findByRole('button', { name: 'Guardar Vestido Globos en favoritos' });
  expect(screen.getAllByRole('button', { name: /en favoritos/ })).toHaveLength(1);
});

test('the product page waits for the catalogue instead of saying not found', async () => {
  const { backend } = fakeBackend();
  const load = deferred<typeof SAMPLE_PRODUCTS>();
  backend.loadProducts.mockReturnValue(load.promise);
  open('/producto/vestido-globos', backend);
  screen.getByText('Cargando productos…');
  expect(screen.queryByRole('heading', { name: 'No encontramos esta página' })).toBeNull();
  await act(async () => load.resolve(SAMPLE_PRODUCTS));
  screen.getByRole('heading', { name: 'Vestido Globos' });
  await go('/producto/no-existe');
  screen.getByRole('heading', { name: 'No encontramos esta página' });
});

test('a bag with items is not reported empty while the catalogue loads', () => {
  onDevice({ favorites: ['vestido-globos'], bag: [line('vestido-globos', '8', 1)] });
  const { backend } = fakeBackend();
  backend.loadProducts.mockReturnValue(new Promise(() => {}));
  open('/bolso', backend);
  screen.getByText('Cargando productos…');
  expect(screen.queryByRole('heading', { name: 'Tu bolso está vacío' })).toBeNull();
});

test('sign-in failure is announced without saying whether the email exists', async () => {
  const { backend } = fakeBackend();
  open('/cuenta', backend);
  expect(screen.getByLabelText('Correo').getAttribute('autocomplete')).toBe('username');
  expect(screen.getByLabelText('Contraseña').getAttribute('autocomplete')).toBe('current-password');
  await signIn('nadie@example.com');
  const first = screen.getByRole('alert').textContent;
  expect(first).toContain('No pudimos iniciar sesión');
  cleanup();
  open('/cuenta', backend);
  await signIn(ANA.email, 'mala-clave');
  expect(screen.getByRole('alert').textContent).toBe(first);
  expect(link(/Ingresar/)).toBe('Ingresar');
});

test('signing in shows the account and renames the header link', async () => {
  const { backend } = fakeBackend();
  open('/cuenta', backend);
  await signIn();
  await screen.findByRole('heading', { name: 'Mi cuenta' });
  screen.getByText(ANA.email);
  expect(link(/Mi cuenta/)).toBe('Mi cuenta');
});

test('a pending sign-in cannot be sent twice', async () => {
  const { backend } = fakeBackend();
  const pending = deferred();
  backend.signIn.mockReturnValue(pending.promise);
  open('/cuenta', backend);
  await signIn();
  await userEvent.type(screen.getByLabelText('Contraseña'), '{Enter}');
  expect((screen.getByRole('button', { name: 'Un momento…' }) as HTMLButtonElement).disabled).toBe(true);
  expect(backend.signIn).toHaveBeenCalledTimes(1);
});

test('creating an account needs 6 characters, an uppercase, a lowercase, a number and a symbol', async () => {
  const { backend } = fakeBackend();
  open('/cuenta', backend);
  await press('Crear una cuenta');
  expect(screen.getByLabelText('Contraseña').getAttribute('autocomplete')).toBe('new-password');
  expect(screen.getByLabelText('Correo').getAttribute('autocomplete')).toBe('email');
  await type('Correo', 'nueva@example.com');
  await type('Contraseña', 'abc');
  await press('Crear cuenta');
  expect(screen.getByRole('alert').textContent).toBe(
    'La contraseña necesita: mínimo 6 caracteres, una mayúscula, un número, un carácter especial (! # $ % & * ? …).',
  );
  expect(backend.signUp).not.toHaveBeenCalled();
  await type('Contraseña', 'D1¿');
  await press('Crear cuenta');
  expect(screen.getByRole('alert').textContent).toBe('La contraseña necesita: un carácter especial (! # $ % & * ? …).');
  expect(backend.signUp).not.toHaveBeenCalled();
  await type('Contraseña', '#');
  await press('Crear cuenta');
  expect(backend.signUp).toHaveBeenCalledWith('nueva@example.com', 'abcD1¿#');
  screen.getByText(/Si el correo se puede registrar, te llegará un mensaje para confirmar la cuenta/);
});

test('the password rules are listed and tick as they are met', async () => {
  const { backend } = fakeBackend();
  open('/cuenta', backend);
  await press('Crear una cuenta');
  const rules = () =>
    within(screen.getByRole('list', { name: 'La contraseña necesita' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent?.trim());
  expect(rules()).toEqual([
    '○ mínimo 6 caracteres (falta)',
    '○ una mayúscula (falta)',
    '○ una minúscula (falta)',
    '○ un número (falta)',
    '○ un carácter especial (! # $ % & * ? …) (falta)',
  ]);
  await type('Contraseña', 'A1');
  expect(rules()).toEqual([
    '○ mínimo 6 caracteres (falta)',
    '✓ una mayúscula (listo)',
    '○ una minúscula (falta)',
    '✓ un número (listo)',
    '○ un carácter especial (! # $ % & * ? …) (falta)',
  ]);
});

test('sign-in does not list or check the new-password rules', async () => {
  const { backend } = fakeBackend();
  open('/cuenta', backend);
  expect(screen.queryByRole('list', { name: 'La contraseña necesita' })).toBeNull();
  await signIn(ANA.email, 'abc');
  expect(backend.signIn).toHaveBeenCalledWith(ANA.email, 'abc');
});

test('the eye button shows and hides the password', async () => {
  const { backend } = fakeBackend();
  open('/cuenta', backend);
  const field = screen.getByLabelText('Contraseña');
  await type('Contraseña', 'secreta');
  expect(field.getAttribute('type')).toBe('password');
  await press('Mostrar contraseña');
  expect(field.getAttribute('type')).toBe('text');
  expect(screen.getByRole('button', { name: 'Ocultar contraseña' }).getAttribute('aria-pressed')).toBe('true');
  expect((field as HTMLInputElement).value).toBe('secreta');
  await press('Ocultar contraseña');
  expect(field.getAttribute('type')).toBe('password');
  await press('Crear una cuenta');
  screen.getByRole('button', { name: 'Mostrar contraseña' });
});

test('forgot password answers the same for any email', async () => {
  const { backend } = fakeBackend();
  open('/cuenta', backend);
  await press('Olvidé mi contraseña');
  await type('Correo', 'quien@example.com');
  await press('Enviar enlace');
  expect(backend.requestPasswordReset).toHaveBeenCalledWith('quien@example.com');
  screen.getByText(/Si ese correo tiene una cuenta, te enviamos un enlace/);
});

test('S21: another recovery email waits a minute, also after leaving the form, and says where to look', async () => {
  const { backend } = fakeBackend();
  open('/cuenta', backend);
  await press('Olvidé mi contraseña');
  await type('Correo', 'quien@example.com');
  const start = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
  try {
    await press('Enviar enlace');
    screen.getByText(/revisa también el spam y ábrelo en este mismo navegador/);
    const again = () => screen.getByRole('button', { name: /^Enviar de nuevo/ }) as HTMLButtonElement;
    expect(again().textContent).toBe('Enviar de nuevo en 60 s');
    expect(again().disabled).toBe(true);
    // The server would refuse this one, so it is not sent nor announced as new.
    await press('Volver a ingresar');
    await press('Olvidé mi contraseña');
    await type('Correo', ' Quien@Example.com ');
    clock.mockReturnValue(start + 20_000);
    await press('Enviar enlace');
    expect(backend.requestPasswordReset).toHaveBeenCalledTimes(1);
    expect(again().textContent).toBe('Enviar de nuevo en 40 s');
    clock.mockReturnValue(start + 60_000);
    await waitFor(() => expect(again().disabled).toBe(false), { timeout: 3000 });
    await press('Enviar de nuevo');
    expect(backend.requestPasswordReset).toHaveBeenCalledTimes(2);
    expect(again().disabled).toBe(true);
    // A connection failure is said, and can be tried again at once.
    clock.mockReturnValue(start + 120_000);
    await waitFor(() => expect(again().disabled).toBe(false), { timeout: 3000 });
    backend.requestPasswordReset.mockRejectedValueOnce(new Error('offline'));
    await press('Enviar de nuevo');
    expect((await screen.findByRole('alert')).textContent).toBe('No pudimos conectar. Revisa tu internet e inténtalo de nuevo.');
    expect(again().disabled).toBe(false);
  } finally {
    clock.mockRestore();
  }
});

test('the recovery link leads to setting a new password', async () => {
  const { backend, emit } = fakeBackend();
  open('/', backend);
  await act(async () => emit({ user: ANA, recovery: true }));
  await screen.findByRole('heading', { name: 'Crea una contraseña nueva' });
  expect(screen.getByLabelText('Contraseña nueva').getAttribute('autocomplete')).toBe('new-password');
  await type('Contraseña nueva', 'Otra-clave1');
  await press('Guardar contraseña');
  expect(backend.updatePassword).toHaveBeenCalledWith('Otra-clave1');
  await screen.findByRole('heading', { name: 'Mi cuenta' });
  screen.getByText('Tu contraseña quedó guardada.');
  await press('Cerrar sesión');
  await screen.findByLabelText('Contraseña');
  expect(screen.queryByText('Tu contraseña quedó guardada.')).toBeNull();
});

test('an expired recovery link is explained', () => {
  const { backend } = fakeBackend();
  open('/cuenta#error=access_denied&error_code=otp_expired', backend);
  expect(screen.getByRole('alert').textContent).toContain('El enlace ya venció');
});

test('signing in merges device data once: union of favorites and larger quantities', async () => {
  onDevice({ favorites: ['vestido-globos'], bag: [line('vestido-globos', '8', 3), line('conjunto-denim', '8', 1)] });
  const { backend, data } = fakeBackend({
    ana: { favorites: ['conjunto-denim'], bag: [line('vestido-globos', '8', 1), line('conjunto-denim', '8', 2)] },
  });
  open('/cuenta', backend);
  await signIn();
  await waitFor(() => expect(link(/Bolso/)).toBe('Bolso5'));
  expect(link(/Favoritos/)).toBe('Favoritos2');
  await waitFor(() => expect(data.ana.favorites.sort()).toEqual(['conjunto-denim', 'vestido-globos']));
  await waitFor(() => expect(data.ana.bag.map((l) => l.quantity).sort()).toEqual([2, 3]));

  // Changes made on another device survive a reload: the merge does not run again.
  cleanup();
  data.ana = { favorites: [], bag: [line('conjunto-denim', '8', 1)] };
  open('/', fakeBackendWith(backend, ANA));
  await waitFor(() => expect(link(/Bolso/)).toBe('Bolso1'));
  expect(link(/Favoritos/)).toBe('Favoritos');
  expect(data.ana).toEqual({ favorites: [], bag: [line('conjunto-denim', '8', 1)] });
});

/** The same server, reached after a reload with the session still stored. */
function fakeBackendWith(backend: Backend, user: typeof ANA): Backend {
  return {
    ...backend,
    subscribeAuth: (listener) => {
      listener({ user, recovery: false });
      return () => {};
    },
  };
}

test('changes made while signed in are saved to the account', async () => {
  const { backend, data } = fakeBackend({}, ANA);
  open('/producto/vestido-globos', backend);
  await waitFor(() => expect(backend.loadSaved).toHaveBeenCalled());
  await userEvent.click(screen.getByRole('radio', { name: '8' }));
  await press('Agregar al bolso');
  await press('Agregar al bolso');
  await press('Guardar en favoritos');
  await waitFor(() => expect(data.ana).toEqual({ favorites: ['vestido-globos'], bag: [line('vestido-globos', '8', 2)] }));
  await go('/bolso');
  await press('Eliminar Vestido Globos, Rojo, talla 8');
  await waitFor(() => expect(data.ana.bag).toEqual([]));
});

test('fast clicks during a slow save end with the last choice saved', async () => {
  const { backend, data } = fakeBackend({}, ANA);
  const slow = deferred();
  const add = backend.addFavorites.getMockImplementation()!;
  backend.addFavorites.mockImplementationOnce(async (id, ids) => {
    await slow.promise;
    await add(id, ids);
  });
  open('/', backend);
  await screen.findByRole('button', { name: 'Guardar Vestido Globos en favoritos' });
  await userEvent.click(heart('Vestido Globos'));
  await userEvent.click(heart('Vestido Globos'));
  await userEvent.click(heart('Vestido Globos'));
  await userEvent.click(heart('Vestido Globos'));
  expect(backend.removeFavorites).not.toHaveBeenCalled();
  await act(async () => slow.resolve());
  await waitFor(() => expect(data.ana.favorites).toEqual([]));
  expect(heart('Vestido Globos').getAttribute('aria-pressed')).toBe('false');
});

test('edits made while the account is still loading are kept', async () => {
  onDevice({ favorites: ['conjunto-denim'], bag: [] });
  const { backend, data } = fakeBackend({ ana: { favorites: ['vestido-tul-y-rosas'], bag: [] } }, ANA);
  const load = deferred<Saved>();
  backend.loadSaved.mockReturnValue(load.promise);
  open('/', backend);
  await screen.findByRole('button', { name: 'Guardar Vestido Globos en favoritos' });
  await userEvent.click(heart('Vestido Globos'));
  await userEvent.click(heart('Conjunto Denim'));
  await act(async () => load.resolve({ favorites: ['vestido-tul-y-rosas'], bag: [] }));
  await waitFor(() => expect([...data.ana.favorites].sort()).toEqual(['vestido-globos', 'vestido-tul-y-rosas']));
  expect(heart('Conjunto Denim').getAttribute('aria-pressed')).toBe('false');
  expect(link(/Favoritos/)).toBe('Favoritos2');
});

test('adding a unit while the account loads never lowers the saved quantity', async () => {
  const { backend, data } = fakeBackend({ ana: { favorites: [], bag: [line('vestido-globos', '8', 3)] } }, ANA);
  const slow = deferred<Saved>();
  backend.loadSaved.mockReturnValue(slow.promise);
  open('/producto/vestido-globos', backend);
  await userEvent.click(await screen.findByRole('radio', { name: '8' }));
  await press('Agregar al bolso');
  await act(async () => slow.resolve(structuredClone(data.ana)));
  expect(stored().bag).toEqual([line('vestido-globos', '8', 3)]);
  expect(data.ana.bag).toEqual([line('vestido-globos', '8', 3)]);
});

test('signing out clears the account data and the next user does not get it', async () => {
  const { backend, data } = fakeBackend({ ana: { favorites: ['vestido-globos'], bag: [line('vestido-globos', '8', 2)] } });
  open('/cuenta', backend);
  await signIn();
  await waitFor(() => expect(link(/Bolso/)).toBe('Bolso2'));
  await press('Cerrar sesión');
  await screen.findByRole('button', { name: 'Ingresar' });
  expect(link(/Bolso/)).toBe('Bolso');
  expect(link(/Favoritos/)).toBe('Favoritos');
  expect(stored()).toEqual(EMPTY);
  expect(localStorage.getItem('laurita.account')).toBeNull();
  await signIn(BEA.email);
  await screen.findByText(BEA.email);
  await waitFor(() => expect(backend.loadSaved).toHaveBeenLastCalledWith('bea'));
  expect(link(/Bolso/)).toBe('Bolso');
  expect(data.bea).toEqual(EMPTY);
});

test('an expired session removes the account data left on the device', () => {
  onDevice({ favorites: ['vestido-globos'], bag: [] });
  localStorage.setItem('laurita.account', JSON.stringify({ owner: 'ana', base: { favorites: ['vestido-globos'], bag: [] } }));
  open('/', fakeBackend().backend);
  expect(stored()).toEqual(EMPTY);
  expect(link(/Favoritos/)).toBe('Favoritos');
});

test('a slow load for one user never reaches the next one', async () => {
  const { backend, data, emit } = fakeBackend({}, ANA);
  const anaLoad = deferred<Saved>();
  const load = backend.loadSaved.getMockImplementation()!;
  backend.loadSaved.mockImplementation((id) => (id === 'ana' ? anaLoad.promise : load(id)));
  open('/', backend);
  await waitFor(() => expect(backend.loadSaved).toHaveBeenCalledWith('ana'));
  await act(async () => emit({ user: BEA, recovery: false }));
  await act(async () => anaLoad.resolve({ favorites: ['vestido-globos'], bag: [] }));
  expect(link(/Favoritos/)).toBe('Favoritos');
  expect(data.bea).toEqual(EMPTY);
});

test('a slow save for one user does not continue under the next one', async () => {
  const { backend, data, emit } = fakeBackend({}, ANA);
  const slow = deferred();
  backend.addFavorites.mockImplementationOnce(() => slow.promise);
  open('/', backend);
  await screen.findByRole('button', { name: 'Guardar Vestido Globos en favoritos' });
  await userEvent.click(heart('Vestido Globos'));
  await userEvent.click(heart('Conjunto Denim'));
  await act(async () => emit({ user: BEA, recovery: false }));
  await act(async () => slow.reject(new Error('rejected')));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(backend.addFavorites).toHaveBeenCalledTimes(1);
  expect(data.bea).toEqual(EMPTY);
  expect(stored()).toEqual(EMPTY);
});

test('a failed save is visible, keeps what the user sees and can be retried', async () => {
  const { backend, data } = fakeBackend({}, ANA);
  backend.addFavorites.mockRejectedValueOnce(new Error('offline'));
  open('/', backend);
  await screen.findByRole('button', { name: 'Guardar Vestido Globos en favoritos' });
  await userEvent.click(heart('Vestido Globos'));
  expect((await screen.findByRole('alert')).textContent).toContain('No pudimos guardar tus cambios en tu cuenta.');
  expect(heart('Vestido Globos').getAttribute('aria-pressed')).toBe('true');
  expect(data.ana.favorites).toEqual([]);
  await press('Reintentar');
  await waitFor(() => expect(data.ana.favorites).toEqual(['vestido-globos']));
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a change that failed to save is sent again after a reload', async () => {
  const { backend, data } = fakeBackend({}, ANA);
  backend.addFavorites.mockRejectedValue(new Error('offline'));
  open('/', backend);
  await screen.findByRole('button', { name: 'Guardar Vestido Globos en favoritos' });
  await userEvent.click(heart('Vestido Globos'));
  await screen.findByRole('alert');
  cleanup();
  const again = fakeBackend(data, ANA);
  open('/', again.backend);
  await waitFor(() => expect(again.data.ana.favorites).toEqual(['vestido-globos']));
});

test('unsaved changes survive a session that cannot be restored, hidden until the same user returns', async () => {
  const account = { favorites: ['conjunto-denim'], bag: [] };
  const first = fakeBackend({ ana: account }, ANA);
  first.backend.addFavorites.mockRejectedValue(new Error('offline'));
  open('/', first.backend);
  await waitFor(() => expect(link(/Favoritos/)).toBe('Favoritos1'));
  await userEvent.click(heart('Vestido Globos'));
  await screen.findByRole('alert');
  cleanup();
  // Reopened twice while the session cannot be restored; the visitor picks something meanwhile.
  open('/', fakeBackend({}).backend);
  await screen.findByRole('button', { name: 'Guardar Vestido Globos en favoritos' });
  expect(link(/Favoritos/)).toBe('Favoritos');
  cleanup();
  const later = fakeBackend({ ana: account });
  open('/', later.backend);
  await screen.findByRole('button', { name: 'Guardar Vestido Globos en favoritos' });
  await userEvent.click(heart('Vestido Elefantita'));
  await act(async () => later.emit({ user: ANA, recovery: false }));
  await waitFor(() =>
    expect([...later.data.ana.favorites].sort()).toEqual(['conjunto-denim', 'vestido-elefantita', 'vestido-globos']),
  );
  expect(link(/Favoritos/)).toBe('Favoritos3');
});

test('unsaved changes of one user never reach another one', async () => {
  const { backend, data, emit } = fakeBackend({}, ANA);
  backend.addFavorites.mockRejectedValueOnce(new Error('offline'));
  open('/', backend);
  await screen.findByRole('button', { name: 'Guardar Vestido Globos en favoritos' });
  await userEvent.click(heart('Vestido Globos'));
  await screen.findByRole('alert');
  await act(async () => emit({ user: null, recovery: false }));
  await act(async () => emit({ user: BEA, recovery: false }));
  expect(link(/Favoritos/)).toBe('Favoritos');
  expect(data.bea).toEqual(EMPTY);
  expect(JSON.stringify({ ...localStorage })).not.toContain('vestido-globos');
});

test('a failed account load is visible and can be retried', async () => {
  const { backend } = fakeBackend({ ana: { favorites: ['vestido-globos'], bag: [] } }, ANA);
  const load = backend.loadSaved.getMockImplementation()!;
  backend.loadSaved.mockRejectedValue(new Error('offline'));
  open('/', backend);
  expect((await screen.findByRole('alert')).textContent).toContain('No pudimos cargar lo guardado en tu cuenta.');
  backend.loadSaved.mockImplementation(load);
  await press('Reintentar');
  await waitFor(() => expect(link(/Favoritos/)).toBe('Favoritos1'));
  expect(screen.queryByRole('alert')).toBeNull();
});

test('signing out with unsaved changes asks before losing them', async () => {
  const { backend } = fakeBackend({}, ANA);
  backend.addFavorites.mockRejectedValue(new Error('offline'));
  open('/', backend);
  await screen.findByRole('button', { name: 'Guardar Vestido Globos en favoritos' });
  await userEvent.click(heart('Vestido Globos'));
  await go('/cuenta');
  await press('Cerrar sesión');
  screen.getByText(/Si cierras sesión, se pierden/);
  expect(backend.signOut).not.toHaveBeenCalled();
  await press('Cerrar sesión de todas formas');
  expect(backend.signOut).toHaveBeenCalledTimes(1);
  expect(stored()).toEqual(EMPTY);
});

test('signing out warns about removals that never reached the account', async () => {
  const { backend, data } = fakeBackend({ ana: { favorites: ['vestido-globos'], bag: [] } }, ANA);
  open('/', backend);
  await waitFor(() => expect(link(/Favoritos/)).toBe('Favoritos1'));
  cleanup();
  const again = fakeBackend(data, ANA);
  again.backend.loadSaved.mockRejectedValue(new Error('offline'));
  open('/', again.backend);
  await screen.findByRole('alert');
  await userEvent.click(heart('Vestido Globos'));
  await go('/cuenta');
  await press('Cerrar sesión');
  expect(again.backend.signOut).not.toHaveBeenCalled();
});

test('a line with less stock than saved is shown capped and not rewritten', async () => {
  const { backend, data } = fakeBackend({ ana: { favorites: [], bag: [line('vestido-globos', '8', 4), line('vestido-globos', '10', 2)] } }, ANA);
  backend.loadProducts.mockResolvedValue([withStock(SAMPLE_PRODUCTS[3], { 8: 2, 10: 0 })]);
  open('/bolso', backend);
  await screen.findByRole('button', { name: 'Eliminar Vestido Globos, Rojo, talla 8' });
  await waitFor(() => expect(link(/Bolso/)).toBe('Bolso2'));
  expect(screen.getByRole('region', { name: 'Resumen' }).textContent).toContain('$ 159.800');
  screen.getByText('Agotada');
  expect(stored().bag).toEqual([line('vestido-globos', '8', 4), line('vestido-globos', '10', 2)]);
  await go('/producto/vestido-globos');
  await userEvent.click(screen.getByRole('radio', { name: '8' }));
  await press('Agregar al bolso');
  screen.getByText('Ya tienes en el bolso todas las unidades disponibles de esta talla.');
  expect(backend.saveBagLines).not.toHaveBeenCalled();
  expect(data.ana.bag[0].quantity).toBe(4);
});

test('signing out forgets the purchase data kept in the tab', async () => {
  sessionStorage.setItem('laurita.checkout', JSON.stringify({ buyer: { name: 'Ana' }, submission: null }));
  sessionStorage.setItem('laurita.order', JSON.stringify({ code: 'ABC', email: ANA.email }));
  const { backend } = fakeBackend();
  open('/cuenta', backend);
  await signIn();
  await press('Cerrar sesión');
  await screen.findByLabelText('Contraseña');
  expect(sessionStorage.getItem('laurita.checkout')).toBeNull();
  expect(sessionStorage.getItem('laurita.order')).toBeNull();
});
