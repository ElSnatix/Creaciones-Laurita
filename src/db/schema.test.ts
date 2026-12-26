// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, test } from 'vitest';
import migration from '../../supabase/migrations/0001_catalog_and_accounts.sql?raw';
import seed from '../../supabase/seed.sql?raw';
import { SAMPLE_PRODUCTS } from '../lib/catalog';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

/** The parts of a Supabase project the migration relies on, including its permissive default grants. */
const STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
`;

let db: PGlite;

async function as(role: 'anon' | 'authenticated', uid: string, sql: string) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
  await db.exec(`set role ${role}`);
  try {
    return await db.query<Record<string, unknown>>(sql);
  } finally {
    await db.exec('reset role');
  }
}
const anon = (sql: string) => as('anon', '', sql);
const userA = (sql: string) => as('authenticated', A, sql);
const userB = (sql: string) => as('authenticated', B, sql);
const rows = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows;
const snapshot = async () => [
  await rows('select * from products order by id'),
  await rows('select * from product_sizes order by product_id, size'),
  await rows('select * from favorites order by user_id, product_id'),
  await rows('select * from bag_items order by user_id, product_id, size'),
];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(migration);
  await db.exec(seed);
  await db.exec(`
    insert into auth.users values ('${A}'), ('${B}'), ('${C}');
    insert into products (id, name, category, audience, color, price_cop, image, image_alt, active)
      values ('oculto', 'Oculto', 'Vestidos', 'Niña', 'Rojo', 1000, '/x.jpg', 'x', false);
    insert into product_sizes values ('oculto', 8, 3);
    insert into favorites values ('${B}', 'vestido-globos');
    insert into bag_items values ('${B}', 'vestido-globos', 8, 2);
  `);
}, 60_000);
afterAll(async () => {
  await db.close();
});

test('every table has row-level security enabled', async () => {
  expect(await rows("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relrowsecurity order by 1"))
    .toEqual(['bag_items', 'favorites', 'product_sizes', 'products'].map((relname) => ({ relname })));
});

test('the seed matches the example catalogue', async () => {
  const products = await rows('select * from products where active order by sort_order');
  const sizes = await rows('select * from product_sizes');
  expect(
    products.map((p) => ({
      id: p.id, name: p.name, category: p.category, audience: p.audience, color: p.color,
      price: p.price_cop, image: p.image, imageAlt: p.image_alt,
      stock: Object.fromEntries(sizes.filter((s) => s.product_id === p.id).map((s) => [s.size, s.stock])),
    })),
  ).toEqual(SAMPLE_PRODUCTS);
});

test('anon and authenticated read only active products and their sizes', async () => {
  for (const run of [anon, userA]) {
    expect((await run('select id from products')).rows).toHaveLength(5);
    expect((await run("select * from products where id = 'oculto'")).rows).toEqual([]);
    expect((await run("select * from product_sizes where product_id = 'oculto'")).rows).toEqual([]);
    expect((await run('select * from product_sizes')).rows).toHaveLength(23);
  }
});

test('nobody can write the catalogue, stock or prices from the client', async () => {
  const before = await snapshot();
  for (const run of [anon, userA]) {
    for (const sql of [
      "insert into products (id, name, category, audience, color, price_cop, image, image_alt) values ('z', 'z', 'Vestidos', 'Niña', 'Rojo', 1, 'z', 'z')",
      'update products set price_cop = 1',
      'update products set active = true',
      'delete from products',
      "insert into product_sizes values ('vestido-globos', 0, 9)",
      'update product_sizes set stock = 999',
      'delete from product_sizes',
      'truncate products cascade',
    ])
      await expect(run(sql)).rejects.toThrow(/permission denied/);
  }
  expect(await snapshot()).toEqual(before);
});

test('anon cannot read or write favorites or bags', async () => {
  const before = await snapshot();
  for (const sql of [
    'select * from favorites',
    'select * from bag_items',
    `insert into favorites values ('${A}', 'vestido-globos')`,
    `insert into bag_items values ('${A}', 'vestido-globos', 8, 1)`,
    'update bag_items set quantity = 5',
    'delete from favorites',
    'delete from bag_items',
    'truncate favorites',
  ])
    await expect(anon(sql)).rejects.toThrow(/permission denied/);
  expect(await snapshot()).toEqual(before);
});

test('a user manages their own rows', async () => {
  await userA(`insert into favorites values ('${A}', 'conjunto-denim')`);
  await userA(`insert into bag_items values ('${A}', 'conjunto-denim', 8, 1)`);
  await userA(`insert into bag_items values ('${A}', 'conjunto-denim', 8, 3)
    on conflict (user_id, product_id, size) do update set quantity = excluded.quantity`);
  expect((await userA('select product_id, quantity from bag_items')).rows).toEqual([{ product_id: 'conjunto-denim', quantity: 3 }]);
  expect((await userA('select product_id from favorites')).rows).toEqual([{ product_id: 'conjunto-denim' }]);
  await userA('delete from favorites');
  await userA('delete from bag_items');
  expect((await userA('select * from bag_items')).rows).toEqual([]);
});

test("user A cannot read, insert for, update, delete or take over user B's rows", async () => {
  const before = await snapshot();
  expect((await userA('select * from favorites')).rows).toEqual([]);
  expect((await userA('select * from bag_items')).rows).toEqual([]);
  expect((await userA(`update bag_items set quantity = 9 where user_id = '${B}'`)).affectedRows).toBe(0);
  expect((await userA(`update favorites set product_id = 'conjunto-denim' where user_id = '${B}'`)).affectedRows).toBe(0);
  expect((await userA(`update bag_items set user_id = '${A}'`)).affectedRows).toBe(0);
  expect((await userA('delete from favorites')).affectedRows).toBe(0);
  expect((await userA('delete from bag_items')).affectedRows).toBe(0);
  await expect(userA(`insert into favorites values ('${B}', 'conjunto-denim')`)).rejects.toThrow(/row-level security/);
  await expect(userA(`insert into bag_items values ('${B}', 'conjunto-denim', 8, 1)`)).rejects.toThrow(/row-level security/);
  await expect(userA(`insert into bag_items values ('${B}', 'vestido-globos', 8, 9)
    on conflict (user_id, product_id, size) do update set quantity = excluded.quantity`)).rejects.toThrow(/row-level security/);
  expect(await snapshot()).toEqual(before);
});

test('a user cannot give their own rows to someone else', async () => {
  await userB(`insert into favorites values ('${B}', 'conjunto-denim')`);
  const before = await snapshot();
  await expect(userB(`update favorites set user_id = '${C}'`)).rejects.toThrow(/row-level security/);
  await expect(userB(`update bag_items set user_id = '${C}'`)).rejects.toThrow(/row-level security/);
  expect(await snapshot()).toEqual(before);
});

test('invalid sizes, quantities and catalogue values are rejected and leave data unchanged', async () => {
  const before = await snapshot();
  const bag = (size: number, quantity: number) => userA(`insert into bag_items values ('${A}', 'vestido-globos', ${size}, ${quantity})`);
  await expect(bag(8, 0)).rejects.toThrow(/check constraint/);
  await expect(bag(8, 11)).rejects.toThrow(/check constraint/);
  await expect(bag(0, 1)).rejects.toThrow(/foreign key/);
  await expect(bag(3, 1)).rejects.toThrow(/foreign key/);
  await expect(userB('update bag_items set quantity = 11')).rejects.toThrow(/check constraint/);
  for (const sql of [
    "insert into product_sizes values ('vestido-globos', 3, 1)",
    "insert into product_sizes values ('vestido-globos', 18, 1)",
    'update product_sizes set stock = -1',
    'update products set price_cop = 0',
    "update products set category = 'Zapatos'",
    "update products set audience = 'Adulto'",
    "update products set color = 'Verde'",
    "insert into products (id, name, category, audience, color, price_cop, image, image_alt) values ('No Slug', 'z', 'Vestidos', 'Niña', 'Rojo', 1, 'z', 'z')",
  ])
    await expect(db.query(sql)).rejects.toThrow(/check constraint/);
  expect(await snapshot()).toEqual(before);
});

test("deleting an account removes its saved rows", async () => {
  await db.exec(`delete from auth.users where id = '${B}'`);
  expect(await rows('select * from favorites')).toEqual([]);
  expect(await rows('select * from bag_items')).toEqual([]);
});
