-- =============================================================================
-- Migration 003 (Phase 4): breakdown of a user's bets by sport, book, market or tag.
--
-- Only needed if you ran schema.sql BEFORE Phase 4 (a fresh schema.sql already
-- includes it). Paste into Supabase → SQL Editor → Run. Safe to re-run.
-- =============================================================================

-- The signed-in user's tracker numbers split by 'sport', 'book', 'market' or 'tag'.
-- A bet with several tags counts once under each tag; untagged bets show as '(no tag)'.
create or replace function public.bet_stats_by(
  p_group text,
  p_from  timestamptz default null,
  p_to    timestamptz default null
)
returns table (
  group_key text,
  wins integer, losses integer, pushes integer, voids integer, cashouts integer, pending integer,
  profit numeric, risked numeric, roi numeric, win_rate numeric
)
language plpgsql stable
set search_path = ''
as $$
begin
  if p_group not in ('sport', 'book', 'market', 'tag') then
    raise exception 'p_group must be sport, book, market or tag.';
  end if;
  return query
  select
    g.k,
    count(*) filter (where r.status = 'win')::int,
    count(*) filter (where r.status = 'loss')::int,
    count(*) filter (where r.status = 'push')::int,
    count(*) filter (where r.status = 'void')::int,
    count(*) filter (where r.status = 'cashout')::int,
    count(*) filter (where r.status = 'pending')::int,
    round(coalesce(sum(r.profit), 0), 2),
    round(coalesce(sum(r.risked), 0), 2),
    round(sum(r.profit) / nullif(sum(r.risked), 0), 4),
    round(count(*) filter (where r.status = 'win')::numeric
          / nullif(count(*) filter (where r.status in ('win', 'loss')), 0), 4)
  from public.bet_results r
  cross join lateral (
    select coalesce(nullif(btrim(case p_group
        when 'sport'  then r.sport
        when 'book'   then r.book
        when 'market' then r.market::text
      end), ''), '(none)') as k
    where p_group <> 'tag'
    union all
    select t as k from unnest(case when cardinality(r.tags) > 0 then r.tags else array['(no tag)'] end) t
    where p_group = 'tag'
  ) g
  where r.user_id = auth.uid()
    and (p_from is null or r.placed_at >= p_from)
    and (p_to is null or r.placed_at < p_to)
  group by g.k
  order by sum(r.profit) desc nulls last, g.k;
end;
$$;

revoke execute on function public.bet_stats_by(text, timestamptz, timestamptz) from public, anon;
grant  execute on function public.bet_stats_by(text, timestamptz, timestamptz) to authenticated, service_role;
