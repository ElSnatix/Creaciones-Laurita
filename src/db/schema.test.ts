// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, expect, test } from 'vitest';
import migration from '../../supabase/migrations/0001_catalog_and_accounts.sql?raw';
import colors from '../../supabase/migrations/0002_colors_and_variants.sql?raw';
import seed from '../../supabase/seed.sql?raw';
import { SAMPLE_PRODUCTS } from '../lib/catalog';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const C = '00000000-0000-4000-8000-00000000000c';

/** The parts of a Supabase project the migration relies on, including its permissive default grants. */
const STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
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
  await rows('select * from product_colors order by product_id, name'),
  await rows('select * from product_variants order by product_id, color, size'),
  await rows('select * from favorites order by user_id, product_id'),
  await rows('select * from bag_items order by user_id, product_id, color, size'),
];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  await db.exec(migration);
  await db.exec(colors);
  await db.exec(seed);
  await db.exec(`
    insert into auth.users values ('${A}'), ('${B}'), ('${C}');
    insert into products (id, name, category, audience, price_cop, active)
      values ('oculto', 'Oculto', 'Vestidos', 'Niña', 1000, false);
    insert into product_colors (product_id, name, swatch, image, image_alt) values ('oculto', 'Rojo', '#cf1f34', '/x.jpg', 'x');
    insert into product_variants values ('oculto', 'Rojo', '8', 3);
    insert into favorites values ('${B}', 'vestido-globos');
    insert into bag_items values ('${B}', 'vestido-globos', 'Rojo', '8', 2);
  `);
}, 60_000);
afterAll(async () => {
  await db.close();
});

test('every table has row-level security enabled', async () => {
  expect(await rows("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relrowsecurity order by 1"))
    .toEqual(['bag_items', 'favorites', 'product_colors', 'product_variants', 'products'].map((relname) => ({ relname })));
});

/** The catalogue as the database holds it, shaped like the client's. */
async function catalogue(from: PGlite) {
  const all = async (sql: string) => (await from.query<Record<string, unknown>>(sql)).rows;
  const products = await all('select * from products where active order by sort_order');
  const colorRows = await all('select * from product_colors order by sort_order, name');
  const variants = await all('select * from product_variants');
  return products.map((p) => ({
    id: p.id, name: p.name, category: p.category, audience: p.audience, price: p.price_cop,
    colors: colorRows.filter((c) => c.product_id === p.id).map((c) => ({
      name: c.name, swatch: c.swatch, image: c.image, imageAlt: c.image_alt, isSample: c.image_is_sample,
      stock: Object.fromEntries(variants.filter((v) => v.product_id === p.id && v.color === c.name).map((v) => [v.size, v.stock])),
    })),
  }));
}

test('the seed matches the example catalogue and can run again', async () => {
  expect(await catalogue(db)).toEqual(SAMPLE_PRODUCTS);
  const before = await snapshot();
  await db.exec(seed);
  expect(await snapshot()).toEqual(before);
});

test('0002 and the new seed upgrade a project that already has 0001 and data', async () => {
  const old = new PGlite();
  await old.exec(STUB);
  await old.exec(migration);
  await old.exec(`insert into auth.users values ('${A}')`);
  for (const [i, p] of SAMPLE_PRODUCTS.entries())
    await old.query(
      `insert into products (id, name, category, audience, color, price_cop, image, image_alt, sort_order)
        values ($1, $2, $3, $4, 'Rojo', $5, '/old.jpg', 'old', $6)`,
      [p.id, p.name, p.category, p.audience, p.price, i + 1],
    );
  await old.exec(`insert into product_sizes values ('vestido-globos', 8, 5);
    insert into favorites values ('${A}', 'vestido-globos');
    insert into bag_items values ('${A}', 'vestido-globos', 8, 2);`);
  await old.exec(colors);
  await old.exec(seed);
  expect(await catalogue(old)).toEqual(SAMPLE_PRODUCTS);
  expect((await old.query('select product_id from favorites')).rows).toEqual([{ product_id: 'vestido-globos' }]);
  expect((await old.query('select * from bag_items')).rows).toEqual([]);
  expect((await old.query("select to_regclass('public.product_sizes') as gone")).rows).toEqual([{ gone: null }]);
  await old.close();
}, 60_000);

test('anon and authenticated read only active products, their colors and stock', async () => {
  for (const run of [anon, userA]) {
    expect((await run('select id from products')).rows).toHaveLength(5);
    expect((await run("select * from products where id = 'oculto'")).rows).toEqual([]);
    for (const table of ['product_colors', 'product_variants'])
      expect((await run(`select * from ${table} where product_id = 'oculto'`)).rows).toEqual([]);
    expect((await run('select * from product_colors')).rows).toHaveLength(12);
    expect((await run('select * from product_variants')).rows).toHaveLength(76);
  }
});

