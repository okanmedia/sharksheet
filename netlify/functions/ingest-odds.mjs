/*
  ingest-odds — Netlify Scheduled Function, every 5 minutes.
  Collects odds from the configured odds services and saves them with store_odds().
  Settings and costs: see lib/odds/ingest.mjs. Logs: Netlify → Logs → Functions → ingest-odds.

  Needs: SUPABASE_URL, SUPABASE_SERVICE_KEY, and at least one of
  SPORTSGAMEODDS_API_KEY / ODDS_API_KEY (or ODDS_PROVIDERS=sample to preview with sample odds).
*/
import { createDb } from "./lib/supabase.mjs";
import { runIngest } from "./lib/odds/ingest.mjs";

export default async () => {
  const db = createDb({ key: process.env.SUPABASE_SERVICE_KEY });
  const summary = await runIngest({ db, log: console.log });
  console.log("ingest-odds", JSON.stringify(summary));
  return new Response(JSON.stringify(summary), { headers: { "content-type": "application/json" } });
};

export const config = { schedule: "*/5 * * * *" };
