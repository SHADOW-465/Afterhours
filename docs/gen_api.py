"""Regenerate docs/API.md from the engine's routes: python docs/gen_api.py"""
import re
from pathlib import Path

root = Path(__file__).resolve().parent.parent
src = (root / "engine" / "server.py").read_text(encoding="utf-8")
rows, section = [], "General"
for line_no, line in enumerate(src.splitlines(), 1):
    m = re.match(r"# -{5,}\s*(.+?)\s*-{5,}", line)
    if m:
        section = m.group(1)
        continue
    m = re.match(r'@app\.(get|post|put|patch|delete)\("([^"]+)"', line)
    if m:
        rows.append((section, m.group(1).upper(), m.group(2), line_no))
# First docstring line after each route, if any
lines = src.splitlines()
out = ["# Engine API (generated)", "", "Base: `http://127.0.0.1:47321` (local only). Regenerate with `python docs/gen_api.py`.", ""]
cur = None
for section, method, path, n in rows:
    if section != cur:
        out += ["", f"## {section}", "", "| Method | Path | Notes |", "|---|---|---|"]
        cur = section
    doc = ""
    for l in lines[n:n + 4]:
        d = re.search(r'"""(.+?)(?:"""|$)', l)
        if d:
            doc = d.group(1).strip()
            break
    out.append(f"| {method} | `{path}` | {doc} |")
(root / "docs" / "API.md").write_text("\n".join(out) + "\n", encoding="utf-8")
print(f"{len(rows)} routes written to docs/API.md")
