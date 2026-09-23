-- ============================================================
-- ONE-TIME MIGRATION — run this in Supabase dashboard → SQL Editor → Run
-- (project xpodpnzdwkmeticzbvvb)
--
-- Safe to run multiple times. Adds everything the newest app version
-- expects to tables that were created from the older schema:
--   • bookings: days, tour_type, payment_method, buyer_name + public read
--   • profiles: silver_coins
-- ============================================================

-- Bookings: new columns
alter table public.bookings add column if not exists days int not null default 1;
alter table public.bookings add column if not exists tour_type text;
alter table public.bookings add column if not exists payment_method text;
alter table public.bookings add column if not exists buyer_name text;
-- Chosen photo package when the photoshoot extra is included ('p1'..'p4').
alter table public.bookings add column if not exists photo_plan text;
-- Chosen meal option when the food extra is included ('f1' | 'f2').
alter table public.bookings add column if not exists food_plan text;
-- Chosen cottage type when the cottage extra is included ('c1' | 'c2' | 'c3').
alter table public.bookings add column if not exists cottage_plan text;
-- School-payment details line (name, class, school, stream, teacher) shown
-- in the taken-seats info panel behind the staff PIN.
alter table public.bookings add column if not exists school_info text;

-- Bookings: let visitors see which seats are taken (the live seat map).
drop policy if exists "anyone can view bookings" on public.bookings;
create policy "anyone can view bookings"
  on public.bookings for select
  using (true);

-- One-time wipe (already applied on 2026-09-10 — kept as a comment so
-- re-running this file can never erase real customer bookings again):
-- delete from public.bookings;

-- Silver coins balance for the QR reward page.
alter table public.profiles add column if not exists silver_coins int not null default 0;

-- QR coin claims are relayed over Supabase Realtime **broadcast** —
-- no database table is needed for them.

