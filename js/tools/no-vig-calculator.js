/*
  No-vig (fair odds) calculator: enter both sides of a market (or all three with a
  draw) and see each side's price with the sportsbook's margin taken out.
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

  function ways() {
    return form.elements.ways.value === "3" ? 3 : 2;
  }

  function run() {
    const n = ways();
    drawField.hidden = n === 2;
    if (n === 2) UI.setError(inputs[2], "");
    const odds = inputs.slice(0, n).map((input) => UI.read(input, Odds.parseAmerican));
    if (odds.some((o) => o === null)) {
      current = null;
      results.hidden = true;
      empty.hidden = false;
      return;
    }
    const nv = Odds.noVig(odds.map(Odds.americanToDecimal));
    current = { odds, nv };
    hero.textContent = nv.americans.map(Odds.formatAmerican).join(" / ");
    UI.rows(list, [
      ...nv.americans.map((a, i) => [
        NAMES[i] + " fair",
        `${Odds.formatAmerican(a)} · ${Odds.formatPercent(nv.probabilities[i])}`,
      ]),
      ["Book's hold", Odds.formatPercent(nv.hold, 2)],
    ]);
    results.hidden = false;
    empty.hidden = true;
  }

  UI.liveForm(form, run);
  UI.copyButton(document.getElementById("copy"), () => {
    if (!current) return "";
    const { odds, nv } = current;
    return (
      `Book: ${odds.map(Odds.formatAmerican).join(" / ")}. Fair (no-vig): ` +
      `${nv.americans.map(Odds.formatAmerican).join(" / ")}. Hold ${Odds.formatPercent(nv.hold, 2)}. ` +
      `sharksheet.io/tools/no-vig-calculator/`
    );
  });
})();
