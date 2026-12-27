-- Orders, reserved stock and Wompi payments. Clients only read: everything is written by the
-- functions below, which only the server (service_role) can execute.

-- As in 0001 for tables: nothing is granted to client roles unless written here.
alter default privileges in schema public revoke all on sequences from public, anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;
-- Postgres grants EXECUTE to PUBLIC through a global default that the per-schema line above
-- cannot remove; only a default without "in schema" does.
alter default privileges revoke execute on functions from public;

-- One row, always. While the shipping cost is empty nothing can be ordered (the shop then
-- offers WhatsApp). The owner's flat rate is COP 20,000 per order.
create table public.store_settings (
  id boolean primary key default true check (id),
  shipping_cop integer check (shipping_cop >= 0)
);
insert into public.store_settings (id, shipping_cop) values (true, 20000);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  user_id uuid references auth.users (id) on delete set null,
  idempotency_key uuid not null unique,
  request_hash text not null,
  full_name text not null check (char_length(full_name) between 3 and 120 and full_name !~ '[[:cntrl:]]'),
  email text not null check (char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  phone text not null check (phone ~ '^(3[0-9]{9}|60[0-9]{8})$'),
  department text not null check (department in (
    'Amazonas', 'Antioquia', 'Arauca', 'Atlántico', 'Bogotá D.C.', 'Bolívar', 'Boyacá', 'Caldas', 'Caquetá',
    'Casanare', 'Cauca', 'Cesar', 'Chocó', 'Córdoba', 'Cundinamarca', 'Guainía', 'Guaviare', 'Huila',
    'La Guajira', 'Magdalena', 'Meta', 'Nariño', 'Norte de Santander', 'Putumayo', 'Quindío', 'Risaralda',
    'San Andrés y Providencia', 'Santander', 'Sucre', 'Tolima', 'Valle del Cauca', 'Vaupés', 'Vichada')),
  city text not null check (char_length(city) between 2 and 80 and city !~ '[[:cntrl:]]'),
  address text not null check (char_length(address) between 5 and 200 and address !~ '[[:cntrl:]]'),
  details text check (char_length(details) <= 300),
  policy_accepted_at timestamptz not null,
  -- Subtotal at list prices; the dress discount (S13) is taken off it; shipping is never discounted.
  subtotal_cop integer not null check (subtotal_cop > 0),
  discount_cop integer not null default 0 check (discount_cop between 0 and subtotal_cop),
  shipping_cop integer not null check (shipping_cop >= 0),
  total_cop integer not null check (total_cop > 0 and total_cop = subtotal_cop - discount_cop + shipping_cop),
  fulfilment_status text not null default 'new'
    check (fulfilment_status in ('new', 'preparing', 'shipped', 'delivered', 'cancelled')),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'paid', 'declined', 'voided')),
  stock_state text not null default 'reserved' check (stock_state in ('reserved', 'released', 'sold')),
  reserved_until timestamptz not null,
  paid_transaction_id text,
  needs_attention boolean not null default false,
  attention_reason text,
  carrier text check (char_length(carrier) <= 80),
  tracking_number text check (char_length(tracking_number) <= 80),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_user on public.orders (user_id);
create index orders_reserved on public.orders (reserved_until) where stock_state = 'reserved';

-- A snapshot: later catalogue changes never alter what was ordered.
create table public.order_items (
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id text not null,
  color text not null,
  size text not null,
  name text not null,
  quantity integer not null check (quantity between 1 and 10),
  list_price_cop integer not null check (list_price_cop > 0),
  -- What is charged per unit: the list price, less the dress discount, never below zero.
  unit_price_cop integer not null check (unit_price_cop between 0 and list_price_cop),
  primary key (order_id, product_id, color, size)
);

create table public.payment_attempts (
  reference text primary key,
  order_id uuid not null references public.orders (id) on delete cascade,
  number integer not null,
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null check (currency = 'COP'),
  expires_at timestamptz not null,
  status text check (status in ('PENDING', 'APPROVED', 'DECLINED', 'VOIDED', 'ERROR')),
  transaction_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (order_id, number)
);

alter table public.store_settings enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payment_attempts enable row level security;

revoke all on public.store_settings, public.orders, public.order_items, public.payment_attempts
  from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
