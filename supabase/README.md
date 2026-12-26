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
2. Authentication → URL Configuration → Site URL `https://brawlonpls.netlify.app`, and add Redirect URL `https://brawlonpls.netlify.app/**`.
3. Optional: Authentication → Rate Limits → Web3 sign-ins per 5 minutes (default is fine to start).

## Phase 2 (next)
Edge Functions + a schedule to: match Versus entries, group tournament pods by power, run fights server-side with the same seeded battle code (`js/battle.js`), write `matches`, and award XP and Cup wins. Then an escrow contract for real entry fees.
