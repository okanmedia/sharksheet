/*
  Odds converter: type in any one box (American, decimal, fractional or implied %)
  and the other three update. Uses Odds from /js/odds.js and UI from /js/ui.js.
*/
(function () {
  "use strict";
  const form = document.getElementById("tool-form");
  const fields = {
    american: document.getElementById("american"),
    decimal: document.getElementById("decimal"),
    fractional: document.getElementById("fractional"),
    implied: document.getElementById("implied"),
  };
  const hero = document.getElementById("hero");
  const list = document.getElementById("rows");
  const empty = document.getElementById("empty");
  const results = document.getElementById("results-body");

  // Each box knows how to turn its own text into decimal odds.
  const toDecimal = {
    american: (v) => Odds.americanToDecimal(v),
    decimal: (v) => Odds.parseDecimal(v),
    fractional: (v) => Odds.fractionalToDecimal(v),
    implied: (v) => Odds.probabilityToDecimal(Odds.parsePercent(v, "Implied probability")),
  };

  let lastEdited = "american";
  let current = null; // decimal odds of the last valid entry
  Object.entries(fields).forEach(([key, input]) => input.addEventListener("input", () => (lastEdited = key)));

  function run() {
    const source = fields[lastEdited];
    const d = UI.read(source, toDecimal[lastEdited]);
    if (d === null) {
      current = null;
      results.hidden = true;
      empty.hidden = false;
      return;
    }
    current = d;
    // Fill the other boxes, never the one being typed in.
    const values = {
      american: Odds.formatAmerican(Odds.decimalToAmerican(d)),
      decimal: Odds.formatDecimal(d),
      fractional: Odds.formatFractional(Odds.decimalToFractional(d)),
      implied: (100 / d).toFixed(1),
    };
    for (const [key, input] of Object.entries(fields)) {
      if (key !== lastEdited) {
        input.value = values[key];
        UI.setError(input, "");
      }
    }
    hero.textContent = Odds.formatMoney(100 * d);
    UI.rows(list, [
      ["American", values.american],
      ["Decimal", values.decimal],
      ["Fractional", values.fractional],
      ["Implied chance", values.implied + "%"],
      ["Profit on $100", Odds.formatMoney(100 * (d - 1))],
    ]);
    results.hidden = false;
    empty.hidden = true;
  }

  UI.liveForm(form, run);
  UI.copyButton(document.getElementById("copy"), () => {
    if (current === null) return "";
    const d = current;
    return (
      `${Odds.formatAmerican(Odds.decimalToAmerican(d))} = ${Odds.formatDecimal(d)} decimal = ` +
      `${Odds.formatFractional(Odds.decimalToFractional(d))} = ${(100 / d).toFixed(1)}% implied. ` +
      `$100 pays ${Odds.formatMoney(100 * d)}. sharksheet.io/tools/odds-converter/`
    );
  });
})();
