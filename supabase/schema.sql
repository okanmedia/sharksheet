-- =============================================================================
-- Sharksheet database schema (Supabase / Postgres)
--
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- Then run seed-teams.sql, then (optionally) checks.sql to prove the rules hold.
--
-- What lives here:
--   teams, team_aliases, unmatched_team_names  team list + name matching
--   profiles                                   one row per signed-up user
--   picks, parlay_legs                         the public Sharksheet ledger
--   bets                                       each user's private bet tracker
--   pick_results / pick_stats() / pick_stats_by()   ledger numbers, computed once
--   bet_results / bet_stats() / bet_stats_by()      tracker numbers, computed once
--
-- The ledger's honesty rules are enforced HERE, not in the website:
--   * a pick can only be inserted before its game starts (created_at is always
--     the server clock, never a value sent by the browser);
--   * after insert only status, graded_at, result_detail and
--     grade_override_reason can change;
--   * picks and legs can never be deleted, not even with the service key.
--
-- Safe to re-run on an empty project. It is NOT a migration tool: to change a
-- live database later, write a small ALTER script instead of re-running this.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Types
-- -----------------------------------------------------------------------------

-- The 5 chip badges in /brand/badges/.
create type public.content_type as enum ('straight', 'parlay', 'prop', 'sharp', 'arb');

create type public.market_type as enum ('moneyline', 'spread', 'total', 'prop', 'parlay');

-- Ledger picks and their legs.
create type public.pick_status as enum ('pending', 'win', 'loss', 'push', 'void');

-- User bets can also be cashed out early.
create type public.bet_status as enum ('pending', 'win', 'loss', 'push', 'void', 'cashout');

create type public.currency_code as enum ('USD', 'CAD');


-- -----------------------------------------------------------------------------
-- Small helpers
-- -----------------------------------------------------------------------------

-- American odds -> decimal odds. +150 -> 2.50, -110 -> 1.909...
create or replace function public.american_to_decimal(american integer)
returns numeric
language sql immutable strict parallel safe
set search_path = ''
as $$
  select case
    when american > 0 then 1 + american / 100.0
    else 1 + 100.0 / abs(american)
  end;
$$;

-- Turns a team name into a comparison key so provider spellings line up:
-- "Montréal Canadiens" / "MONTREAL CANADIENS" / "Montreal  Canadiens." all
-- become "montreal canadiens". Accents are folded for the common Latin letters.
create or replace function public.normalize_team_name(name text)
returns text
language sql immutable strict parallel safe
set search_path = ''
as $$
  select btrim(regexp_replace(
    regexp_replace(
      replace(
        translate(lower(name),
          'àáâãäåçèéêëìíîïñòóôõöùúûüýÿ',
          'aaaaaaceeeeiiiinooooouuuuyy'),
        '&', ' and '),
      '[^a-z0-9]+', ' ', 'g'),
    '\s+', ' ', 'g'));
$$;

-- Keeps updated_at current on any table that has one.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;


-- -----------------------------------------------------------------------------
-- Profiles (one per auth user, created automatically on sign-up)
-- -----------------------------------------------------------------------------

create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 40),
  is_admin     boolean not null default false,
  unit_size    numeric(12, 2) not null default 10 check (unit_size > 0),
  currency     public.currency_code not null default 'USD',
  created_at   timestamptz not null default now()
);

comment on column public.profiles.unit_size is 'How much money 1 unit is for this user, in their currency.';

-- Creates the profile row the moment someone signs up with a magic link.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- True when the signed-in user is a Sharksheet admin. Used by the RLS policies.
-- security definer so it can read profiles without tripping profiles' own RLS.
create or replace function public.is_admin()
returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_admin from public.profiles p where p.id = auth.uid()),
    false);
$$;


-- -----------------------------------------------------------------------------
-- Teams, aliases, unmatched names
-- -----------------------------------------------------------------------------

