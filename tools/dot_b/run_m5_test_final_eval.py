import csv
import hashlib
import inspect
import json
import os
import platform
import random
import re
import statistics
import sys
import time
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"

import numpy as np
import pandas as pd
import sklearn
import torch
import transformers
from pyvi import ViTokenizer

ROOT = Path(__file__).resolve().parents[2]
DOT_B = ROOT / "tools/dot_b"
QA_M2_DIR = DOT_B / "m2_qa_accepted"
OUT_DIR = DOT_B / "data_m5"
LOCK_PATH = DOT_B / "M5_PROTOCOL_LOCK.json"

sys.path.insert(0, str(DOT_B))
sys.path.insert(0, str(ROOT / "ml_hasevent_filter/handover_api_code"))
import app as phobert_api  # noqa: E402
import run_m3_dev_benchmark as m3  # noqa: E402
import run_m4_dev_doc_eval as m4  # noqa: E402

SEED = 42
random.seed(SEED)
np.random.seed(SEED)
torch.manual_seed(SEED)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def get_b1_rule_spec_text() -> str:
    parts = [
        f"RE_B1_TIME_DATE={m4.RE_B1_TIME_DATE.pattern}",
        f"RE_B1_ACTION_EVENT={m4.RE_B1_ACTION_EVENT.pattern}",
        f"RE_B1_RESCHEDULE={m4.RE_B1_RESCHEDULE.pattern}",
        f"RE_B1_SERVICE_RECURRING={m4.RE_B1_SERVICE_RECURRING.pattern}",
        f"RE_B1_SPECIFIC_CHANGE={m4.RE_B1_SPECIFIC_CHANGE.pattern}",
        f"RE_B1_PAST={m4.RE_B1_PAST.pattern}",
        f"RE_B1_FUTURE_OVERRIDE={m4.RE_B1_FUTURE_OVERRIDE.pattern}",
        f"RE_B1_DOC_ISSUE={m4.RE_B1_DOC_ISSUE.pattern}",
        inspect.getsource(m4.b1_cross_line_rescue_check),
    ]
    return "\n".join(parts)


def verify_protocol_lock():
    assert LOCK_PATH.exists(), f"Protocol lock file missing: {LOCK_PATH}. Run lock_m5_protocol.py first!"
    lock = json.loads(LOCK_PATH.read_text(encoding="utf-8"))

    # Verify QA archive checksums
    m4.verify_qa_archive_checksums()

    # Verify all locked hashes match disk before touching test_final
    for rel_path, expected_hash in lock["file_hashes"].items():
        actual = sha256_file(ROOT / rel_path)
        assert actual == expected_hash, f"LOCK VIOLATION on {rel_path}: {actual} != {expected_hash}"

    actual_b1_hash = hashlib.sha256(get_b1_rule_spec_text().encode("utf-8")).hexdigest()
    assert actual_b1_hash == lock["b1_rule_spec_sha256"], (
        f"LOCK VIOLATION on B1 rules: {actual_b1_hash} != {lock['b1_rule_spec_sha256']}"
    )

    cfg = lock["locked_config"]
    assert cfg["threshold"] == 0.20
    assert cfg["skip_confidence"] == 0.85
    assert cfg["min_sentences_to_skip"] == 3
    assert cfg["b2_enabled"] is False
    assert cfg["threshold_sweep_enabled"] is False
    assert cfg["primary_doc_input"] == "extension_text"
    return lock


def load_test_final_docs() -> pd.DataFrame:
    rows = [
        r for r in csv.DictReader(open(QA_M2_DIR / "data_m2/m2_documents.csv", "r", encoding="utf-8-sig", newline=""))
        if r["split"] == "test_final"
    ]
    assert len(rows) == 60, f"Expected 60 test_final documents, got {len(rows)}"
    assert all(r["split"] == "test_final" for r in rows)
    assert all(r["extension_label"].strip() in {"HAS_SCHEDULE_CONTENT", "NO_SCHEDULE_CONTENT", "NEEDS_CONTEXT"} for r in rows)
    assert all(r["raw_label"].strip() in {"HAS_SCHEDULE_CONTENT", "NO_SCHEDULE_CONTENT", "NEEDS_CONTEXT"} for r in rows)
    for r in rows:
        r["same_raw_ext_text"] = (r["raw_text"] == r["extension_text"])
    return pd.DataFrame(rows)


