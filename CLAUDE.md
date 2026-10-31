# Sharksheet — project notes for Claude Code

Sharksheet (sharksheet.io) is a sports betting picks and odds site for the average recreational bettor in the US and Canada.
The full build spec is in `MEGA-PROMPT.md`. Follow it phase by phase and stop after each phase for review.

## Already in this folder (never regenerate, overwrite, or redraw)
- `brand/logo/` — final logo system. Read `brand/logo/README.md` before using any logo.
- `js/money-rain.js` + `media/money-rain*.mp4` — finished win-celebration overlay.
- `media/team-logos/` — all 124 NFL/NBA/MLB/NHL team logos. Abbreviations in `media/team-logos/README.md`.

## Rules
- Vanilla HTML/CSS/JS, Netlify, Supabase. No frameworks, no build step.
- Secrets only in Netlify environment variables, never in frontend files.
- Brand colours: emerald #0B3B2C, ivory #F6F0E1, brass #B8893B. Fonts: Playfair Display, Oswald, Inter.
- Every page carries the responsible-gambling footer. Never promise wins.
- The developer works on a Chromebook: give exact terminal commands.
