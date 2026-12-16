---
name: efficient-testcase-creation
description: Use when creating a testset, eval set, gold set, or acceptance cases for a feature, model, prompt, or workflow that needs human sign-off. Starts with a 10-case CSV pilot, requires an explicit human verdict per case, freezes approved cases with hashes, and only then converts to the repo's machine format and writes automation. Trigger on "testset", "eval set", "gold set", "evaluation dataset", "test cases", or "write tests" when no verified cases exist yet.
---

# Efficient Testcase Creation

**Core rule:** A case is not a test until a human has approved it. No automation code exists before that gate.

Agents generate plausible cases faster than anyone can verify them, then encode their own assumptions as requirements. This skill reverses the order: **draft → human review in CSV → freeze → automate.** The human verifies the gold, not the system's output.

## Scope

Use for testsets that judge behavior where "correct" needs agreement: model/prompt output, RAG answers, classification, extraction, ranking, workflow acceptance.

Don't use for pure functions with obvious expected values, reproducing a known bug (write the failing test first), or load/performance tests. If a frozen gold set exists, add cases through this workflow; never rewrite approved cases.

## Hard rules

1. One verdict per case. No "looks good" without a filled CSV.
2. CSV first; machine format only after approval.
3. No automation before the gate — no test files, harnesses, or CI jobs.
4. The agent never approves, rejects, or "spot-checks" a case on the user's behalf.
5. Every expected value is traceable to `source` + `source_locator`, or marked `synthetic`.
6. Approved text is frozen. Editing an approved case reopens its review.
7. Ask for a size tier; never silently generate 100 cases.
8. One behavior per case. If a row needs "and", split it.
9. No secrets, tokens, or personal data in the testset. Anonymize or keep it local.

## Workflow

### 0. Intake — at most five questions

| Question | Why |
|---|---|
| What is under test, and what decision does the testset support? | Scope |
| What goes in (`input`) and what comes out (`expected`)? | Schema |
| What is the source of truth for gold (doc, spec, code, user)? | Traceability |
| Which size tier? | Review budget |
| What machine format and test command does the repo use? | Handoff |

Classify the profile: model/prompt eval, RAG/QA, classifier/filter, or workflow acceptance. It changes examples and scoring, not the gate. For RAG, `input` is the question, `expected` is the gold answer, and `source` + `source_locator` point to the evidence. If the user cannot state the input/expected contract, stop and interview them; do not draft from vibes.

Read at most three sources. Reuse existing examples, fixtures, and bug reports.

### 1. Pilot — 10 cases, not the full set

Draft a 10-case pilot that covers the matrix. The pilot validates the columns, the scoring rule, and the review instructions; a bad schema caught after 50 rows wastes the user's time.

| Category | Required | Example |
|---|---|---|
| Happy path | ≥1 per behavior | A clear, typical input |
| Boundary | ≥1 if inputs have limits | Empty, max length, date edge |
| Negative / no-answer | ≥1 | Nothing to extract; must not invent |
| Adversarial / ambiguous | ≥1 for model-facing | Injection, vague phrasing |
| Multi-item | ≥1 if output is a list | Several events in one document |
| Regression | ≥1 if fixing a bug | The exact failure that motivated the set |

If a required cell is empty, say why in `README.md`; do not pad with near-duplicates.

Write `cases.csv` with a real CSV writer and verify it parses back to the same row count. Keep `input` short; use `input_ref` for long documents. Use UTF-8; add a BOM only when the user reviews in Excel on Windows.

| Column | Filled by | Required | Notes |
|---|---|---|---|
| `id` | agent | yes | Stable and unique; never reuse (`Q01`). |
| `category` | agent | yes | From the matrix. |
| `input` | agent | yes | What the system sees. |
| `input_ref` | agent | no | `path#page/section` for long input. |
| `source` | agent | yes | Truth doc/spec/bug, or `synthetic`. |
| `source_locator` | agent | yes* | Page/section/line/quote; `*` unless `synthetic`. |
| `expected` | agent | yes | Gold answer or labels; must be judgeable. |
| `scoring` | agent | yes | `exact`, `contains`, `fields:<spec>`, `rubric:<path>`. |
| `rationale` | agent | yes | One line: what failure this catches. |
| `verdict` | **user** | yes | `pending` → `approved` / `fix` / `reject`. |
| `correction` | **user** | if fix/reject | The change or the rejection reason. |
| `reviewed_by` | agent | after gate | Stamped after chat confirmation. |
| `reviewed_at` | agent | after gate | ISO date/time. |

For structured output, put compact JSON in `expected` and use a `fields:` spec; do not paste multi-line JSON. Keep the CSV narrow enough to scan on one screen.

### 2. Human review — offline, one file

Give the user these instructions:

1. Open `cases.csv` in a spreadsheet.
2. Read `input`, `source` + `source_locator`, `expected`, `rationale`.
3. Fill only `verdict` and `correction`:
   - `approved` — the gold is correct and judgeable.
   - `fix` — mostly right; put the change in `correction`.
   - `reject` — not a valid case; put the reason in `correction`.
4. Do not edit other columns or rename IDs.
5. Save and reply `reviewed <path>`.

```csv
Q01,...,approved,
Q02,...,fix,"Change expected to 30/11",
Q03,...,reject,"Duplicate of Q01",
```

During review the agent must not edit the file. If a change is unavoidable, stop and ask.

On return, validate: same row count, unique IDs, every row has a verdict, `fix`/`reject` has a correction, and the CSV parses. Diff the returned file against the generated one; if an agent-owned column changed directly, move the change to `correction` or ask. If any row is `pending`, list the IDs and stop; do not guess. Apply corrections, show only the changed rows in chat, and ask for one confirmation. Only then set `verdict=approved`, stamp `reviewed_by`/`reviewed_at`, and keep the `correction` text as the audit trail. Recording an explicit confirmation is not approving on the user's behalf. Rejected rows stay in the CSV and are excluded from the machine format.

