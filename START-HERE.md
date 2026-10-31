# Start here

1. Unzip and open the folder in your terminal:

       unzip sharksheet-starter.zip
       cd sharksheet

2. (Optional, recommended) save a first snapshot so you can always undo:

       git init && git add . && git commit -m "Sharksheet starter files"

3. Start Claude Code and hand it the build prompt:

       claude "Read MEGA-PROMPT.md and CLAUDE.md, then start: show me the file structure and phase plan before writing any code."

Claude Code stops after each phase. Check the result, then type "continue".

You'll need, as you go:
- Phase 2: a free Supabase project (supabase.com). Claude Code gives you the SQL to paste.
- Phase 3: an odds API key whose plan includes final scores.
- To deploy: a Netlify account connected to this folder. Keys go in Netlify > Site settings > Environment variables, never in the code.
