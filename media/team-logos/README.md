# Team logos: all 124 teams (NFL, NBA, MLB, NHL)

Format: `/media/team-logos/{league}/{abbr}-{size}.webp`, sizes 128 and 64, transparent, trimmed, centred.
Example: `/media/team-logos/nhl/uta-128.webp`

## Abbreviations
- nfl: ari atl bal buf car chi cin cle dal den det gb hou ind jax kc lac lar lv mia min ne no nyg nyj phi pit sea sf tb ten wsh
- nba: atl bkn bos cha chi cle dal den det gsw hou ind lac lal mem mia mil min nop nyk okc orl phi phx por sac sas tor uta wsh
- mlb: ari ath atl bal bos chc cin cle col cws det hou kc laa lad mia mil min nym nyy phi pit sd sea sf stl tb tex tor wsh
- nhl: ana bos buf car cbj cgy chi col dal det edm fla la min mtl nj nsh nyi nyr ott phi pit sea sj stl tb tor uta van vgk wpg wsh

## Sources
Rendered from these npm packages:
- nfl-team-logos 1.5.0 (Jul 2025)
- nba-team-logos 3.8.0
- mlb-team-logos 1.6.0 (Mar 2025)
- react-nhl-logos 1.4.1 (Jan 2026)

The packages are open-source, but the logos are trademarks of their teams and leagues. Use them only to identify teams on the site.

## Known issue
- mlb/ath still reads "Oakland Athletics". Swap it when the A's update their primary logo.

## Replacing a logo after a rebrand
1. Get a transparent PNG or SVG of the new logo.
2. Convert it to `{abbr}-128.webp` and `{abbr}-64.webp` (squoosh.app works in the browser).
3. Drop both into the league folder and redeploy.
