-- Brawl Seasons: one season per calendar month (UTC). Season 1 = January 2027.
-- Standings use the same ranking as the player leaderboard, limited to the month.
-- At the start of each month a cron job writes the top 10 of the season just ended to season_awards.

create table if not exists public.season_awards (
  season text not null,               -- 'YYYY-MM'
  wallet text not null,
  name text,
  place int not null,
  wins bigint not null default 0,
  points bigint not null default 0,
  awarded_at timestamptz not null default now(),
  primary key (season, wallet)
);
alter table public.season_awards enable row level security;
drop policy if exists "season awards are public" on public.season_awards;
create policy "season awards are public" on public.season_awards for select using (true);
revoke insert, update, delete on public.season_awards from anon, authenticated;

create or replace function public.season_board(p_season text, lim int default 50, me text default null)
returns table(rank bigint, wallet text, name text, wins bigint, fights bigint, wins_vs_players bigint, points bigint, pods bigint, pls_won numeric)
language sql stable security definer set search_path to 'public' as $$
  with span as (
    select to_timestamp(p_season || '-01', 'YYYY-MM-DD')::timestamptz as since,
           (to_timestamp(p_season || '-01', 'YYYY-MM-DD') + interval '1 month')::timestamptz as until
  ), sides as (
    -- a fight against a Brawl House pod has no owner on that side and is not "vs a player"
    select a_owner as owner, (winner = 'A') as won, (b_owner is not null) as vs_player, coalesce(visible_at, created_at) as at from matches
    union all
    select b_owner, (winner = 'B'), (a_owner is not null), coalesce(visible_at, created_at) from matches where b_owner is not null
  ), fights as (
    select owner, count(*) as fights, count(*) filter (where won) as wins, count(*) filter (where won and vs_player) as wins_vs_players
    from sides, span where owner is not null and at >= span.since and at < span.until and at <= now() group by owner
  ), entries as (
    select owner, coalesce(sum(points), 0) as points, count(*) as pods,
           coalesce(sum(payout) filter (where status = 'settled' and paid is not null), 0) as pls_won
    from tour_entries, span where to_timestamp(tournament_id / 1000.0) >= span.since and to_timestamp(tournament_id / 1000.0) < span.until
      and status in ('grouped', 'settled') group by owner
  ), board as (
    select p.wallet, p.name, coalesce(f.wins, 0) as wins, coalesce(f.fights, 0) as fights, coalesce(f.wins_vs_players, 0) as wins_vs_players,
           coalesce(e.points, 0)::bigint as points, coalesce(e.pods, 0) as pods, coalesce(e.pls_won, 0) as pls_won
    from profiles p left join fights f on f.owner = p.id left join entries e on e.owner = p.id
    where coalesce(f.fights, 0) > 0 or coalesce(e.pods, 0) > 0
  ), ranked as (
    select row_number() over (order by wins desc, pls_won desc, points desc, (wins::numeric / nullif(fights, 0)) desc nulls last, fights asc, wallet) as rank, *
    from board
  )
  select rank, wallet, name, wins, fights, wins_vs_players, points, pods, pls_won from ranked
  where rank <= least(greatest(lim, 1), 200) or (me is not null and lower(wallet) = lower(me))
  order by rank
$$;
grant execute on function public.season_board(text, int, text) to anon, authenticated;

-- Server only: records the top 10 of a finished season. Safe to run twice.
create or replace function public.season_close(p_season text)
returns int language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if p_season < '2027-01' then return 0; end if;   -- Season 1 is January 2027
  if (to_timestamp(p_season || '-01', 'YYYY-MM-DD') + interval '1 month') > now() then
    raise exception 'season % has not ended', p_season;
  end if;
  insert into season_awards (season, wallet, name, place, wins, points)
  select p_season, b.wallet, b.name, b.rank, b.wins, b.points from season_board(p_season, 10, null) b where b.rank <= 10 and b.wins > 0
  on conflict (season, wallet) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.season_close(text) from public, anon, authenticated;

-- Close last month's season a few minutes into each new month.
select cron.unschedule('brawl-season-close') where exists (select 1 from cron.job where jobname = 'brawl-season-close');
select cron.schedule('brawl-season-close', '7 0 1 * *', $$select public.season_close(to_char(now() - interval '1 day', 'YYYY-MM'))$$);

-- Indexes for owner lookups, and one escrow offer can back only one Versus entry (applied 1 Jan 2027).
create index if not exists cup_wins_owner_idx on public.cup_wins (owner);
create index if not exists matches_a_owner_idx on public.matches (a_owner);
create index if not exists matches_b_owner_idx on public.matches (b_owner);
create index if not exists tour_entries_owner_idx on public.tour_entries (owner);
create index if not exists versus_entries_owner_idx on public.versus_entries (owner);
create unique index if not exists versus_entries_paid_ref on public.versus_entries ((paid->>'ref')) where paid ? 'ref';
