-- Catalogue, favorites and bag. Orders, buyers and payments arrive in a later migration.

-- Supabase grants every new table in public to the client roles. Turn that off, so
-- each table (here and in later migrations) gets only the grants written for it.
alter default privileges in schema public revoke all on tables from public, anon, authenticated;

create table public.products (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (btrim(name) <> ''),
  category text not null check (category in ('Vestidos', 'Conjuntos', 'Accesorios')),
  audience text not null check (audience in ('Bebé', 'Niña')),
  color text not null check (color in ('Rojo', 'Rosado', 'Gris', 'Azul')),
  price_cop integer not null check (price_cop > 0),
  image text not null check (btrim(image) <> ''),
  image_alt text not null,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table public.product_sizes (
  product_id text not null references public.products (id) on delete cascade,
  size smallint not null check (size in (0, 2, 4, 6, 8, 10, 12, 14, 16)),
  stock integer not null check (stock >= 0),
  primary key (product_id, size)
);

create table public.favorites (
  user_id uuid not null references auth.users (id) on delete cascade,
  product_id text not null references public.products (id) on delete cascade,
  primary key (user_id, product_id)
);

create table public.bag_items (
  user_id uuid not null references auth.users (id) on delete cascade,
  product_id text not null,
  size smallint not null,
  quantity integer not null check (quantity between 1 and 10),
  primary key (user_id, product_id, size),
  foreign key (product_id, size) references public.product_sizes (product_id, size) on delete cascade
);

alter table public.products enable row level security;
alter table public.product_sizes enable row level security;
alter table public.favorites enable row level security;
alter table public.bag_items enable row level security;

revoke all on public.products, public.product_sizes, public.favorites, public.bag_items
  from public, anon, authenticated;
grant select on public.products, public.product_sizes to anon, authenticated;
grant select, insert, update, delete on public.favorites, public.bag_items to authenticated;

create policy "active products are public" on public.products
  for select to anon, authenticated
  using (active);

create policy "sizes of active products are public" on public.product_sizes
  for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id and p.active));

create policy "own favorites" on public.favorites
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "own bag" on public.bag_items
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