grant select on public.store_settings to anon, authenticated;
-- Internal columns (flags, idempotency, transaction) are not readable by the buyer.
grant select (id, code, user_id, full_name, email, phone, department, city, address, details, policy_accepted_at,
  subtotal_cop, discount_cop, shipping_cop, total_cop, fulfilment_status, payment_status, stock_state, reserved_until,
  carrier, tracking_number, created_at, updated_at) on public.orders to authenticated;
grant select on public.order_items to authenticated;

create policy "shipping cost is public" on public.store_settings
  for select to anon, authenticated
  using (true);

create policy "own orders" on public.orders
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy "own order items" on public.order_items
  for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())));

create function public.keep_store_settings() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'store_settings must keep its row';
end $$;
create trigger keep_row before delete on public.store_settings
  for each row execute function public.keep_store_settings();
create trigger keep_table before truncate on public.store_settings
  for each statement execute function public.keep_store_settings();

-- Orders name their color and size. Renaming or deleting one while an unpaid order holds its stock
-- would lose those units, so it is refused; changes to colors and products cascade here too.
create function public.keep_reserved_variant() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (tg_op = 'DELETE' or (new.product_id, new.color, new.size) is distinct from (old.product_id, old.color, old.size))
    and exists (select 1 from public.order_items i join public.orders o on o.id = i.order_id
      where i.product_id = old.product_id and i.color = old.color and i.size = old.size
        and o.stock_state = 'reserved' and o.payment_status <> 'paid') then
    raise exception '% % % has an open order: wait until it is paid or expires', old.product_id, old.color, old.size;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger keep_reserved before update or delete on public.product_variants
  for each row execute function public.keep_reserved_variant();

create function public.flag_order(p_order uuid, p_reason text) returns void
language sql security definer set search_path = '' as $$
  update public.orders set
    needs_attention = true,
    attention_reason = case
      when attention_reason is null then p_reason
      when position(p_reason in attention_reason) > 0 then attention_reason
      else attention_reason || ' | ' || p_reason
    end,
    updated_at = now()
  where id = p_order;
$$;

/* Lock order everywhere: order rows first, then variant rows sorted by product, color and size. */

/** Returns the stock of orders the caller has already locked, along with their variant rows. */
create function public.release_orders(p_orders uuid[]) returns void
language sql security definer set search_path = '' as $$
  update public.product_variants s set stock = s.stock + t.quantity
  from (
    select product_id, color, size, sum(quantity) as quantity
    from public.order_items where order_id = any (p_orders)
    group by product_id, color, size
  ) t
  where s.product_id = t.product_id and s.color = t.color and s.size = t.size;
  update public.orders set stock_state = 'released', updated_at = now() where id = any (p_orders);
$$;

create function public.release_expired_reservations() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_expired uuid[];
begin
  v_expired := array(
    select id from public.orders
    where stock_state = 'reserved' and payment_status <> 'paid' and reserved_until <= now()
    order by id for update skip locked);
  perform 1 from public.product_variants s
    where exists (select 1 from public.order_items i
      where i.order_id = any (v_expired) and i.product_id = s.product_id and i.color = s.color and i.size = s.size)
    order by s.product_id, s.color, s.size for update;
  perform public.release_orders(v_expired);
  return cardinality(v_expired);
end $$;

/** p_buyer: {name, email, phone, department, city, address, details, acceptPolicy}.
    p_lines: [{productId, color, size, quantity}]. Prices are never taken from the caller.
    Dress discount (S13): with 3 or more dress units in the order (any model or size), each dress
    unit costs 10,000 less, never below zero. Other categories neither count nor get it.
    src/lib/pricing.ts shows the same rule in the bag; src/db/orders.test.ts keeps them equal. */
