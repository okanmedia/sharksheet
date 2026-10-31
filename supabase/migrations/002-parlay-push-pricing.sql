-- =============================================================================
-- Migration 002 (Phase 3): reprice winning parlays that had pushed/voided legs.
--
-- Only needed if you ran schema.sql BEFORE Phase 3. (A fresh schema.sql
-- already includes this.) Paste into Supabase → SQL Editor → Run. Safe to re-run.
-- =============================================================================

create or replace view public.pick_results
with (security_invoker = true)
as
select
  p.*,
  case p.status
    when 'win'  then round(p.units * (s.settled_decimal - 1), 4)
    when 'loss' then -p.units
    else 0
  end as profit_units,
  case when p.status in ('win', 'loss', 'push') then p.units else 0 end as risked_units
from public.picks p
cross join lateral (
  select greatest(1, public.american_to_decimal(p.odds_american) / coalesce(
    (select exp(sum(ln(public.american_to_decimal(l.odds_american))))
       from public.parlay_legs l
      where l.pick_id = p.id and l.status in ('push', 'void')),
    1)) as settled_decimal
) s;
