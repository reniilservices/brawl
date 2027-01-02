-- v1.34: wallets that connected (for the Richest board). Applied as migration wallets_seen_v134.
create table if not exists public.wallets_seen (wallet text primary key check (wallet ~ '^0x[0-9a-f]{40}$'), first_at timestamptz not null default now(), last_at timestamptz not null default now(), visits int not null default 1);
alter table public.wallets_seen enable row level security;
-- wallet_seen(w): anon, records a connect (capped at 20,000 wallets). worth_wallets(lim): signed-in + connected wallets, newest first.
