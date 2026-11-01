/*
  Tiny Supabase REST client for Netlify Functions (no npm packages needed).

  createDb({ key }) -> { select, update, upsert, rpc }
    select("picks", "status=eq.pending&select=*")
    update("picks", "id=eq.4&status=eq.pending", { status: "win" })  -> updated rows
    upsert("ingest_state", { provider: "prune", last_run_at: "..." })  insert, or update the row with the same key
    rpc("match_team", { p_name: "LA Clippers", p_league: "nba" })

  The grader uses SUPABASE_SERVICE_KEY (server only, never in the browser).
  The ledger's database triggers still apply to it: it can grade, not edit or delete.
*/

export function createDb({ url = process.env.SUPABASE_URL, key, fetchImpl = fetch } = {}) {
  if (!url || !key) throw new Error("SUPABASE_URL and a key must be set in Netlify environment variables.");
  const base = url.replace(/\/$/, "") + "/rest/v1/";
  const headers = { apikey: key, "Content-Type": "application/json" };
  // Legacy keys are JWTs and also go in Authorization. New sb_secret_/sb_publishable_ keys only use apikey.
  if (key.startsWith("eyJ")) headers.Authorization = "Bearer " + key;

  async function call(path, init = {}) {
    const res = await fetchImpl(base + path, { ...init, headers: { ...headers, ...(init.headers || {}) } });
    const text = await res.text();
    if (!res.ok) throw new Error("Supabase " + (init.method || "GET") + " " + path.split("?")[0] + ": " + res.status + " " + text);
    return text ? JSON.parse(text) : null;
  }

  return {
    select: (table, query) => call(table + "?" + query),
    update: (table, filter, body) =>
      call(table + "?" + filter, { method: "PATCH", body: JSON.stringify(body), headers: { Prefer: "return=representation" } }),
    upsert: (table, row) =>
      call(table, { method: "POST", body: JSON.stringify(row), headers: { Prefer: "resolution=merge-duplicates,return=minimal" } }),
    rpc: (fn, args) => call("rpc/" + fn, { method: "POST", body: JSON.stringify(args) }),
  };
}
