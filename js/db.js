/*
  db.js — the one place the browser talks to Supabase.
  Load order:
    <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.99.3/dist/umd/supabase.js" defer></script>  (signed-in pages only)
    <script src="/js/config.js" defer></script>
    <script src="/js/db.js" defer></script>

  Reading the public ledger (teams, picks, stats) uses plain fetch() against
  Supabase's REST API, so public pages (/record, /pick) don't need the
  supabase-js library at all. Pages with sign-in (/tracker, /admin) load
  supabase-js and use client().

  window.DB:
    configured()            true once config.js has the URL and public key
    client()                the supabase-js client (throws if not configured or not loaded)
    run(query)              await a supabase-js query; throws its error, returns data
    select(table, query)    public read: GET /rest/v1/{table}?{query} -> rows
    teams()                 Map of team id -> team (loaded once per page)
    pickStats(filters)      headline numbers from the pick_stats() database function
    pickStatsBy(group, f)   the same, split by 'content_type' / 'sport' / 'league'
    picks(filters)          ledger rows (pick_results view), newest first
    pick(id)                one ledger row, or null
    legs(pickIds)           parlay legs for those picks, grouped: Map pickId -> [legs]
    rangeFrom(range)        '7d' | '30d' | 'season' | 'all' -> Date or null
    oddsBoard(books, league) games with the main line and best price per side among those books
    event(id)               one game, or null
    eventOdds(id)           { markets: [...], prices: [...] } every book's current price for a game
    oddsHistory(marketId, books)  price history for one market (oldest first)
    oddsLines(books, league)      every book's main-line price per upcoming game (all pages)
    moneylineMoves(books, since, league)  each side's fair chance at `since` and now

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

  function checkConfig() {
    if (!configured()) throw new Error("Sharksheet isn't connected to its database yet (js/config.js is empty).");
    if (isSecretKey(cfg.supabaseAnonKey)) {
      // Fail loudly: a secret key in the browser would give anyone full database access.
      throw new Error("js/config.js contains a SECRET key. Replace it with the public anon/publishable key.");
    }
  }

  function getClient() {
    if (client) return client;
    checkConfig();
    client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    return client;
  }

  /** Public REST call with the anon key. path like "picks?select=*" or "rpc/pick_stats". */
  async function rest(path, body) {
    checkConfig();
    const headers = { apikey: cfg.supabaseAnonKey, Accept: "application/json" };
    // Legacy anon keys are JWTs and also go in Authorization; new sb_publishable_ keys only use apikey.
    if (cfg.supabaseAnonKey.startsWith("eyJ")) headers.Authorization = "Bearer " + cfg.supabaseAnonKey;
    if (body) headers["Content-Type"] = "application/json";
    const res = await fetch(cfg.supabaseUrl.replace(/\/$/, "") + "/rest/v1/" + path, {
      method: body ? "POST" : "GET",
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.message) || "Database request failed (" + res.status + ")");
    return data;
  }

  /** Supabase returns at most 1,000 rows per request: fetch page after page until a short one. */
  const PAGE = 1000;
  async function restAll(path, body) {
    const out = [];
    for (let offset = 0; ; offset += PAGE) {
      const rows = await rest(path + (path.includes("?") ? "&" : "?") + "limit=" + PAGE + "&offset=" + offset, body);
      out.push(...rows);
      if (rows.length < PAGE) return out;
    }
  }

  /** Public read. query is a URL query string, e.g. "select=id,status&status=neq.pending&order=graded_at.desc". */
  function select(table, query) {
    return rest(table + "?" + query);
  }

  async function run(query) {
    const { data, error } = await query;
    if (error) throw error;
    return data;
  }

  function teams() {
    if (!teamsPromise) {
      teamsPromise = select("teams", "select=id,league,name,short_name,abbreviation,primary_color,secondary_color&order=league.asc,name.asc")
        .then((rows) => new Map(rows.map((t) => [t.id, t])));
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
    const rows = await rest("rpc/pick_stats", statsArgs(f));
    return rows[0];
  }

  function pickStatsBy(group, f) {
    return rest("rpc/pick_stats_by", Object.assign({ p_group: group }, statsArgs(f)));
  }

  function picks(f = {}) {
    const q = new URLSearchParams({ select: "*", order: "created_at.desc", limit: "2000" });
    if (f.sport) q.set("sport", "eq." + f.sport);
    if (f.contentType) q.set("content_type", "eq." + f.contentType);
    const from = rangeFrom(f.range);
    if (from) q.set("event_start", "gte." + from.toISOString());
    return select("pick_results", q.toString());
  }

  async function pick(id) {
    const rows = await select("pick_results", "select=*&id=eq." + encodeURIComponent(id) + "&limit=1");
    return rows[0] || null;
  }

  async function legs(pickIds) {
    const byPick = new Map();
    if (!pickIds.length) return byPick;
    const rows = await select("parlay_legs", "select=*&pick_id=in.(" + pickIds.map(Number).join(",") + ")&order=leg_number.asc");
    for (const leg of rows) {
      if (!byPick.has(leg.pick_id)) byPick.set(leg.pick_id, []);
      byPick.get(leg.pick_id).push(leg);
    }
    return byPick;
  }

  // ---------- Odds (public) ----------
  function oddsBoard(books, league) {
    return rest("rpc/odds_board", { p_books: books, p_league: league || null });
  }

  async function event(id) {
    const rows = await select("events", "select=*&id=eq." + encodeURIComponent(id) + "&limit=1");
    return rows[0] || null;
  }

  async function eventOdds(id) {
    const markets = await select("markets", "select=id,type,line&event_id=eq." + encodeURIComponent(id));
    if (!markets.length) return { markets, prices: [] };
    const prices = await select(
      "odds_current",
      "select=market_id,outcome,book_id,price_american,line,updated_at&market_id=in.(" + markets.map((m) => m.id).join(",") + ")"
    );
    return { markets, prices };
  }

  function oddsLines(books, league) {
    return restAll("rpc/odds_lines", { p_books: books, p_league: league || null });
  }

  function moneylineMoves(books, since, league) {
    return rest("rpc/moneyline_moves", { p_books: books, p_since: since.toISOString(), p_league: league || null });
  }

  /** Newest 1,000 changes (Supabase's per-request cap), returned oldest first for charting. */
  async function oddsHistory(marketId, books) {
    const q = "select=outcome,book_id,price_american,captured_at&market_id=eq." + Number(marketId) +
      (books && books.length ? "&book_id=in.(" + books.map(encodeURIComponent).join(",") + ")" : "") +
      "&order=captured_at.desc&limit=1000";
    return (await select("odds_snapshots", q)).reverse();
  }

  window.DB = { configured, client: getClient, run, select, teams, oddsBoard, event, eventOdds, oddsHistory, oddsLines, moneylineMoves, pickStats, pickStatsBy, picks, pick, legs, rangeFrom, isSecretKey };
})();