create function public.create_order(p_key uuid, p_user uuid, p_buyer jsonb, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_name text; v_email text; v_phone text; v_department text; v_city text; v_address text; v_details text;
  v_line jsonb;
  v_lines jsonb;
  v_priced jsonb;
  v_short jsonb;
  v_hash text;
  v_existing record;
  v_shipping integer;
  v_subtotal integer;
  v_discount integer;
  v_dresses integer;
  v_lock bigint;
  v_expired uuid[];
  v_order uuid;
  v_random text;
  v_code text;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 20 then
    raise exception 'invalid_lines';
  end if;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_line) <> 'object'
      or jsonb_typeof(v_line -> 'productId') is distinct from 'string'
      or jsonb_typeof(v_line -> 'color') is distinct from 'string'
      or jsonb_typeof(v_line -> 'size') is distinct from 'string'
      or jsonb_typeof(v_line -> 'quantity') is distinct from 'number' then
      raise exception 'invalid_lines';
    end if;
    if (v_line ->> 'quantity')::numeric not in (1, 2, 3, 4, 5, 6, 7, 8, 9, 10)
      or (v_line ->> 'size') not in ('0-6 meses', '6-12 meses', '12-18 meses', '18-24 meses', '24-36 meses',
      '4', '6', '8', '10', '12', '14', '16') then
      raise exception 'invalid_lines';
    end if;
  end loop;
  -- Repeated product, color and size are one line.
  select jsonb_agg(jsonb_build_object('productId', m.product_id, 'color', m.color, 'size', m.size, 'quantity', m.quantity)
      order by m.product_id, m.color, m.size)
    into v_lines
    from (
      select e ->> 'productId' as product_id, e ->> 'color' as color, e ->> 'size' as size,
        sum((e ->> 'quantity')::numeric)::integer as quantity
      from jsonb_array_elements(p_lines) e
      group by 1, 2, 3
    ) m;
  if exists (select 1 from jsonb_array_elements(v_lines) l where (l ->> 'quantity')::integer > 10) then
    raise exception 'invalid_lines';
  end if;

  if p_key is null or p_buyer is null or jsonb_typeof(p_buyer) <> 'object'
    or p_buyer -> 'acceptPolicy' is distinct from 'true'::jsonb then
    raise exception 'invalid_buyer';
  end if;
  v_name := btrim(p_buyer ->> 'name');
  v_email := lower(btrim(p_buyer ->> 'email'));
  v_phone := p_buyer ->> 'phone';
  v_department := p_buyer ->> 'department';
  v_city := btrim(p_buyer ->> 'city');
  v_address := btrim(p_buyer ->> 'address');
  v_details := nullif(btrim(coalesce(p_buyer ->> 'details', '')), '');

  -- The same value with the same content is the same submission. With other content it is
  -- refused, so knowing the value alone never shows someone else's order.
  v_hash := encode(sha256(convert_to(
    jsonb_build_array(v_name, v_email, v_phone, v_department, v_city, v_address, v_details, v_lines)::text,
    'UTF8')), 'hex');
  perform pg_advisory_xact_lock(hashtextextended(p_key::text, 0));
  select code, request_hash into v_existing from public.orders where idempotency_key = p_key;
  if found then
    if v_existing.request_hash <> v_hash then
      raise exception 'idempotency_conflict';
    end if;
    return jsonb_build_object('code', v_existing.code);
  end if;

  select shipping_cop into v_shipping from public.store_settings;
  if v_shipping is null then
    raise exception 'shipping_not_configured';
  end if;

  -- At most 3 open unpaid reserved orders per email or phone, so free reservations cannot pile up.
  -- Submissions sharing either one wait for each other; the two locks are taken in one order.
  for v_lock in
    select h from unnest(array[hashtextextended('email:' || v_email, 0), hashtextextended('phone:' || v_phone, 0)]) h
    order by h
  loop
    perform pg_advisory_xact_lock(v_lock);
  end loop;
  if (select greatest(count(*) filter (where email = v_email), count(*) filter (where phone = v_phone))
      from public.orders
      where stock_state = 'reserved' and payment_status <> 'paid' and reserved_until > now()) >= 3 then
    raise exception 'too_many_open_orders';
  end if;

  -- Expired reservations are released first. Every variant row touched is locked in one sorted pass.
  v_expired := array(
    select id from public.orders
    where stock_state = 'reserved' and payment_status <> 'paid' and reserved_until <= now()
    order by id for update skip locked);
  perform 1 from public.product_variants s
    where exists (select 1 from public.order_items i
        where i.order_id = any (v_expired) and i.product_id = s.product_id and i.color = s.color and i.size = s.size)
      or exists (select 1 from jsonb_array_elements(v_lines) l
        where l ->> 'productId' = s.product_id and l ->> 'color' = s.color and l ->> 'size' = s.size)
    order by s.product_id, s.color, s.size for update;
  perform public.release_orders(v_expired);

  select jsonb_agg(jsonb_build_object('productId', l."productId", 'color', l.color, 'size', l.size,
      'available', coalesce(s.stock, 0)) order by l."productId", l.color, l.size)
    into v_short
    from jsonb_to_recordset(v_lines) as l("productId" text, color text, size text, quantity integer)
    left join public.products p on p.id = l."productId" and p.active
    left join public.product_variants s on s.product_id = p.id and s.color = l.color and s.size = l.size
    where s.stock is null or s.stock < l.quantity;
  if v_short is not null then
    raise exception using message = 'insufficient_stock', detail = v_short::text;
  end if;

  select coalesce(sum(l.quantity), 0) into v_dresses
    from jsonb_to_recordset(v_lines) as l("productId" text, color text, size text, quantity integer)
    join public.products p on p.id = l."productId"
    where p.category in ('Vestidos', 'Conjuntos'); -- S13: sets count as dresses

  -- Read once, so the total and the snapshot cannot disagree.
  select jsonb_agg(jsonb_build_object('productId', x.id, 'color', x.color, 'size', x.size, 'quantity', x.quantity,
        'name', x.name, 'list', x.list, 'unit', x.unit)),
      sum(x.list * x.quantity),
      sum((x.list - x.unit) * x.quantity)
    into v_priced, v_subtotal, v_discount
    from (
      select p.id, l.color, l.size, l.quantity, p.name, p.price_cop as list,
        case when p.category in ('Vestidos', 'Conjuntos') and v_dresses >= 3 then greatest(p.price_cop - 10000, 0)
          else p.price_cop end as unit
      from jsonb_to_recordset(v_lines) as l("productId" text, color text, size text, quantity integer)
      join public.products p on p.id = l."productId"
    ) x;
  -- Wompi cannot charge zero.
  if v_subtotal - v_discount + v_shipping <= 0 then
    raise exception 'nothing_to_pay';
  end if;

  -- 64 random bits, skipping the fixed version and variant digits of the uuid.
  v_random := replace(gen_random_uuid()::text, '-', '');
  v_code := upper(substr(v_random, 1, 8) || substr(v_random, 25, 8));

  begin
    insert into public.orders (code, user_id, idempotency_key, request_hash, full_name, email, phone, department,
      city, address, details, policy_accepted_at, subtotal_cop, discount_cop, shipping_cop, total_cop, reserved_until)
    values (v_code, p_user, p_key, v_hash, v_name, v_email, v_phone, v_department,
      v_city, v_address, v_details, now(), v_subtotal, v_discount, v_shipping, v_subtotal - v_discount + v_shipping,
      now() + interval '2 hours')
    returning id into v_order;
  exception when check_violation or not_null_violation then
    raise exception 'invalid_buyer';
  end;

  insert into public.order_items (order_id, product_id, color, size, name, quantity, list_price_cop, unit_price_cop)
    select v_order, l."productId", l.color, l.size, l.name, l.quantity, l.list, l.unit
    from jsonb_to_recordset(v_priced)
      as l("productId" text, color text, size text, quantity integer, name text, list integer, unit integer);
  update public.product_variants s set stock = s.stock - l.quantity
    from jsonb_to_recordset(v_lines) as l("productId" text, color text, size text, quantity integer)
    where s.product_id = l."productId" and s.color = l.color and s.size = l.size;

  return jsonb_build_object('code', v_code);
