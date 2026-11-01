-- =============================================================================
-- Sharksheet database self-test. Optional, but recommended once after setup.
--
-- Supabase → SQL Editor → New query → paste this file → Run.
--   Success: one row saying "All checks passed".
--   Failure: an error starting with "FAIL:" that says which rule broke.
--
-- Everything runs inside a transaction that is rolled back at the end, so no
-- test users, picks or bets are left behind (and the permanent ledger stays clean).
-- =============================================================================

begin;

do $checks$
declare
  admin_id  uuid := gen_random_uuid();
  member_id uuid := gen_random_uuid();
  later     timestamptz := now() + interval '2 days';
  pick_a    public.picks;
  pick_b    public.picks;
  parlay    public.picks;
  bet_id    bigint;
  n         integer;
  s         record;

begin
  -- Two throwaway accounts. The sign-up trigger should give each a profile.
  insert into auth.users (id, email) values
    (admin_id, 'check-admin@example.invalid'),
    (member_id,  'check-user@example.invalid');
  select count(*) into n from public.profiles where id in (admin_id, member_id);
  if n <> 2 then raise exception 'FAIL: sign-up did not create profiles'; end if;
  update public.profiles set is_admin = true where id = admin_id;

  ---------------------------------------------------------------- as the admin
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  -- A normal pick before the game: allowed.
  select * into pick_a from public.post_pick(jsonb_build_object(
    'sport', 'zz-check', 'league', 'nba', 'event_name', 'Check A', 'event_start', later,
    'market', 'moneyline', 'selection', 'Home ML', 'odds_american', -110, 'units', 1,
    'content_type', 'straight', 'created_at', '2000-01-01'));
  if pick_a.created_at <> now() then
    raise exception 'FAIL: created_at was taken from the request instead of the server clock';
  end if;

  -- After the game started: rejected.
  begin
    insert into public.picks (sport, league, event_name, event_start, market, selection, odds_american, units, content_type)
    values ('zz-check', 'nba', 'Too late', now() - interval '1 minute', 'moneyline', 'X', 120, 1, 'straight');
    raise exception 'FAIL: a pick was accepted after its game started';
  exception when check_violation then null;
  end;

  -- Editing anything except the grade: rejected.
  begin
    update public.picks set selection = 'Away ML' where id = pick_a.id;
    raise exception 'FAIL: a posted pick''s selection could be edited';
  exception when check_violation then null;
  end;
  begin
    update public.picks set odds_american = 200 where id = pick_a.id;
    raise exception 'FAIL: a posted pick''s odds could be edited';
  exception when check_violation then null;
  end;
  begin
    update public.picks set event_start = event_start + interval '1 day' where id = pick_a.id;
    raise exception 'FAIL: a posted pick''s start time could be edited';
  exception when check_violation then null;
  end;

  -- Deleting: rejected (admins have no delete permission, and a trigger blocks it too).
  begin
    delete from public.picks where id = pick_a.id;
    raise exception 'FAIL: a pick could be deleted by an admin';
  exception when check_violation or insufficient_privilege then null;
  end;

  -- Grading: allowed, and graded_at is stamped.
  update public.picks set status = 'win', result_detail = '110-100' where id = pick_a.id
    returning * into pick_a;
  if pick_a.graded_at is null then raise exception 'FAIL: grading did not set graded_at'; end if;

  -- Changing an existing result without a reason: rejected. With a reason: allowed.
  begin
    update public.picks set status = 'loss' where id = pick_a.id;
    raise exception 'FAIL: a result was changed without a grade_override_reason';
  exception when check_violation then null;
  end;
  update public.picks set status = 'loss', grade_override_reason = 'Stat correction' where id = pick_a.id;

  -- A second pick: +150 for 2 units, graded a win.
  select * into pick_b from public.post_pick(jsonb_build_object(
    'sport', 'zz-check', 'league', 'nhl', 'event_name', 'Check B', 'event_start', later,
    'market', 'total', 'selection', 'Over 6.5', 'odds_american', 150, 'units', 2,
    'content_type', 'sharp'));
  update public.picks set status = 'win' where id = pick_b.id;

  -- Parlays: 1 leg is rejected; 2 legs are fine and event_start becomes the earliest leg.
  begin
    perform public.post_pick(
      jsonb_build_object('sport', 'zz-check', 'league', 'multi', 'event_name', '1-leg', 'market', 'parlay',
        'selection', 'X', 'odds_american', 150, 'units', 1, 'content_type', 'parlay'),
      jsonb_build_array(jsonb_build_object('sport', 'zz-check', 'league', 'nba', 'event_name', 'L1',
        'event_start', later, 'market', 'moneyline', 'selection', 'A', 'odds_american', 150)));
    raise exception 'FAIL: a 1-leg parlay was accepted';
  exception when check_violation then null;
  end;
  select * into parlay from public.post_pick(
    jsonb_build_object('sport', 'zz-check', 'league', 'multi', 'event_name', '2-leg', 'market', 'parlay',
      'selection', 'A + B', 'odds_american', 264, 'units', 0.5, 'content_type', 'parlay'),
    jsonb_build_array(
      jsonb_build_object('sport', 'zz-check', 'league', 'nba', 'event_name', 'L1',
        'event_start', later + interval '3 hours', 'market', 'moneyline', 'selection', 'A', 'odds_american', -110),
      jsonb_build_object('sport', 'zz-check', 'league', 'nhl', 'event_name', 'L2',
        'event_start', later + interval '1 hour', 'market', 'moneyline', 'selection', 'B', 'odds_american', -110)));
  if parlay.event_start <> later + interval '1 hour' then
    raise exception 'FAIL: parlay event_start is not its earliest leg';
  end if;

  -- A leg whose game already started: rejected.
  begin
    perform public.post_pick(
      jsonb_build_object('sport', 'zz-check', 'league', 'multi', 'event_name', 'late leg', 'market', 'parlay',
        'selection', 'X', 'odds_american', 300, 'units', 1, 'content_type', 'parlay'),
      jsonb_build_array(
        jsonb_build_object('sport', 'zz-check', 'league', 'nba', 'event_name', 'L1', 'event_start', later,
          'market', 'moneyline', 'selection', 'A', 'odds_american', 100),
        jsonb_build_object('sport', 'zz-check', 'league', 'nba', 'event_name', 'L2', 'event_start', now() - interval '1 hour',
          'market', 'moneyline', 'selection', 'B', 'odds_american', 100)));
    raise exception 'FAIL: a parlay leg was accepted after its game started';
  exception when check_violation then null;
  end;

  -- Legs can't be deleted either.
  begin
    delete from public.parlay_legs where pick_id = parlay.id;
    raise exception 'FAIL: a parlay leg could be deleted';
  exception when check_violation or insufficient_privilege then null;
  end;

  -- Stats: A lost 1u, B won 2u at +150 (+3u), parlay pending.
  -- Expect 1-1-0, +2.00u won, 3.00u risked, ROI 66.67%, win rate 50%.
  select * into s from public.pick_stats(p_sport => 'zz-check');
  if (s.wins, s.losses, s.pushes, s.pending, s.units_won, s.units_risked, s.roi, s.win_rate)
     is distinct from (1, 1, 0, 1, 2.00, 3.00, 0.6667, 0.5000) then
    raise exception 'FAIL: pick_stats returned %', s;
  end if;
  select count(*) into n from public.pick_stats_by('content_type', p_sport => 'zz-check');
  if n <> 3 then raise exception 'FAIL: pick_stats_by returned % groups, expected 3', n; end if;

  -- A parlay with a pushed leg pays like the book pays it: the pushed leg's
  -- price drops out. +264 (two -110 legs), one leg pushes: 0.5u wins 0.4533u.
  update public.parlay_legs set status = 'push' where pick_id = parlay.id and leg_number = 1;
  update public.parlay_legs set status = 'win'  where pick_id = parlay.id and leg_number = 2;
  update public.picks set status = 'win' where id = parlay.id;
  if (select profit_units from public.pick_results where id = parlay.id) <> 0.4533 then
    raise exception 'FAIL: parlay with a pushed leg paid %', (select profit_units from public.pick_results where id = parlay.id);
  end if;

  -- The admin's own bet, for the privacy checks below.
  insert into public.bets (event_name, market, selection, odds_american, stake)
  values ('Admin bet', 'moneyline', 'X', 100, 10);

  ------------------------------------------------------- as a normal user
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', member_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', member_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  -- Can't post picks.
  begin
    perform public.post_pick(jsonb_build_object(
      'sport', 'zz-check', 'league', 'nba', 'event_name', 'Sneaky', 'event_start', later,
      'market', 'moneyline', 'selection', 'X', 'odds_american', 100, 'units', 1, 'content_type', 'straight'));
    raise exception 'FAIL: a non-admin posted a pick';
  exception when insufficient_privilege then null;
  end;

  -- Can't grade picks (the update silently matches no rows).
  update public.picks set status = 'push', grade_override_reason = 'hack' where id = pick_b.id;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: a non-admin graded a pick'; end if;

  -- Can't make themselves an admin.
  begin
    update public.profiles set is_admin = true where id = member_id;
    raise exception 'FAIL: a user made themselves an admin';
  exception when insufficient_privilege then null;
  end;
  -- But can change their own unit size and currency.
  update public.profiles set unit_size = 25, currency = 'CAD' where id = member_id;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: a user could not update their own settings'; end if;

  -- Can see picks, but not the admin's bet.
  select count(*) into n from public.picks where sport = 'zz-check';
  if n <> 3 then raise exception 'FAIL: a user sees % test picks, expected 3', n; end if;
  select count(*) into n from public.bets;
  if n <> 0 then raise exception 'FAIL: a user can read someone else''s bets'; end if;

  -- Their own bet works, including a cash-out. A cash-out needs an amount.
  insert into public.bets (event_name, market, selection, odds_american, stake, source_pick_id)
  values ('My bet', 'moneyline', 'Over 6.5', 150, 20, pick_b.id) returning id into bet_id;
  begin
    update public.bets set status = 'cashout' where id = bet_id;
    raise exception 'FAIL: a cash-out was saved without an amount';
  exception when check_violation then null;
  end;
  update public.bets set status = 'cashout', cashout_amount = 32 where id = bet_id;
  select * into s from public.bet_stats();
  if (s.cashouts, s.profit, s.risked) is distinct from (1, 12.00, 20.00) then
    raise exception 'FAIL: bet_stats returned %', s;
  end if;

  -- Breakdown by tag: a bet with two tags counts under each; untagged shows as '(no tag)'.
  insert into public.bets (event_name, market, selection, odds_american, stake, status, tags, book)
  values ('Tagged', 'moneyline', 'X', 200, 10, 'win', array['nba', 'live'], 'FanDuel');
  select count(*) into n from public.bet_stats_by('tag');
  if n <> 3 then raise exception 'FAIL: bet_stats_by(tag) returned % groups, expected 3', n; end if;
  if (select profit from public.bet_stats_by('book') where group_key = 'FanDuel') <> 20.00 then
    raise exception 'FAIL: bet_stats_by(book) profit is wrong';
  end if;

  -- Can't put a bet in someone else's name.
  begin
    insert into public.bets (user_id, event_name, market, selection, odds_american, stake)
    values (admin_id, 'Planted', 'moneyline', 'X', 100, 10);
    raise exception 'FAIL: a user created a bet for someone else';
  exception when insufficient_privilege then null;
  end;

  ------------------------------------------------- back as the admin: bets stay private
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  update public.bets set stake = 1 where id = bet_id;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: an admin edited another user''s bet'; end if;
  delete from public.bets where id = bet_id;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: an admin deleted another user''s bet'; end if;

  -- Odds are read-only from the browser.
  begin
    perform public.store_odds('evil', '[]'::jsonb);
    raise exception 'FAIL: a signed-in user could call store_odds';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.events (league, home_team_id, away_team_id, name, starts_at) values ('nba', 1, 2, 'x', now());
    raise exception 'FAIL: a signed-in user could insert an event';
  exception when insufficient_privilege then null;
  end;

  ---------------------------------------------------------------- signed out
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  execute 'set local role anon';
  select count(*) into n from public.picks where sport = 'zz-check';
  if n <> 3 then raise exception 'FAIL: signed-out visitors can''t read the ledger'; end if;
  begin
    select count(*) into n from public.bets;
    raise exception 'FAIL: signed-out visitors can query bets';
  exception when insufficient_privilege then null;
  end;

  ------------------------------------- as the database owner (like the service key)
  execute 'reset role';
  begin
    delete from public.picks where id = pick_a.id;
    raise exception 'FAIL: the database owner could delete a pick';
  exception when check_violation then null;
  end;
  begin
    update public.picks set units = 5 where id = pick_a.id;
    raise exception 'FAIL: the database owner could edit a pick';
  exception when check_violation then null;
  end;

  -- Live odds: store_odds matches teams, finds the same game from a second service
  -- (even with home/away swapped), keeps history only on changes, and skips unknown teams.
  perform public.store_odds('svc_a', jsonb_build_array(jsonb_build_object(
    'external_id', 'a1', 'league', 'NBA', 'starts_at', later, 'observed_at', now() - interval '1 hour',
    'home', 'New York Knicks', 'away', 'Boston Celtics',
    'markets', jsonb_build_array(
      jsonb_build_object('type', 'moneyline', 'prices', jsonb_build_array(
        jsonb_build_object('book_id', 'fanduel', 'outcome', 'home', 'price', 124),
        jsonb_build_object('book_id', 'fanduel', 'outcome', 'away', 'price', -145))),
      jsonb_build_object('type', 'spread', 'prices', jsonb_build_array(
        jsonb_build_object('book_id', 'fanduel', 'outcome', 'home', 'price', -110, 'line', 3),
        jsonb_build_object('book_id', 'fanduel', 'outcome', 'away', 'price', -110, 'line', -3)))))));
  -- A second service lists the same game the other way round, 30 minutes off, with a new book.
  perform public.store_odds('svc_b', jsonb_build_array(jsonb_build_object(
    'external_id', 'b9', 'league', 'nba', 'starts_at', later + interval '30 minutes',
    'home', 'Celtics', 'away', 'NY Knicks',
    'markets', jsonb_build_array(jsonb_build_object('type', 'moneyline', 'prices', jsonb_build_array(
      jsonb_build_object('book_id', 'playnow', 'outcome', 'home', 'price', -150),
      jsonb_build_object('book_id', 'playnow', 'outcome', 'away', 'price', 130),
      jsonb_build_object('book_id', 'offshore-book', 'outcome', 'home', 'price', 200)))))));
  select count(*) into n from public.events where name = 'Celtics at Knicks';
  if n <> 1 then raise exception 'FAIL: the same game from two odds services made % events', n; end if;
  if (select price_american from public.odds_current o join public.markets mk on mk.id = o.market_id
       join public.events ev on ev.id = mk.event_id
      where ev.name = 'Celtics at Knicks' and mk.type = 'moneyline' and o.book_id = 'playnow' and o.outcome = 'away') <> -150 then
    raise exception 'FAIL: a swapped home/away service was not flipped';
  end if;
  if exists (select 1 from public.odds_current where book_id = 'offshore-book') then
    raise exception 'FAIL: an unknown (unlicensed) book got in';
  end if;
  if (select line from public.markets mk join public.events ev on ev.id = mk.event_id where ev.name = 'Celtics at Knicks' and mk.type = 'spread') <> 3 then
    raise exception 'FAIL: market main line not set';
  end if;
  -- Same price again: no new history row. A move: one new row.
  select count(*) into n from public.odds_snapshots;
  perform public.store_odds('svc_a', jsonb_build_array(jsonb_build_object(
    'external_id', 'a1', 'league', 'NBA', 'starts_at', later, 'home', 'New York Knicks', 'away', 'Boston Celtics',
    'markets', jsonb_build_array(jsonb_build_object('type', 'moneyline', 'prices', jsonb_build_array(
      jsonb_build_object('book_id', 'fanduel', 'outcome', 'home', 'price', 124),
      jsonb_build_object('book_id', 'fanduel', 'outcome', 'away', 'price', -150)))))));
  if (select count(*) from public.odds_snapshots) <> n + 1 then
    raise exception 'FAIL: odds history should add exactly one row for one price move';
  end if;
  perform public.store_odds('svc_a', jsonb_build_array(jsonb_build_object(
    'external_id', 'zz', 'league', 'NBA', 'starts_at', later, 'home', 'Gotham Rogues', 'away', 'Boston Celtics', 'markets', '[]'::jsonb)));
  if not exists (select 1 from public.unmatched_team_names where name = 'Gotham Rogues') then
    raise exception 'FAIL: an unknown team name was not sent to the unmatched list';
  end if;

  -- Team matching: spellings, aliases, ambiguity.
  if public.match_team('MONTRÉAL  Canadiens.', 'nhl') is null
     or public.match_team('Los Angeles Clippers', 'nba') is distinct from
        (select id from public.teams where league = 'nba' and abbreviation = 'lac')
     or public.match_team('Lakers', 'nba') is null then
    raise exception 'FAIL: team name matching (is seed-teams.sql loaded?)';
  end if;
  if public.match_team('Cardinals') is not null then
    raise exception 'FAIL: an ambiguous name (NFL vs MLB Cardinals) was matched instead of rejected';
  end if;
end;
$checks$;

-- Undo everything the checks created.
rollback;

select 'All checks passed' as result;
