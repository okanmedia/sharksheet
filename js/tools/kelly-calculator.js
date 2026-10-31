/*
  Kelly calculator: how much of your bankroll to bet when you think a side's real
  chance is better than the price says. Full, half or quarter Kelly.
  With no edge (your chance doesn't beat the price) it says not to bet.
*/
(function () {
  "use strict";
  const form = document.getElementById("tool-form");
  const oddsInput = document.getElementById("odds");
  const chanceInput = document.getElementById("chance");
  const bankrollInput = document.getElementById("bankroll");
  const hero = document.getElementById("hero");
  const list = document.getElementById("rows");
  const notice = document.getElementById("notice");
  const empty = document.getElementById("empty");
  const results = document.getElementById("results-body");
  const FRACTION_NAMES = { 1: "Full", 0.5: "Half", 0.25: "Quarter" };
  let current = null;

  function run() {
    const fraction = Number(form.elements.fraction.value);
    const odds = UI.read(oddsInput, Odds.parseAmerican);
    const chance = UI.read(chanceInput, (v) => Odds.parsePercent(v, "Your win chance"));
    const bankroll = UI.read(bankrollInput, (v) => Odds.parseStake(v, "Bankroll"));
    if (odds === null || chance === null || bankroll === null) {
      current = null;
      results.hidden = true;
      empty.hidden = false;
      return;
    }
    const d = Odds.americanToDecimal(odds);
    const k = Odds.kelly(d, chance, fraction);
    const stake = bankroll * k.fraction;
    current = { k, stake, odds, fraction };
    hero.textContent = Odds.formatMoney(stake);
    UI.rows(list, [
      [FRACTION_NAMES[fraction] + " Kelly", Odds.formatPercent(k.fraction, 2) + " of bankroll"],
      ["Your edge", Odds.formatPercent(k.edge, 2)],
      ["Price implies", Odds.formatPercent(1 / d)],
      ["You say", Odds.formatPercent(chance)],
    ]);
    notice.hidden = false;
    if (k.hasEdge) {
      notice.className = "notice notice--good";
      notice.textContent = "Kelly assumes your win chance is right. If you're not sure, half or quarter Kelly is the safer play.";
    } else {
      notice.className = "notice";
      notice.textContent = "No edge at this price: your chance doesn't beat what the odds already imply. Kelly says don't bet.";
    }
    results.hidden = false;
    empty.hidden = true;
  }

  UI.liveForm(form, run);
  UI.copyButton(document.getElementById("copy"), () => {
    if (!current) return "";
    const { k, stake, odds, fraction } = current;
    return k.hasEdge
      ? `${FRACTION_NAMES[fraction]} Kelly at ${Odds.formatAmerican(odds)}: bet ${Odds.formatMoney(stake)} ` +
          `(${Odds.formatPercent(k.fraction, 2)} of bankroll). sharksheet.io/tools/kelly-calculator/`
      : `No edge at ${Odds.formatAmerican(odds)}: Kelly says skip it. sharksheet.io/tools/kelly-calculator/`;
  });
})();
