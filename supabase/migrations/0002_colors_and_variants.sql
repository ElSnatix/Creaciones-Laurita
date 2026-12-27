-- Colors per reference, and stock per product, color and size. They replace product_sizes and the
-- single color and photo of 0001. Only example data is deleted: the example stock and saved bags.
-- Products and favorites stay; supabase/seed.sql fills the new tables.

drop table public.bag_items;
drop table public.product_sizes;
alter table public.products drop column color, drop column image, drop column image_alt;

-- Color names are free: each reference has its own, and they may repeat across references.
create table public.product_colors (
  product_id text not null references public.products (id) on delete cascade,
  name text not null
    check (name ~ '^[^[:space:]]([^[:cntrl:]]*[^[:space:]])?$' and char_length(name) <= 40),
  swatch text not null check (swatch ~ '^#[0-9a-fA-F]{6}$'),
  image text not null check (btrim(image) <> ''),
  image_alt text not null,
  -- A placeholder picture: the store says the real photo is on its way.
  image_is_sample boolean not null default false,
  sort_order integer not null default 0,
  primary key (product_id, name)
);

-- The inventory: one row per dress, color and size.
create table public.product_variants (
  product_id text not null,
  color text not null,
  size text not null check (size in ('0-6 meses', '6-12 meses', '12-18 meses', '18-24 meses', '24-36 meses',
    '4', '6', '8', '10', '12', '14', '16')),
  stock integer not null check (stock >= 0),
  primary key (product_id, color, size),
  foreign key (product_id, color) references public.product_colors (product_id, name)
    on update cascade on delete cascade
);

-- 'Bebé' takes only the month sizes; 'Niña' and the 'Conjuntos' category only the number sizes.
create function public.check_variant_size() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_audience text;
  v_category text;
begin
  -- Locked so the product cannot change under the new row.
  select audience, category into v_audience, v_category from public.products where id = new.product_id for share;
  if (v_audience = 'Bebé' and new.size not like '% meses')
    or ((v_audience = 'Niña' or v_category = 'Conjuntos') and new.size like '% meses') then
    raise exception using errcode = 'check_violation',
      message = format('size %s does not fit product %s', new.size, new.product_id);
  end if;
  return new;
end $$;
create trigger size_fits_product before insert or update of product_id, size on public.product_variants
  for each row execute function public.check_variant_size();

create function public.check_product_sizes() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.product_variants v where v.product_id = new.id
      and ((new.audience = 'Bebé' and v.size not like '% meses')
        or ((new.audience = 'Niña' or new.category = 'Conjuntos') and v.size like '% meses'))) then
    raise exception using errcode = 'check_violation',
      message = format('a size of product %s does not fit its new audience or category', new.id);
  end if;
  return new;
end $$;
create trigger sizes_fit_product before update of audience, category on public.products
  for each row execute function public.check_product_sizes();

revoke all on function public.check_variant_size(), public.check_product_sizes() from public, anon, authenticated, service_role;

create table public.bag_items (
  user_id uuid not null references auth.users (id) on delete cascade,
  product_id text not null,
  color text not null,
  size text not null,
  quantity integer not null check (quantity between 1 and 10),
  primary key (user_id, product_id, color, size),
  foreign key (product_id, color, size) references public.product_variants (product_id, color, size)
    on update cascade on delete cascade
);

alter table public.product_colors enable row level security;
alter table public.product_variants enable row level security;
alter table public.bag_items enable row level security;

revoke all on public.product_colors, public.product_variants, public.bag_items from public, anon, authenticated;
grant select on public.product_colors, public.product_variants to anon, authenticated;
grant select, insert, update, delete on public.bag_items to authenticated;

create policy "colors of active products are public" on public.product_colors
  for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id and p.active));

create policy "stock of active products is public" on public.product_variants
  for select to anon, authenticated
  using (exists (select 1 from public.products p where p.id = product_id and p.active));

create policy "own bag" on public.bag_items
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