create table public.teams (
  id               integer generated always as identity primary key,
  -- Lowercase folder name under /media/team-logos/ (nfl, nba, mlb, nhl; later ncaaf, epl, ...).
  league           text not null check (league ~ '^[a-z0-9]+$'),
  name             text not null,                 -- "Los Angeles Lakers"
  short_name       text not null,                 -- "Lakers"
  -- Must match the logo file: /media/team-logos/{league}/{abbreviation}-{64|128}.webp
  abbreviation     text not null check (abbreviation ~ '^[a-z0-9]+$'),
  primary_color    text not null check (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  secondary_color  text not null check (secondary_color ~ '^#[0-9A-Fa-f]{6}$'),
  provider_team_id text,                          -- the odds provider's id, if it has one
  updated_at       timestamptz not null default now(),
  unique (league, abbreviation),
  unique (league, name)
);

create trigger teams_touch_updated_at
  before update on public.teams
  for each row execute function public.touch_updated_at();

-- Other spellings of a team name, e.g. "Los Angeles Clippers" for "LA Clippers".
create table public.team_aliases (
  alias     text not null,
  team_id   integer not null references public.teams (id) on delete cascade,
  alias_key text generated always as (public.normalize_team_name(alias)) stored,
  primary key (team_id, alias_key)
);

create index team_aliases_alias_key_idx on public.team_aliases (alias_key);

-- Names the grader or odds feed could not match. /admin shows these with a
-- one-click "link to team" (Phase 6), which adds an alias and clears the row.
create table public.unmatched_team_names (
  name       text not null,
  league     text not null default '',      -- '' when the source didn't say
  source     text not null default 'unknown',
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  seen_count integer not null default 1,
  primary key (league, name)
);

-- Finds a team from any spelling. Matches the full name, the short name or an
-- alias, inside the league when one is given. Returns null if nothing matches
-- or if more than one team matches (never guesses).
create or replace function public.match_team(p_name text, p_league text default null)
returns integer
language sql stable
set search_path = ''
as $$
  with key as (select public.normalize_team_name(p_name) as k),
  hits as (
    select t.id
    from public.teams t, key
    where (p_league is null or t.league = lower(p_league))
      and (public.normalize_team_name(t.name) = key.k
           or public.normalize_team_name(t.short_name) = key.k)
    union
    select t.id
    from public.team_aliases a
    join public.teams t on t.id = a.team_id, key
    where (p_league is null or t.league = lower(p_league))
      and a.alias_key = key.k
  )
  select case when count(*) = 1 then min(id) end from hits;
$$;

-- Called by the Netlify Functions (service key) when a name doesn't match.
create or replace function public.record_unmatched_team(p_name text, p_league text, p_source text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.unmatched_team_names as u (name, league, source)
  values (btrim(p_name), coalesce(lower(p_league), ''), coalesce(p_source, 'unknown'))
  on conflict (league, name) do update
    set last_seen = now(), seen_count = u.seen_count + 1, source = excluded.source;
$$;

-- Admin action: "this name means that team". Adds the alias, clears the unmatched row.
create or replace function public.link_team_alias(p_name text, p_team_id integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can link team names.' using errcode = '42501';
  end if;
  insert into public.team_aliases (alias, team_id) values (btrim(p_name), p_team_id)
    on conflict do nothing;
  delete from public.unmatched_team_names u
   where public.normalize_team_name(u.name) = public.normalize_team_name(p_name);
end;
$$;


-- -----------------------------------------------------------------------------
-- Picks (the public Sharksheet ledger)
-- -----------------------------------------------------------------------------

create table public.picks (
  -- Short whole-number ids make tidy share links: sharksheet.io/pick/42
  id                    bigint generated always as identity primary key,
  created_at            timestamptz not null default now(),
  sport                 text not null,          -- "basketball", "hockey", ...
  league                text not null,          -- "nba", "nhl", ... (or "multi" for cross-league parlays)
  event_name            text not null,          -- "Celtics @ Lakers" or "3-leg parlay"
  home_team_id          integer references public.teams (id),
  away_team_id          integer references public.teams (id),
  event_start           timestamptz not null,   -- for a parlay: the earliest leg's start
  market                public.market_type not null,
  selection             text not null,          -- "Lakers ML", "Over 6.5", "LeBron 25+ pts"
  odds_american         integer not null check (odds_american >= 100 or odds_american <= -100),
  units                 numeric(6, 2) not null check (units > 0 and units <= 100),
  content_type          public.content_type not null,
  book                  text,                   -- where the best price was
  note                  text,
  status                public.pick_status not null default 'pending',
  graded_at             timestamptz,
  external_event_id     text,                   -- the odds provider's event id, if known when posting
  result_detail         text,                   -- "Lakers 112, Celtics 104"
  grade_override_reason text,                   -- required when a manual grade changes an existing result
  constraint pick_posted_before_start check (created_at < event_start),
  constraint pick_graded_at_matches_status check ((status = 'pending') = (graded_at is null)),
  constraint parlay_uses_parlay_chip check (market <> 'parlay' or content_type = 'parlay')
);

comment on table public.picks is 'Public ledger. Insert before the game only; never edited except grading; never deleted.';

create index picks_status_idx on public.picks (status) where status = 'pending';
create index picks_event_start_idx on public.picks (event_start desc);

create table public.parlay_legs (
  id                    bigint generated always as identity primary key,
  pick_id               bigint not null references public.picks (id) on delete restrict,
  leg_number            smallint not null check (leg_number between 1 and 20),
  sport                 text not null,
  league                text not null,
  event_name            text not null,
  home_team_id          integer references public.teams (id),
  away_team_id          integer references public.teams (id),
  event_start           timestamptz not null,
  market                public.market_type not null check (market <> 'parlay'),
  selection             text not null,
  odds_american         integer not null check (odds_american >= 100 or odds_american <= -100),
  status                public.pick_status not null default 'pending',
  graded_at             timestamptz,
  external_event_id     text,
  result_detail         text,
  grade_override_reason text,
  unique (pick_id, leg_number),
  constraint leg_graded_at_matches_status check ((status = 'pending') = (graded_at is null))
);

create index parlay_legs_pick_id_idx on public.parlay_legs (pick_id);


-- ---- Integrity triggers (shared by picks and parlay_legs) ----

-- On insert: the server decides the timestamp and the starting status.
-- Whatever the browser sends for these is ignored.
create or replace function public.ledger_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'picks' then
    new.created_at := now();
  end if;
  new.status := 'pending';
  new.graded_at := null;
  new.result_detail := null;
  new.grade_override_reason := null;

  if now() >= new.event_start then
    raise exception 'Too late: this game started at %. Picks must be posted before the start.',
      new.event_start
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- Parlay legs can only be added in the same transaction that created the
-- parent pick (use post_pick() below), and only to parlay picks. This stops
-- anyone adding a winning leg to an old parlay after the fact.
create or replace function public.parlay_leg_check_parent()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent public.picks;
begin
  select * into parent from public.picks where id = new.pick_id;
  if parent.market is distinct from 'parlay' then
    raise exception 'Legs can only be added to a parlay pick.' using errcode = 'check_violation';
  end if;
  -- now() is fixed for the whole transaction, so this is only true while the
  -- pick is being created.
  if parent.created_at <> now() then
    raise exception 'Legs must be posted together with their parlay (use post_pick).'
      using errcode = 'check_violation';
  end if;
  if new.event_start < parent.event_start then
    raise exception 'The parlay''s event_start must be its earliest leg.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- On update: only the grading columns may change.
-- Comparing the whole row (minus those columns) means any column added later
-- is locked automatically.
create or replace function public.ledger_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  grading_cols constant text[] := array['status', 'graded_at', 'result_detail', 'grade_override_reason'];
begin
  if (to_jsonb(new) - grading_cols) is distinct from (to_jsonb(old) - grading_cols) then
    raise exception 'Picks are locked once posted. Only the grade (status, graded_at, result_detail, grade_override_reason) can change.'
      using errcode = 'check_violation';
  end if;

  if new.status is distinct from old.status then
    -- Changing a result that was already graded is an override and needs a new reason.
    if old.status <> 'pending'
       and (coalesce(btrim(new.grade_override_reason), '') = ''
            or new.grade_override_reason is not distinct from old.grade_override_reason) then
      raise exception 'Changing an existing result needs a new grade_override_reason.'
        using errcode = 'check_violation';
    end if;
    -- Stamp the grading time unless the grader supplied one.
    if new.status = 'pending' then
      new.graded_at := null;
    elsif new.graded_at is not distinct from old.graded_at then
      new.graded_at := now();
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.ledger_block_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The ledger is permanent: % rows cannot be deleted.', tg_table_name
    using errcode = 'check_violation';
end;
$$;

-- A parlay must end up with at least 2 legs. Checked at COMMIT so the pick
-- and its legs can be inserted in either order inside one transaction.
create or replace function public.parlay_min_legs()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.market = 'parlay'
     and (select count(*) from public.parlay_legs l where l.pick_id = new.id) < 2 then
    raise exception 'A parlay pick needs at least 2 legs.' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

create trigger picks_before_insert before insert on public.picks
  for each row execute function public.ledger_before_insert();
create trigger picks_before_update before update on public.picks
  for each row execute function public.ledger_before_update();
create trigger picks_block_delete before delete on public.picks
  for each row execute function public.ledger_block_delete();
create trigger picks_block_truncate before truncate on public.picks
  for each statement execute function public.ledger_block_delete();
create constraint trigger picks_parlay_min_legs after insert on public.picks
  deferrable initially deferred
  for each row execute function public.parlay_min_legs();

create trigger parlay_legs_before_insert before insert on public.parlay_legs
  for each row execute function public.ledger_before_insert();
create trigger parlay_legs_check_parent before insert on public.parlay_legs
  for each row execute function public.parlay_leg_check_parent();
create trigger parlay_legs_before_update before update on public.parlay_legs
  for each row execute function public.ledger_before_update();
create trigger parlay_legs_block_delete before delete on public.parlay_legs
  for each row execute function public.ledger_block_delete();
create trigger parlay_legs_block_truncate before truncate on public.parlay_legs
  for each statement execute function public.ledger_block_delete();


-- Posts a pick (and its legs, for a parlay) in one go. This is what /admin calls:
--   supabase.rpc('post_pick', { pick: {...}, legs: [{...}, {...}] })
-- For a parlay, event_start is set to the earliest leg automatically.
-- Runs as the caller (security invoker), so the admin-only RLS policies apply.
create or replace function public.post_pick(pick jsonb, legs jsonb default '[]'::jsonb)
returns public.picks
language plpgsql
set search_path = ''
as $$
declare
  new_pick public.picks;
  leg jsonb;
  n smallint := 0;
begin
  if pick ->> 'market' = 'parlay' then
    if jsonb_typeof(legs) <> 'array' or jsonb_array_length(legs) < 2 then
      raise exception 'A parlay pick needs at least 2 legs.' using errcode = 'check_violation';
    end if;
    pick := pick || jsonb_build_object('event_start',
      (select min((l ->> 'event_start')::timestamptz) from jsonb_array_elements(legs) l));
  elsif jsonb_array_length(coalesce(legs, '[]'::jsonb)) > 0 then
    raise exception 'Only parlay picks have legs.' using errcode = 'check_violation';
  end if;

  insert into public.picks (
    sport, league, event_name, home_team_id, away_team_id, event_start, market,
    selection, odds_american, units, content_type, book, note, external_event_id)
  select
    r.sport, r.league, r.event_name, r.home_team_id, r.away_team_id, r.event_start, r.market,
    r.selection, r.odds_american, r.units, r.content_type, r.book, r.note, r.external_event_id
  from jsonb_populate_record(null::public.picks, pick) r
  returning * into new_pick;

  for leg in select * from jsonb_array_elements(coalesce(legs, '[]'::jsonb)) loop
    n := n + 1;
    insert into public.parlay_legs (
      pick_id, leg_number, sport, league, event_name, home_team_id, away_team_id,
      event_start, market, selection, odds_american, external_event_id)
    select
      new_pick.id, n, r.sport, r.league, r.event_name, r.home_team_id, r.away_team_id,
      r.event_start, r.market, r.selection, r.odds_american, r.external_event_id
    from jsonb_populate_record(null::public.parlay_legs, leg) r;
  end loop;

  return new_pick;
end;
$$;


-- ---- Ledger stats: one definition, used by /record, /pick/:id, social recaps ----

-- One row per pick with its profit and risk in units.
-- Same rules as summarize() in /js/odds.js: pushes are risked but don't count
-- toward win rate; voids aren't risked; pending picks aren't counted.
-- A winning parlay with pushed/voided legs pays less: like a sportsbook, we
-- divide those legs' odds out of the posted price (settled_decimal).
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

-- Headline numbers for the ledger. Every filter is optional:
--   select * from pick_stats();                                   -- all time
--   select * from pick_stats(p_sport => 'hockey');
--   select * from pick_stats(p_content_type => 'parlay', p_from => now() - interval '30 days');
-- Dates filter on event_start (when the game was played).
create or replace function public.pick_stats(
  p_sport        text default null,
  p_content_type public.content_type default null,
  p_from         timestamptz default null,
  p_to           timestamptz default null
)
returns table (
  wins integer, losses integer, pushes integer, voids integer, pending integer,
  units_won numeric, units_risked numeric, roi numeric, win_rate numeric
)
language sql stable
set search_path = ''
as $$
  select
    count(*) filter (where status = 'win')::int,
    count(*) filter (where status = 'loss')::int,
    count(*) filter (where status = 'push')::int,
    count(*) filter (where status = 'void')::int,
    count(*) filter (where status = 'pending')::int,
    round(coalesce(sum(profit_units), 0), 2),
    round(coalesce(sum(risked_units), 0), 2),
    -- null (not 0) when nothing has been graded yet, so the page can show "—"
    round(sum(profit_units) / nullif(sum(risked_units), 0), 4),
    round(count(*) filter (where status = 'win')::numeric
          / nullif(count(*) filter (where status in ('win', 'loss')), 0), 4)
  from public.pick_results
  where (p_sport is null or sport = p_sport)
    and (p_content_type is null or content_type = p_content_type)
    and (p_from is null or event_start >= p_from)
    and (p_to is null or event_start < p_to);
$$;

-- Same numbers split by 'sport', 'content_type' or 'league' (for the ROI-by-type chart).
create or replace function public.pick_stats_by(
  p_group        text,
  p_sport        text default null,
  p_content_type public.content_type default null,
  p_from         timestamptz default null,
  p_to           timestamptz default null
)
returns table (
  group_key text,
  wins integer, losses integer, pushes integer, voids integer, pending integer,
  units_won numeric, units_risked numeric, roi numeric, win_rate numeric
)
language plpgsql stable
set search_path = ''
as $$
begin
  if p_group not in ('sport', 'content_type', 'league') then
    raise exception 'p_group must be sport, content_type or league.';
  end if;
  return query
  select
    g.k,
    count(*) filter (where r.status = 'win')::int,
    count(*) filter (where r.status = 'loss')::int,
    count(*) filter (where r.status = 'push')::int,
    count(*) filter (where r.status = 'void')::int,
    count(*) filter (where r.status = 'pending')::int,
    round(coalesce(sum(r.profit_units), 0), 2),
    round(coalesce(sum(r.risked_units), 0), 2),
    round(sum(r.profit_units) / nullif(sum(r.risked_units), 0), 4),
    round(count(*) filter (where r.status = 'win')::numeric
          / nullif(count(*) filter (where r.status in ('win', 'loss')), 0), 4)
  from public.pick_results r
  cross join lateral (select case p_group
      when 'sport' then r.sport
      when 'league' then r.league
      else r.content_type::text end as k) g
  where (p_sport is null or r.sport = p_sport)
    and (p_content_type is null or r.content_type = p_content_type)
    and (p_from is null or r.event_start >= p_from)
    and (p_to is null or r.event_start < p_to)
  group by g.k
  order by g.k;
end;
$$;


-- -----------------------------------------------------------------------------
-- Bets (each user's own tracker)
-- -----------------------------------------------------------------------------

create table public.bets (
  id             bigint generated always as identity primary key,
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at     timestamptz not null default now(),
  placed_at      timestamptz not null default now(),
  sport          text,
  event_name     text not null,
  market         public.market_type not null,
  selection      text not null,
  odds_american  integer not null check (odds_american >= 100 or odds_american <= -100),
  stake          numeric(12, 2) not null check (stake > 0),   -- in the user's currency
  book           text,
  status         public.bet_status not null default 'pending',
  cashout_amount numeric(12, 2) check (cashout_amount >= 0),
  settled_at     timestamptz,
  tags           text[] not null default '{}',
  notes          text,
  source_pick_id bigint references public.picks (id),          -- set by "Tail this pick"
  constraint cashout_needs_amount check ((status = 'cashout') = (cashout_amount is not null)),
  constraint settled_at_matches_status check ((status = 'pending') = (settled_at is null))
);

create index bets_user_placed_idx on public.bets (user_id, placed_at desc);

-- Stamp settled_at when a bet is settled (or clear it if set back to pending).
create or replace function public.bets_settle_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'pending' then
    new.settled_at := null;
  elsif new.settled_at is null then
    new.settled_at := now();
  end if;
  if new.status <> 'cashout' then
    new.cashout_amount := null;
  end if;
  return new;
end;
$$;

create trigger bets_settle_stamp before insert or update on public.bets
  for each row execute function public.bets_settle_stamp();

-- Same rules as summarize() in /js/odds.js, in money instead of units.
create view public.bet_results
with (security_invoker = true)
as
select
  b.*,
  case b.status
    when 'win'     then round(b.stake * (public.american_to_decimal(b.odds_american) - 1), 2)
    when 'loss'    then -b.stake
    when 'cashout' then b.cashout_amount - b.stake
    else 0
  end as profit,
  case when b.status in ('win', 'loss', 'push', 'cashout') then b.stake else 0 end as risked
from public.bets b;

-- Headline numbers for the signed-in user's tracker (RLS limits it to their bets).
create or replace function public.bet_stats(
  p_from timestamptz default null,
  p_to   timestamptz default null
)
returns table (
  wins integer, losses integer, pushes integer, voids integer, cashouts integer, pending integer,
  profit numeric, risked numeric, roi numeric, win_rate numeric
)
language sql stable
set search_path = ''
as $$
  select
    count(*) filter (where status = 'win')::int,
    count(*) filter (where status = 'loss')::int,
    count(*) filter (where status = 'push')::int,
    count(*) filter (where status = 'void')::int,
    count(*) filter (where status = 'cashout')::int,
    count(*) filter (where status = 'pending')::int,
    round(coalesce(sum(profit), 0), 2),
    round(coalesce(sum(risked), 0), 2),
    round(sum(profit) / nullif(sum(risked), 0), 4),
    round(count(*) filter (where status = 'win')::numeric
          / nullif(count(*) filter (where status in ('win', 'loss')), 0), 4)
  from public.bet_results
  where user_id = auth.uid()
    and (p_from is null or placed_at >= p_from)
    and (p_to is null or placed_at < p_to);
$$;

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


-- -----------------------------------------------------------------------------
-- Row Level Security + grants
--
-- Supabase gives the browser roles (anon = signed out, authenticated = signed
-- in) full table access by default and relies on RLS. We take that away and
-- grant only what each role needs, then add RLS on top. The service key
-- (Netlify Functions only) bypasses RLS but NOT the ledger triggers above.
-- -----------------------------------------------------------------------------

alter table public.profiles             enable row level security;
alter table public.teams                enable row level security;
alter table public.team_aliases         enable row level security;
alter table public.unmatched_team_names enable row level security;
alter table public.picks                enable row level security;
alter table public.parlay_legs          enable row level security;
alter table public.bets                 enable row level security;

revoke all on public.profiles, public.teams, public.team_aliases, public.unmatched_team_names,
              public.picks, public.parlay_legs, public.bets,
              public.pick_results, public.bet_results
  from anon, authenticated;

-- Public reads: the ledger and team list are for everyone.
grant select on public.teams, public.team_aliases, public.picks, public.parlay_legs, public.pick_results
  to anon, authenticated;

create policy "Anyone can read teams"   on public.teams        for select using (true);
create policy "Anyone can read aliases" on public.team_aliases for select using (true);
create policy "Anyone can read picks"   on public.picks        for select using (true);
create policy "Anyone can read legs"    on public.parlay_legs  for select using (true);

-- Admin writes. No delete grant on picks/legs at all (and the trigger blocks it anyway).
grant insert, update on public.picks, public.parlay_legs to authenticated;
grant insert, update, delete on public.teams, public.team_aliases to authenticated;
grant select, delete on public.unmatched_team_names to authenticated;

create policy "Admins post picks"  on public.picks       for insert to authenticated with check (public.is_admin());
create policy "Admins grade picks" on public.picks       for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "Admins post legs"   on public.parlay_legs for insert to authenticated with check (public.is_admin());
create policy "Admins grade legs"  on public.parlay_legs for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "Admins manage teams"   on public.teams        for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "Admins manage aliases" on public.team_aliases for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "Admins see unmatched"  on public.unmatched_team_names for select to authenticated using (public.is_admin());
create policy "Admins clear unmatched" on public.unmatched_team_names for delete to authenticated using (public.is_admin());

-- Profiles: you see and edit your own; admins can see everyone's.
-- Only these 3 columns are editable, so nobody can make themselves an admin.
grant select on public.profiles to authenticated;
grant update (display_name, unit_size, currency) on public.profiles to authenticated;

create policy "Read own profile"   on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
create policy "Update own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- Bets: strictly your own rows, for every action.
grant select, insert, update, delete on public.bets, public.bet_results to authenticated;

create policy "Own bets: read"   on public.bets for select to authenticated using (user_id = auth.uid());
create policy "Own bets: add"    on public.bets for insert to authenticated with check (user_id = auth.uid());
create policy "Own bets: edit"   on public.bets for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Own bets: delete" on public.bets for delete to authenticated using (user_id = auth.uid());

-- Functions. Postgres lets everyone execute functions by default; tighten the
-- ones that write.
revoke execute on function public.record_unmatched_team(text, text, text) from public, anon, authenticated;
grant  execute on function public.record_unmatched_team(text, text, text) to service_role;
revoke execute on function public.link_team_alias(text, integer) from public, anon;
revoke execute on function public.post_pick(jsonb, jsonb) from public, anon;
revoke execute on function public.bet_stats(timestamptz, timestamptz) from public, anon;
revoke execute on function public.bet_stats_by(text, timestamptz, timestamptz) from public, anon;
grant  execute on function public.link_team_alias(text, integer), public.post_pick(jsonb, jsonb),
                           public.bet_stats(timestamptz, timestamptz),
                           public.bet_stats_by(text, timestamptz, timestamptz)
  to authenticated, service_role;