def load_test_final_frags() -> pd.DataFrame:
    rows = [
        r for r in csv.DictReader(open(QA_M2_DIR / "data_m2/m2_fragments.csv", "r", encoding="utf-8-sig", newline=""))
        if r["split"] == "test_final"
    ]
    assert len(rows) == 80, f"Expected 80 test_final fragments, got {len(rows)}"
    assert all(r["split"] == "test_final" for r in rows)
    assert all(r["final_label"].strip() in {"HAS_SCHEDULE_CONTENT", "NO_SCHEDULE_CONTENT", "NEEDS_CONTEXT"} for r in rows)
    return pd.DataFrame(rows)


def run_doc_benchmark(df_docs: pd.DataFrame) -> dict:
    # Warmup on first test doc? No: warmup on a neutral fixed sentence so no leakage and clean timing!
    m4.score_doc_sentences("Thông báo lịch họp nhóm lúc 09:00 thứ Sáu tại phòng 302. Vui lòng tham dự đúng giờ.")
    m4.score_doc_sentences("Tài liệu hướng dẫn sử dụng hệ thống đào tạo trực tuyến dành cho sinh viên.")

    ext_records = []
    for _, row in df_docs.iterrows():
        t0 = time.perf_counter()
        ws = m4.score_doc_sentences(row["extension_text"])
        lat_ms = (time.perf_counter() - t0) * 1000.0
        ext_records.append({"doc_id": row["doc_id"], "win_scores": ws, "b0_lat_ms": lat_ms})

    raw_records = []
    for _, row in df_docs.iterrows():
        if row["same_raw_ext_text"]:
            match = next(x for x in ext_records if x["doc_id"] == row["doc_id"])
            raw_records.append(match)
        else:
            t0 = time.perf_counter()
            ws = m4.score_doc_sentences(row["raw_text"])
            lat_ms = (time.perf_counter() - t0) * 1000.0
            raw_records.append({"doc_id": row["doc_id"], "win_scores": ws, "b0_lat_ms": lat_ms})

    per_id_rows = []
    off_acts, off_decs, off_lats = ["FORWARD"] * 60, ["not_run"] * 60, [0.0] * 60
    b0_acts, b0_decs, b0_lats = [], [], []
    b1_acts, b1_decs, b1_lats = [], [], []
    b0_raw_acts, b0_raw_decs, b0_raw_lats = [], [], []
    b1_raw_acts, b1_raw_decs, b1_raw_lats = [], [], []

    b1_invoked_ids = []
    b1_service_hour_checks = []

    for i, row in df_docs.iterrows():
        did = row["doc_id"]
        ext_lbl = row["extension_label"].strip()
        raw_lbl = row["raw_label"].strip()

        b0_ext = m4.decide_b0_from_scores(ext_records[i]["win_scores"], 0.20, 0.85, 3)
        b0_lat = ext_records[i]["b0_lat_ms"]
        b0_acts.append(b0_ext["action"])
        b0_decs.append(b0_ext["decision"])
        b0_lats.append(b0_lat)

        t_b1_0 = time.perf_counter()
        if b0_ext["action"] == "SKIP":
            b1_invoked_ids.append(did)
            rescued, b1_reason = m4.b1_cross_line_rescue_check(row["extension_text"])
            b1_act = "FORWARD" if rescued else "SKIP"
            b1_dec = "uncertain_rescued_b1" if rescued else "no_event"
            b1_rule_invoked = True
            b1_lat = b0_lat + (time.perf_counter() - t_b1_0) * 1000.0
            if ext_lbl == "NO_SCHEDULE_CONTENT":
                b1_service_hour_checks.append({
                    "doc_id": did,
                    "scenario_tags": row["scenario_tags"],
                    "b0_action": b0_ext["action"],
                    "b1_rescued": rescued,
                    "b1_reason": b1_reason,
                })
        else:
            rescued = False
            b1_reason = f"inherited_b0 ({b0_ext['reason']})"
            b1_act = b0_ext["action"]
            b1_dec = b0_ext["decision"]
            b1_rule_invoked = False
            b1_lat = b0_lat
        b1_acts.append(b1_act)
        b1_decs.append(b1_dec)
        b1_lats.append(b1_lat)

        # raw_text analysis
        b0_raw = m4.decide_b0_from_scores(raw_records[i]["win_scores"], 0.20, 0.85, 3)
        b0_raw_lat = raw_records[i]["b0_lat_ms"]
        b0_raw_acts.append(b0_raw["action"])
        b0_raw_decs.append(b0_raw["decision"])
        b0_raw_lats.append(b0_raw_lat)

        t_b1r_0 = time.perf_counter()
        if b0_raw["action"] == "SKIP":
            r_raw, _ = m4.b1_cross_line_rescue_check(row["raw_text"])
            b1_raw_act = "FORWARD" if r_raw else "SKIP"
            b1_raw_dec = "uncertain_rescued_b1" if r_raw else "no_event"
            b1_raw_lat = b0_raw_lat + (time.perf_counter() - t_b1r_0) * 1000.0
        else:
            b1_raw_act = b0_raw["action"]
            b1_raw_dec = b0_raw["decision"]
            b1_raw_lat = b0_raw_lat
        b1_raw_acts.append(b1_raw_act)
        b1_raw_decs.append(b1_raw_dec)
        b1_raw_lats.append(b1_raw_lat)

        pos_rescued_b1 = int(ext_lbl == "HAS_SCHEDULE_CONTENT" and b0_ext["action"] == "SKIP" and b1_act == "FORWARD")
        nc_extra_b1 = int(ext_lbl == "NEEDS_CONTEXT" and b0_ext["action"] == "SKIP" and b1_act == "FORWARD")
        neg_extra_b1 = int(ext_lbl == "NO_SCHEDULE_CONTENT" and b0_ext["action"] == "SKIP" and b1_act == "FORWARD")

        per_id_rows.append({
            "doc_id": did,
            "group_id": row["group_id"],
            "label_status": row["label_status"],
            "extension_label": ext_lbl,
            "raw_label": raw_lbl,
            "same_raw_ext_text": row["same_raw_ext_text"],
            "scenario_tags": row["scenario_tags"],
            "off_action": "FORWARD",
            "off_scoring_calls": 0,
            "b0_ext_action": b0_ext["action"],
            "b0_ext_decision": b0_ext["decision"],
            "b0_ext_confidence": b0_ext["confidence"],
            "b0_ext_evidence_cnt": b0_ext["evidence_count"],
            "b0_ext_scored_sentences": b0_ext["scored_sentences"],
            "b0_ext_total_sentences": b0_ext["total_sentences"],
            "b0_ext_window_count": b0_ext["window_count"],
            "b0_ext_lat_ms": round(b0_lat, 4),
            "b0_ext_reason": b0_ext["reason"],
            "b1_ext_action": b1_act,
            "b1_ext_decision": b1_dec,
            "b1_ext_rule_invoked": b1_rule_invoked,
            "b1_ext_reason": b1_reason,
            "b1_ext_window_count": b0_ext["window_count"],
            "b1_ext_lat_ms": round(b1_lat, 4),
            "pos_rescued_by_b1": pos_rescued_b1,
            "nc_extra_forwarded_by_b1": nc_extra_b1,
            "neg_extra_forwarded_by_b1": neg_extra_b1,
            "nc_behavior_b0_b1": f"{b0_ext['action']}/{b1_act}" if ext_lbl == "NEEDS_CONTEXT" else "",
            "b0_raw_action": b0_raw["action"],
            "b0_raw_decision": b0_raw["decision"],
            "b0_raw_confidence": b0_raw["confidence"],
            "b0_raw_evidence_cnt": b0_raw["evidence_count"],
            "b0_raw_scored_sentences": b0_raw["scored_sentences"],
            "b0_raw_total_sentences": b0_raw["total_sentences"],
            "b0_raw_window_count": b0_raw["window_count"],
            "b0_raw_lat_ms": round(b0_raw_lat, 4),
            "b1_raw_action": b1_raw_act,
            "b1_raw_decision": b1_raw_dec,
        })

    df_preds = pd.DataFrame(per_id_rows)
    df_preds.to_csv(OUT_DIR / "m5_test_doc_predictions_by_id.csv", index=False, encoding="utf-8-sig")
    df_preds[~df_preds["same_raw_ext_text"]].to_csv(OUT_DIR / "m5_test_raw_vs_ext_diff.csv", index=False, encoding="utf-8-sig")

    def summarize_doc(acts, decs, lats, lbl_col):
        lbls = df_docs[lbl_col].tolist()
        pos_i = [i for i, y in enumerate(lbls) if y == "HAS_SCHEDULE_CONTENT"]
        neg_i = [i for i, y in enumerate(lbls) if y == "NO_SCHEDULE_CONTENT"]
        nc_i = [i for i, y in enumerate(lbls) if y == "NEEDS_CONTEXT"]
        pf = sum(1 for i in pos_i if acts[i] == "FORWARD")
        ps = sum(1 for i in pos_i if acts[i] == "SKIP")
        ns = sum(1 for i in neg_i if acts[i] == "SKIP")
        nf = sum(1 for i in neg_i if acts[i] == "FORWARD")
        ncf = sum(1 for i in nc_i if acts[i] == "FORWARD")
        ncs = sum(1 for i in nc_i if acts[i] == "SKIP")
        tf = pf + nf + ncf
        ts = ps + ns + ncs
        s_lat = sorted(lats)
        p95 = s_lat[min(len(s_lat) - 1, int(round(0.95 * (len(s_lat) - 1))))]
        decs_cnt = {}
        for d in decs:
            decs_cnt[d] = decs_cnt.get(d, 0) + 1
        return {
            "n_docs": len(lbls),
            "forwarded_total": tf,
            "skipped_total": ts,
            "decision_breakdown": decs_cnt,
            "pos_total": len(pos_i),
            "pos_forwarded": pf,
            "pos_missed_skipped": ps,
            "pos_recall_forward": round(pf / len(pos_i), 4),
            "neg_total": len(neg_i),
            "neg_skipped": ns,
            "neg_forwarded": nf,
            "neg_skip_rate": round(ns / len(neg_i), 4),
            "needs_context_total": len(nc_i),
            "needs_context_forwarded": ncf,
            "needs_context_skipped": ncs,
            "needs_context_forward_rate": round(ncf / len(nc_i), 4),
            "llm_calls_total": tf,
            "llm_calls_saved_vs_off": len(lbls) - tf,
            "total_scored_sentences": int(sum(per_id_rows[i]["b0_ext_scored_sentences"] if lbl_col == "extension_label" else per_id_rows[i]["b0_raw_scored_sentences"] for i in range(len(lbls)))),
            "total_windows": int(sum(per_id_rows[i]["b0_ext_window_count"] if lbl_col == "extension_label" else per_id_rows[i]["b0_raw_window_count"] for i in range(len(lbls)))),
            "filter_latency_mean_ms": round(statistics.mean(lats), 4),
            "filter_latency_median_ms": round(statistics.median(lats), 4),
            "filter_latency_p95_ms": round(p95, 4),
            "filter_latency_total_ms": round(sum(lats), 4),
        }

    same_b0_b1 = (b0_acts == b1_acts)
    b1_delta = {
        "same_decisions_as_b0": same_b0_b1,
        "b1_invoked_doc_ids": b1_invoked_ids,
        "pos_rescued_by_b1": int(sum(r["pos_rescued_by_b1"] for r in per_id_rows)),
        "nc_extra_forwarded_by_b1": int(sum(r["nc_extra_forwarded_by_b1"] for r in per_id_rows)),
        "neg_extra_forwarded_by_b1": int(sum(r["neg_extra_forwarded_by_b1"] for r in per_id_rows)),
        "b1_service_hour_checks_on_skipped_negatives": b1_service_hour_checks,
        "note": (
            "Chưa quan sát được lợi ích bổ sung từ B1 trên test_final (B0 và B1 cho cùng quyết định trên 60/60 tài liệu)."
            if same_b0_b1
            else "B1 thay đổi quyết định so với B0 trên tập test_final; xem chi tiết số ca dương cứu được và âm/NC chuyển tiếp thêm."
        ),
    }

    return {
        "extension_text": {
            "OFF_OFFLINE": summarize_doc(off_acts, off_decs, off_lats, "extension_label"),
            "B0": summarize_doc(b0_acts, b0_decs, b0_lats, "extension_label"),
            "B1": summarize_doc(b1_acts, b1_decs, b1_lats, "extension_label"),
        },
        "raw_text": {
            "B0_RAW": summarize_doc(b0_raw_acts, b0_raw_decs, b0_raw_lats, "raw_label"),
            "B1_RAW": summarize_doc(b1_raw_acts, b1_raw_decs, b1_raw_lats, "raw_label"),
        },
        "b1_vs_b0_comparison": b1_delta,
        "raw_vs_ext_diff_count": int((~df_docs["same_raw_ext_text"]).sum()),
    }


