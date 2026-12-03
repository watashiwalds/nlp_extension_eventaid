"""
tools/dot_c/run_m5_c_a_eval.py
Official 1-Pass Retrospective Screening Evaluation on 60 M5 Documents (C0, C1, C2-Rec)
Importing the single shared C2 decision core from tools/dot_c/c2_decision_core.py.
"""

import csv
import json
import os
import random
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOT_B = ROOT / "tools/dot_b"
DOT_C = ROOT / "tools/dot_c"
QA_M2_DIR = DOT_B / "m2_qa_accepted"
OUT_DIR = ROOT / "scratch/dot_c"
OUT_DIR.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(DOT_B))
sys.path.insert(0, str(DOT_C))
sys.path.insert(0, str(ROOT / "ml_hasevent_filter/handover_api_code"))

import app as phobert_api  # noqa: E402
from c2_decision_core import (  # noqa: E402
    C2_REC_MIN_SCORED_SENTENCES,
    C2_REC_RESCUE_ENABLED,
    C2_REC_SKIP_CONFIDENCE,
    C2_REC_THRESHOLD,
    WINDOW_CHARS,
    decide_c2_rec_from_window_analyses,
    score_and_decide_c2_rec,
)
import joblib
import numpy as np
import pandas as pd
from pyvi import ViTokenizer
import run_m4_dev_doc_eval as m4  # noqa: E402

SEED = 42
random.seed(SEED)
np.random.seed(SEED)


def load_test_final_documents() -> pd.DataFrame:
    doc_path = QA_M2_DIR / "data_m2/m2_documents.csv"
    with open(doc_path, "r", encoding="utf-8-sig", newline="") as f:
        all_docs = list(csv.DictReader(f))

    test_docs = [r for r in all_docs if r["split"] == "test_final"]
    assert len(test_docs) == 60, f"Expected 60 test_final documents, got {len(test_docs)}"

    for r in test_docs:
        r["extension_label"] = r["extension_label"].strip()
        r["raw_label"] = r["raw_label"].strip()
        r["same_raw_ext_text"] = (r["raw_text"] == r["extension_text"])

    return pd.DataFrame(test_docs)


