-- =============================================================================
-- Migration 006 (merge M4): data for the +EV finder and the market board.
-- Run in Supabase → SQL Editor if your database was created before this.
-- (A fresh schema.sql already includes it.) Safe to re-run.
-- =============================================================================

-- Every given book's price at each game's main line (moneyline, plus spreads and
-- totals on the main line only), for upcoming games. The +EV finder compares
-- each book with the others from this.
create or replace function public.odds_lines(p_books text[], p_league text default null)
returns table (
  event_id bigint, league text, name text, starts_at timestamptz, is_sample boolean,
  home_team_id integer, away_team_id integer,
  market text, outcome text, line numeric, book_id text, price integer
)
language sql stable
set search_path = ''
as $$
  select e.id, e.league, e.name, e.starts_at, e.is_sample, e.home_team_id, e.away_team_id,
         m.type, o.outcome, o.line, o.book_id, o.price_american
  from public.events e
  join public.markets m on m.event_id = e.id
  join public.odds_current o on o.market_id = m.id
  where e.starts_at between now() - interval '4 hours' and now() + interval '7 days'
    and e.status not in ('final', 'cancelled')
    and (p_league is null or e.league = lower(p_league))
    and o.book_id = any (p_books)
    and (m.type = 'moneyline'
         or (m.type = 'total' and o.line = m.line)
         or (m.type = 'spread' and o.line = case when o.outcome = 'home' then m.line else -m.line end))
  order by e.starts_at, e.id, m.type, o.outcome, o.book_id;
$$;

-- Finds each book's price at a moment quickly (moneyline_moves below).
create index if not exists odds_snapshots_lookup_idx on public.odds_snapshots (market_id, book_id, outcome, captured_at);

-- Implied chance of an American price (the book's margin still included).
create or replace function public.implied_probability(american integer)
returns numeric
language sql immutable strict parallel safe
set search_path = ''
as $$
  select case when american > 0 then 100.0 / (american + 100) else -american::numeric / (-american + 100) end;
$$;

-- For each upcoming game's moneyline: each side's fair chance (margin removed,
-- averaged across the given books) at p_since and now. The market board shows
-- the move and flags big ones as steam.
create or replace function public.moneyline_moves(p_books text[], p_since timestamptz default now() - interval '48 hours', p_league text default null)
returns table (event_id bigint, outcome text, open_prob numeric, now_prob numeric, books integer)
language sql stable
set search_path = ''
as $$
  with ml as (
    select m.id as market_id, m.event_id
    from public.markets m join public.events e on e.id = m.event_id
    where m.type = 'moneyline'
      and e.starts_at between now() - interval '4 hours' and now() + interval '7 days'
      and e.status not in ('final', 'cancelled')
      and (p_league is null or e.league = lower(p_league))
  ),
  -- Each book's price at p_since: the last change before it, else its first price after it.
  opening as (
    select distinct on (s.market_id, s.book_id, s.outcome) ml.event_id, s.market_id, s.book_id, s.outcome, s.price_american
    from public.odds_snapshots s join ml on ml.market_id = s.market_id
    where s.book_id = any (p_books) and s.outcome in ('home', 'away')
    order by s.market_id, s.book_id, s.outcome, (s.captured_at <= p_since) desc,
             case when s.captured_at <= p_since then s.captured_at end desc, s.captured_at asc
  ),
  current_px as (
    select ml.event_id, o.market_id, o.book_id, o.outcome, o.price_american
    from public.odds_current o join ml on ml.market_id = o.market_id
    where o.book_id = any (p_books) and o.outcome in ('home', 'away')
  ),
  -- Fair chance per book (needs both sides from that book), then averaged.
  fair as (
    select 'open' as at, event_id, market_id, book_id, outcome,
           public.implied_probability(price_american) / sum(public.implied_probability(price_american)) over (partition by market_id, book_id) as p,
           count(*) over (partition by market_id, book_id) as sides
    from opening
    union all
    select 'now', event_id, market_id, book_id, outcome,
           public.implied_probability(price_american) / sum(public.implied_probability(price_american)) over (partition by market_id, book_id),
           count(*) over (partition by market_id, book_id)
    from current_px
  )
  select f.event_id, f.outcome,
         round(avg(f.p) filter (where f.at = 'open'), 6),
         round(avg(f.p) filter (where f.at = 'now'), 6),
         (count(*) filter (where f.at = 'now'))::int
  from fair f
  where f.sides = 2
  group by f.event_id, f.outcome
  order by f.event_id, f.outcome;
$$;

grant execute on function public.odds_lines(text[], text) to anon, authenticated, service_role;
grant execute on function public.moneyline_moves(text[], timestamptz, text) to anon, authenticated, service_role;
grant execute on function public.implied_probability(integer) to anon, authenticated, service_role;
