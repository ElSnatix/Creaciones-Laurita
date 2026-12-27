/** Wompi signatures with Web Crypto. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export type Signed = { reference: string; amountCents: number; currency: string; expirationTime?: string };

/** Web Checkout integrity: reference, amount, currency, expiration when present, integrity value. */
export const integritySignature = (p: Signed, integrity: string) =>
  sha256Hex(`${p.reference}${p.amountCents}${p.currency}${p.expirationTime ?? ''}${integrity}`);

const FORBIDDEN = ['__proto__', 'prototype', 'constructor'];

/** The value a signature property names inside `data`; only own values of plain objects. */
function valueAt(data: unknown, path: string): string {
  let value = data;
  for (const part of path.split('.')) {
    if (!part || FORBIDDEN.includes(part) || typeof value !== 'object' || value === null || Array.isArray(value)
      || !Object.hasOwn(value, part)) throw new Error('bad property');
    value = (value as Record<string, unknown>)[part];
  }
  if (!['string', 'number', 'boolean'].includes(typeof value)) throw new Error('bad property');
  return String(value);
}

type SignedEvent = { data?: unknown; signature?: { properties?: unknown }; timestamp?: unknown };

/** The checksum the event should carry. Throws when the event is not shaped as Wompi documents. */
export async function eventChecksum(event: SignedEvent, events: string): Promise<string> {
  const properties = event.signature?.properties;
  if (!Array.isArray(properties) || !properties.length || properties.length > 20
    || !properties.every((p) => typeof p === 'string')) throw new Error('bad properties');
  if (!Number.isSafeInteger(event.timestamp)) throw new Error('bad timestamp');
  const values = properties.map((path) => valueAt(event.data, path as string)).join('');
  return sha256Hex(`${values}${event.timestamp}${events}`);
}

/** Takes the same time wherever two equally long values differ. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let different = 0;
  for (let i = 0; i < a.length; i++) different |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return different === 0;
}
