-- =============================================================================
-- Migration 005 (merge M3): odds_board() for the odds list and home page.
-- Run in Supabase → SQL Editor if your database was created before this.
-- (A fresh schema.sql already includes it.) Safe to re-run.
-- =============================================================================

-- One row per game, market and side: the main line and the best price for it
-- among the given books (the ones licensed where the visitor is). Spreads and
-- totals only compare books offering the main line, so "best" is like for like.
--   select * from odds_board(array['fanduel','draftkings'], 'nba');
create or replace function public.odds_board(
  p_books  text[],
  p_league text default null,
  p_from   timestamptz default now() - interval '4 hours',
  p_to     timestamptz default now() + interval '7 days'
)
returns table (
  event_id bigint, league text, name text, starts_at timestamptz, status text, is_sample boolean,
  home_team_id integer, away_team_id integer,
  market text, line numeric, outcome text, price integer, book_id text, books integer
)
language sql stable
set search_path = ''
as $$
  with ev as (
    select * from public.events e
    where e.starts_at between p_from and p_to
      and (p_league is null or e.league = lower(p_league))
      and e.status not in ('final', 'cancelled')
  ),
  prices as (
    select m.event_id, m.type as market, m.line as main_line, o.outcome, o.price_american, o.book_id, o.line
    from public.markets m
    join ev on ev.id = m.event_id
    join public.odds_current o on o.market_id = m.id
    where o.book_id = any (p_books)
      -- Like for like: the home/over side at the main line, the away/under side at its mirror.
      and (m.type = 'moneyline'
           or (m.type = 'total' and o.line = m.line)
           or (m.type = 'spread' and o.line = case when o.outcome = 'home' then m.line else -m.line end))
  ),
  best as (
    select distinct on (event_id, market, outcome)
      event_id, market, case when outcome in ('away', 'under') and market = 'spread' then -main_line else main_line end as line,
      outcome, price_american, book_id,
      count(*) over (partition by event_id, market, outcome)::int as books
    from prices
    -- Highest payout first: positive prices beat negative, then bigger is better either way.
    order by event_id, market, outcome, (case when price_american > 0 then price_american else 10000 / -price_american::numeric end) desc, book_id
  )
  select ev.id, ev.league, ev.name, ev.starts_at, ev.status, ev.is_sample, ev.home_team_id, ev.away_team_id,
         b.market, b.line, b.outcome, b.price_american, b.book_id, b.books
  from ev left join best b on b.event_id = ev.id
  order by ev.starts_at, ev.id, b.market, b.outcome;
$$;

grant execute on function public.odds_board(text[], text, timestamptz, timestamptz) to anon, authenticated, service_role;