end $$;

/** A new reference for an unpaid order: Wompi does not allow reusing a completed one. */
create function public.create_payment_attempt(p_code text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_number integer;
  v_reference text;
  v_expires timestamptz;
begin
  select * into v_order from public.orders
    where code = upper(btrim(p_code)) and email = lower(btrim(p_email))
    for update;
  if not found then raise exception 'order_not_found'; end if;
  if v_order.payment_status = 'paid' then raise exception 'already_paid'; end if;
  if v_order.payment_status = 'voided' or v_order.fulfilment_status = 'cancelled' then
    raise exception 'not_payable';
  end if;
  if v_order.stock_state <> 'reserved' or v_order.reserved_until <= now() then
    raise exception 'order_expired';
  end if;
  -- The link never outlives the stock reservation.
  v_expires := date_trunc('milliseconds', least(now() + interval '30 minutes', v_order.reserved_until));
  select count(*) + 1 into v_number from public.payment_attempts where order_id = v_order.id;
  if v_number > 20 then raise exception 'too_many_attempts'; end if;

  v_reference := v_order.code || '-' || v_number;
  insert into public.payment_attempts (reference, order_id, number, amount_cents, currency, expires_at)
    values (v_reference, v_order.id, v_number, v_order.total_cop::bigint * 100, 'COP', v_expires);
  update public.orders set payment_status = 'pending', updated_at = now() where id = v_order.id;

  return jsonb_build_object(
    'code', v_order.code,
    'reference', v_reference,
    'amount_cents', v_order.total_cop::bigint * 100,
    'currency', 'COP',
    'expires_at', to_char(v_expires at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'total_cop', v_order.total_cop);
end $$;

/** Applies a transaction the server has read from the Wompi API. Safe to repeat and to receive late.
    Returns applied, ignored, flagged or unknown_reference. */
create function public.apply_transaction(p_id text, p_status text, p_reference text, p_amount_cents bigint, p_currency text)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  -- A transaction only moves forward through these.
  c_rank constant text[] := array['PENDING', 'DECLINED', 'ERROR', 'APPROVED', 'VOIDED'];
  v_order public.orders;
  v_attempt public.payment_attempts;
  v_other boolean;
  v_latest boolean;
  v_paid_by text;
  v_stock text;
begin
  if p_id is null or p_id = '' or p_status is null or p_status <> all (c_rank) then
    raise exception 'invalid_transaction';
  end if;
  select o.* into v_order from public.orders o
    join public.payment_attempts a on a.order_id = o.id
    where a.reference = p_reference
    for update of o;
  if not found then return 'unknown_reference'; end if;
  select * into v_attempt from public.payment_attempts where reference = p_reference for update;

  if p_amount_cents is distinct from v_attempt.amount_cents or p_currency is distinct from v_attempt.currency then
    perform public.flag_order(v_order.id, 'Valor o moneda distintos en la transacción ' || p_id);
    return 'flagged';
  end if;
  if v_attempt.transaction_id = p_id
    and array_position(c_rank, p_status) <= array_position(c_rank, v_attempt.status) then
    return 'ignored';
  end if;

  -- Another transaction on a reference that already moved money does not replace it.
  v_other := coalesce(v_attempt.transaction_id <> p_id and v_attempt.status in ('APPROVED', 'VOIDED'), false);
  if v_other and p_status not in ('APPROVED', 'VOIDED') then return 'ignored'; end if;
  if not v_other or (v_attempt.status = 'VOIDED' and p_status = 'APPROVED') then
    update public.payment_attempts set transaction_id = p_id, status = p_status, updated_at = now()
      where reference = p_reference;
  end if;
  v_latest := not exists (select 1 from public.payment_attempts
    where order_id = v_order.id and number > v_attempt.number);

  if p_status = 'APPROVED' then
    if v_order.paid_transaction_id = p_id then return 'ignored'; end if;
    if v_order.payment_status = 'paid' then
      perform public.flag_order(v_order.id, 'Segundo pago aprobado: ' || p_id);
      return 'flagged';
    end if;
    v_stock := v_order.stock_state;
    if v_stock = 'reserved' then
      v_stock := 'sold';
    elsif v_stock = 'released' then
      perform 1 from public.product_variants s
        join public.order_items i on i.product_id = s.product_id and i.color = s.color and i.size = s.size
        where i.order_id = v_order.id
        order by s.product_id, s.color, s.size for update of s;
      -- Stock is taken again only when every line can be filled.
      if not exists (select 1 from public.order_items i
          left join public.product_variants s on s.product_id = i.product_id and s.color = i.color and s.size = i.size
          where i.order_id = v_order.id and (s.stock is null or s.stock < i.quantity)) then
        update public.product_variants s set stock = s.stock - i.quantity
          from public.order_items i
          where i.order_id = v_order.id and s.product_id = i.product_id and s.color = i.color and s.size = i.size;
        v_stock := 'sold';
      end if;
    end if;
    update public.orders set payment_status = 'paid', paid_transaction_id = p_id, stock_state = v_stock, updated_at = now()
      where id = v_order.id;
    if v_stock <> 'sold' then
      perform public.flag_order(v_order.id, 'Pago aprobado sin existencias: ' || p_id);
      return 'flagged';
    end if;
    if v_order.fulfilment_status = 'cancelled' then
      perform public.flag_order(v_order.id, 'Pago aprobado de un pedido cancelado: ' || p_id);
      return 'flagged';
    end if;
    return 'applied';
  end if;

  if p_status = 'VOIDED' then
    if v_order.payment_status = 'paid' and v_order.paid_transaction_id = p_id then
      select transaction_id into v_paid_by from public.payment_attempts
        where order_id = v_order.id and status = 'APPROVED' and transaction_id <> p_id
        order by number limit 1;
      update public.orders set
          payment_status = case when v_paid_by is null then 'voided' else 'paid' end,
          paid_transaction_id = coalesce(v_paid_by, p_id),
          updated_at = now()
        where id = v_order.id;
    elsif v_order.payment_status <> 'paid' then
      update public.orders set payment_status = 'voided', updated_at = now() where id = v_order.id;
    end if;
    -- Stock is not returned automatically: the goods may already be on their way.
    perform public.flag_order(v_order.id, 'Pago anulado: ' || p_id);
    return 'flagged';
  end if;

  if v_latest and v_order.payment_status in ('pending', 'declined') then
    update public.orders set
        payment_status = case when p_status = 'PENDING' then 'pending' else 'declined' end,
        updated_at = now()
      where id = v_order.id;
  end if;
  return 'applied';
end $$;

/** Tracking without an account. Null for a wrong code and for a wrong email alike. */
create function public.order_status(p_code text, p_email text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'code', o.code,
    'paymentStatus', o.payment_status,
    'fulfilmentStatus', o.fulfilment_status,
    'expired', o.payment_status in ('pending', 'declined')
      and (o.stock_state = 'released' or o.reserved_until <= now()),
    'subtotal', o.subtotal_cop,
    'discount', o.discount_cop,
    'shipping', o.shipping_cop,
    'total', o.total_cop,
    'createdAt', o.created_at,
    'carrier', o.carrier,
    'trackingNumber', o.tracking_number,
    'items', (select jsonb_agg(jsonb_build_object('name', i.name, 'color', i.color, 'size', i.size, 'quantity', i.quantity,
        'listPrice', i.list_price_cop, 'unitPrice', i.unit_price_cop)
        -- Sizes in catalogue order, not as text.
        order by i.name, i.color, array_position(array['0-6 meses', '6-12 meses', '12-18 meses', '18-24 meses', '24-36 meses',
      '4', '6', '8', '10', '12', '14', '16'], i.size))
      from public.order_items i where i.order_id = o.id))
  from public.orders o
  where o.code = upper(btrim(p_code)) and o.email = lower(btrim(p_email));
$$;

-- Postgres lets everyone execute a new function, and Supabase adds grants for the client roles.
revoke all on function
  public.keep_store_settings(),
  public.keep_reserved_variant(),
  public.flag_order(uuid, text),
  public.release_orders(uuid[]),
  public.release_expired_reservations(),
  public.create_order(uuid, uuid, jsonb, jsonb),
  public.create_payment_attempt(text, text),
  public.apply_transaction(text, text, text, bigint, text),
  public.order_status(text, text)
  from public, anon, authenticated, service_role;
grant execute on function
  public.release_expired_reservations(),
  public.create_order(uuid, uuid, jsonb, jsonb),
  public.create_payment_attempt(text, text),
  public.apply_transaction(text, text, text, bigint, text),
  public.order_status(text, text)
  to service_role;
grant execute on function public.order_status(text, text) to anon, authenticated;

-- Where pg_cron exists (Supabase), release expired reservations even when nobody is ordering:
-- otherwise a sold-out size could stay blocked by an abandoned order.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('release-reservations', '*/5 * * * *', 'select public.release_expired_reservations()');
  end if;
exception when others then
  raise notice 'pg_cron was not set up: %', sqlerrm;
end $$;