-- ============================================================
-- Admin-managed tours (created/deleted through the PIN-gated panel).
-- ============================================================
create table if not exists public.tours (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  region text not null default 'home' check (region in ('home', 'abroad')),
  days int not null default 3,
  price numeric not null default 0,
  image_url text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.tours enable row level security;

-- Policies can't use "if not exists", so drop-then-create keeps this file re-runnable.
drop policy if exists "anyone can view tours" on public.tours;
create policy "anyone can view tours"
  on public.tours for select
  using (true);

drop policy if exists "anyone can create tours" on public.tours;
create policy "anyone can create tours"
  on public.tours for insert
  with check (true);

drop policy if exists "anyone can delete tours" on public.tours;
create policy "anyone can delete tours"
  on public.tours for delete
  using (true);

-- Extra per-tour columns: localized name/description variants and the
-- tour's own departure address (shown on the card, modal, checkout, ticket).
alter table public.tours
  add column if not exists title_en text,
  add column if not exists title_ru text,
  add column if not exists description_en text,
  add column if not exists description_ru text,
  add column if not exists departure_address text;

-- ============================================================
-- CARD tours («Հավատարմության քարտ») — the free-tour reward pool,
-- managed from the loyalty card with the same PIN-gated admin panel.
-- ============================================================
create table if not exists public.card_tours (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  region text not null default 'home' check (region in ('home', 'abroad')),
  days int not null default 3,
  price numeric not null default 0,
  image_url text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.card_tours enable row level security;

drop policy if exists "anyone can view card tours" on public.card_tours;
create policy "anyone can view card tours"
  on public.card_tours for select
  using (true);

drop policy if exists "anyone can create card tours" on public.card_tours;
create policy "anyone can create card tours"
  on public.card_tours for insert
  with check (true);

drop policy if exists "anyone can delete card tours" on public.card_tours;
create policy "anyone can delete card tours"
  on public.card_tours for delete
  using (true);

-- ============================================================
-- Shop purchase audit log.
-- Each purchase is recorded here. The owner email
-- (rafikmkrtchyan25@gmail.com) is sent directly from the app via
-- FormSubmit — no Edge Function needed.
-- ============================================================
create table if not exists public.shop_orders (
  id uuid primary key default gen_random_uuid(),
  item_id text,
  item_name text not null,
  price_coins int not null default 0,
  buyer_email text,
  buyer_name text,
  created_at timestamptz not null default now()
);

alter table public.shop_orders enable row level security;

drop policy if exists "anyone can record shop orders" on public.shop_orders;
create policy "anyone can record shop orders"
  on public.shop_orders for insert
  with check (true);

-- PIN-gated bus reset: deletes every booking so all seats show free again.
-- RLS blocks direct deletes with the anon key, so the admin panel calls this
-- function instead; it verifies the staff PIN server-side.
create or replace function public.reset_bus_bookings(pin text, p_tour_id text default null)
returns void
language plpgsql
security definer
as $$
begin
  if pin is distinct from '2011RLOHN' then
    raise exception 'wrong pin';
  end if;
  delete from public.bookings where p_tour_id is null or tour_id = p_tour_id;
end;
$$;

grant execute on function public.reset_bus_bookings(text, text) to anon, authenticated;

-- ============================================================
-- PIN session limiter — at most 7 devices may hold the staff PIN
-- at the same time. Each unlocked device registers a row here and
-- heartbeats every 20s; rows older than 60s are considered gone.
-- ============================================================
create table if not exists public.pin_sessions (
  device text primary key,
  last_seen timestamptz not null default now()
);

alter table public.pin_sessions enable row level security;

drop policy if exists "anyone can manage pin sessions" on public.pin_sessions;
create policy "anyone can manage pin sessions"
  on public.pin_sessions for all
  using (true)
  with check (true);

-- ============================================================
-- Hidden builtin tours — "deleting" a hardcoded tour (regular or card)
-- writes its id here so it disappears from the site; deleting the row
-- (delete again in the panel) restores it.
-- ============================================================
create table if not exists public.hidden_tours (
  kind text not null check (kind in ('tour', 'card')),
  tour_id text not null,
  created_at timestamptz not null default now(),
  primary key (kind, tour_id)
);

alter table public.hidden_tours enable row level security;

drop policy if exists "anyone can manage hidden tours" on public.hidden_tours;
create policy "anyone can manage hidden tours"
  on public.hidden_tours for all
  using (true)
  with check (true);

-- Loyalty card («Հավատարմության Քարտ») state for signed-in users.
-- Guests keep the same data in their device's localStorage.
alter table public.profiles add column if not exists loyalty_stars int not null default 0;
alter table public.profiles add column if not exists loyalty_activated boolean not null default false;

-- ============================================================
-- Owner-set discounts: percent off, REGULAR tours only (kind='tour').
-- The app never writes kind='card' rows.
-- ============================================================
create table if not exists public.tour_discounts (
  kind text not null default 'tour' check (kind in ('tour')),
  tour_id text not null,
  discount int not null check (discount between 1 and 99),
  created_at timestamptz not null default now(),
  primary key (kind, tour_id)
);

alter table public.tour_discounts enable row level security;

drop policy if exists "anyone can manage tour discounts" on public.tour_discounts;
create policy "anyone can manage tour discounts"
  on public.tour_discounts for all
  using (true)
  with check (true);

-- 👤 User counter: total accounts in the project (auth.users).
create or replace function public.count_all_accounts()
returns int
language sql
security definer
set search_path = public
as $$
  select count(*)::int from auth.users;
$$;

grant execute on function public.count_all_accounts() to anon, authenticated;

-- ============================================================
-- ✏️ UPDATE policies — without these, RLS silently blocks every
-- edit (the PATCH succeeds but changes 0 rows).
-- ============================================================
drop policy if exists "anyone can edit tours" on public.tours;
create policy "anyone can edit tours"
  on public.tours for update
  using (true)
  with check (true);

drop policy if exists "anyone can edit card tours" on public.card_tours;
create policy "anyone can edit card tours"
  on public.card_tours for update
  using (true)
  with check (true);
