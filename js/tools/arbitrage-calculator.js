/*
  Arbitrage calculator: when two (or three) sportsbooks disagree enough, betting every
  side can pay the same whichever wins. Shows each stake and the locked-in profit,
  or says plainly when there's no arb.
*/
(function () {
  "use strict";
  const form = document.getElementById("tool-form");
  const drawField = document.getElementById("draw-field");
  const inputs = [document.getElementById("side-1"), document.getElementById("side-2"), document.getElementById("side-3")];
  const totalInput = document.getElementById("total");
  const hero = document.getElementById("hero");
  const heroLabel = document.getElementById("hero-label");
  const list = document.getElementById("rows");
  const notice = document.getElementById("notice");
  const empty = document.getElementById("empty");
  const results = document.getElementById("results-body");
  const NAMES = ["Side 1", "Side 2", "Draw"];
  let current = null;

  function run() {
    const n = form.elements.ways.value === "3" ? 3 : 2;
    drawField.hidden = n === 2;
    if (n === 2) UI.setError(inputs[2], "");
    const odds = inputs.slice(0, n).map((input) => UI.read(input, Odds.parseAmerican));
    const total = UI.read(totalInput, (v) => Odds.parseStake(v, "Total stake"));
    if (total === null || odds.some((o) => o === null)) {
      current = null;
      results.hidden = true;
      empty.hidden = false;
      return;
    }
    const a = Odds.arbitrage(odds.map(Odds.americanToDecimal), total);
    current = { a, odds };
    heroLabel.textContent = a.isArb ? "Guaranteed profit" : "Result either way";
    hero.textContent = UI.signedMoney(a.profit);
    hero.className = "results__big " + UI.profitClass(a.profit); // a profit figure: results colours, never brass
    UI.rows(list, [
      ...a.stakes.map((s, i) => [`Bet on ${NAMES[i]} (${Odds.formatAmerican(odds[i])})`, Odds.formatMoney(s)]),
      ["Pays back", Odds.formatMoney(a.payout)],
      ["Return", (a.profitPercent >= 0 ? "+" : "") + Odds.formatPercent(a.profitPercent, 2), UI.profitClass(a.profit)],
      ["Total implied", Odds.formatPercent(a.totalImplied, 2)],
    ]);
    notice.hidden = false;
    if (a.isArb) {
      notice.className = "notice notice--good";
      notice.textContent = "It's an arb. Prices move fast, so place both bets quickly and check limits at each book.";
    } else {
      notice.className = "notice";
      notice.textContent = "No arb here: the prices add up to 100% or more, so betting every side loses money.";
    }
    results.hidden = false;
    empty.hidden = true;
  }

  UI.liveForm(form, run);
  UI.copyButton(document.getElementById("copy"), () => {
    if (!current) return "";
    const { a, odds } = current;
    if (!a.isArb) return `${odds.map(Odds.formatAmerican).join(" / ")}: no arb. sharksheet.io/tools/arbitrage-calculator/`;
    const stakes = a.stakes.map((s, i) => `${Odds.formatMoney(s)} on ${Odds.formatAmerican(odds[i])}`).join(", ");
    return `Arb: ${stakes} locks in ${Odds.formatMoney(a.profit)} (${Odds.formatPercent(a.profitPercent, 2)}). sharksheet.io/tools/arbitrage-calculator/`;
  });
})();
