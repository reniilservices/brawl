#!/bin/sh
# Copies the game's fight code into the Supabase Edge Function so the server
# runs exactly the same battles as the game. Run after changing these files.
cd "$(dirname "$0")/.." && cp js/battle.js js/stats.js js/config.js js/escrow.js supabase/functions/brawl/
