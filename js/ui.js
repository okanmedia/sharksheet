/*
  ui.js — small helpers shared by the calculator pages.
  Load after odds.js:  <script src="/js/odds.js" defer></script> <script src="/js/ui.js" defer></script>

  window.UI:
    debounce(fn, ms)            run fn once typing pauses for ms
    setError(input, message)    show (or clear, with "") a message under a field
    clearErrors(form)           clear every field message in a form
    read(input, parseFn)        parse a field with an Odds.parse* function, showing its error
    liveForm(form, run)         call run() as the user types (debounced) and on submit
    copyButton(button, getText) copy getText() to the clipboard, with "Copied" feedback
    rows(dl, [[label, value, cls]]) fill a results list
    profitClass(n), signedMoney(n) colour and sign a profit figure
*/
(function () {
  "use strict";

  function debounce(fn, ms) {
    let t;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  /**
   * Field errors live in a <p class="field-error" id="{input.id}-error"> right after the input.
   * The element is created on first use and linked with aria-describedby for screen readers.
   */
  function setError(input, message) {
    const id = input.id + "-error";
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement("p");
      el.id = id;
      el.className = "field-error";
      el.setAttribute("aria-live", "polite");
      input.insertAdjacentElement("afterend", el);
      const described = (input.getAttribute("aria-describedby") || "").split(" ").filter(Boolean);
      if (!described.includes(id)) input.setAttribute("aria-describedby", described.concat(id).join(" "));
    }
    el.textContent = message || "";
    el.hidden = !message;
    if (message) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }

  function clearErrors(form) {
    form.querySelectorAll("[aria-invalid]").forEach((input) => setError(input, ""));
  }

  /**
   * Parse one field. Empty fields return null quietly (the user just hasn't typed yet);
   * bad values show the OddsError message under the field and also return null.
   */
  function read(input, parseFn) {
    const raw = input.value.trim();
    if (raw === "") {
      setError(input, "");
      return null;
    }
    try {
      const value = parseFn(raw);
      setError(input, "");
      return value;
    } catch (err) {
      if (!(err instanceof Odds.OddsError)) throw err; // a real bug: let it surface
      setError(input, err.message);
      return null;
    }
  }

  /**
   * Recalculate as the user types (after a short pause) and immediately on submit.
   * run({ submitted }) does the work; submitted is true when Calculate was pressed.
   */
  function liveForm(form, run, delay = 150) {
    const typed = debounce(() => run({ submitted: false }), delay);
    form.addEventListener("input", typed);
    form.addEventListener("change", typed);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      run({ submitted: true });
    });
    run({ submitted: false }); // fill results from any default values
  }

  function copyButton(button, getText) {
    const label = button.textContent;
    button.addEventListener("click", async () => {
      const text = getText();
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = "Copied";
      } catch {
        button.textContent = "Copy failed";
      }
      setTimeout(() => (button.textContent = label), 1500);
    });
  }

  /**
   * Fill a <dl class="results__list"> with label/value rows.
   * rows: [[label, value, extraClass?], ...]. Uses textContent, so values are never parsed as HTML.
   */
  function rows(dl, list) {
    dl.replaceChildren(
      ...list.map(([label, value, cls]) => {
        const row = document.createElement("div");
        const dt = document.createElement("dt");
        const dd = document.createElement("dd");
        dt.textContent = label;
        dd.textContent = value;
        if (cls) dd.className = cls;
        row.append(dt, dd);
        return row;
      })
    );
  }

  /** "profit-up" / "profit-down" / "" for colouring a profit figure (results colours). */
  function profitClass(n) {
    return n > 0.005 ? "profit-up" : n < -0.005 ? "profit-down" : "";
  }

  /** Money with an explicit sign for profits: +$60.00 / -$12.50. */
  function signedMoney(n) {
    const s = Odds.formatMoney(Math.abs(n));
    return (n > 0.005 ? "+" : n < -0.005 ? "-" : "") + s;
  }

  window.UI = { debounce, setError, clearErrors, read, liveForm, copyButton, rows, profitClass, signedMoney };
})();
