import { MAX_LINES, buyerErrors, cleanBuyer, isEmail, type Buyer } from './checkout.ts';
import { canSellFrom, isObject, json, readBody, readConfig, type Config, type Env, type Rpc, type RpcError } from './server.ts';
import { integritySignature } from './signature.ts';

export type CreateOrderDeps = {
  env: Env;
  rpc: Rpc;
  /** The user a verified access token belongs to, or null. */
  userId: (token: string) => Promise<string | null>;
  log: (message: string) => void;
};

const MAX_BODY = 16_000;
/** The packaged app's own origins, besides the configured ones. */
const APP_ORIGINS = ['https://localhost', 'capacitor://localhost'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Refusals of the database that the shopper can be told about. */
const REFUSALS: Record<string, number> = {
  invalid_buyer: 400,
  invalid_lines: 400,
  order_not_found: 404,
  insufficient_stock: 409,
  shipping_not_configured: 409,
  nothing_to_pay: 409,
  idempotency_conflict: 409,
  already_paid: 409,
  order_expired: 409,
  not_payable: 409,
  too_many_attempts: 429,
  too_many_open_orders: 429,
};

const hasOnly = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).length === keys.length && keys.every((k) => Object.hasOwn(value, k));

type Line = { productId: string; color: string; size: string; quantity: number };
type Request_ = { retry: { code: string; email: string } } | { key: string; buyer: Buyer; lines: Line[] };

const text = (value: unknown, max: number) => typeof value === 'string' && value.length >= 1 && value.length <= max;

const BUYER_TEXT = ['name', 'email', 'phone', 'department', 'city', 'address', 'details'];

/** Exactly the expected fields and types; anything else is rejected. */
function parse(body: unknown): Request_ | null {
  if (!isObject(body)) return null;
  if (hasOnly(body, ['code', 'email'])) {
    const { code, email } = body;
    if (typeof code !== 'string' || !/^[0-9A-F]{16}$/i.test(code.trim())) return null;
    if (typeof email !== 'string' || !isEmail(email.trim())) return null;
    return { retry: { code: code.trim(), email: email.trim() } };
  }
  if (!hasOnly(body, ['idempotencyKey', 'buyer', 'lines'])) return null;
  const { idempotencyKey: key, buyer, lines } = body;
  if (typeof key !== 'string' || !UUID.test(key)) return null;
  if (!isObject(buyer) || !hasOnly(buyer, [...BUYER_TEXT, 'acceptPolicy'])) return null;
  if (!BUYER_TEXT.every((f) => typeof buyer[f] === 'string')) return null;
  if (Object.keys(buyerErrors(buyer as Buyer)).length) return null;
  const valid = (line: unknown) =>
    isObject(line) && hasOnly(line, ['productId', 'color', 'size', 'quantity'])
    && text(line.productId, 100) && text(line.color, 40) && text(line.size, 20)
    && Number.isInteger(line.quantity)
    && (line.quantity as number) >= 1 && (line.quantity as number) <= 10;
  if (!Array.isArray(lines) || !lines.length || lines.length > MAX_LINES || !lines.every(valid)) return null;
  return { key, buyer: cleanBuyer(buyer as Buyer), lines: lines as Line[] };
}

type Attempt = {
  code: string; reference: string; amount_cents: number; currency: string; expires_at: string; total_cop: number;
};

/** Wompi's firewall answers 403 to any link whose return address is a local one. */
const LOCAL_SITE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/;

/** Wompi Web Checkout link. No buyer data goes in it. */
async function checkoutUrl(config: Config, attempt: Attempt): Promise<string> {
  const signature = await integritySignature(
    {
      reference: attempt.reference,
      amountCents: attempt.amount_cents,
      currency: attempt.currency,
      expirationTime: attempt.expires_at,
    },
    config.integrity,
  );
  const query = new URLSearchParams({
    'public-key': config.publicKey,
    currency: attempt.currency,
    'amount-in-cents': String(attempt.amount_cents),
    reference: attempt.reference,
    'signature:integrity': signature,
    'expiration-time': attempt.expires_at,
  });
  // Optional for Wompi: without it the shopper stays on Wompi's own result page.
  if (!LOCAL_SITE.test(config.siteUrl)) query.set('redirect-url', `${config.siteUrl}/pedido/${attempt.code}`);
  return `https://checkout.wompi.co/p/?${query}`;
}

/**
 * Whether a bearer value claims to be a signed-in user's token (guests send the public key). Read
 * without verification, only to decide what to log.
 */
function claimsUser(token: string): boolean {
  try {
    return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'authenticated';
  } catch {
    return false;
  }
}

class Refusal extends Error {
  constructor(readonly error: RpcError) {
    super('refused');
  }
}

export async function handleCreateOrder(request: Request, deps: CreateOrderDeps): Promise<Response> {
  const configured = (deps.env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim().replace(/\/+$/, ''));
  const origin = request.headers.get('origin');
  if (origin !== null && ![...configured.filter(Boolean), ...APP_ORIGINS].includes(origin))
    return json(403, { error: 'origin_not_allowed' });
  const cors: Record<string, string> = origin
    ? {
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
        vary: 'Origin',
      }
    : {};
  const reply = (status: number, body: unknown) => json(status, body, cors);

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
  const config = readConfig(deps.env);
  if (!config || !canSellFrom(config)) {
    deps.log('create-order: configuration missing');
    return reply(500, { error: 'not_configured' });
  }
  if (!request.headers.get('content-type')?.startsWith('application/json'))
    return reply(415, { error: 'invalid_request' });

  try {
    const text = await readBody(request, MAX_BODY);
    if (text === null) return reply(413, { error: 'invalid_request' });
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return reply(400, { error: 'invalid_request' });
    }
    const input = parse(body);
    if (!input) return reply(400, { error: 'invalid_request' });

    const call = async <T>(name: string, args: Record<string, unknown>) => {
      const { data, error } = await deps.rpc(name, args);
      if (error) throw new Refusal(error);
      return data as T;
    };
    let code: string;
    let email: string;
    if ('retry' in input) ({ code, email } = input.retry);
    else {
      const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
      // The user comes only from a verified token. Anyone else buys as a guest.
      const user = token ? await deps.userId(token).catch(() => null) : null;
      if (!user && token && claimsUser(token)) deps.log('create-order: signed-in token check failed');
      const created = await call<{ code: string }>('create_order', {
        p_key: input.key,
        p_user: user,
        p_buyer: input.buyer,
        p_lines: input.lines,
      });
      code = created.code;
      email = input.buyer.email;
    }
    const attempt = await call<Attempt>('create_payment_attempt', { p_code: code, p_email: email });
    return reply(200, {
      code: attempt.code,
      checkoutUrl: await checkoutUrl(config, attempt),
      totalCop: attempt.total_cop,
    });
  } catch (failure) {
    const error = failure instanceof Refusal ? failure.error : null;
    if (error && Object.hasOwn(REFUSALS, error.message)) {
      const lines = error.message === 'insufficient_stock' && error.details ? JSON.parse(error.details) : undefined;
      return reply(REFUSALS[error.message], { error: error.message, lines });
    }
    // Only the database error class: its message can quote buyer data.
    deps.log(`create-order failed ${error?.code ?? ''}`.trim());
    return reply(500, { error: 'server_error' });
  }
}
