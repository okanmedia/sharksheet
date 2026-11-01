-- =============================================================================
-- Migration 004 (merge M2): live odds from sportsbooks.
--
-- Run once in Supabase → SQL Editor if your database was created before this.
-- (A fresh schema.sql already includes it.) Safe to re-run.
--
--   books           licensed sportsbooks (same list as js/places.js)
--   events          games, linked to our teams
--   markets         moneyline / spread / total per game
--   odds_current    the latest price per market, outcome and book
--   odds_snapshots  price history (a row only when a price or line changes)
--   ingest_state    when each odds service was last polled (saves paid credits)
--
-- Only the Netlify ingest function (service key) writes, through store_odds().
-- Everyone can read.
-- =============================================================================

create table if not exists public.books (
  id     text primary key,          -- our id, e.g. "fanduel", "fanduel-on"
  name   text not null,
  region text                       -- null = US-wide; "ON", "BC", ... for Canadian variants
);

insert into public.books (id, name, region) values
  ('draftkings','DraftKings',null),('fanduel','FanDuel',null),('betmgm','BetMGM',null),
  ('caesars','Caesars Sportsbook',null),('fanatics','Fanatics Sportsbook',null),('thescore','theScore Bet',null),
  ('betrivers','BetRivers',null),('bet365','bet365',null),('hardrock','Hard Rock Bet',null),('circa','Circa Sports',null),
  ('betly','Betly',null),('betsaracen','BetSaracen',null),('sportsbook-ri','Sportsbook Rhode Island',null),
  ('sportsbet-mt','Sports Bet Montana',null),
  ('draftkings-on','DraftKings','ON'),('fanduel-on','FanDuel','ON'),('betmgm-on','BetMGM','ON'),
  ('caesars-on','Caesars Sportsbook','ON'),('thescore-on','theScore Bet','ON'),('betrivers-on','BetRivers','ON'),
  ('bet365-on','bet365','ON'),('betway-on','Betway','ON'),('northstar-on','NorthStar Bets','ON'),
  ('sportsinteraction-on','Sports Interaction','ON'),('bet99-on','BET99','ON'),('pointsbet-on','PointsBet','ON'),
  ('pinnacle-on','Pinnacle','ON'),('proline-olg','PROLINE+','ON'),('playnow','PlayNow','BC'),
  ('playalberta','PlayAlberta','AB'),('misejeu','Mise-o-jeu+','QC'),('proline-alc','Pro·Line','ATL')
on conflict (id) do update set name = excluded.name, region = excluded.region;

create table if not exists public.events (
  id            bigint generated always as identity primary key,
  league        text not null,
  home_team_id  integer not null references public.teams (id),
  away_team_id  integer not null references public.teams (id),
  name          text not null,                       -- "Celtics at Knicks"
  starts_at     timestamptz not null,
  status        text not null default 'scheduled'
                check (status in ('scheduled', 'live', 'final', 'postponed', 'cancelled')),
  external_ids  jsonb not null default '{}'::jsonb,  -- { "theoddsapi": "...", "sportsgameodds": "..." }
  is_sample     boolean not null default false,      -- sample data is always labelled on the site
  updated_at    timestamptz not null default now()
);
create index if not exists events_starts_at_idx on public.events (starts_at);
create index if not exists events_league_starts_idx on public.events (league, starts_at);

create table if not exists public.markets (
  id        bigint generated always as identity primary key,
  event_id  bigint not null references public.events (id) on delete cascade,
  type      text not null check (type in ('moneyline', 'spread', 'total')),
  period    text not null default 'full_game',
  line      numeric(7, 2),            -- main line: the most common home/over line across books
  unique (event_id, type, period)
);

create table if not exists public.odds_current (
  market_id      bigint not null references public.markets (id) on delete cascade,
  outcome        text not null check (outcome in ('home', 'away', 'draw', 'over', 'under')),
  book_id        text not null references public.books (id),
  price_american integer not null check (abs(price_american) >= 100),
  line           numeric(7, 2),        -- the outcome's own spread, or the total
  updated_at     timestamptz not null,
  primary key (market_id, outcome, book_id)
);

