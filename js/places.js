/*
  places.js — every US state and Canadian province/territory: whether online
  sports betting is legal there, the minimum age, the problem-gambling
  helpline, and which sportsbooks are licensed. The one source for all of it
  (age gate, footer, odds tables, links). Never hard-code these in pages.

  Ported from Locksheet's packages/core/jurisdictions.
  SEED_AS_OF: licensing and helplines were last checked then. They change:
  have them verified (by counsel for licensing) before launch and regularly after.

  Works in the browser (window.Places) and in Node / Netlify Functions (require).

  Places:
    ALL                       every place { code, country, name, onlineLegal, minAge, helpline }
    BOOKS                     licensed sportsbooks { id, name, region }
    SEED_AS_OF                "2026-06"
    get(code)                 one place ("US-NJ", "CA-ON") or undefined
    fromGeo(country, region)  place from a geolocation result ("CA", "ON"), or undefined
    minAge(code, country)     age rule; unknown place -> strictest in the country, else 21
    helpline(code)            helpline number for the place (1-800-GAMBLER if unknown)
    booksFor(code)            sportsbooks licensed there ([] where online betting isn't legal)
    isLicensed(bookId, code)
    affiliateUrl(bookId, code)  the ONLY way to get a sportsbook link: null unless licensed and switched on
*/
(function (root) {
  "use strict";

  const SEED_AS_OF = "2026-06";
  const US_HELPLINE = "1-800-GAMBLER";

  const us = (abbr, name, onlineLegal, minAge = 21, helpline = US_HELPLINE) =>
    ({ code: "US-" + abbr, country: "US", name, onlineLegal, minAge, helpline });
  const ca = (abbr, name, onlineLegal, minAge, helpline) =>
    ({ code: "CA-" + abbr, country: "CA", name, onlineLegal, minAge, helpline });

  // onlineLegal = licensed online/mobile sports betting is live there (not retail-only).
  const ALL = [
    us("AL", "Alabama", false), us("AK", "Alaska", false),
    us("AZ", "Arizona", true, 21, "1-800-NEXT-STEP"), us("AR", "Arkansas", true),
    us("CA", "California", false), us("CO", "Colorado", true), us("CT", "Connecticut", true),
    us("DE", "Delaware", true), us("DC", "District of Columbia", true, 18), us("FL", "Florida", true),
    us("GA", "Georgia", false), us("HI", "Hawaii", false), us("ID", "Idaho", false),
    us("IL", "Illinois", true), us("IN", "Indiana", true), us("IA", "Iowa", true), us("KS", "Kansas", true),
    us("KY", "Kentucky", true, 18), us("LA", "Louisiana", true), us("ME", "Maine", true),
    us("MD", "Maryland", true), us("MA", "Massachusetts", true),
    us("MI", "Michigan", true, 21, "1-800-270-7117"), us("MN", "Minnesota", false),
    us("MS", "Mississippi", false), us("MO", "Missouri", true), us("MT", "Montana", true, 18),
    us("NE", "Nebraska", false), us("NV", "Nevada", true), us("NH", "New Hampshire", true, 18),
    us("NJ", "New Jersey", true), us("NM", "New Mexico", false),
    us("NY", "New York", true, 21, "1-877-8-HOPENY"), us("NC", "North Carolina", true),
    us("ND", "North Dakota", false), us("OH", "Ohio", true), us("OK", "Oklahoma", false),
    us("OR", "Oregon", true), us("PA", "Pennsylvania", true), us("RI", "Rhode Island", true, 18),
    us("SC", "South Carolina", false), us("SD", "South Dakota", false), us("TN", "Tennessee", true),
    us("TX", "Texas", false), us("UT", "Utah", false), us("VT", "Vermont", true), us("VA", "Virginia", true),
    us("WA", "Washington", false), us("WV", "West Virginia", true), us("WI", "Wisconsin", false),
    us("WY", "Wyoming", true, 18),

    ca("AB", "Alberta", true, 18, "1-866-332-2322"),
    ca("BC", "British Columbia", true, 19, "1-888-795-6111"),
    ca("MB", "Manitoba", true, 18, "1-800-463-1554"),
    ca("NB", "New Brunswick", true, 19, "1-800-461-1234"),
    ca("NL", "Newfoundland and Labrador", true, 19, "211"),
    ca("NS", "Nova Scotia", true, 19, "1-888-429-8167"),
    ca("ON", "Ontario", true, 19, "1-866-531-2600"),
    ca("PE", "Prince Edward Island", true, 19, "211"),
    ca("QC", "Quebec", true, 18, "1-800-461-0140"),
    ca("SK", "Saskatchewan", true, 19, "1-800-306-6789"),
    ca("NT", "Northwest Territories", false, 19, "211"),
    ca("NU", "Nunavut", false, 19, "211"),
    ca("YT", "Yukon", false, 19, "211"),
  ];

  /** Before we know the state/province: the strictest age in the country. */
  const DEFAULT_MIN_AGE = { US: 21, CA: 19 };

  // Licensed books only. Region variants are separate because their lines can differ.
  const BOOKS = [
    { id: "draftkings", name: "DraftKings", region: null },
    { id: "fanduel", name: "FanDuel", region: null },
    { id: "betmgm", name: "BetMGM", region: null },
    { id: "caesars", name: "Caesars Sportsbook", region: null },
    { id: "fanatics", name: "Fanatics Sportsbook", region: null },
    { id: "thescore", name: "theScore Bet", region: null },
    { id: "betrivers", name: "BetRivers", region: null },
    { id: "bet365", name: "bet365", region: null },
    { id: "hardrock", name: "Hard Rock Bet", region: null },
    { id: "circa", name: "Circa Sports", region: null },
    { id: "betly", name: "Betly", region: null },
    { id: "betsaracen", name: "BetSaracen", region: null },
    { id: "sportsbook-ri", name: "Sportsbook Rhode Island", region: null },
    { id: "sportsbet-mt", name: "Sports Bet Montana", region: null },
    // Ontario (iGaming Ontario)
    { id: "draftkings-on", name: "DraftKings", region: "ON" },
    { id: "fanduel-on", name: "FanDuel", region: "ON" },
    { id: "betmgm-on", name: "BetMGM", region: "ON" },
    { id: "caesars-on", name: "Caesars Sportsbook", region: "ON" },
    { id: "thescore-on", name: "theScore Bet", region: "ON" },
    { id: "betrivers-on", name: "BetRivers", region: "ON" },
    { id: "bet365-on", name: "bet365", region: "ON" },
    { id: "betway-on", name: "Betway", region: "ON" },
    { id: "northstar-on", name: "NorthStar Bets", region: "ON" },
    { id: "sportsinteraction-on", name: "Sports Interaction", region: "ON" },
    { id: "bet99-on", name: "BET99", region: "ON" },
    { id: "pointsbet-on", name: "PointsBet", region: "ON" },
    { id: "pinnacle-on", name: "Pinnacle", region: "ON" },
    // Canadian provincial lotteries
    { id: "proline-olg", name: "PROLINE+", region: "ON" },
    { id: "playnow", name: "PlayNow", region: "BC" },
    { id: "playalberta", name: "PlayAlberta", region: "AB" },
    { id: "misejeu", name: "Mise-o-jeu+", region: "QC" },
    { id: "proline-alc", name: "Pro·Line", region: "ATL" },
  ];

  const US_MAJORS = ["draftkings", "fanduel", "betmgm", "caesars", "fanatics", "thescore"];
  const ON_BOOKS = ["draftkings-on", "fanduel-on", "betmgm-on", "caesars-on", "thescore-on", "betrivers-on", "bet365-on",
    "betway-on", "northstar-on", "sportsinteraction-on", "bet99-on", "pointsbet-on", "pinnacle-on", "proline-olg"];

  /** Licensed online books per place. Places not listed have none. */
  const LICENSED = {
    "US-AZ": [...US_MAJORS, "bet365", "hardrock"],
    "US-AR": ["betly", "betsaracen"],
    "US-CO": [...US_MAJORS, "betrivers", "bet365", "hardrock", "circa"],
    "US-CT": ["draftkings", "fanduel", "fanatics"],
    "US-DE": ["betrivers"],
    "US-DC": ["betmgm", "caesars"],
    "US-FL": ["hardrock"],
    "US-IL": [...US_MAJORS, "betrivers", "circa"],
    "US-IN": [...US_MAJORS, "betrivers", "bet365", "hardrock"],
    "US-IA": [...US_MAJORS, "betrivers", "bet365", "hardrock", "circa"],
    "US-KS": [...US_MAJORS, "bet365"],
    "US-KY": [...US_MAJORS, "bet365", "circa"],
    "US-LA": [...US_MAJORS, "bet365"],
    "US-ME": ["draftkings", "caesars"],
    "US-MD": [...US_MAJORS, "bet365"],
    "US-MA": [...US_MAJORS],
    "US-MI": [...US_MAJORS, "betrivers"],
    "US-MO": [...US_MAJORS, "bet365", "circa"],
    "US-MT": ["sportsbet-mt"],
    "US-NV": ["betmgm", "caesars", "circa"],
    "US-NH": ["draftkings"],
    "US-NJ": [...US_MAJORS, "betrivers", "bet365", "hardrock"],
    "US-NY": [...US_MAJORS, "betrivers"],
    "US-NC": [...US_MAJORS, "bet365"],
    "US-OH": [...US_MAJORS, "betrivers", "bet365"],
    "US-OR": ["draftkings"],
    "US-PA": [...US_MAJORS, "betrivers"],
    "US-RI": ["sportsbook-ri"],
    "US-TN": [...US_MAJORS, "bet365", "hardrock"],
    "US-VT": ["draftkings", "fanduel", "fanatics"],
    "US-VA": [...US_MAJORS, "betrivers", "bet365", "hardrock"],
    "US-WV": [...US_MAJORS, "betrivers"],
    "US-WY": ["draftkings", "fanduel", "betmgm", "caesars", "fanatics"],
    "CA-ON": ON_BOOKS,
    "CA-AB": ["playalberta"],
    "CA-BC": ["playnow"],
    "CA-MB": ["playnow"],
    "CA-SK": ["playnow"],
    "CA-QC": ["misejeu"],
    "CA-NB": ["proline-alc"],
    "CA-NS": ["proline-alc"],
    "CA-PE": ["proline-alc"],
    "CA-NL": ["proline-alc"],
  };

  /**
   * Sportsbook links, per book per place. Every link is OFF until an affiliate
   * agreement for that place is signed. Add entries like:
   *   "fanduel|US-NJ": "https://...",
   */
  const AFFILIATE_LINKS = {};

  const byCode = new Map(ALL.map((p) => [p.code, p]));
  const bookById = new Map(BOOKS.map((b) => [b.id, b]));

  function get(code) {
    return byCode.get(String(code || "").toUpperCase());
  }

  function fromGeo(country, region) {
    if (!country || !region) return undefined;
    return get(country + "-" + region);
  }

  function minAge(code, country) {
    const p = get(code);
    if (p) return p.minAge;
    return DEFAULT_MIN_AGE[country] || 21;
  }

  function helpline(code) {
    const p = get(code);
    return p ? p.helpline : US_HELPLINE;
  }

  function isLicensed(bookId, code) {
    const p = get(code);
    return Boolean(p && p.onlineLegal && (LICENSED[p.code] || []).includes(bookId));
  }

  function booksFor(code) {
    const p = get(code);
    if (!p || !p.onlineLegal) return [];
    return (LICENSED[p.code] || []).map((id) => bookById.get(id)).filter(Boolean);
  }

  function affiliateUrl(bookId, code) {
    if (!isLicensed(bookId, code)) return null;
    return AFFILIATE_LINKS[bookId + "|" + get(code).code] || null;
  }

  const api = { ALL, BOOKS, SEED_AS_OF, US_HELPLINE, get, fromGeo, minAge, helpline, booksFor, isLicensed, affiliateUrl, book: (id) => bookById.get(id) };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Places = api;
})(typeof window !== "undefined" ? window : globalThis);
