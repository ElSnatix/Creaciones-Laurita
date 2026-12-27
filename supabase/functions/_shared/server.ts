/** What both functions share. Nothing here depends on Deno, so it runs under Vitest. */
export type Env = Record<string, string | undefined>;
export type RpcError = { message: string; details?: string; code?: string };
export type Rpc = (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: RpcError | null }>;

export type Config = {
  publicKey: string;
  /** Reads transactions from the Wompi API. Null when missing or from the other environment. */
  privateKey: string | null;
  integrity: string;
  events: string;
  siteUrl: string;
  apiUrl: string;
  environment: 'test' | 'prod';
};

/** Null when anything is missing or malformed: the functions then refuse to work. */
export function readConfig(env: Env): Config | null {
  const publicKey = env.WOMPI_PUBLIC_KEY ?? '';
  const integrity = env.WOMPI_INTEGRITY_SECRET ?? '';
  const events = env.WOMPI_EVENTS_SECRET ?? '';
  const siteUrl = (env.SITE_URL ?? '').replace(/\/+$/, '');
  const environment = publicKey.startsWith('pub_prod_') ? 'prod' : publicKey.startsWith('pub_test_') ? 'test' : null;
  if (!environment || !integrity || !events || !/^https?:\/\/[^\s?#]+$/.test(siteUrl)
    || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  // A wrong key stops new production sales (canSellFrom), never the events of money already paid.
  const privateKey = env.WOMPI_PRIVATE_KEY?.startsWith(`prv_${environment}_`) ? env.WOMPI_PRIVATE_KEY : null;
  const apiUrl = environment === 'prod' ? 'https://production.wompi.co/v1' : 'https://sandbox.wompi.co/v1';
  return { publicKey, privateKey, integrity, events, siteUrl, apiUrl, environment };
}

/**
 * Real payments need the private key: Wompi documents it as the only way to read a transaction, and
 * a sale that cannot be confirmed must not start. They also only return to an https address; the
 * sandbox may use a local http one. Asked only where a payment link is made: events about money
 * already paid are recorded either way.
 */
export const canSellFrom = (config: Config) =>
  config.environment !== 'prod' || (config.privateKey !== null && config.siteUrl.startsWith('https://'));

export const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });

/** The body as text, or null as soon as it passes the limit. */
export async function readBody(request: Request, limit: number): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