### 3. Scale — batches, same pattern

After the pilot is approved and the schema is stable, generate the rest in batches of 10–12. Reuse approved cases as patterns. If a rejection leaves a coverage gap, add a replacement in the next batch; do not silently drop the category.

### 4. Freeze — make approval enforceable

Write `freeze.json`:

```json
{
  "version": 1,
  "reviewed_by": "...",
  "reviewed_at": "...",
  "case_count": 10,
  "confirmed_in_chat": true,
  "row_hashes": { "Q01": "sha256:..." }
}
```

Hash the approved fields only — `input`, `input_ref`, `source`, `source_locator`, `expected`, `scoring` — as UTF-8 JSON in that order. Verdict columns may change without invalidating the freeze; approved text may not. Automation reads only frozen IDs; a hash mismatch blocks the run. Adding or editing an approved case bumps the version and reopens review. After freeze, treat the CSV as read-only except for appended `pending` rows.

### 5. Convert — CSV to machine format

Default to `cases.jsonl`; use the repo's native format if one exists (TS fixtures, Python dict, YAML). Generate one-way from the CSV; never hand-edit both. Include approved rows only, preserve IDs and exact text, and keep rejected rows in the CSV for audit.

### 6. Automate — only after the gate

- Detect the framework and test command from the repo; if none exists, ask before adding one.
- Generate a data-driven harness: one subtest per case, failure message `case <id>: expected <...>, got <...>`.
- Add a freeze meta-test: counts, IDs, hashes; fail on missing, extra, or edited cases.
- Never hardcode expected values in test code; the data file is the single source.
- If the system needs a live model or service, env-gate it and document the command; keep CI on the deterministic part.
- Run the repo's existing typecheck/lint/test/build and report the exact commands and results.

### 7. Maintain

- **Add:** append a `pending` row, review it, freeze version +1.
- **Edit approved:** reset to `pending`, re-review, bump the version, rerun affected tests.
- **Retire:** set `verdict=reject` with a reason; keep it for audit; never renumber.

## Size tiers

| Tier | When | Review shape |
|---|---|---|
| Pilot: 10 | always first | One sitting, ~10–15 minutes |
| Standard: 20–30 | Multiple behaviors or edge classes | 2–3 batches |
| Focused: 50–100 or user-specified | High-stakes model quality | Batches of 10–12; multiple sessions |

Recommend based on risk; the user picks. Stop when the coverage matrix is complete and a round returns no `fix`/`reject`; do not chase 100% coverage.

## Scoring contract

- `exact` — equality after normalizing case, whitespace, and Unicode.
- `contains` — the gold span appears; state the normalization.
- `fields:<spec>` — per-field match with explicit rules.
- `rubric:<path>` — the rubric is a review artifact too; an LLM judge is never the only gate.

For free-text RAG answers, a rubric with required facts is usually better than exact match. Declare the aggregate metric and threshold before measuring. Never move the threshold after seeing results.

## Artifacts

```text
tests/testset/<slug>/
  README.md      # goal, out of scope, coverage, scoring, freeze policy
  cases.csv      # review artifact; source of truth for approved text
  cases.jsonl    # generated after the gate
  freeze.json    # ids, hashes, reviewer, date
```

Use the repo's existing `tests/`, `eval/`, `fixtures/`, or `benchmarks/` directory if one exists; do not create a parallel tree.

**README template:**

```markdown
# Testset: <name>
Goal:
Out of scope:
Coverage: <matrix summary; explain empty cells>
Scoring: <rule + aggregate metric + threshold>
Freeze: v<n>, <date>, <reviewer>
Status: draft | review | frozen
```

## Gate checklist

- [ ] Every included row is `approved`; zero `pending`/`fix`.
- [ ] Rejected rows documented and excluded.
- [ ] Reviewer confirmation in chat and `freeze.json` written.
- [ ] Coverage matrix complete or gaps explained.
- [ ] Scoring is unambiguous for every row.
- [ ] Machine format generated from the CSV; IDs preserved.
- [ ] Automation reads only frozen IDs; the meta-test passes.
- [ ] The repo quality gate passes.

## Anti-patterns

- 50 generated cases, zero reviewed.
- The agent filling `verdict=approved` itself.
- Encoding gold in TS/JSON before review.
- Pasting long documents into CSV cells.
- `expected: "the model should answer correctly"`.
- Tests that assert on the fixture, not the behavior.
- Moving the threshold after seeing results.
- Adding to CI before the suite is deterministic.
- Duplicating expected values in both the CSV and the test code.
- Rewriting an existing frozen gold set to fit this template.

## Efficiency rules

- ≤5 intake questions, ≤3 sources, one CSV, batches of 10–12.
- Pilot 10 first; scale only after the schema survives review.
- 10 high-signal cases beat 50 shallow ones.
- Reuse existing docs, fixtures, and bug reports; do not invent source text.
- Stop when coverage is complete and a round has no fixes.
- Keep the CSV narrow; use `input_ref` for long content.

## Self-test (when authoring or changing this skill)

- A pending row blocks automation.
- Mixed verdicts: approved kept, fix applied and re-confirmed, reject excluded.
- Editing an approved row invalidates the freeze and fails the meta-test.
- A 10-row CSV round-trips through a spreadsheet without broken rows.
- The generated harness fails if a pending case leaks into the machine format.

## Conflicts

User instructions > repo conventions > this skill. If the user asks to skip review, state the cost and offer the 10-case pilot; do not silently skip the gate. Never mark a case approved on the user's behalf.
