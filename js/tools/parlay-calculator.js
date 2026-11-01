/*
  Parlay calculator: add or remove legs, see the combined odds and payout as you type.

  Money rain (the only calculator that has it): plays when the user presses
  Calculate, or when the result settles 800 ms after typing, AND the parlay has
  3+ legs AND the combined odds are +300 or longer.
*/
(function () {
  "use strict";
  const MAX_LEGS = 20;
  const RAIN_MIN_LEGS = 3;
  const RAIN_MIN_AMERICAN = 300;

  const form = document.getElementById("tool-form");
  const stakeInput = document.getElementById("stake");
  const legList = document.getElementById("legs");
  const template = document.getElementById("leg-template");
  const addBtn = document.getElementById("add-leg");
  const hero = document.getElementById("hero");
  const list = document.getElementById("rows");
  const empty = document.getElementById("empty");
  const results = document.getElementById("results-body");

  let nextId = 1; // keeps input ids unique even after legs are removed
  let current = null; // last good result
  let lastRained = ""; // result we already celebrated, so a re-settle doesn't replay it

  function addLeg(value = "") {
    if (legList.children.length >= MAX_LEGS) return;
    const li = template.content.firstElementChild.cloneNode(true);
    const id = "leg-" + nextId++;
    const input = li.querySelector("input");
    input.id = id;
    input.value = value;
    li.querySelector("label").htmlFor = id;
    legList.appendChild(li);
    wire(li);
  }

  /** Hook up a leg's remove button (legs in the HTML and legs added later). */
  function wire(li) {
    li.querySelector(".icon-btn").addEventListener("click", () => {
      if (legList.children.length > 1) {
        li.remove();
        renumber();
        form.dispatchEvent(new Event("input"));
      }
    });
    renumber();
  }

  // Leg numbers and labels follow the order on screen.
  function renumber() {
    [...legList.children].forEach((li, i) => {
      li.querySelector(".leg__n").textContent = i + 1;
      li.querySelector("label").textContent = "Leg " + (i + 1) + " odds";
      li.querySelector(".icon-btn").setAttribute("aria-label", "Remove leg " + (i + 1));
      li.querySelector(".icon-btn").disabled = legList.children.length === 1;
    });
    addBtn.disabled = legList.children.length >= MAX_LEGS;
  }

  function compute() {
    const stake = UI.read(stakeInput, (v) => Odds.parseStake(v));
    const odds = [...legList.querySelectorAll("input")].map((input) => UI.read(input, Odds.parseAmerican));
    if (stake === null || odds.length === 0 || odds.some((o) => o === null)) return null;
    return Odds.parlay(odds, stake);
  }

  function show(p) {
    current = p;
    if (!p) {
      results.hidden = true;
      empty.hidden = false;
      return;
    }
    hero.textContent = Odds.formatMoney(p.payout);
    UI.rows(list, [
      ["Legs", String(p.legs)],
      ["Combined odds", Odds.formatAmerican(p.american)],
      ["Decimal", Odds.formatDecimal(p.decimal)],
      ["Profit", Odds.formatMoney(p.profit)],
      ["Implied chance", Odds.formatPercent(p.impliedProbability, 2)],
    ]);
    results.hidden = false;
    empty.hidden = true;
  }

  function maybeRain(p, submitted) {
    if (!p || !window.MoneyRain) return;
    if (p.legs < RAIN_MIN_LEGS || Math.round(p.american) < RAIN_MIN_AMERICAN) return;
    const key = p.legs + ":" + p.decimal.toFixed(6) + ":" + p.payout.toFixed(2);
    if (!submitted && key === lastRained) return;
    lastRained = key;
    MoneyRain.play();
  }

  // Results update quickly as you type; the celebration waits for typing to settle.
  const settle = UI.debounce(() => maybeRain(current, false), 800);
  UI.liveForm(form, ({ submitted }) => {
    show(compute());
    if (submitted) maybeRain(current, true);
    else settle();
  });

  addBtn.addEventListener("click", () => {
    addLeg();
    legList.lastElementChild.querySelector("input").focus();
  });

  // The page starts with two example legs (in the HTML) so it shows a result straight away.
  [...legList.children].forEach(wire);
  nextId = legList.children.length + 1;
  show(compute());

  UI.copyButton(document.getElementById("copy"), () => {
    if (!current) return "";
    const legs = [...legList.querySelectorAll("input")].map((i) => i.value.trim()).join(", ");
    return (
      `${current.legs}-leg parlay (${legs}): ${Odds.formatAmerican(current.american)}. ` +
      `${Odds.formatMoney(Number(Odds.toNumber(stakeInput.value)))} pays ${Odds.formatMoney(current.payout)}. ` +
      `sharksheet.io/tools/parlay-calculator/`
    );
  });
})();
