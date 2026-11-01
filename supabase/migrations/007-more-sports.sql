-- =============================================================================
-- Migration 007 (merge M5): MLS (3-way moneylines), UFC and boxing.
-- Run in Supabase → SQL Editor if your database was created before this, then run
-- seed-mls.sql. (A fresh schema.sql already includes this.) Safe to re-run.
--
--   add_fighter()      fighters are added the first time an odds service lists them
--   store_odds()       fights: auto-add fighters, match a card within a day, "A vs B" names
--   moneyline_moves()  3-way moneylines (home / draw / away) work too
-- =============================================================================

-- A fighter, added as a "team" in its league (ufc / boxing). Short name = surname;
-- abbreviation = initials (+ a number if taken), used for the badge until there's a photo.
create or replace function public.add_fighter(p_name text, p_league text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  nm text := btrim(regexp_replace(p_name, '\s+', ' ', 'g'));
  lg text := lower(p_league);
  base text; abbr text; n integer := 1; new_id integer;
begin
  select id into new_id from public.teams where league = lg and name = nm;
  if found then return new_id; end if;
  base := lower(regexp_replace(public.normalize_team_name(nm), '(\w)\w*\s*', '\1', 'g'));
  if base = '' then base := 'f'; end if;
  abbr := base;
  while exists (select 1 from public.teams where league = lg and abbreviation = abbr) loop
    n := n + 1;
    abbr := base || n;
  end loop;
  insert into public.teams (league, name, short_name, abbreviation, primary_color, secondary_color)
  values (lg, nm, regexp_replace(nm, '^.* ', ''), abbr, '#1C5A45', '#B8893B')
  on conflict (league, name) do nothing
  returning id into new_id;
  if new_id is null then select id into new_id from public.teams where league = lg and name = nm; end if;
  return new_id;
end;
$$;

revoke execute on function public.add_fighter(text, text) from public, anon, authenticated;
grant execute on function public.add_fighter(text, text) to service_role;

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
  fight boolean;
  n_events integer := 0; n_prices integer := 0; n_skipped integer := 0;
  touched bigint[] := '{}';
begin
  for e in select * from jsonb_array_elements(p_events) loop
    fight := lower(e ->> 'league') in ('ufc', 'boxing');
    home_id := public.match_team(e ->> 'home', e ->> 'league');
    away_id := public.match_team(e ->> 'away', e ->> 'league');
    -- Fighters change every week: new ones are added automatically (teams are never guessed).
    if fight and home_id is null then home_id := public.add_fighter(e ->> 'home', e ->> 'league'); end if;
    if fight and away_id is null then away_id := public.add_fighter(e ->> 'away', e ->> 'league'); end if;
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
         -- Team games: 90 minutes (keeps doubleheaders apart). Fight cards: a day (bout times vary).
         and abs(extract(epoch from (x.starts_at - starts))) <= case when fight then 24 * 3600 else 90 * 60 end
       order by abs(extract(epoch from (x.starts_at - starts)))
       limit 1;
      if found then
        update public.events set external_ids = external_ids || jsonb_build_object(p_provider, e ->> 'external_id')
         where id = ev.id returning * into ev;
      else
        insert into public.events (league, home_team_id, away_team_id, name, starts_at, status, external_ids, is_sample)
        values (lower(e ->> 'league'), home_id, away_id,
                case when fight
                  then (select name from public.teams where id = away_id) || ' vs ' || (select name from public.teams where id = home_id)
                  else (select short_name from public.teams where id = away_id) || ' at ' || (select short_name from public.teams where id = home_id) end,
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
    where s.book_id = any (p_books) and s.outcome in ('home', 'away', 'draw')
    order by s.market_id, s.book_id, s.outcome, (s.captured_at <= p_since) desc,
             case when s.captured_at <= p_since then s.captured_at end desc, s.captured_at asc
  ),
  current_px as (
    select ml.event_id, o.market_id, o.book_id, o.outcome, o.price_american
    from public.odds_current o join ml on ml.market_id = o.market_id
    where o.book_id = any (p_books) and o.outcome in ('home', 'away', 'draw')
  ),
  -- 2 outcomes, or 3 where draws are priced (soccer). A book counts only if it prices them all.
  n_out as (select market_id, count(distinct outcome) as n from current_px group by market_id),
  -- Fair chance per book (needs every outcome from that book), then averaged.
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
  from fair f join n_out on n_out.market_id = f.market_id
  where f.sides = n_out.n
  group by f.event_id, f.outcome
  order by f.event_id, f.outcome;
$$;


grant execute on function public.moneyline_moves(text[], timestamptz, text) to anon, authenticated, service_role;
revoke execute on function public.store_odds(text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.store_odds(text, jsonb, boolean) to service_role;
