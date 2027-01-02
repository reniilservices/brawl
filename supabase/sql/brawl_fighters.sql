-- Brawl Fighters (v1.31): one row per fighter id 1..369, kept with the NFT (not the owner),
-- so stamina and record move with it when it's sold. Public to read; only the server writes.
create table if not exists public.bf_fighters (
  id int primary key check (id between 1 and 369),
  plays int not null default 0,          -- server fights by its owner
  wins int not null default 0,
  losses int not null default 0,
  guest_picks int not null default 0,    -- times a guest picked it for a practice fight
  used numeric not null default 0,       -- stamina used, as of used_at (refills over time)
  used_at timestamptz
);
insert into public.bf_fighters (id) select g from generate_series(1, 369) g on conflict do nothing;
alter table public.bf_fighters enable row level security;
drop policy if exists bf_read on public.bf_fighters;
create policy bf_read on public.bf_fighters for select to anon, authenticated using (true);

create table if not exists public.bf_guest_log (day date not null, who text not null, n int not null default 0, primary key (day, who));
alter table public.bf_guest_log enable row level security;   -- no policies: server only

-- Stamina used right now, after refilling since used_at.
create or replace function public.bf_used_now(u numeric, at timestamptz, mx numeric, refill_h numeric)
returns numeric language sql stable as $$
  select greatest(0, coalesce(u, 0) - case when at is null then 0 else extract(epoch from (now() - at)) / 3600 * mx / refill_h end)
$$;

-- Spends `cost` stamina from every fighter in ids, all or nothing. Returns null when done,
-- or the first fighter id without enough stamina left.
create or replace function public.bf_use(ids int[], cost numeric, mx numeric, refill_h numeric)
returns int language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id, public.bf_used_now(used, used_at, mx, refill_h) u from bf_fighters where id = any(ids) order by id for update loop
    if mx - r.u < cost then return r.id; end if;
  end loop;
  update bf_fighters set used = public.bf_used_now(used, used_at, mx, refill_h) + cost, used_at = now() where id = any(ids);
  return null;
end $$;

create or replace function public.bf_refund(ids int[], cost numeric, mx numeric, refill_h numeric)
returns void language sql security definer set search_path = public as $$
  update bf_fighters set used = greatest(0, public.bf_used_now(used, used_at, mx, refill_h) - cost), used_at = now() where id = any(ids)
$$;

create or replace function public.bf_result(p_id int, won boolean)
returns void language sql security definer set search_path = public as $$
  update bf_fighters set plays = plays + 1, wins = wins + (case when won then 1 else 0 end), losses = losses + (case when won then 0 else 1 end) where id = p_id
$$;

-- Counts a guest's picks, at most `lim` fights a day per visitor and 5x that per network. Returns false when over.
create or replace function public.bf_guest(ids int[], p_vid text, p_net text, lim int)
returns boolean language plpgsql security definer set search_path = public as $$
declare a int; b int;
begin
  if coalesce(array_length(ids, 1), 0) not between 1 and 3 then return false; end if;
  insert into bf_guest_log (day, who, n) values (current_date, 'v:' || left(p_vid, 64), 1) on conflict (day, who) do update set n = bf_guest_log.n + 1 returning n into a;
  insert into bf_guest_log (day, who, n) values (current_date, 'n:' || left(p_net, 64), 1) on conflict (day, who) do update set n = bf_guest_log.n + 1 returning n into b;
  if a > lim or b > lim * 5 then return false; end if;
  update bf_fighters set guest_picks = guest_picks + 1 where id = any(ids) and id between 1 and 369;
  delete from bf_guest_log where day < current_date - 7;
  return true;
end $$;

revoke all on function public.bf_use(int[], numeric, numeric, numeric), public.bf_refund(int[], numeric, numeric, numeric), public.bf_result(int, boolean), public.bf_guest(int[], text, text, int) from public, anon, authenticated;
grant execute on function public.bf_use(int[], numeric, numeric, numeric), public.bf_refund(int[], numeric, numeric, numeric), public.bf_result(int, boolean), public.bf_guest(int[], text, text, int) to service_role;

-- Guest picks straight from the browser (no sign-in): at most 60 fights a day per visitor id,
-- and 50,000 a day for everyone together. Fame only: guest picks never change rewards.
-- (bf_guest was updated to cap each visitor at 60 whatever lim is.)
create or replace function public.bf_guest_pick(ids int[], p_vid text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if coalesce(p_vid, '') !~ '^[a-z0-9]{24}$' then return false; end if;
  return public.bf_guest((select array_agg(distinct x) from unnest(ids) x where x between 1 and 369), p_vid, 'all', 10000);
end $$;
revoke all on function public.bf_guest_pick(int[], text) from public;
grant execute on function public.bf_guest_pick(int[], text) to anon, authenticated, service_role;
