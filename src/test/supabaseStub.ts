import type { PGlite } from '@electric-sql/pglite';

/** The parts of a Supabase project the migrations rely on, including its permissive default grants. */
export const STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export type Role = 'anon' | 'authenticated' | 'service_role';

export async function as(db: PGlite, role: Role, uid: string, sql: string, params: unknown[] = []) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
  await db.exec(`set role ${role}`);
  try {
    return await db.query<Record<string, unknown>>(sql, params);
  } finally {
    await db.exec('reset role');
  }
}

/** Calls a function the way PostgREST does for the service role: by named arguments. */
export const serviceRpc = (db: PGlite) => async (name: string, args: Record<string, unknown>) => {
  const names = Object.keys(args);
  const list = names.map((n, i) => `${n} => $${i + 1}`).join(', ');
  const values = names.map((n) => (args[n] !== null && typeof args[n] === 'object' ? JSON.stringify(args[n]) : args[n]));
  try {
    const result = await as(db, 'service_role', '', `select public.${name}(${list}) as result`, values);
    return { data: result.rows[0].result, error: null };
  } catch (e) {
    const { message, detail, code } = e as { message: string; detail?: string; code?: string };
    return { data: null, error: { message, details: detail, code } };
  }
};
