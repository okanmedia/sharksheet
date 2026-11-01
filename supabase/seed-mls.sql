-- =============================================================================
-- MLS clubs (2026 season, 30 clubs) + other spellings the odds services use.
-- Run AFTER schema.sql and seed-teams.sql. Safe to re-run.
-- No logo files are supplied for MLS yet: the site shows each club's initials on its
-- colour. To add logos: /media/team-logos/mls/{abbreviation}-64.webp and -128.webp.
-- Colours are the clubs' published brand colours: spot-check before launch.
-- =============================================================================

insert into public.teams (league, abbreviation, name, short_name, primary_color, secondary_color)
values
  ('mls', 'atl', 'Atlanta United', 'Atlanta United', '#80000A', '#221F1F'),
  ('mls', 'atx', 'Austin FC', 'Austin FC', '#00B140', '#000000'),
  ('mls', 'mtl', 'CF Montréal', 'CF Montréal', '#0033A1', '#000000'),
  ('mls', 'clt', 'Charlotte FC', 'Charlotte FC', '#1A85C8', '#000000'),
  ('mls', 'chi', 'Chicago Fire FC', 'Fire', '#C8102E', '#0A174A'),
  ('mls', 'col', 'Colorado Rapids', 'Rapids', '#960A2C', '#9CC2EA'),
  ('mls', 'clb', 'Columbus Crew', 'Crew', '#FEDD00', '#000000'),
  ('mls', 'dc', 'D.C. United', 'D.C. United', '#000000', '#EF3E42'),
  ('mls', 'cin', 'FC Cincinnati', 'FC Cincinnati', '#F05323', '#263B80'),
  ('mls', 'dal', 'FC Dallas', 'FC Dallas', '#E81F3E', '#2A4076'),
  ('mls', 'hou', 'Houston Dynamo FC', 'Dynamo', '#FF6B00', '#101820'),
  ('mls', 'mia', 'Inter Miami CF', 'Inter Miami', '#F7B5CD', '#231F20'),
  ('mls', 'la', 'LA Galaxy', 'Galaxy', '#00245D', '#FFD200'),
  ('mls', 'lafc', 'Los Angeles FC', 'LAFC', '#000000', '#C39E6D'),
  ('mls', 'min', 'Minnesota United FC', 'Minnesota United', '#8CD2F4', '#231F20'),
  ('mls', 'nsh', 'Nashville SC', 'Nashville SC', '#ECE83A', '#1F1646'),
  ('mls', 'ne', 'New England Revolution', 'Revolution', '#0A2240', '#CE0E2D'),
  ('mls', 'nyc', 'New York City FC', 'NYCFC', '#6CACE4', '#041E42'),
  ('mls', 'rbny', 'New York Red Bulls', 'Red Bulls', '#ED1E36', '#23326A'),
  ('mls', 'orl', 'Orlando City SC', 'Orlando City', '#633492', '#FDE192'),
  ('mls', 'phi', 'Philadelphia Union', 'Union', '#071B2C', '#B19B69'),
  ('mls', 'por', 'Portland Timbers', 'Timbers', '#004812', '#D69A00'),
  ('mls', 'rsl', 'Real Salt Lake', 'Real Salt Lake', '#B30838', '#013A81'),
  ('mls', 'sd', 'San Diego FC', 'San Diego FC', '#000000', '#697A7C'),
  ('mls', 'sj', 'San Jose Earthquakes', 'Earthquakes', '#0067B1', '#000000'),
  ('mls', 'sea', 'Seattle Sounders FC', 'Sounders', '#5D9741', '#005595'),
  ('mls', 'skc', 'Sporting Kansas City', 'Sporting KC', '#A7C6ED', '#0C2340'),
  ('mls', 'stl', 'St. Louis City SC', 'St. Louis City', '#DD004A', '#001544'),
  ('mls', 'tor', 'Toronto FC', 'Toronto FC', '#B81137', '#455560'),
  ('mls', 'van', 'Vancouver Whitecaps FC', 'Whitecaps', '#00245E', '#9DC2EA')
on conflict (league, abbreviation) do update set
  name = excluded.name, short_name = excluded.short_name,
  primary_color = excluded.primary_color, secondary_color = excluded.secondary_color;

insert into public.team_aliases (alias, team_id)
select v.alias, t.id
from (values
  ('atl', 'Atlanta United FC'),
  ('mtl', 'CF Montreal'),
  ('mtl', 'Montreal Impact'),
  ('chi', 'Chicago Fire'),
  ('clb', 'Columbus Crew SC'),
  ('dc', 'DC United'),
  ('hou', 'Houston Dynamo'),
  ('mia', 'Inter Miami'),
  ('la', 'Los Angeles Galaxy'),
  ('lafc', 'LAFC'),
  ('min', 'Minnesota United'),
  ('ne', 'New England Revs'),
  ('nyc', 'NYCFC'),
  ('rbny', 'NY Red Bulls'),
  ('orl', 'Orlando City'),
  ('rsl', 'RSL'),
  ('sj', 'SJ Earthquakes'),
  ('sea', 'Seattle Sounders'),
  ('skc', 'Sporting KC'),
  ('stl', 'St Louis City SC'),
  ('stl', 'St. Louis City'),
  ('van', 'Vancouver Whitecaps'),
  ('cin', 'Cincinnati'),
  ('dal', 'Dallas')
) as v(abbreviation, alias)
join public.teams t on t.league = 'mls' and t.abbreviation = v.abbreviation
on conflict do nothing;

-- Should print: mls 30
select league, count(*) from public.teams where league = 'mls' group by league;
