/*
  grade-picks — Netlify Scheduled Function, every 30 minutes.
  Grades finished games on the public ledger. Logic lives in lib/grader.mjs.

  Needs these Netlify environment variables:
    SUPABASE_URL, SUPABASE_SERVICE_KEY, ODDS_API_KEY
    SCORES_PROVIDER (optional, default "the-odds-api")

  Logs: Netlify → your site → Logs → Functions → grade-picks.
*/
import { createDb } from "./lib/supabase.mjs";
import { getProvider } from "./lib/scores/index.mjs";
import { runGrader } from "./lib/grader.mjs";

export default async () => {
  const db = createDb({ key: process.env.SUPABASE_SERVICE_KEY });
  const summary = await runGrader({ db, provider: getProvider(), log: console.log });
  console.log("grade-picks", JSON.stringify(summary));
  return new Response(JSON.stringify(summary), { headers: { "content-type": "application/json" } });
};

export const config = { schedule: "*/30 * * * *" };
