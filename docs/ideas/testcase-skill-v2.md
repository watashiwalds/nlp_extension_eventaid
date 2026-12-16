# Review — `efficient-testcase-creation` v1 → v2

> Compiled 2026-11-25 from the skill's first real run: a 10-case eval set for
> the profile-tagging matcher (`matchProfileIds` / `attachProfiles`), taken
> through the full gate — intake → pilot CSV → human review → freeze → machine
> format (TS fixture + data-driven Vitest suite + freeze meta-test) → repo
> quality gate green (`typecheck` / `lint` / 475 tests / `build`).
> Human verdicts: 10/10 written as `accept`; normalized to `approved` with the
> normalization recorded in `freeze.json`.
> Status: discussion artifact — the skill is **not yet rewritten**.
> Companion review: [`local-model-delegation.md`](local-model-delegation.md) (same session).

## 0. Honest error log

The verification loops — not trust — kept the artifact correct. All of these
were caught mechanically: one wrong provider picked for the first subagent
(the OpenRouter relay failed instantly, no damage); a misplaced fixture
directory; a meta-test bug (asserting non-empty `expected` on legitimate
negative cases); a forgotten `workdir` five times.

## 1. What held up — keep verbatim in v2

| Mechanism | Why it matters |
|---|---|
| The gate: draft → CSV → human verdict → freeze → automate | Zero cases automated before approval; the contested "strong-beats-weak" behavior (PT10) was converted from opinion into committed spec |
| Pilot-10 sizing | Enough to expose 3 real spec questions (PT10, tie-break ordering, hash format) without wasting 50 rows |
| CSV round-trip validation + diff-on-return | Caught every defect, including the model's and the agent's |
| Anti-pattern list | Every listed anti-pattern held in practice |

## 2. Frictions hit (evidence)

| # | Friction | Evidence from the session |
|---|---|---|
| 1 | Hash field list is hardcoded (`input`, `input_ref`, …) but the CSV schema is a free variable | `input` was split into 5 columns for reviewability → the hash spec had to be redefined ad hoc |
| 2 | "≤3 sources" collides with codebase grounding | ~5 reads needed to find repo eval conventions (fixture dirs, freeze meta-tests, tsconfig) |
| 3 | "Never hand-edit both" is a rule, not a mechanism | A one-way converter (`convert.py`) had to be invented mid-flight |
| 4 | Verdict vocabulary is rigid | Author wrote `accept`; the agent normalized to `approved` + audit note — v1 has no rule for this |
| 5 | Review-aid columns are unregulated | The `scenario` column drafted by the local model leaked the expected verdict in 7/10 sentences |
| 6 | Scope rule is too coarse | "Don't use for pure functions" — this *was* a pure function with contested gold; the real exclusion is *obvious expected values* |
| 7 | Automation assumes Node builtins | Repo tsconfig locks `types: ["chrome", "vite/client"]` → JSON import + Web Crypto instead |

## 3. Candidate changes (V1–V7)

- **V1** Scope fix: exclusion = "expected values are obvious"; pure functions
  with contested gold are in scope.
- **V2** Schema-declared freeze spec: README declares frozen fields; hash
  canonical case data, not CSV cells.
- **V3** Committed one-way converter script as a named artifact.
- **V4** Dual-layout rule: review artifacts + repo-native machine format.
- **V5** Verdict normalization rule: synonyms mapped mechanically, recorded in
  `freeze.json`; value judgments never normalized.
- **V6** Review-aid rule: agent-authored prose columns must not restate the
  expected value.
- **V7** Recon budget separate from gold-source budget; "re-run gates +
  meta-test after every regeneration"; compile-constraint note.

## 4. Converged v2 direction (author decision: trim to the vision)

The author's call: v1 made the process slower — "bloated" — with too many CSV
fields, and drifted from the original vision: **a general skill for creating an
evaluation set when needed, with human verification mandatory in the loop.**
v2 = trimming + re-wording toward that vision.

Core design insight: **v1 conflates per-row review data with set-level
metadata.** Humans judge rows; most v1 columns were bookkeeping.

Column mapping (this session's 17 columns → v2):

| This session | v2 destination |
|---|---|
| `id`, `expected` | **Row** — row key + gold |
| `title`, `summary`, `quote`, `document_title`, `profiles` | **Row** — input columns, split as judgment requires |
| `verdict`, `correction` | **Row** — user-owned; the only cells a human must fill |
| `rationale` + `scenario` | **Merged into one `note`** (agent-owned; must not leak the expected value) |
| `category` | README coverage matrix (it already lived there) |
| `scoring` | README, set-level (constant `exact` across all 10 rows here) |
| `source`, `source_locator` | One README provenance line; optional row column *only* when provenance is mixed |
| `reviewed_by`, `reviewed_at` | `freeze.json` (one stamp per set — all 10 rows were identical) |

**Default CSV: `id, <input columns…>, expected, note, verdict, correction`** —
this session would have been 8 columns instead of 17, with the review
experience essentially unchanged (the human only touched `verdict` anyway).

## 5. v2 changelog draft

**Removed**
- The 13-column spec table → 6 default columns + "split input columns as the
  judgment requires; extra columns must be paid for by a real need"
- The profile-classification paragraph (it admitted it didn't change the gate)
- The "≤5 questions / ≤3 sources" budgets → "ask only what's missing; reuse
  existing fixtures and bug reports"
- Per-row reviewer stamp columns; redundant anti-patterns; ~30% of prose

**Changed**
- Scope rule: exclusion = "expected values are obvious"
- Freeze: hash spec declared in README, hashed from canonical case data;
  reviewer/timestamp live only in `freeze.json`
- Convert + automate merged: the **committed one-way converter is an artifact**;
  regenerate → re-run gates + meta-test, every time
- Verdict vocabulary: synonyms normalized mechanically, recorded in `freeze.json`

**Added**
- Agent-authored prose columns must not restate the expected value
- Harness/meta-test must respect the repo's compile constraints (no Node-builtin
  assumptions)

**Kept — the vision, intact**
- Human verdicts per case in a CSV; no automation before the gate; pilot-10
  first; batches of 10–12; freeze meta-test; data as single source; stop rules

## 6. Not Doing (v2)

- No delegation/model guidance inside this skill (separate concern →
  `local-model-delegation.md`)
- No mandated directory tree, no category pack, no LLM-judge/rubric content
- No column additions by default; convenience columns must earn their place

## 7. Assumptions to validate

- [ ] Dropping per-row `source` won't weaken traceability — test on the next
  mixed-provenance set; a gold-origin dispute = re-add the optional column
- [ ] Set-level metadata in README won't drift from the CSV — the meta-test
  enforces counts/hashes; README drift is cosmetic, not correctness
- [ ] Fewer hard rules won't erode the gate — the survivors were all
  load-bearing this session

## 8. Success test

Run the **next** real set through v2: if setup takes fewer steps with the same
gate quality, the trim worked; if any gold-provenance dispute appears,
assumption #1 is wrong and the optional column comes back.

## 9. Open items

- [ ] Rewrite `efficient-testcase-creation` to v2 per §5 (author go-ahead)
- [ ] Pilot the next real set through v2; record setup step count vs this session
- [ ] Optional: one-line pointer to the profile-tagging testset in the repo's AGENTS.md
