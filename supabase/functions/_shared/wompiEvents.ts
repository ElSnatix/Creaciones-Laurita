import { isObject, json, readBody, readConfig, type Config, type Env, type Rpc } from './server.ts';
import { eventChecksum, timingSafeEqual } from './signature.ts';

export type EventDeps = {
  env: Env;
  rpc: Rpc;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  log: (message: string) => void;
  timeoutMs?: number;
};

const MAX_BODY = 64_000;
/** Safe to place in the API address. */
const TRANSACTION_ID = /^[A-Za-z0-9_-]{1,100}$/;

type Transaction = { id: string; status: string; reference: string; amount_in_cents: number; currency: string };

async function readTransaction(deps: EventDeps, { apiUrl, privateKey }: Config, id: string): Promise<Transaction> {
  const response = await deps.fetch(`${apiUrl}/transactions/${id}`, {
    signal: AbortSignal.timeout(deps.timeoutMs ?? 8000),
    redirect: 'error',
    headers: privateKey ? { authorization: `Bearer ${privateKey}` } : {},
  });
  if (!response.ok) throw new Error(`${response.status}`);
  const { data } = await response.json();
  if (!isObject(data) || data.id !== id || typeof data.status !== 'string' || typeof data.reference !== 'string'
    || !Number.isSafeInteger(data.amount_in_cents) || typeof data.currency !== 'string') throw new Error('api shape');
  return data as Transaction;
}

/**
 * Answers 200 only when the event was handled or can safely be ignored: Wompi retries anything else.
 * The checksum proves the event is Wompi's but does not cover the reference, so only the
 * transaction read back from the API is applied.
 */
export async function handleWompiEvent(request: Request, deps: EventDeps): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const config = readConfig(deps.env);
  if (!config) {
    deps.log('wompi-events: configuration missing');
    return json(500, { error: 'not_configured' });
  }

  let id: string;
  try {
    const text = await readBody(request, MAX_BODY);
    if (text === null) return json(413, { error: 'invalid_event' });
    const event: unknown = JSON.parse(text);
    if (!isObject(event) || !isObject(event.signature) || typeof event.signature.checksum !== 'string')
      return json(400, { error: 'invalid_event' });
    const expected = await eventChecksum(event, config.events);
    if (!timingSafeEqual(expected, event.signature.checksum.toLowerCase()))
      return json(401, { error: 'invalid_checksum' });
    if (event.environment !== config.environment) return json(400, { error: 'wrong_environment' });
    if (event.event !== 'transaction.updated') return json(200, { result: 'ignored' });
    const transaction = isObject(event.data) ? event.data.transaction : null;
    if (!isObject(transaction) || typeof transaction.id !== 'string' || !TRANSACTION_ID.test(transaction.id))
      return json(400, { error: 'invalid_event' });
    id = transaction.id;
  } catch {
    return json(400, { error: 'invalid_event' });
  }

  let transaction: Transaction;
  try {
    transaction = await readTransaction(deps, config, id);
  } catch (failure) {
    // The status tells a refused key from an outage. Other messages are not logged.
    const status = failure instanceof Error && /^\d{3}$/.test(failure.message) ? ` (${failure.message})` : '';
    deps.log(`wompi-events: could not read transaction ${id}${status}`);
    return json(502, { error: 'transaction_unavailable' });
  }

  try {
    const { data, error } = await deps.rpc('apply_transaction', {
      p_id: transaction.id,
      p_status: transaction.status,
      p_reference: transaction.reference,
      p_amount_cents: transaction.amount_in_cents,
      p_currency: transaction.currency,
    });
    if (error) throw new Error('database');
    if (data === 'flagged' || data === 'unknown_reference') deps.log(`wompi-events: ${data} transaction ${id}`);
    return json(200, { result: data });
  } catch {
    deps.log(`wompi-events: could not apply transaction ${id}`);
    return json(500, { error: 'server_error' });
  }
}