def main():
    print("============================================================")
    print("EVENTAID C-A OFFICIAL 1-PASS SCREENING EVALUATION ON M5 (60 DOCS)")
    print("============================================================")

    df_docs = load_test_final_documents()
    print(f"Loaded {len(df_docs)} test_final documents.")
    dist = df_docs["extension_label"].value_counts().to_dict()
    print(f"Distribution on extension_text: {dist}")

    # Load Naive Bayes model
    model_path = OUT_DIR / "c2_naive_bayes_model.joblib"
    nb_pipeline = joblib.load(model_path)

    # Warmup
    _ = phobert_api.du_doan_xac_suat_task("Thông báo lịch họp hội đồng đánh giá luận văn.")
    _ = nb_pipeline.predict_proba([ViTokenizer.tokenize(phobert_api.lam_sach_van_ban("Thông báo lịch họp hội đồng đánh giá luận văn."))])

    # 1. Run 1-pass evaluation on 60 documents
    per_id_records = []
    c0_actions, c0_lats = [], []
    c1_actions, c1_decs, c1_lats = [], [], []
    c2_actions, c2_decs, c2_confs, c2_reasons, c2_lats = [], [], [], [], []

    for idx, row in df_docs.iterrows():
        did = row["doc_id"]
        lbl = row["extension_label"]
        text = row["extension_text"]

        # C0: Direct Llama
        c0_act = "FORWARD"
        c0_lat = 0.0
        c0_actions.append(c0_act)
        c0_lats.append(c0_lat)

        # C1: PhoBERT B0 locked (0.20, 0.85, 3)
        t0_c1 = time.perf_counter()
        c1_win_scores = m4.score_doc_sentences(text)
        c1_res = m4.decide_b0_from_scores(c1_win_scores, 0.20, 0.85, 3)
        lat_c1 = (time.perf_counter() - t0_c1) * 1000.0
        c1_actions.append(c1_res["action"])
        c1_decs.append(c1_res["decision"])
        c1_lats.append(lat_c1)

        # C2: C2-Rec using SHARED c2_decision_core
        c2_res, c2_wins, lat_c2 = score_and_decide_c2_rec(
            text,
            nb_pipeline,
            threshold=C2_REC_THRESHOLD,
            skip_conf=C2_REC_SKIP_CONFIDENCE,
            min_scored=C2_REC_MIN_SCORED_SENTENCES,
            rescue_enabled=C2_REC_RESCUE_ENABLED,
        )
        c2_actions.append(c2_res["action"])
        c2_decs.append(c2_res["decision"])
        c2_confs.append(c2_res["confidence"])
        c2_reasons.append(c2_res["reason"])
        c2_lats.append(lat_c2)

        per_id_records.append({
            "doc_id": did,
            "group_id": row["group_id"],
            "label_status": row["label_status"],
            "extension_label": lbl,
            "raw_label": row["raw_label"],
            "scenario_tags": row["scenario_tags"],
            "c0_action": c0_act,
            "c0_llama_calls": "NOT RUN",
            "c0_e2e_lat_ms": "NOT RUN",
            "c1_action": c1_res["action"],
            "c1_decision": c1_res["decision"],
            "c1_confidence": c1_res["confidence"],
            "c1_reason": c1_res["reason"],
            "c1_filter_lat_ms": round(lat_c1, 4),
            "c1_llama_calls": "NOT RUN",
            "c1_e2e_lat_ms": "NOT RUN",
            "c2_action": c2_res["action"],
            "c2_decision": c2_res["decision"],
            "c2_confidence": c2_res["confidence"],
            "c2_reason": c2_res["reason"],
            "c2_filter_lat_ms": round(lat_c2, 4),
            "c2_llama_calls": "NOT RUN",
            "c2_e2e_lat_ms": "NOT RUN",
        })

    # Save per-ID CSV
    df_per_id = pd.DataFrame(per_id_records)
    csv_path = OUT_DIR / "m5_c_a_predictions_by_id.csv"
    df_per_id.to_csv(csv_path, index=False, encoding="utf-8-sig")
    print(f"Per-ID predictions saved to: {csv_path}")

    # Compute Metrics for C0, C1, C2
    def compute_metrics(actions, lats, name):
        has_fwd = sum(1 for a, l in zip(actions, df_docs["extension_label"]) if l == "HAS_SCHEDULE_CONTENT" and a == "FORWARD")
        has_fn = sum(1 for a, l in zip(actions, df_docs["extension_label"]) if l == "HAS_SCHEDULE_CONTENT" and a == "SKIP")
        no_tn = sum(1 for a, l in zip(actions, df_docs["extension_label"]) if l == "NO_SCHEDULE_CONTENT" and a == "SKIP")
        no_fp = sum(1 for a, l in zip(actions, df_docs["extension_label"]) if l == "NO_SCHEDULE_CONTENT" and a == "FORWARD")
        nc_fwd = sum(1 for a, l in zip(actions, df_docs["extension_label"]) if l == "NEEDS_CONTEXT" and a == "FORWARD")
        nc_skip = sum(1 for a, l in zip(actions, df_docs["extension_label"]) if l == "NEEDS_CONTEXT" and a == "SKIP")

        p95 = float(np.percentile(lats, 95)) if lats and any(lats) else 0.0

        return {
            "name": name,
            "forwarded": sum(1 for a in actions if a == "FORWARD"),
            "skipped": sum(1 for a in actions if a == "SKIP"),
            "has_forwarded_of_29": has_fwd,
            "has_missed_fn": has_fn,
            "has_recall": round(has_fwd / 29.0, 4),
            "no_skipped_tn_of_19": no_tn,
            "no_forwarded_fp": no_fp,
            "no_skip_rate": round(no_tn / 19.0, 4),
            "nc_forwarded_of_12": nc_fwd,
            "nc_skipped": nc_skip,
            "lat_mean_ms": round(float(np.mean(lats)), 4),
            "lat_median_ms": round(float(np.median(lats)), 4),
            "lat_p95_ms": round(p95, 4),
            "lat_total_ms": round(float(np.sum(lats)), 4),
            "skip_ids": [r["doc_id"] for r in per_id_records if r[f"{name.lower().split()[0]}_action"] == "SKIP"],
            "fn_ids": [r["doc_id"] for r in per_id_records if r["extension_label"] == "HAS_SCHEDULE_CONTENT" and r[f"{name.lower().split()[0]}_action"] == "SKIP"],
            "tn_ids": [r["doc_id"] for r in per_id_records if r["extension_label"] == "NO_SCHEDULE_CONTENT" and r[f"{name.lower().split()[0]}_action"] == "SKIP"],
        }

    c0_summary = compute_metrics(c0_actions, c0_lats, "C0 Direct")
    c1_summary = compute_metrics(c1_actions, c1_lats, "C1 PhoBERT")
    c2_summary = compute_metrics(c2_actions, c2_lats, "C2 C2-Rec")

    # Gate Criteria Assessment for C2-Rec
    crit_1_target = 9
    crit_1_actual = c2_summary["no_skipped_tn_of_19"]
    crit_1_status = "ĐẠT" if crit_1_actual >= crit_1_target else f"HỤT ({crit_1_actual}/{crit_1_target})"

    crit_2_actual = c2_summary["has_missed_fn"]
    crit_2_status = "ĐẠT (0 FN)" if crit_2_actual == 0 else f"HỤT ({crit_2_actual} FN)"

    crit_3_actual = c2_summary["nc_skipped"]
    crit_3_status = "ĐẠT (0 SKIP nhầm)" if crit_3_actual == 0 else f"HỤT ({crit_3_actual} SKIP nhầm)"

    crit_4_target = 50.0
    crit_4_actual = c2_summary["lat_p95_ms"]
    crit_4_status = "ĐẠT" if crit_4_actual <= crit_4_target else f"HỤT ({crit_4_actual:.2f} > {crit_4_target} ms)"

    evaluation_verdict = {
        "criterion_1_correct_skips": {
            "target": ">= 9 / 60 SKIP đúng",
            "actual": f"{crit_1_actual} / 60 ({c2_summary['no_skip_rate']*100:.1f}% trên 19 tài liệu âm)",
            "status": crit_1_status,
        },
        "criterion_2_no_fn_on_has": {
            "target": "0 SKIP nhầm trên HAS (Recall = 1.0000)",
            "actual": f"{crit_2_actual} FN (Recall = {c2_summary['has_recall']:.4f})",
            "status": crit_2_status,
        },
        "criterion_3_no_skip_on_needs_context": {
            "target": "0 SKIP nhầm trên NEEDS_CONTEXT (100% FORWARD)",
            "actual": f"{c2_summary['nc_forwarded_of_12']} / 12 FORWARD, {crit_3_actual} SKIP",
            "status": crit_3_status,
        },
        "criterion_4_p95_latency": {
            "target": "P95 <= 50.0 ms/tài liệu",
            "actual": f"{crit_4_actual:.2f} ms",
            "status": crit_4_status,
        },
        "overall_gate_pass": (
            crit_1_actual >= crit_1_target
            and crit_2_actual == 0
            and crit_3_actual == 0
            and crit_4_actual <= crit_4_target
        ),
    }

    full_summary = {
        "experiment": "EventAid C-A M5 Retrospective (Screening Level)",
        "timestamp": "2026-11-30T02:25:00+07:00",
        "dataset": "EventAid_M2_QA.zip -> data_m2/m2_documents.csv (split == 'test_final')",
        "total_documents": 60,
        "label_distribution": dist,
        "models": {
            "C0": c0_summary,
            "C1": c1_summary,
            "C2_Rec": c2_summary,
        },
        "gate_criteria_verdict": evaluation_verdict,
    }

    summary_path = OUT_DIR / "m5_c_a_eval_summary.json"
    summary_path.write_text(json.dumps(full_summary, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Summary JSON saved to: {summary_path}")

    print("\n------------------------------------------------------------")
    print("M5 RETROSPECTIVE RESULTS SUMMARY:")
    print(f"C0: FWD={c0_summary['forwarded']}, SKIP={c0_summary['skipped']}")
    print(f"C1: FWD={c1_summary['forwarded']}, SKIP={c1_summary['skipped']} | Latency P95: {c1_summary['lat_p95_ms']:.2f} ms")
    print(f"C2: FWD={c2_summary['forwarded']}, SKIP={c2_summary['skipped']} (TN={c2_summary['no_skipped_tn_of_19']}/19, FN={c2_summary['has_missed_fn']}, NC_SKIP={c2_summary['nc_skipped']}) | Latency P95: {c2_summary['lat_p95_ms']:.2f} ms")
    print("------------------------------------------------------------")
    print("GATE CRITERIA VERDICT:")
    for k, v in evaluation_verdict.items():
        if k != "overall_gate_pass":
            print(f"  - {k}: {v['status']} (Actual: {v['actual']}, Target: {v['target']})")
    print(f"OVERALL GATE PASS: {evaluation_verdict['overall_gate_pass']}")
    print("============================================================")


if __name__ == "__main__":
    main()
