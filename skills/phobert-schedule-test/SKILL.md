---
name: phobert-schedule-test
description: Train and evaluate PhoBERT as a conservative schedule-content filter for this repository. Use when changing the dataset, running the classifier experiment, reporting its results, or preparing off/report/screen tests. Do not use for LLM extraction evaluation alone.
---

# PhoBERT schedule-content test

Use the classifier only for the question: **does this text window contain schedule content that should be sent to the extraction LLM?**

## Data contract

- Load `phobert_schedule_gate_dataset.xlsx`, sheet `Dataset`.
- Train target: `schedule_label` (`1 = HAS_SCHEDULE_CONTENT`, `0 = NO_SCHEDULE_CONTENT`).
- `task_label` is an audit field only. Do not train the schedule gate with it.
- Keep the supplied split unchanged: `train` for fitting, `validation` for epoch/threshold selection, and `test_holdout` for one final run. Never tune on the holdout set.
- Do not report the constructed seed dataset as real-world validation. Before making a generalization claim, add independently annotated, anonymized real documents and freeze a new holdout set.

## Offline experiment

1. Record package versions, hardware/device, seed, PhoBERT checkpoint, max length, batch sizes, learning rate, epochs and chosen threshold.
2. Fine-tune PhoBERT and train a TF-IDF + Linear SVM baseline on the same train split and label.
3. Choose all settings using validation only.
4. Run test_holdout once. Report confusion matrix, precision, recall, F1 for `HAS_SCHEDULE_CONTENT`, and a bootstrap 95% confidence interval when practical.
5. Manually inspect every false negative. A false negative is more serious than a false positive because it could skip the LLM.

## Real-world web holdout

Use this mode when a trained `schedule_label` checkpoint is available and the goal is to test generalization without changing the model.

### Inputs and isolation

- Primary reviewed input: `phobert_public_web_candidates_batch1_reviewed.xlsx`, first data sheet. Read `text_anonymized` and `final_label`; do not use `suggested_label` as ground truth.
- Accept later reviewed batches only when each row has a non-empty `final_label`, an accessible `source_url`, and a review status. Preserve `source_url`, `source_title`, `collected_on`, and reviewer notes in exported predictions.
- Treat records marked `pending_review`, empty `final_label`, or `ambiguous` as excluded from the primary score. Export them separately as `excluded_review_rows.csv` with an exclusion reason.
- Do not add these records to the 400-row seed train/validation/test dataset, fine-tune on them, select a checkpoint with them, or change the probability threshold after reading their labels.
- Freeze the decision threshold from the seed experiment at `0.20` unless a threshold was selected and documented before this holdout was assembled. State the threshold provenance in every result file.

### Required procedure

1. Locate the exact PhoBERT schedule-content checkpoint and tokenizer. Verify its class mapping is `0 = NO_SCHEDULE_CONTENT`, `1 = HAS_SCHEDULE_CONTENT`; stop and report if it is the legacy TASK/NON_TASK service or the mapping is unknown.
2. Apply exactly the preprocessing used at training time, including Vietnamese word segmentation and max length. Record package versions, device, checkpoint path/hash if available, seed, and inference batch size.
3. Predict probabilities for the positive class without retraining or threshold tuning. Save one row per input with raw text, final label, probability, prediction, source metadata, and a correct/incorrect flag.
4. Report accuracy, precision, recall, F1, confusion matrix, false-positive count, false-negative count, mean and p95 inference latency. Use `HAS_SCHEDULE_CONTENT` as the positive class.
5. Compute a bootstrap 95% CI for F1 and recall with 2,000 resamples and a fixed seed. If the holdout has fewer than 50 reviewed rows, label the interval and metrics as a pilot result, not a generalization result.
6. Break results down by `source_category` and by `edge_case` when the columns exist. Do not report a subgroup metric for fewer than five rows; list its count only.
7. Export every false negative and false positive to separate CSV files. For each false negative, add a short error category: narrative schedule, deadline, relative time, cancellation/reschedule, multi-event, truncation, or other.

### Required outputs

Write into `results_phobert_realworld/` without overwriting seed-experiment outputs:

- `run_metadata.json`
- `realworld_predictions.csv`
- `realworld_metrics.json`
- `realworld_confusion_matrix.csv`
- `realworld_bootstrap_ci.json`
- `realworld_error_false_negative.csv`
- `realworld_error_false_positive.csv`
- `excluded_review_rows.csv`
- `REALWORLD_EVAL_SUMMARY.md`

The summary must distinguish: (a) human-reviewed public-web rows, (b) assistant-proposed rows awaiting review, and (c) any user-provided anonymized email/message rows. It must explicitly state the number of documents and sources, label balance, frozen threshold, and whether a false negative makes `screen` unsafe.

### Decision rule

- A result with one or more false negatives means the model must remain `report` only; do not claim that `screen` is safe.
- Zero false negatives on a small public-web pilot is encouraging but insufficient to change the extension default. Require a larger independently reviewed, source-diverse holdout and a separate end-to-end run after integration.
- Never substitute predictions from `ml_hasevent_filter/` (TASK/NON_TASK) for the `schedule_label` checkpoint's real-world result.

## Scenario coverage

The evaluation set must cover these groups separately:

- Narrative schedule announcements without an imperative.
- Deadlines and tasks with explicit time.
- Rescheduled or cancelled appointments.
- Generic tasks with no temporal/schedule content.
- Completed or past-status statements.
- Web UI noise: navigation, FAQ, terms, forms, advertising calls to action.
- Long documents split into multiple windows.

## End-to-end gate test

Run only after the trained model has been integrated into the service.

- Use a frozen document-level set distinct from the sentence/window training data; include positive and negative documents.
- Compare `off`, `report`, and `screen` on identical inputs and model settings.
- Measure LLM calls, total latency, documents skipped, positive documents skipped, and expected events lost.
- Keep `report` as the default if any positive document is skipped or if measured savings are not meaningful.
- Any classifier error, timeout, unclear result, text selection, or pasted user text must fail open and call the LLM.

## Report updates

- Do not replace old result tables until the new experiment has completed.
- Describe the old TASK/NON_TASK experiment as a baseline that exposed a semantic mismatch, not as evidence that the schedule gate is solved.
- State the dataset provenance and limits plainly. Do not claim real-world generalization from constructed seed data.
- Update the report's model definition, data split, metrics, and end-to-end screen results together; do not mix new offline metrics with old end-to-end results.
