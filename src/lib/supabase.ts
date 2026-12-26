import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AuthState, Backend } from './backend';
import type { Product } from './catalog';

type Failure = { code?: string; name?: string };
/** Answers Supabase only gives for emails that already exist; reporting them would reveal that. */
const REVEALING = ['user_already_exists', 'email_exists', 'over_email_send_rate_limit'];

function check<T extends { error: unknown }>(result: T): T {
  if (result.error) throw result.error;
  return result;
}

export function supabaseBackend(client: SupabaseClient): Backend {
  // Subscribed at creation so a recovery link is noticed even before the interface mounts.
  let state: AuthState | null = null;
  let signingOut = false;
  const listeners = new Set<(s: AuthState) => void>();
  client.auth.onAuthStateChange((event, session) => {
    const user = session?.user ? { id: session.user.id, email: session.user.email ?? '' } : null;
    const stillRecovering = state?.recovery === true && state.user?.id === user?.id && event !== 'USER_UPDATED';
    const next = { user, recovery: !!user && (event === 'PASSWORD_RECOVERY' || stillRecovering), signedOut: !user && signingOut };
    state = next;
    listeners.forEach((listener) => listener(next));
  });

  const page = () => `${window.location.origin}/cuenta`;

  return {
    async loadProducts() {
      const { data } = check(
        await client
          .from('products')
          .select('id, name, category, audience, color, price_cop, image, image_alt, product_sizes (size, stock)')
          .eq('active', true)
          .order('sort_order')
          .order('id'),
      );
      return (data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        category: row.category as Product['category'],
        audience: row.audience as Product['audience'],
        color: row.color,
        price: row.price_cop,
        image: row.image,
        imageAlt: row.image_alt,
        stock: Object.fromEntries(row.product_sizes.map((s: { size: number; stock: number }) => [s.size, s.stock])),
      }));
    },
    subscribeAuth(listener) {
      listeners.add(listener);
      if (state) listener(state);
      return () => {
        listeners.delete(listener);
      };
    },
    async signIn(email, password) {
      check(await client.auth.signInWithPassword({ email, password }));
    },
    async signUp(email, password) {
      const { error } = await client.auth.signUp({ email, password, options: { emailRedirectTo: page() } });
      if (error && !REVEALING.includes((error as Failure).code ?? '')) throw error;
    },
    async requestPasswordReset(email) {
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: page() });
      // Only a connection failure is reported: any other answer could depend on the account existing.
      if (error && (error as Failure).name === 'AuthRetryableFetchError') throw error;
    },
    async updatePassword(password) {
      check(await client.auth.updateUser({ password }));
    },
    async signOut() {
      signingOut = true;
      try {
        check(await client.auth.signOut({ scope: 'local' }));
      } finally {
        signingOut = false;
      }
    },
    async loadSaved(userId) {
      const [favorites, bag] = await Promise.all([
        client.from('favorites').select('product_id').eq('user_id', userId),
        client.from('bag_items').select('product_id, size, quantity').eq('user_id', userId),
      ]);
      return {
        favorites: (check(favorites).data ?? []).map((row) => row.product_id),
        bag: (check(bag).data ?? []).map((row) => ({ productId: row.product_id, size: row.size, quantity: row.quantity })),
      };
    },
    async addFavorites(userId, ids) {
      const rows = ids.map((id) => ({ user_id: userId, product_id: id }));
      check(await client.from('favorites').upsert(rows, { onConflict: 'user_id,product_id', ignoreDuplicates: true }));
    },
    async removeFavorites(userId, ids) {
      check(await client.from('favorites').delete().eq('user_id', userId).in('product_id', ids));
    },
    async saveBagLines(userId, lines) {
      const rows = lines.map((l) => ({ user_id: userId, product_id: l.productId, size: l.size, quantity: l.quantity }));
      check(await client.from('bag_items').upsert(rows, { onConflict: 'user_id,product_id,size' }));
    },
    async removeBagLines(userId, lines) {
      for (const l of lines)
        check(await client.from('bag_items').delete().eq('user_id', userId).eq('product_id', l.productId).eq('size', l.size));
    },
  };
}

/** Null when the project is not configured. Both values are public by design. */
export function createBackend(): Backend | null {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) return null;
  // PKCE: a link carrying someone else's session cannot sign this visitor in.
  return supabaseBackend(createClient(url, publishableKey, { auth: { flowType: 'pkce' } }));
}
