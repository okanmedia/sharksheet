/*
  Picks the scores provider. To switch providers later, add an adapter file
  next to the-odds-api.mjs that exports the same `leagues` and `fetchFinals`,
  add it below, and set SCORES_PROVIDER in Netlify.
*/
import * as theOddsApi from "./the-odds-api.mjs";

const PROVIDERS = { "the-odds-api": theOddsApi };

export function getProvider(name = process.env.SCORES_PROVIDER || "the-odds-api") {
  const p = PROVIDERS[name];
  if (!p) throw new Error("Unknown SCORES_PROVIDER: " + name);
  return p;
}