create table if not exists public.odds_snapshots (
  id             bigint generated always as identity primary key,
  market_id      bigint not null references public.markets (id) on delete cascade,
  outcome        text not null,
  book_id        text not null,
  price_american integer not null,
  line           numeric(7, 2),
  captured_at    timestamptz not null
);
create index if not exists odds_snapshots_market_idx on public.odds_snapshots (market_id, captured_at);

create table if not exists public.ingest_state (
  provider    text primary key,
  last_run_at timestamptz not null,
  last_result jsonb
);

-- History: a snapshot row only when a book's price or line actually changes.
create or replace function public.odds_snapshot()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT'
     or new.price_american is distinct from old.price_american
     or new.line is distinct from old.line then
    insert into public.odds_snapshots (market_id, outcome, book_id, price_american, line, captured_at)
    values (new.market_id, new.outcome, new.book_id, new.price_american, new.line, new.updated_at);
  end if;
  return new;
end;
$$;

drop trigger if exists odds_current_snapshot on public.odds_current;
create trigger odds_current_snapshot after insert or update on public.odds_current
  for each row execute function public.odds_snapshot();


-- -----------------------------------------------------------------------------
-- store_odds(provider, events): everything the ingest function needs, in one call.
--
-- events is a JSON array from an odds-service adapter:
--   [{ "external_id", "league", "starts_at", "status", "observed_at",
--      "home": "Boston Celtics", "away": "New York Knicks",
--      "markets": [{ "type": "spread", "prices": [{ "book_id", "outcome", "price", "line" }] }] }]
--
-- For each game: find both teams (match_team; unknown names go to the
-- unmatched list and the game is skipped, never guessed), find the game by
-- this service's id or by the same two teams starting within 90 minutes
-- (either way round), then save prices. If this service lists home/away the
-- other way round from ours, its outcomes are flipped.
-- -----------------------------------------------------------------------------
create or replace function public.store_odds(p_provider text, p_events jsonb, p_sample boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e jsonb; m jsonb; pr jsonb;
  home_id integer; away_id integer; ev public.events;
  flipped boolean; v_market bigint; v_outcome text; starts timestamptz; observed timestamptz;
  n_events integer := 0; n_prices integer := 0; n_skipped integer := 0;
  touched bigint[] := '{}';
begin
  for e in select * from jsonb_array_elements(p_events) loop
    home_id := public.match_team(e ->> 'home', e ->> 'league');
    away_id := public.match_team(e ->> 'away', e ->> 'league');
    if home_id is null then perform public.record_unmatched_team(e ->> 'home', e ->> 'league', 'odds:' || p_provider); end if;
    if away_id is null then perform public.record_unmatched_team(e ->> 'away', e ->> 'league', 'odds:' || p_provider); end if;
    if home_id is null or away_id is null or home_id = away_id then
      n_skipped := n_skipped + 1;
      continue;
    end if;
    starts := (e ->> 'starts_at')::timestamptz;
    observed := coalesce((e ->> 'observed_at')::timestamptz, now());

    -- The game: by this service's id, else the same two teams around the same time.
    select * into ev from public.events where external_ids ->> p_provider = e ->> 'external_id' limit 1;
    if not found then
      select * into ev from public.events x
       where x.league = lower(e ->> 'league')
         and ((x.home_team_id = home_id and x.away_team_id = away_id) or (x.home_team_id = away_id and x.away_team_id = home_id))
         and abs(extract(epoch from (x.starts_at - starts))) <= 90 * 60
       order by abs(extract(epoch from (x.starts_at - starts)))
       limit 1;
      if found then
        update public.events set external_ids = external_ids || jsonb_build_object(p_provider, e ->> 'external_id')
         where id = ev.id returning * into ev;
      else
        insert into public.events (league, home_team_id, away_team_id, name, starts_at, status, external_ids, is_sample)
        values (lower(e ->> 'league'), home_id, away_id,
                (select short_name from public.teams where id = away_id) || ' at ' || (select short_name from public.teams where id = home_id),
                starts, coalesce(e ->> 'status', 'scheduled'), jsonb_build_object(p_provider, e ->> 'external_id'), p_sample)
        returning * into ev;
      end if;
    end if;
    flipped := ev.home_team_id = away_id;
    update public.events set starts_at = starts, status = coalesce(e ->> 'status', status), updated_at = now() where id = ev.id;
    n_events := n_events + 1;

    for m in select * from jsonb_array_elements(coalesce(e -> 'markets', '[]'::jsonb)) loop
      if (m ->> 'type') not in ('moneyline', 'spread', 'total') then continue; end if;
      insert into public.markets (event_id, type, period)
      values (ev.id, m ->> 'type', coalesce(m ->> 'period', 'full_game'))
      on conflict (event_id, type, period) do update set type = excluded.type
      returning id into v_market;
      touched := touched || v_market;

      for pr in select * from jsonb_array_elements(coalesce(m -> 'prices', '[]'::jsonb)) loop
        v_outcome := pr ->> 'outcome';
        if flipped and v_outcome in ('home', 'away') then
          v_outcome := case v_outcome when 'home' then 'away' else 'home' end; -- a spread line stays with its team
        end if;
        if abs((pr ->> 'price')::integer) < 100 or not exists (select 1 from public.books b where b.id = pr ->> 'book_id') then
          continue;
        end if;
        insert into public.odds_current (market_id, outcome, book_id, price_american, line, updated_at)
        values (v_market, v_outcome, pr ->> 'book_id', (pr ->> 'price')::integer, (pr ->> 'line')::numeric, observed)
        on conflict (market_id, outcome, book_id) do update
          set price_american = excluded.price_american, line = excluded.line, updated_at = excluded.updated_at
          where public.odds_current.updated_at <= excluded.updated_at; -- never overwrite newer prices with older ones
        n_prices := n_prices + 1;
      end loop;
    end loop;
  end loop;

  -- Main line per market: the most common home/over line across every book (ties: the smaller line).
  update public.markets mk set line = best.line
  from (
    select distinct on (market_id) market_id, line
    from public.odds_current
    where market_id = any (touched) and outcome in ('home', 'over') and line is not null
    group by market_id, line
    order by market_id, count(*) desc, line
  ) best
  where mk.id = best.market_id;

  insert into public.ingest_state (provider, last_run_at, last_result)
  values (p_provider, now(), jsonb_build_object('events', n_events, 'prices', n_prices, 'skipped', n_skipped))
  on conflict (provider) do update set last_run_at = excluded.last_run_at, last_result = excluded.last_result;

  return jsonb_build_object('events', n_events, 'prices', n_prices, 'skipped', n_skipped);
end;
$$;

-- Old history isn't needed for finished games; the ingest function calls this daily.
create or replace function public.prune_odds_history(p_days integer default 30)
returns integer
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.odds_snapshots s
     using public.markets m, public.events e
     where s.market_id = m.id and m.event_id = e.id
       and e.starts_at < now() - make_interval(days => p_days)
    returning 1)
  select count(*)::int from gone;
