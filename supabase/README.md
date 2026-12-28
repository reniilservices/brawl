# Brawl database (Supabase project `brawl`, ref cozufbqnjgmmaeluslza)

Phase 1 tables (applied as migrations `brawl_core_schema` and `cup_add_win_signed_in_only`):

| Table | What it holds | Who can read / write |
|---|---|---|
| profiles | one row per wallet, created automatically on wallet sign-in | anyone reads; owner edits name |
| fighters | registered NFTs, locked stats, level/XP/wins | owner only |
| pods | 3-NFT pods | owner only |
| tour_entries | pod entries per 3-hour tournament and tier | owner inserts/reads; `tour_counts(t)` gives public counts |
| versus_entries, matches | ready for phase 2 matchmaking | open entries public; matches visible to the two players |
| cup_wins | Collection Cup wins per NFT per week | anyone reads; `cup_add_win()` adds a win for your own registered fighter |

## One-time dashboard settings (required for sign-in)
1. Authentication → Sign In / Providers → **Web3 Wallet** → enable **Ethereum**.
2. Authentication → URL Configuration → Site URL `https://brawlonpulse.xyz`, and add Redirect URLs `https://brawlonpulse.xyz/**` and `https://brawlonpls.netlify.app/**`.
3. Optional: Authentication → Rate Limits → Web3 sign-ins per 5 minutes (default is fine to start).

## Phase 2 (live): real players, fights on the server
Edge Function `brawl` (`supabase/functions/brawl/`, run `tools/sync-function.sh` after changing `js/battle.js`, `js/stats.js` or `js/config.js`, then redeploy):
- `vs_post`, `vs_cancel`, `vs_take`: real Versus. The fight runs on the server when someone takes an entry; both players replay it from the seed.
- `tour_enter`: charges the entry and stores a server-built snapshot of the pod.
- `tick` (every 5 minutes via pg_cron, and when players open Tourneys): when entries close, groups pods of 4 by power per tier (short groups are filled with computer pods that win no prizes), runs all 3 rounds, reveals one round every 20 minutes; when play ends, pays prizes, buyback/burn, XP and Cup wins.
- Fighter base stats and skills are recomputed from NFT DNA on the server; level/XP/wins are server-only (players can't edit them); bonuses are capped at 30%.
- Test balances (`balances`) live on the server for signed-in players. Tables added: balances, eco, tournaments.

Next: verify NFT ownership on-chain on the server, live $BRAWL price on the server, then the escrow contract for real entry fees.

- Migration `tour_entries_allow_free_tier` (Dec 2026): `tour_entries.tier` also accepts `free`, for free play until launch.
- Migration `tour_stats_players` (Dec 2026): `tour_stats(t)` returns pods and distinct players per tier.
- Tournaments (Edge Function v6+): one Swiss-style table per tier instead of groups of 4. 3 rounds, pods paired on points, never the same wallet or the same two pods twice; computer pods fill in and aren't ranked.
- Migration `escrow_tracking` (Dec 2026): `tournaments.chain` records on-chain settlement per tier; a unique index stops one escrow payment backing two entries.
- Edge Function v7+: verifies PLS escrow payments and settles paid tables on-chain. Needs the secret `ESCROW_OPERATOR_KEY` once paid tiers are switched on.
- Migration `player_leaderboard` (Dec 2026): `player_board(since, lim, me)` ranks players by revealed fight wins, then PLS won, points and win rate; public, read-only.
- Migration `public_stats` (Dec 2026): `public_stats()` returns only totals for the open stats page at /stats (players, fighters, pods, fights, PLS flows, last 14 days, last 12 tournaments); no wallets or names. Public, read-only.
- Migration `site_visits_and_player_stats` (Dec 2026): `site_visits` table (day, random browser id, page, hits; RLS on, no policies) written only by `log_visit(vid, page)` (anon may call; ignores bad ids and pages). `public_stats()` now also returns visitors (today, 7 and 30 days, all time, page views), new and active players this week, and visitors per day. SQL in supabase/sql/site_visits.sql.

- Migration `lock_player_writes` (Dec 2026): players may write only `owner, key, contract, token_id, data, updated_at` on fighters (level, XP, wins and losses are server-only), only `name` (32 characters max) on profiles (the wallet comes from wallet sign-in), and nothing on server-only tables. Adds `power_cache` (server-only).
- Edge Function v10: every entry checks on PulseChain that each NFT is in the player's wallet, and works out the power bonus and class from PulseScan and the chain (`power.ts`), ignoring the player's saved fighter data.
- Migration `tour_entries_allow_out` (Dec 2026): tour entry status `out` = the pod had no opponent and sat out (paid pods are refunded in full in the payout transaction).
- Edge Function v13 + contract change: no computer pods. Before round 1, the last pod entered sits out when the count is odd, and a wallet's latest pods sit out when it holds more than everyone else together. `settle(start, tier, refs, amounts, out)` takes sorted winners and the sat-out refs; sat-out pods and payments that never became a pod get back exactly what they paid.
