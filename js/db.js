/*
  db.js — the one place the browser talks to Supabase.
  Load order:
    <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.99.3/dist/umd/supabase.js" defer></script>
    <script src="/js/config.js" defer></script>
    <script src="/js/db.js" defer></script>

  window.DB:
    configured()            true once config.js has the URL and public key
    client()                the supabase-js client (throws if not configured)
    run(query)              await a supabase-js query; throws its error, returns data
    teams()                 Map of team id -> team (loaded once per page)
    pickStats(filters)      headline numbers from the pick_stats() database function
    pickStatsBy(group, f)   the same, split by 'content_type' / 'sport' / 'league'
    picks(filters)          ledger rows (pick_results view), newest first
    pick(id)                one ledger row, or null
    legs(pickIds)           parlay legs for those picks, grouped: Map pickId -> [legs]
    rangeFrom(range)        '7d' | '30d' | 'season' | 'all' -> Date or null

  filters = { sport, contentType, range } (all optional)
*/
(function () {
  "use strict";

  const cfg = window.SHARKSHEET_CONFIG || {};
  let client = null;
  let teamsPromise = null;

  /** True when a key is a server-only secret (new "sb_secret_" keys or a service_role JWT). */
  function isSecretKey(key) {
    if (/^sb_secret_/.test(key)) return true;
    const parts = key.split(".");
    if (parts.length === 3) {
      try {
        const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
        return payload.role === "service_role";
      } catch (e) {
        return false;
      }
    }
    return false;
  }

  function configured() {
    return Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey);
  }

  function getClient() {
    if (client) return client;
    if (!configured()) throw new Error("Sharksheet isn't connected to its database yet (js/config.js is empty).");
    if (isSecretKey(cfg.supabaseAnonKey)) {
      // Fail loudly: a secret key in the browser would give anyone full database access.
      throw new Error("js/config.js contains a SECRET key. Replace it with the public anon/publishable key.");
    }
    client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    return client;
  }

  async function run(query) {
    const { data, error } = await query;
    if (error) throw error;
    return data;
  }

  function teams() {
    if (!teamsPromise) {
      teamsPromise = run(
        getClient()
          .from("teams")
          .select("id, league, name, short_name, abbreviation, primary_color, secondary_color")
          .order("league")
          .order("name")
      ).then((rows) => new Map(rows.map((t) => [t.id, t])));
    }
    return teamsPromise;
  }

  /** Start date for a range filter. "Season" starts September 1 unless config says otherwise. */
  function rangeFrom(range, now = new Date()) {
    const day = 24 * 60 * 60 * 1000;
    if (range === "7d") return new Date(now - 7 * day);
    if (range === "30d") return new Date(now - 30 * day);
    if (range === "season") {
      if (cfg.seasonStart) return new Date(cfg.seasonStart + "T00:00:00");
      const year = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1; // month 8 = September
      return new Date(year, 8, 1);
    }
    return null;
  }

  function statsArgs(f = {}) {
    const from = rangeFrom(f.range);
    return {
      p_sport: f.sport || null,
      p_content_type: f.contentType || null,
      p_from: from ? from.toISOString() : null,
      p_to: null,
    };
  }

  async function pickStats(f) {
    const rows = await run(getClient().rpc("pick_stats", statsArgs(f)));
    return rows[0];
  }

  function pickStatsBy(group, f) {
    return run(getClient().rpc("pick_stats_by", Object.assign({ p_group: group }, statsArgs(f))));
  }

  function picks(f = {}) {
    let q = getClient().from("pick_results").select("*").order("created_at", { ascending: false }).limit(2000);
    if (f.sport) q = q.eq("sport", f.sport);
    if (f.contentType) q = q.eq("content_type", f.contentType);
    const from = rangeFrom(f.range);
    if (from) q = q.gte("event_start", from.toISOString());
    return run(q);
  }

  async function pick(id) {
    const rows = await run(getClient().from("pick_results").select("*").eq("id", id).limit(1));
    return rows[0] || null;
  }

  async function legs(pickIds) {
    const byPick = new Map();
    if (!pickIds.length) return byPick;
    const rows = await run(
      getClient().from("parlay_legs").select("*").in("pick_id", pickIds).order("leg_number")
    );
    for (const leg of rows) {
      if (!byPick.has(leg.pick_id)) byPick.set(leg.pick_id, []);
      byPick.get(leg.pick_id).push(leg);
    }
    return byPick;
  }

  window.DB = { configured, client: getClient, run, teams, pickStats, pickStatsBy, picks, pick, legs, rangeFrom, isSecretKey };
})();