$$;


-- -----------------------------------------------------------------------------
-- Security: everyone reads, only the ingest function (service key) writes.
-- -----------------------------------------------------------------------------
alter table public.books          enable row level security;
alter table public.events         enable row level security;
alter table public.markets        enable row level security;
alter table public.odds_current   enable row level security;
alter table public.odds_snapshots enable row level security;
alter table public.ingest_state   enable row level security;

revoke all on public.books, public.events, public.markets, public.odds_current, public.odds_snapshots, public.ingest_state
  from anon, authenticated;
grant select on public.books, public.events, public.markets, public.odds_current, public.odds_snapshots
  to anon, authenticated;

drop policy if exists "Anyone can read books" on public.books;
drop policy if exists "Anyone can read events" on public.events;
drop policy if exists "Anyone can read markets" on public.markets;
drop policy if exists "Anyone can read odds" on public.odds_current;
drop policy if exists "Anyone can read odds history" on public.odds_snapshots;
create policy "Anyone can read books"        on public.books          for select using (true);
create policy "Anyone can read events"       on public.events         for select using (true);
create policy "Anyone can read markets"      on public.markets        for select using (true);
create policy "Anyone can read odds"         on public.odds_current   for select using (true);
create policy "Anyone can read odds history" on public.odds_snapshots for select using (true);

revoke execute on function public.store_odds(text, jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.prune_odds_history(integer) from public, anon, authenticated;
grant  execute on function public.store_odds(text, jsonb, boolean), public.prune_odds_history(integer) to service_role;
