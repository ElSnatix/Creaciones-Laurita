import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { CheckoutError, type AccountOrder, type AuthState, type Backend, type Checkout, type OrderStatus } from './backend';
import { SIZES, type Product } from './catalog';

type ColorRow = {
  name: string; swatch: string; image: string; image_alt: string; image_is_sample: boolean; sort_order: number;
  product_variants: { size: string; stock: number }[];
};

/** Only columns 0003 grants to signed-in users: asking for any other makes the query fail. */
export const ORDER_COLUMNS =
  'code, email, payment_status, fulfilment_status, stock_state, reserved_until, ' +
  'subtotal_cop, discount_cop, shipping_cop, total_cop, created_at, carrier, tracking_number';
export const ITEM_COLUMNS = 'product_id, name, color, size, quantity, list_price_cop, unit_price_cop';

type ItemRow = {
  product_id: string; name: string; color: string; size: string; quantity: number; list_price_cop: number; unit_price_cop: number;
};
type OrderRow = {
  code: string; email: string; payment_status: OrderStatus['paymentStatus']; fulfilment_status: OrderStatus['fulfilmentStatus'];
  stock_state: 'reserved' | 'released' | 'sold'; reserved_until: string; subtotal_cop: number; discount_cop: number;
  shipping_cop: number; total_cop: number; created_at: string; carrier: string | null; tracking_number: string | null;
  order_items: ItemRow[];
};

/** The same shape order_status() in 0003 answers with: same expiry rule, same order of articles. */
const accountOrder = (row: OrderRow): AccountOrder => ({
  code: row.code,
  email: row.email,
  paymentStatus: row.payment_status,
  fulfilmentStatus: row.fulfilment_status,
  expired: (row.payment_status === 'pending' || row.payment_status === 'declined') &&
    (row.stock_state === 'released' || Date.parse(row.reserved_until) <= Date.now()),
  subtotal: row.subtotal_cop,
  discount: row.discount_cop,
  shipping: row.shipping_cop,
  total: row.total_cop,
  createdAt: row.created_at,
  carrier: row.carrier,
  trackingNumber: row.tracking_number,
  items: [...row.order_items]
    .sort((a, b) => a.name.localeCompare(b.name) || a.color.localeCompare(b.color) || SIZES.indexOf(a.size) - SIZES.indexOf(b.size))
    .map((i) => ({
      productId: i.product_id, name: i.name, color: i.color, size: i.size, quantity: i.quantity,
      listPrice: i.list_price_cop, unitPrice: i.unit_price_cop,
    })),
});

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

  /** Calls create-order; a refusal becomes a CheckoutError with the server's reason. */
  async function checkout(body: Record<string, unknown>): Promise<Checkout> {
    const { data, error } = await client.functions.invoke('create-order', { body });
    if (!error) return data as Checkout;
    const context = (error as { context?: unknown }).context;
    const answer = context instanceof Response ? await context.json().catch(() => null) : null;
    if (typeof answer?.error === 'string' && answer.error !== 'server_error')
      throw new CheckoutError(answer.error, Array.isArray(answer.lines) ? answer.lines : []);
    throw new CheckoutError('server_error');
  }

  return {
    async loadProducts() {
      const { data } = check(
        await client
          .from('products')
          .select(
            'id, name, category, audience, price_cop, ' +
              'product_colors (name, swatch, image, image_alt, image_is_sample, sort_order, product_variants (size, stock))',
          )
          .eq('active', true)
          .order('sort_order')
          .order('id'),
      );
      type Row = {
        id: string; name: string; category: Product['category']; audience: Product['audience']; price_cop: number;
        product_colors: ColorRow[];
      };
      // A product still without colors cannot be shown: the owner may add them later.
      return ((data ?? []) as unknown as Row[]).filter((row) => row.product_colors.length).map((row) => ({
        id: row.id,
        name: row.name,
        category: row.category,
        audience: row.audience,
        price: row.price_cop,
        colors: [...row.product_colors]
          .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
          .map((c) => ({
            name: c.name,
            swatch: c.swatch,
            image: c.image,
            imageAlt: c.image_alt,
            isSample: c.image_is_sample,
            stock: Object.fromEntries(c.product_variants.map((v) => [v.size, v.stock])),
          })),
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
        client.from('bag_items').select('product_id, color, size, quantity').eq('user_id', userId),
      ]);
      return {
        favorites: (check(favorites).data ?? []).map((row) => row.product_id),
        bag: (check(bag).data ?? []).map((row) => ({ productId: row.product_id, color: row.color, size: row.size, quantity: row.quantity })),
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
      const rows = lines.map((l) => ({
        user_id: userId, product_id: l.productId, color: l.color, size: l.size, quantity: l.quantity,
      }));
      check(await client.from('bag_items').upsert(rows, { onConflict: 'user_id,product_id,color,size' }));
    },
    async removeBagLines(userId, lines) {
      for (const l of lines)
        check(await client.from('bag_items').delete().eq('user_id', userId).eq('product_id', l.productId)
          .eq('color', l.color).eq('size', l.size));
    },
    async loadShipping() {
      const { data } = check(await client.from('store_settings').select('shipping_cop').single());
      return data?.shipping_cop ?? null;
    },
    createOrder: (request) => checkout({ ...request }),
    retryPayment: (code, email) => checkout({ code, email }),
    async loadOrder(code, email) {
      const { data } = check(await client.rpc('order_status', { p_code: code, p_email: email }));
      return (data as OrderStatus | null) ?? null;
    },
    async loadOrders(userId) {
      const { data } = check(
        await client
          .from('orders')
          .select(`${ORDER_COLUMNS}, order_items (${ITEM_COLUMNS})`)
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(50),
      );
      return ((data ?? []) as unknown as OrderRow[]).map(accountOrder);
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
