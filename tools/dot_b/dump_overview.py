import json
from pathlib import Path

data = json.loads(Path("tools/dot_b/raw_sources/extracted_corpus.json").read_text(encoding="utf-8"))
lines = []
for d in data:
    lines.append(f"=== [{d['idx']}] ({d['charCount']} chars) {d['url']} ===")
    lines.append(d["extensionText"][:1800].strip())
    lines.append("")

out = Path("tools/dot_b/raw_sources/corpus_overview.txt")
out.write_text("\n".join(lines), encoding="utf-8")
print("Wrote", out, "articles:", len(data))

by_idx = {d["idx"]: d for d in data}
more_lines = []
for idx in [5, 20, 21, 23, 25, 26, 27, 47]:
    d = by_idx[idx]
    more_lines.append(f"=== [{idx}] {d['url']} ===")
    more_lines.append(d["extensionText"][:5000])
    more_lines.append("")
Path("tools/dot_b/raw_sources/more_snippets.txt").write_text("\n".join(more_lines), encoding="utf-8")