def run_frag_benchmark(df_frags: pd.DataFrame) -> dict:
    df_train, df_val = m3.load_train_and_val()
    classical = m3.train_classical_baselines(df_train, df_val)
    texts = df_frags["exact_input"].tolist()
    y_true = df_frags["final_label"].str.strip().tolist()

    def make_sklearn_fn(clf):
        def _fn(t: str):
            tok = ViTokenizer.tokenize(phobert_api.lam_sach_van_ban(t))
            if hasattr(clf, "predict_proba"):
                p1 = float(clf.predict_proba([tok])[0][1])
                pred = "HAS_SCHEDULE_CONTENT" if p1 >= 0.5 else "NO_SCHEDULE_CONTENT"
                return pred, round(p1, 4)
            score = float(clf.decision_function([tok])[0])
            pred = "HAS_SCHEDULE_CONTENT" if score >= 0.0 else "NO_SCHEDULE_CONTENT"
            return pred, round(score, 4)
        return _fn

    models_to_run = [
        ("phobert_t020", "PhoBERT Schedule Gate (thresh=0.20, serving app.py)", m3.predict_phobert_serving, "official_baseline"),
        ("tfidf_nb", f"TF-IDF + MultinomialNB ({classical['nb'][2]})", make_sklearn_fn(classical["nb"][0]), "official_baseline"),
        ("tfidf_logreg", f"TF-IDF + LogisticRegression ({classical['lr'][2]})", make_sklearn_fn(classical["lr"][0]), "official_baseline"),
        ("tfidf_linearsvm", f"TF-IDF + LinearSVM ({classical['svm'][2]})", make_sklearn_fn(classical["svm"][0]), "official_baseline"),
        ("rule_vi_temporal", "Baseline luật thời gian tiếng Việt (Guideline v1.1)", m3.predict_rule_vi_temporal, "official_baseline"),
        ("diag_hhmm_only", "Chẩn đoán riêng: Luật HH:MM thuần cú pháp", m3.predict_diag_hhmm, "diagnostic_only"),
    ]

    runs = {}
    for key, desc, fn, role in models_to_run:
        res = m3.benchmark_model(key, texts, fn)
        res["description"] = desc
        res["role"] = role
        runs[key] = res

    pred_rows = []
    for i, row in df_frags.iterrows():
        rec = {
            "fragment_id": row["fragment_id"],
            "doc_id": row["doc_id"],
            "group_id": row["group_id"],
            "label_status": row["label_status"],
            "final_label": row["final_label"],
            "has_hhmm_syntax": row["has_hhmm_syntax"],
            "exact_input": row["exact_input"],
        }
        for key, _, _, _ in models_to_run:
            rec[f"{key}_pred"] = runs[key]["preds"][i]
            rec[f"{key}_score_or_cue"] = runs[key]["scores"][i]
            rec[f"{key}_lat_ms"] = runs[key]["latencies_ms"][i]
        rec["phobert_t020_needs_review"] = runs["phobert_t020"]["metas"][i].get("needs_review")
        pred_rows.append(rec)
    pd.DataFrame(pred_rows).to_csv(OUT_DIR / "m5_test_frag_predictions_by_id.csv", index=False, encoding="utf-8-sig")

    comp_rows = []
    nc_rows = []
    models_summary = {}
    for key, desc, _, role in models_to_run:
        met = m3.compute_subset_metrics(y_true, runs[key]["preds"])
        lat = runs[key]["latency_stats"]
        models_summary[key] = {"description": desc, "role": role, "latency_stats": lat, "metrics": met}
        cm = met["confusion_matrix_binary"]
        nc = met["needs_context"]
        comp_rows.append({
            "model_key": key,
            "role": role,
            "description": desc,
            "n_binary_decided": met["n_binary"],
            "binary_precision_has": met["binary_precision_has"],
            "binary_recall_has": met["binary_recall_has"],
            "binary_f1_has": met["binary_f1_has"],
            "binary_accuracy": met["binary_accuracy"],
            "binary_macro_f1": met["binary_macro_f1"],
            "TP": cm["tp_trueHAS_predHAS"],
            "FP": cm["fp_trueNO_predHAS"],
            "TN": cm["tn_trueNO_predNO"],
            "FN": cm["fn_trueHAS_predNO"],
            "nc_total": nc["n_needs_context"],
            "nc_pred_has": nc["pred_has_forwarded"],
            "nc_pred_no": nc["pred_no_dropped"],
            "nc_forward_rate_pct": nc["forward_rate_pct"],
            "sens80_recall_forward": met["sensitivity_forward_non_no_all"]["recall"],
            "sens80_f1_forward": met["sensitivity_forward_non_no_all"]["f1"],
            "lat_mean_ms": lat["mean_ms"],
            "lat_median_ms": lat["median_ms"],
            "lat_p95_ms": lat["p95_ms"],
            "lat_total80_ms": lat["total_40_ms"],
        })
        for i in range(len(df_frags)):
            if y_true[i] == "NEEDS_CONTEXT":
                nc_rows.append({
                    "model_key": key,
                    "role": role,
                    "fragment_id": df_frags["fragment_id"].iloc[i],
                    "final_label": y_true[i],
                    "has_hhmm_syntax": df_frags["has_hhmm_syntax"].iloc[i],
                    "exact_input": df_frags["exact_input"].iloc[i],
                    "pred": runs[key]["preds"][i],
                    "score_or_cue": runs[key]["scores"][i],
                })

    pd.DataFrame(comp_rows).to_csv(OUT_DIR / "m5_test_frag_model_comparison.csv", index=False, encoding="utf-8-sig")
    pd.DataFrame(nc_rows).to_csv(OUT_DIR / "m5_test_frag_needs_context_breakdown.csv", index=False, encoding="utf-8-sig")
    return {"n_frags": len(df_frags), "models": models_summary, "comparison_table": comp_rows}


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    lock = verify_protocol_lock()
    assert phobert_api.model_ready, f"PhoBERT model not ready: {phobert_api.model_error}"

    df_docs = load_test_final_docs()
    df_frags = load_test_final_frags()

    doc_res = run_doc_benchmark(df_docs)
    frag_res = run_frag_benchmark(df_frags)

    summary = {
        "milestone": "M5",
        "protocol_lock_verified": True,
        "protocol_lock_sha256": sha256_file(LOCK_PATH),
        "locked_config": lock["locked_config"],
        "environment": {
            "os": platform.platform(),
            "python": sys.version.split()[0],
            "device": str(phobert_api.DEVICE),
            "torch": torch.__version__,
            "transformers": transformers.__version__,
            "sklearn": sklearn.__version__,
            "pandas": pd.__version__,
        },
        "document_level_60": doc_res,
        "fragment_level_80": frag_res,
    }
    with open(OUT_DIR / "m5_test_final_summary.json", "w", encoding="utf-8") as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)

    print("=== M5 DOCUMENT LEVEL (60 test_final, extension_text) ===")
    for k, v in doc_res["extension_text"].items():
        print(k, v)
    print("B1 vs B0:", doc_res["b1_vs_b0_comparison"])

    print("\n=== M5 FRAGMENT LEVEL (80 test_final) ===")
    print(pd.DataFrame(frag_res["comparison_table"])[[
        "model_key", "role", "binary_precision_has", "binary_recall_has", "binary_f1_has",
        "TP", "FP", "TN", "FN", "nc_pred_has", "nc_pred_no", "lat_mean_ms", "lat_p95_ms"
    ]].to_string(index=False))


if __name__ == "__main__":
    main()
