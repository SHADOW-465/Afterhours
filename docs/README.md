# Afterhours docs

| File | Read it when |
|---|---|
| [ROADMAP.md](ROADMAP.md) | **Starting any work.** What's done, in progress, next |
| [PRD.md](PRD.md) | Deciding what a feature should do; principles |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Changing code: processes, modules, data model, conventions |
| [DECISIONS.md](DECISIONS.md) | Before reversing a choice |
| [AGENTS.md](AGENTS.md) | You are a coding agent: rules, testing, easy mistakes |
| [ISSUES.md](ISSUES.md) | Known problems and next steps |
| [CHANGELOG.md](CHANGELOG.md) | What changed, newest first |
| [BUILD.md](BUILD.md) | Making the installer, moving to a new laptop |
| [API.md](API.md) | Calling the engine (generated: `python docs/gen_api.py`) |

How to keep them current:
1. Before building: read ROADMAP and PRD.
2. After building: tick ROADMAP, add any new decision to DECISIONS, regenerate API.md, update PRD if scope changed.
3. New user request: add it to ROADMAP (right phase) before starting.

## Code map (graphify)
`graphify-out/` has a knowledge graph of the code and docs: `graph.html` (open in a browser), `GRAPH_REPORT.md`, `graph.json`.
- Refresh after code changes: `python -m graphify update .` (local only, no LLM, honours `.graphifyignore`, which excludes `data/`).
- Ask it things: `python -m graphify query "how does a rating change the match %"` · `python -m graphify path "Review" "taste.py"` · `python -m graphify explain "keep.py"`.

The user's personal taste lives in `data/bot-context.md` (private, not in docs).
