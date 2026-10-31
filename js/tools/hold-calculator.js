/*
  Hold (vig) calculator: how much of every dollar bet the sportsbook keeps on a market.
  Lower hold = a better deal for the bettor.
*/
(function () {
  "use strict";
  const form = document.getElementById("tool-form");
  const drawField = document.getElementById("draw-field");
  const inputs = [document.getElementById("side-1"), document.getElementById("side-2"), document.getElementById("side-3")];
  const hero = document.getElementById("hero");
  const list = document.getElementById("rows");
  const empty = document.getElementById("empty");
  const results = document.getElementById("results-body");
  const NAMES = ["Side 1", "Side 2", "Draw"];
  let current = null;

  function run() {
    const n = form.elements.ways.value === "3" ? 3 : 2;
    drawField.hidden = n === 2;
    if (n === 2) UI.setError(inputs[2], "");
    const odds = inputs.slice(0, n).map((input) => UI.read(input, Odds.parseAmerican));
    if (odds.some((o) => o === null)) {
      current = null;
      results.hidden = true;
      empty.hidden = false;
      return;
    }
    const decimals = odds.map(Odds.americanToDecimal);
    const nv = Odds.noVig(decimals);
    current = { odds, hold: nv.hold };
    hero.textContent = Odds.formatPercent(nv.hold, 2);
    UI.rows(list, [
      ...decimals.map((d, i) => [NAMES[i] + " implied", Odds.formatPercent(1 / d)]),
      ["Total implied", Odds.formatPercent(1 + nv.overround)],
      ["Overround", Odds.formatPercent(nv.overround, 2)],
      ["Book keeps per $100 bet", Odds.formatMoney(100 * nv.hold)],
    ]);
    results.hidden = false;
    empty.hidden = true;
  }

  UI.liveForm(form, run);
  UI.copyButton(document.getElementById("copy"), () => {
    if (!current) return "";
    return (
      `${current.odds.map(Odds.formatAmerican).join(" / ")} has a ${Odds.formatPercent(current.hold, 2)} hold. ` +
      `sharksheet.io/tools/hold-calculator/`
    );
  });
})();