test('nobody can write the catalogue, stock or prices from the client', async () => {
  const before = await snapshot();
  for (const run of [anon, userA]) {
    for (const sql of [
      "insert into products (id, name, category, audience, price_cop) values ('z', 'z', 'Vestidos', 'Niña', 1)",
      'update products set price_cop = 1',
      'update products set active = true',
      'delete from products',
      "insert into product_colors (product_id, name, swatch, image, image_alt) values ('vestido-globos', 'Verde', '#00ff00', 'z', 'z')",
      "update product_colors set image = 'z'",
      'delete from product_colors',
      'truncate product_colors cascade',
      "insert into product_variants values ('vestido-globos', 'Rojo', '8', 9)",
      'update product_variants set stock = 999',
      'delete from product_variants',
      'truncate product_variants cascade',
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
    `insert into bag_items values ('${A}', 'vestido-globos', 'Rojo', '8', 1)`,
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
  await userA(`insert into bag_items values ('${A}', 'conjunto-denim', 'Azul', '8', 1)`);
  await userA(`insert into bag_items values ('${A}', 'conjunto-denim', 'Azul', '8', 3)
    on conflict (user_id, product_id, color, size) do update set quantity = excluded.quantity`);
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
  await expect(userA(`insert into bag_items values ('${B}', 'conjunto-denim', 'Azul', '8', 1)`)).rejects.toThrow(/row-level security/);
  await expect(userA(`insert into bag_items values ('${B}', 'vestido-globos', 'Rojo', '8', 9)
    on conflict (user_id, product_id, color, size) do update set quantity = excluded.quantity`)).rejects.toThrow(/row-level security/);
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
  const bag = (size: string, quantity: number, color = 'Rojo') =>
    userA(`insert into bag_items values ('${A}', 'vestido-globos', '${color}', '${size}', ${quantity})`);
  await expect(bag('8', 0)).rejects.toThrow(/check constraint/);
  await expect(bag('8', 11)).rejects.toThrow(/check constraint/);
  await expect(bag('0-6 meses', 1)).rejects.toThrow(/foreign key/);
  await expect(bag('3', 1)).rejects.toThrow(/foreign key/);
  await expect(bag('8', 1, 'Verde')).rejects.toThrow(/foreign key/);
  await expect(userB('update bag_items set quantity = 11')).rejects.toThrow(/check constraint/);
  for (const sql of [
    "insert into product_variants values ('vestido-globos', 'Rojo', '3', 1)",
    "insert into product_variants values ('vestido-globos', 'Rojo', '18', 1)",
    'update product_variants set stock = -1',
    "update product_colors set name = '  ' where product_id = 'vestido-globos' and name = 'Rojo'",
    "update product_colors set name = ' Rojo ' where product_id = 'vestido-globos' and name = 'Rojo'",
    `update product_colors set name = '${'a'.repeat(41)}' where product_id = 'vestido-globos' and name = 'Rojo'`,
    "update product_colors set swatch = 'red'",
    "update product_colors set image = ' '",
    'update products set price_cop = 0',
    "update products set category = 'Zapatos'",
    "update products set audience = 'Adulto'",
    "insert into products (id, name, category, audience, price_cop) values ('No Slug', 'z', 'Vestidos', 'Niña', 1)",
  ])
    await expect(db.query(sql)).rejects.toThrow(/check constraint/);
  expect(await snapshot()).toEqual(before);
});

test('a size must fit the product, also when the product changes', async () => {
  const before = await snapshot();
  for (const sql of [
    // Bebé takes month sizes only, Niña and Conjuntos number sizes only.
    "insert into product_variants values ('vestido-elefantita', 'Rojo', '8', 1)",
    "insert into product_variants values ('vestido-globos', 'Rojo', '0-6 meses', 1)",
    "update product_variants set size = '6-12 meses' where product_id = 'vestido-globos' and color = 'Rojo' and size = '4'",
    "update product_variants set product_id = 'vestido-elefantita' where product_id = 'vestido-globos' and color = 'Rojo'",
    "update products set audience = 'Bebé' where id = 'vestido-globos'",
    "update products set audience = 'Niña' where id = 'vestido-elefantita'",
    "update products set category = 'Conjuntos' where id = 'vestido-elefantita'",
  ])
    await expect(db.query(sql)).rejects.toThrow(/does not fit/);
  expect(await snapshot()).toEqual(before);
  await db.exec("insert into products (id, name, category, audience, price_cop, active) values ('nuevo', 'n', 'Conjuntos', 'Bebé', 1, false)");
  await db.exec("insert into product_colors (product_id, name, swatch, image, image_alt) values ('nuevo', 'Azul claro', '#AABBCC', '/x.jpg', 'x')");
  for (const size of ['8', '0-6 meses'])
    await expect(db.query(`insert into product_variants values ('nuevo', 'Azul claro', '${size}', 1)`)).rejects.toThrow(/does not fit/);
  // A change the existing sizes fit is accepted, and renaming a color carries its stock.
  await db.exec("update products set category = 'Vestidos' where id = 'nuevo'");
  await db.exec("insert into product_variants values ('nuevo', 'Azul claro', '0-6 meses', 1)");
  await db.exec("update product_colors set name = 'Celeste' where product_id = 'nuevo'");
  expect(await rows("select color from product_variants where product_id = 'nuevo'")).toEqual([{ color: 'Celeste' }]);
  await db.exec("delete from products where id = 'nuevo'");
  expect(await snapshot()).toEqual(before);
  for (const role of ['anon', 'authenticated'])
    expect(await rows(`select proname from pg_proc where pronamespace = 'public'::regnamespace
      and has_function_privilege('${role}', oid, 'execute')`)).toEqual([]);
});

test("deleting an account removes its saved rows", async () => {
  await db.exec(`delete from auth.users where id = '${B}'`);
  expect(await rows('select * from favorites')).toEqual([]);
  expect(await rows('select * from bag_items')).toEqual([]);
});
