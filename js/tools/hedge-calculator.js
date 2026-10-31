/*
  Hedge calculator: given an open bet and the price on the other side now, how much
  to bet to lock in the same profit either way, or to break even if the hedge wins.
*/
(function () {
  "use strict";
  const form = document.getElementById("tool-form");
  const stakeInput = document.getElementById("original-stake");
  const origInput = document.getElementById("original-odds");
  const hedgeInput = document.getElementById("hedge-odds");
  const hero = document.getElementById("hero");
  const list = document.getElementById("rows");
  const notice = document.getElementById("notice");
  const empty = document.getElementById("empty");
  const results = document.getElementById("results-body");
  let current = null;

  function run() {
    const mode = form.elements.mode.value; // "profit" or "breakeven"
    const stake = UI.read(stakeInput, (v) => Odds.parseStake(v, "Original stake"));
    const orig = UI.read(origInput, Odds.parseAmerican);
    const hedgeOdds = UI.read(hedgeInput, Odds.parseAmerican);
    if (stake === null || orig === null || hedgeOdds === null) {
      current = null;
      results.hidden = true;
      empty.hidden = false;
      return;
    }
    const h = Odds.hedge(stake, Odds.americanToDecimal(orig), Odds.americanToDecimal(hedgeOdds), mode);
    current = { h, mode, hedgeOdds };
    hero.textContent = Odds.formatMoney(h.hedgeStake);
    UI.rows(list, [
      ["If your original bet wins", UI.signedMoney(h.ifOriginalWins), UI.profitClass(h.ifOriginalWins)],
      ["If the hedge wins", UI.signedMoney(h.ifHedgeWins), UI.profitClass(h.ifHedgeWins)],
      ["Total staked", Odds.formatMoney(stake + h.hedgeStake)],
    ]);
    // Say plainly when a "guaranteed" hedge actually locks in a loss.
    const worst = Math.min(h.ifOriginalWins, h.ifHedgeWins);
    notice.hidden = false;
    if (mode === "profit" && worst > 0) {
      notice.className = "notice notice--good";
      notice.textContent = `Locks in ${Odds.formatMoney(worst)} whichever side wins.`;
    } else if (mode === "profit") {
      notice.className = "notice";
      notice.textContent = `At these prices a full hedge locks in a loss of ${Odds.formatMoney(-worst)}. You might prefer to let it ride or hedge less.`;
    } else {
      notice.className = "notice";
      notice.textContent = "If the hedge wins you get your money back; if your original bet wins you keep the upside.";
    }
    results.hidden = false;
    empty.hidden = true;
  }

  UI.liveForm(form, run);
  UI.copyButton(document.getElementById("copy"), () => {
    if (!current) return "";
    const { h, hedgeOdds } = current;
    return (
      `Hedge ${Odds.formatMoney(h.hedgeStake)} at ${Odds.formatAmerican(hedgeOdds)}. ` +
      `Original wins: ${UI.signedMoney(h.ifOriginalWins)}. Hedge wins: ${UI.signedMoney(h.ifHedgeWins)}. ` +
      `sharksheet.io/tools/hedge-calculator/`
    );
  });
})();
