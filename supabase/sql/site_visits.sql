-- Anonymous visit counts for the public stats page.
-- A visitor is a random id the browser makes and keeps (no wallet, name, IP or cookie).
-- One row per visitor, page and day; hits counts repeat loads that day (capped).
create table if not exists public.site_visits (
  day date not null,
  vid text not null,
  page text not null,
  hits int not null default 1,
  primary key (day, vid, page)
);
alter table public.site_visits enable row level security;   -- no policies: only the functions below touch it
create index if not exists site_visits_vid on public.site_visits (vid);

create or replace function public.log_visit(p_vid text, p_page text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_vid !~ '^[a-z0-9]{16,40}$' or p_page not in ('home', 'play', 'stats') then return; end if;
  insert into site_visits (day, vid, page) values ((now() at time zone 'utc')::date, p_vid, p_page)
  on conflict (day, vid, page) do update set hits = least(site_visits.hits + 1, 50);
end $$;
revoke all on function public.log_visit(text, text) from public;
grant execute on function public.log_visit(text, text) to anon, authenticated;

create or replace function public.public_stats()
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  with today as (select (now() at time zone 'utc')::date d)
  select jsonb_build_object(
    'at', now(),
    'players', (select count(*) from profiles p where exists (select 1 from tour_entries e where e.owner = p.id) or exists (select 1 from matches m where m.a_owner = p.id or m.b_owner = p.id)),
    'signed_up', (select count(*) from profiles),
    'new_players_week', (select count(*) from profiles where created_at > now() - interval '7 days'),
    'active_players_week', (select count(distinct o) from (
        select owner o from tour_entries where to_timestamp(tournament_id / 1000.0) > now() - interval '7 days'
        union select a_owner from matches where kind = 'versus' and created_at > now() - interval '7 days'
        union select b_owner from matches where kind = 'versus' and b_owner is not null and created_at > now() - interval '7 days') x),
    'visitors', jsonb_build_object(
        'today', (select count(distinct vid) from site_visits, today where day = today.d),
        'week', (select count(distinct vid) from site_visits, today where day > today.d - 7),
        'month', (select count(distinct vid) from site_visits, today where day > today.d - 30),
        'all', (select count(distinct vid) from site_visits),
        'views_week', (select coalesce(sum(hits), 0) from site_visits, today where day > today.d - 7),
        'pages_week', (select coalesce(jsonb_object_agg(page, n), '{}'::jsonb) from (select page, count(distinct vid) n from site_visits, today where day > today.d - 7 group by page) z),
        'since', (select min(day) from site_visits)),
    'fighters', (select count(*) from fighters),
    'collections', (select count(distinct contract) from fighters),
    'tournaments', (select count(*) from tournaments t where exists (select 1 from tour_entries e where e.tournament_id = t.id)),
    'pods', (select coalesce(jsonb_object_agg(tier, n), '{}'::jsonb) from (select tier, count(*) n from tour_entries group by tier) x),
    'paid_pods', (select count(*) from tour_entries where paid ? 'tx'),
    'fights', (select count(*) from matches where coalesce(visible_at, created_at) <= now()),
    'fights_vs_players', (select count(*) from matches where b_owner is not null and coalesce(visible_at, created_at) <= now()),
    'versus', (select count(*) from matches where kind = 'versus'),
    'cup_wins_week', (select coalesce(sum(wins), 0) from cup_wins where week = to_char(now() at time zone 'utc', 'IYYY-"W"IW')),
    'eco', (select to_jsonb(e) - 'id' from eco e order by id limit 1),
    'won_pls', (select coalesce(sum(payout), 0) from tour_entries where status = 'settled' and paid ? 'tx'),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d, 'fights', f, 'pods', p, 'visitors', v) order by d), '[]'::jsonb) from (
        select g.d::date as d,
          (select count(*) from matches m where coalesce(m.visible_at, m.created_at)::date = g.d::date and coalesce(m.visible_at, m.created_at) <= now()) as f,
          (select count(*) from tour_entries e where (to_timestamp(e.tournament_id / 1000.0) at time zone 'utc')::date = g.d::date) as p,
          (select count(distinct vid) from site_visits s where s.day = g.d::date) as v
        from generate_series((now() at time zone 'utc')::date - 13, (now() at time zone 'utc')::date, interval '1 day') g(d)) x),
    'recent', (select coalesce(jsonb_agg(r order by r->>'id' desc), '[]'::jsonb) from (
        select jsonb_build_object('id', t.id, 'status', t.status, 'chain', t.chain,
          'pods', (select count(*) from tour_entries e where e.tournament_id = t.id),
          'players', (select count(distinct owner) from tour_entries e where e.tournament_id = t.id),
          'paid', (select count(*) from tour_entries e where e.tournament_id = t.id and e.paid ? 'tx'),
          'fights', (select count(*) from matches m where m.tournament_id = t.id),
          'won', (select coalesce(sum(payout), 0) from tour_entries e where e.tournament_id = t.id and e.paid ? 'tx')) as r
        from tournaments t where exists (select 1 from tour_entries e where e.tournament_id = t.id) order by t.id desc limit 12) y)
  )
$function$;
