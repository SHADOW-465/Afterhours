# Afterhours: notes for any coding agent

1. Read `docs/ROADMAP.md` before doing anything, then `docs/PRD.md` and `docs/ARCHITECTURE.md` as needed.
2. After a change: tick ROADMAP, log decisions in DECISIONS.md, run `python docs/gen_api.py`, rebuild the UI (`cd ui && npm run build`).
3. `data/` is private (the user's library, thumbnails, taste notes). Never upload it, never paste its contents into external tools, and keep it out of indexing (`.graphifyignore`).
4. The engine only listens on 127.0.0.1. App AI features stay local.
5. Code map: `graphify-out/GRAPH_REPORT.md`; query it with `python -m graphify query "…"` before grepping. Refresh with `python -m graphify update .` after changes (never run the LLM `extract` on this folder).
6. Full guide (testing on a copy, easy mistakes): `docs/AGENTS.md`. Known problems: `docs/ISSUES.md`. Log user-visible changes in `docs/CHANGELOG.md`.
