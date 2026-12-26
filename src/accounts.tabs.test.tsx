import { act, cleanup, render, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { App } from './App';
import type { AuthState, Backend } from './lib/backend';
import { ShopProvider } from './state/shop';
import { ANA, fakeBackend } from './test/fakeBackend';

/** Two rendered stores sharing localStorage behave like two tabs. */
const tick = () => act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});
async function open(backend: Backend) {
  const router = createMemoryRouter([{ path: '*', element: <App /> }]);
  const tab = within(render(<ShopProvider backend={backend}><RouterProvider router={router} /></ShopProvider>).container);
  await tick();
  return tab;
}
type Tab = Awaited<ReturnType<typeof open>>;
const pick = async (tab: Tab, name: string) => {
  await userEvent.click(tab.getByRole('button', { name: `Guardar ${name} en favoritos` }));
  await tick();
};
const LOST: AuthState = { user: null, recovery: false };
const tell = (tab: ReturnType<typeof fakeBackend>, state: AuthState) => act(async () => tab.emit(state));

/** Tab A holds a favorite that could not be saved; tab B has nothing pending. */
async function twoTabs() {
  const a = fakeBackend({}, ANA);
  const b = fakeBackend({}, ANA);
  a.backend.addFavorites.mockRejectedValue(new Error('offline'));
  const tabB = await open(b.backend);
  const tabA = await open(a.backend);
  await pick(tabA, 'Vestido Globos');
  return { a, b, tabA, tabB };
}
async function favoritesAfterReturning() {
  cleanup();
  const later = fakeBackend({}, ANA);
  await open(later.backend);
  await tick();
  return later.data.ana.favorites;
}

beforeEach(() => {
  localStorage.clear();
  window.scrollTo = vi.fn();
});
afterEach(cleanup);

test.each(['the tab with unsaved changes', 'the other tab'])(
  'a lost session keeps unsaved changes with two tabs open, noticed first by %s',
  async (first) => {
    const { a, b } = await twoTabs();
    for (const tab of first === 'the other tab' ? [b, a] : [a, b]) await tell(tab, LOST);
    expect(await favoritesAfterReturning()).toEqual(['vestido-globos']);
  },
);

test('what a visitor picks before the second tab notices is kept and stays out of the parked data', async () => {
  const { a, b, tabA } = await twoTabs();
  await tell(a, LOST);
  await pick(tabA, 'Conjunto Denim');
  await tell(b, LOST);
  expect(JSON.parse(localStorage.getItem('laurita.favorites')!)).toEqual(['conjunto-denim']);
  expect(JSON.parse(localStorage.getItem('laurita.account')!).parked.favorites).toEqual(['vestido-globos']);
});

test('signing out in one tab discards the account data of the other one', async () => {
  const { a, b } = await twoTabs();
  await act(async () => b.backend.signOut());
  await tell(a, LOST);
  expect(JSON.stringify({ ...localStorage })).not.toContain('vestido-globos');
  expect(await favoritesAfterReturning()).toEqual([]);
});
