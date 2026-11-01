/*
  odds.js — all of Sharksheet's betting maths in one place.

  Pure functions only: no page code, no network. Every calculator, the pick
  ledger and the bet tracker use these, so a number is worked out the same way
  everywhere. /tests.html checks them in the browser.

  Works in two places:
    Browser:  <script src="/js/odds.js"></script>  ->  window.Odds
    Node (Netlify Functions):  const Odds = require("../../js/odds.js")

  Conventions
  - "decimal" odds include the stake: 2.50 means a $1 bet returns $2.50.
  - American odds are numbers like 185 or -110. Anything from -99 to +99 is invalid.
  - Probabilities are 0–1 inside the maths; pages turn them into percentages.
  - Bad input throws an OddsError whose message can be shown to the user as-is.
*/
(function (root) {
  "use strict";

  /** An error with a plain-English message that's safe to show on the page. */
  class OddsError extends Error {
    constructor(message) {
      super(message);
      this.name = "OddsError";
    }
  }

  // ---------- Input parsing ----------

  /**
   * Turn user input into a number. Accepts "1,250", " 25 ", "−110" (typographic minus).
   * Returns NaN for empty or junk input so callers can decide what to say.
   */
  function toNumber(input) {
    if (typeof input === "number") return input;
    if (input === null || input === undefined) return NaN;
    const cleaned = String(input).trim().replace(/[−–]/g, "-").replace(/[,$\s]/g, "");
    if (cleaned === "" || !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return NaN;
    return Number(cleaned);
  }

  /** Read American odds ("+185", "185", "-110"). Throws on anything that isn't valid odds. */
  function parseAmerican(input) {
    const n = toNumber(input);
    if (!Number.isFinite(n)) throw new OddsError("Enter American odds like +150 or -110.");
    if (Math.abs(n) < 100) throw new OddsError("American odds are +100 or more, or -100 or less.");
    return n;
  }

  /** Read decimal odds ("2.5"). Must be above 1.00. */
  function parseDecimal(input) {
    const n = toNumber(input);
    if (!Number.isFinite(n)) throw new OddsError("Enter decimal odds like 2.50.");
    if (n <= 1) throw new OddsError("Decimal odds must be above 1.00.");
    return n;
  }

  /** Read fractional odds ("5/2", "11/10", or "3" meaning 3/1). Returns { num, den }. */
  function parseFractional(input) {
    const s = String(input ?? "").trim().replace(/\s+/g, "");
    const m = /^(\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?$/.exec(s);
    if (!m) throw new OddsError("Enter fractional odds like 5/2.");
    const num = Number(m[1]);
    const den = m[2] === undefined ? 1 : Number(m[2]);
    if (num <= 0 || den <= 0) throw new OddsError("Both parts of fractional odds must be above 0.");
    return { num, den };
  }

  /** Read a stake or bankroll in dollars. Must be above 0. */
  function parseStake(input, label = "Stake") {
    const n = toNumber(input);
    if (!Number.isFinite(n)) throw new OddsError(label + " must be a number, like 25.");
    if (n <= 0) throw new OddsError(label + " must be more than 0.");
    return n;
  }

  /** Read a probability typed as a percentage ("55" or "55%"). Returns 0–1. */
  function parsePercent(input, label = "Probability") {
    const n = toNumber(String(input ?? "").replace("%", ""));
    if (!Number.isFinite(n)) throw new OddsError(label + " must be a number, like 55.");
    if (n <= 0 || n >= 100) throw new OddsError(label + " must be between 0 and 100.");
    return n / 100;
  }

  // ---------- Conversions ----------

  function americanToDecimal(american) {
    const a = parseAmerican(american);
    return a > 0 ? 1 + a / 100 : 1 + 100 / Math.abs(a);
  }

  /** Decimal to American. 2.00 gives +100. Not rounded: use formatAmerican to display. */
  function decimalToAmerican(decimal) {
    const d = parseDecimal(decimal);
    return d >= 2 ? (d - 1) * 100 : -100 / (d - 1);
  }

  function fractionalToDecimal(fraction) {
    const { num, den } = typeof fraction === "object" ? fraction : parseFractional(fraction);
    return 1 + num / den;
  }

  /**
   * Decimal to the simplest fraction (denominator up to 100) that matches the profit part.
   * 2.50 -> 3/2, 1.909 -> 10/11. Uses continued fractions.
   */
  function decimalToFractional(decimal) {
    const x = parseDecimal(decimal) - 1;
    let [h0, h1, k0, k1] = [0, 1, 1, 0]; // convergents h/k
    let rest = x;
    let best = { num: Math.round(x), den: 1 };
    for (let i = 0; i < 20; i++) {
      const a = Math.floor(rest);
      [h0, h1] = [h1, a * h1 + h0];
      [k0, k1] = [k1, a * k1 + k0];
      if (k1 > 100) break;
      best = { num: h1, den: k1 };
      const frac = rest - a;
      if (Math.abs(h1 / k1 - x) < 1e-9 || frac < 1e-9) break;
      rest = 1 / frac;
    }
    return best;
  }

  /** Chance the price implies, including the book's margin. 2.00 -> 0.5. */
  function impliedProbability(decimal) {
    return 1 / parseDecimal(decimal);
  }

  /** Probability (0–1, exclusive) to decimal odds. */
  function probabilityToDecimal(p) {
    if (!(p > 0 && p < 1)) throw new OddsError("Probability must be between 0% and 100%.");
    return 1 / p;
  }

  // ---------- Payouts ----------

  /** Total returned on a win, stake included. $100 at 2.85 pays $285. */
  function payout(stake, decimal) {
    return parseStake(stake) * parseDecimal(decimal);
  }

  /** Winnings only, stake not included. $100 at 2.85 profits $185. */
  function profit(stake, decimal) {
    return parseStake(stake) * (parseDecimal(decimal) - 1);
  }

  // ---------- Parlays ----------

  /**
   * Combined decimal odds for a parlay.
   * legs: array of decimal odds, or of { decimal, status } where a "push" or "void"
   * leg drops out (counts as 1.00), which is how sportsbooks settle them.
   * A losing leg makes the whole parlay pay 0, so status "loss" returns 0.
   */
  function parlayDecimal(legs) {
    if (!Array.isArray(legs) || legs.length === 0) throw new OddsError("Add at least one leg.");
    let total = 1;
    for (const leg of legs) {
      const d = typeof leg === "object" ? leg.decimal : leg;
      const status = typeof leg === "object" ? leg.status : undefined;
      if (status === "loss") return 0;
      if (status === "push" || status === "void") continue;
      total *= parseDecimal(d);
    }
    return total;
  }

  /** Everything the parlay calculator shows, from American odds per leg and a stake. */
  function parlay(americanLegs, stake) {
    const decimals = americanLegs.map(americanToDecimal);
    const decimal = parlayDecimal(decimals);
    const s = parseStake(stake);
    return {
      legs: decimals.length,
      decimal,
      american: decimalToAmerican(decimal),
      impliedProbability: 1 / decimal,
      payout: s * decimal,
      profit: s * (decimal - 1),
    };
  }

  // ---------- Fair odds, hold ----------

  /** Check a 2-way or 3-way market and return the decimal odds of each side. */
  function marketDecimals(sides) {
    if (!Array.isArray(sides) || (sides.length !== 2 && sides.length !== 3)) {
      throw new OddsError("A market needs 2 sides (or 3 with a draw).");
    }
    return sides.map(parseDecimal);
  }

  /**
   * The book's hold (vig): the share of all money bet the book keeps if it's
   * balanced. hold = 1 - 1 / (sum of implied probabilities).
   * -110 / -110 gives about 4.55%.
   */
  function hold(decimalSides) {
    const total = marketDecimals(decimalSides).reduce((sum, d) => sum + 1 / d, 0);
    return 1 - 1 / total;
  }

  /**
   * No-vig fair odds: take the book's margin out by scaling each side's implied
   * probability so they add up to 100%.
   * Returns { probabilities, decimals, americans, hold, overround }.
   */
  function noVig(decimalSides) {
    const ds = marketDecimals(decimalSides);
    const implied = ds.map((d) => 1 / d);
    const total = implied.reduce((a, b) => a + b, 0);
    const probabilities = implied.map((p) => p / total);
    const decimals = probabilities.map((p) => 1 / p);
    return {
      probabilities,
      decimals,
      americans: decimals.map(decimalToAmerican),
      hold: 1 - 1 / total,
      overround: total - 1,
    };
  }

  // ---------- Hedge ----------

  /**
   * How much to bet on the other side to lock in a result.
   * mode "profit": the same profit whichever side wins.
   * mode "breakeven": get the hedge money back if it wins; the original bet keeps its upside.
   * Returns { hedgeStake, ifOriginalWins, ifHedgeWins } (profits, can be negative).
   */
  function hedge(originalStake, originalDecimal, hedgeDecimal, mode = "profit") {
    const s = parseStake(originalStake, "Original stake");
    const od = parseDecimal(originalDecimal);
    const hd = parseDecimal(hedgeDecimal);
    let hedgeStake;
    if (mode === "profit") hedgeStake = (s * od) / hd;
    else if (mode === "breakeven") hedgeStake = s / (hd - 1);
    else throw new OddsError('Hedge mode must be "profit" or "breakeven".');
    return {
      hedgeStake,
      ifOriginalWins: s * (od - 1) - hedgeStake,
      ifHedgeWins: hedgeStake * (hd - 1) - s,
    };
  }

  // ---------- Kelly ----------

  /**
   * Kelly stake as a share of bankroll.
   * winProbability: your own estimate (0–1). fraction: 1, 0.5 or 0.25 for full/half/quarter.
   * Returns { edge, fullFraction, fraction, hasEdge }. With no edge the stake is 0.
   */
  function kelly(decimal, winProbability, fraction = 1) {
    const d = parseDecimal(decimal);
    const p = winProbability;
    if (!(p > 0 && p < 1)) throw new OddsError("Win chance must be between 0% and 100%.");
    if (!(fraction > 0 && fraction <= 1)) throw new OddsError("Kelly fraction must be between 0 and 1.");
    const b = d - 1;
    const edge = p * d - 1; // expected profit per $1
    const full = (b * p - (1 - p)) / b;
    const hasEdge = edge > 0;
    return {
      edge,
      fullFraction: hasEdge ? full : 0,
      fraction: hasEdge ? full * fraction : 0,
      hasEdge,
    };
  }

  // ---------- Arbitrage ----------

  /**
   * Stakes that return the same amount whichever outcome wins, across 2 or 3 sides.
   * It's an arb only when the implied probabilities add up to under 100%.
   * Returns { isArb, stakes, payout, profit, profitPercent, totalImplied }.
   */
  function arbitrage(decimalSides, totalStake) {
    const ds = marketDecimals(decimalSides);
    const total = parseStake(totalStake, "Total stake");
    const implied = ds.map((d) => 1 / d);
    const sum = implied.reduce((a, b) => a + b, 0);
    const stakes = implied.map((p) => (total * p) / sum);
    const payoutAmount = total / sum;
    return {
      isArb: sum < 1,
      stakes,
      payout: payoutAmount,
      profit: payoutAmount - total,
      profitPercent: 1 / sum - 1,
      totalImplied: sum,
    };
  }

  // ---------- Records ----------

  /**
   * Record and returns for a list of settled bets or picks.
   * Each item: { status, american, stake } where stake is units or dollars,
   * status is win / loss / push / void / pending / cashout (with cashout: total cashed out).
   *
   * - Record (W-L-P) counts pushes. Voids and pending are left out.
   * - Win rate = wins / (wins + losses): pushes don't count either way.
   * - ROI = profit / amount risked on bets that were settled with action
   *   (wins, losses, pushes, cash-outs). Voids are refunded, so not risked.
   */
  function summarize(items) {
    const r = { wins: 0, losses: 0, pushes: 0, voids: 0, pending: 0, cashouts: 0, profit: 0, risked: 0 };
    for (const it of items || []) {
      const stake = toNumber(it.stake);
      if (!(stake > 0)) throw new OddsError("Every bet needs a stake above 0.");
      switch (it.status) {
        case "win":
          r.wins += 1;
          r.profit += stake * (americanToDecimal(it.american) - 1);
          r.risked += stake;
          break;
        case "loss":
          r.losses += 1;
          r.profit -= stake;
          r.risked += stake;
          break;
        case "push":
          r.pushes += 1;
          r.risked += stake;
          break;
        case "cashout": {
          const back = toNumber(it.cashout);
          if (!(back >= 0)) throw new OddsError("A cash-out needs the amount you got back.");
          r.cashouts += 1;
          r.profit += back - stake;
          r.risked += stake;
          break;
        }
        case "void":
          r.voids += 1;
          break;
        case "pending":
          r.pending += 1;
          break;
        default:
          throw new OddsError("Unknown bet status: " + it.status);
      }
    }
    const decided = r.wins + r.losses;
    r.winRate = decided ? r.wins / decided : null; // null = no graded bets yet
    r.roi = r.risked ? r.profit / r.risked : null;
    return r;
  }

  // ---------- Comparing books: best price, fair odds, +EV (ported from Locksheet) ----------

  /** Best price for the bettor (highest payout) among American prices; missing ones are skipped. */
  function bestPrice(americans) {
    let best = null;
    for (const a of americans || []) {
      if (a == null || !Number.isFinite(a)) continue;
      if (best === null || americanToDecimal(a) > americanToDecimal(best)) best = a;
    }
    return best;
  }

  /**
   * Consensus fair probabilities: each book's market has its margin removed, then they're averaged.
   * markets = one complete market per book, American prices, outcomes in the same order.
   */
  function consensusNoVig(markets) {
    if (!markets || !markets.length) throw new OddsError("Need at least one book's market.");
    const n = markets[0].length;
    const fair = markets.map((m) => {
      if (m.length !== n) throw new OddsError("Every book must price the same outcomes.");
      return noVig(m.map(americanToDecimal)).probabilities;
    });
    return fair[0].map((_, i) => fair.reduce((sum, p) => sum + p[i], 0) / fair.length);
  }

  /** Expected value per 1 unit staked at an American price, given a fair win probability. 0.05 = +5%. */
  function expectedValue(american, fairProbability) {
    if (!(fairProbability > 0 && fairProbability < 1)) throw new OddsError("Fair probability must be between 0 and 1.");
    return fairProbability * americanToDecimal(american) - 1;
  }

  /**
   * +EV finder: each book's prices against a no-vig consensus of the OTHER books (so a book never
   * grades itself). Needs minOtherBooks complete markets to call anything fair.
   * books = [{ bookId, prices: [american, ...] }] -> spots sorted best first:
   * [{ bookId, outcomeIndex, price, fairProbability, fairPrice, ev, consensusBooks }]
   */
  function findPositiveEv(books, { minEv = 0, minOtherBooks = 2 } = {}) {
    const n = books[0] ? books[0].prices.length : 0;
    if (books.some((b) => b.prices.length !== n)) throw new OddsError("Every book must price the same outcomes.");
    const spots = [];
    for (const book of books) {
      const others = books.filter((b) => b.bookId !== book.bookId);
      if (others.length < minOtherBooks) continue;
      const fair = consensusNoVig(others.map((b) => b.prices));
      book.prices.forEach((price, outcomeIndex) => {
        const ev = expectedValue(price, fair[outcomeIndex]);
        if (ev > minEv) {
          spots.push({
            bookId: book.bookId, outcomeIndex, price,
            fairProbability: fair[outcomeIndex],
            fairPrice: decimalToAmerican(1 / fair[outcomeIndex]),
            ev, consensusBooks: others.length,
          });
        }
      });
    }
    return spots.sort((a, b) => b.ev - a.ev);
  }

  // ---------- Formatting (shared so every page shows numbers the same way) ----------

  /** +185 / -110. Rounded to whole numbers; exactly 2.00 shows as +100. */
  function formatAmerican(american) {
    const n = Math.round(american);
    return n > 0 ? "+" + n : String(n);
  }

  function formatDecimal(decimal) {
    return decimal.toFixed(2);
  }

  function formatFractional({ num, den }) {
    return num + "/" + den;
  }

  /** 0.5234 -> "52.3%" */
  function formatPercent(p, digits = 1) {
    return (p * 100).toFixed(digits) + "%";
  }

  /** 1234.5 -> "$1,234.50". currency: "USD" or "CAD". */
  function formatMoney(amount, currency = "USD") {
    const s = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
    return currency === "CAD" ? s.replace("$", "CA$") : s;
  }

  /** 1.85 -> "+1.85u", -1 -> "-1.00u" */
  function formatUnits(units) {
    const fixed = Math.abs(units).toFixed(2);
    return (units > 0 ? "+" : units < 0 ? "-" : "") + fixed + "u";
  }

  const api = {
    OddsError,
    toNumber,
    parseAmerican,
    parseDecimal,
    parseFractional,
    parseStake,
    parsePercent,
    americanToDecimal,
    decimalToAmerican,
    fractionalToDecimal,
    decimalToFractional,
    impliedProbability,
    probabilityToDecimal,
    payout,
    profit,
    parlayDecimal,
    parlay,
    hold,
    noVig,
    hedge,
    kelly,
    arbitrage,
    summarize,
    bestPrice,
    consensusNoVig,
    expectedValue,
    findPositiveEv,
    formatAmerican,
    formatDecimal,
    formatFractional,
    formatPercent,
    formatMoney,
    formatUnits,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Odds = api;
})(typeof window !== "undefined" ? window : globalThis);
