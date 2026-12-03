import csv
import hashlib
import json
import os
import random
import re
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
sys.path.insert(0, str(ROOT / "ml_hasevent_filter/handover_api_code"))
import app as phobert_api  # noqa: E402
import joblib
import numpy as np
import pandas as pd
from pyvi import ViTokenizer
import run_m4_dev_doc_eval as m4  # noqa: E402

SEED = 42
random.seed(SEED)
np.random.seed(SEED)

# Production parameters
WINDOW_CHARS = 4000
CHUNK_CHARS = 12000
MAX_CHUNKS = 12


def load_dev_documents():
    doc_path = QA_M2_DIR / "data_m2/m2_documents.csv"
    with open(doc_path, "r", encoding="utf-8-sig", newline="") as f:
        all_docs = list(csv.DictReader(f))

    dev_docs = [r for r in all_docs if r["split"] == "dev"]
    assert len(dev_docs) == 30, f"Expected 30 dev documents, got {len(dev_docs)}"

    # Load proposals for provisional label auditing
    prop_path = DOT_B / "data_m2/m2_ai_proposals_INTERNAL_ONLY.csv"
    with open(prop_path, "r", encoding="utf-8-sig", newline="") as f:
        prop_map = {
            r["item_id"]: r["proposed_label"]
            for r in csv.DictReader(f)
            if r["item_level"] == "document" and r["split"] == "dev"
        }

    enriched = []
    for r in dev_docs:
        did = r["doc_id"]
        origin = r["origin_batch"]
        qa_final = r["extension_label"].strip()
        label_status = r["label_status"].strip()

        raw_p, ext_p = None, None
        m = re.match(r"raw=([^|]+)\|ext=(.+)", prop_map.get(did, ""))
        if m:
            raw_p, ext_p = m.group(1), m.group(2)

        if qa_final:
            work_ext = qa_final
            work_raw = r["raw_label"].strip()
            is_provisional = False
            prov_type = "PO_ADJUDICATED_FINAL"
        elif origin == "M1_original_pilot":
            work_ext = ext_p
            work_raw = raw_p
            is_provisional = True
            prov_type = "M1_GUIDELINE_V1_1_PROPOSAL"
        else:
            work_ext = ext_p
            work_raw = raw_p
            is_provisional = True
            prov_type = "M2_PROVISIONAL_AI_PROPOSAL"

        enriched.append({
            "doc_id": did,
            "origin_batch": origin,
            "group_id": r["group_id"],
            "label_status": label_status,
            "is_provisional": is_provisional,
            "provenance_type": prov_type,
            "extension_label": work_ext,
            "raw_label": work_raw,
            "proposed_label": prop_map.get(did, ""),
            "scenario_tags": r["scenario_tags"],
            "extension_text": r["extension_text"],
            "raw_text": r["raw_text"],
            "same_raw_ext_text": (r["raw_text"] == r["extension_text"]),
        })

    return pd.DataFrame(enriched)


def pre_score_documents(df_docs: pd.DataFrame, nb_pipeline):
    """Score all sentences with PhoBERT and Naive Bayes once to ensure exact timing and determinism."""
    records = []

    # Warmup
    _ = phobert_api.du_doan_xac_suat_task("Thông báo họp giao ban phòng ban.")
    _ = nb_pipeline.predict_proba([ViTokenizer.tokenize(phobert_api.lam_sach_van_ban("Thông báo họp giao ban phòng ban."))])

    for _, row in df_docs.iterrows():
        text = row["extension_text"]
        windows = m4.build_filter_windows(text, WINDOW_CHARS)

        # 1. PhoBERT scoring & timing
        t0_phobert = time.perf_counter()
        phobert_windows = []
        for w in windows:
            sents = phobert_api.tach_cau_tieng_viet(w["text"])
            scored = []
            for idx, s in enumerate(sents, 1):
                if phobert_api.la_cau_xa_giao(s):
                    scored.append({"idx": idx, "text": s, "social": True, "prob": None})
                else:
                    p = phobert_api.du_doan_xac_suat_task(s)
                    scored.append({"idx": idx, "text": s, "social": False, "prob": float(p)})
            phobert_windows.append({"index": w["index"], "sentences": scored, "total": len(sents)})
        lat_phobert_ms = (time.perf_counter() - t0_phobert) * 1000.0

        # 2. Naive Bayes scoring & timing
        t0_nb = time.perf_counter()
        nb_windows = []
        for w in windows:
            sents = phobert_api.tach_cau_tieng_viet(w["text"])
            scored = []
            for idx, s in enumerate(sents, 1):
                if phobert_api.la_cau_xa_giao(s):
                    scored.append({"idx": idx, "text": s, "social": True, "prob": None})
                else:
                    clean = phobert_api.lam_sach_van_ban(s)
                    tok = ViTokenizer.tokenize(clean)
                    p_arr = nb_pipeline.predict_proba([tok])[0]
                    # Class 1 is HAS_SCHEDULE_CONTENT
                    p_has = float(p_arr[1])
                    scored.append({"idx": idx, "text": s, "social": False, "prob": p_has})
            nb_windows.append({"index": w["index"], "sentences": scored, "total": len(sents)})
        lat_nb_ms = (time.perf_counter() - t0_nb) * 1000.0

        # 3. Rescue rule check & timing
        t0_rescue = time.perf_counter()
        rescued, rescue_reason = m4.b1_cross_line_rescue_check(text)
        lat_rescue_ms = (time.perf_counter() - t0_rescue) * 1000.0

        records.append({
            "doc_id": row["doc_id"],
            "extension_label": row["extension_label"],
            "phobert_windows": phobert_windows,
            "phobert_lat_ms": lat_phobert_ms,
            "nb_windows": nb_windows,
            "nb_lat_ms": lat_nb_ms,
            "rescued_b1": rescued,
            "rescue_reason": rescue_reason,
            "rescue_lat_ms": lat_rescue_ms,
        })

    return records


def evaluate_filter_decision(windows_data, threshold: float, skip_conf: float, min_scored: int, rescue_enabled: bool, is_rescued: bool, rescue_reason: str):
    if not windows_data:
        return {"decision": "uncertain", "action": "FORWARD", "confidence": None, "reason": "empty_windows_fail_open", "evidence_cnt": 0, "scored_sentences": 0, "total_sentences": 0}

    win_analyses = []
    for w in windows_data:
        scored = [s for s in w["sentences"] if not s["social"] and s["prob"] is not None]
        ev = [s for s in scored if s["prob"] >= threshold]
        has_task = len(ev) > 0
        scored_cnt = len(scored)

        if has_task:
            conf = round(max(s["prob"] for s in ev), 4)
        elif scored_cnt == 0:
            conf = 0.0
        else:
            conf = round(min(1.0 - s["prob"] for s in scored), 4)

        win_analyses.append({
            "has_task": has_task,
            "confidence": conf,
            "evidence_count": len(ev),
            "total_sentences": w["total"],
            "scored_sentences": scored_cnt,
        })

    total_sent = sum(w["total_sentences"] for w in win_analyses)
    total_scored = sum(w["scored_sentences"] for w in win_analyses)
    ev_count = sum(w["evidence_count"] for w in win_analyses)

    if any(w["has_task"] for w in win_analyses):
        max_c = max(w["confidence"] for w in win_analyses if w["has_task"])
        return {
            "decision": "has_event",
            "action": "FORWARD",
            "confidence": round(max_c, 4),
            "evidence_cnt": ev_count,
            "total_sentences": total_sent,
            "scored_sentences": total_scored,
            "reason": f"has_task (ev={ev_count}, max_p={max_c:.4f} >= {threshold:.2f})",
        }

    # Negative validation
    if total_scored < min_scored:
        return {
            "decision": "uncertain",
            "action": "FORWARD",
            "confidence": None,
            "evidence_cnt": 0,
            "total_sentences": total_sent,
            "scored_sentences": total_scored,
            "reason": f"scored_sentences={total_scored} < min={min_scored} (fail_open)",
        }

    weakest = min(w["confidence"] for w in win_analyses)
    if weakest >= skip_conf:
        # Candidate for SKIP - check rescue rule if enabled
        if rescue_enabled and is_rescued:
            return {
                "decision": "uncertain",
                "action": "FORWARD",
                "confidence": round(weakest, 4),
                "evidence_cnt": 0,
                "total_sentences": total_sent,
                "scored_sentences": total_scored,
                "reason": f"uncertain_rescued ({rescue_reason})",
            }
        return {
            "decision": "no_event",
            "action": "SKIP",
            "confidence": round(weakest, 4),
            "evidence_cnt": 0,
            "total_sentences": total_sent,
            "scored_sentences": total_scored,
            "reason": f"no_event (min_neg_conf={weakest:.4f} >= {skip_conf:.2f}, scored={total_scored})",
        }

    return {
        "decision": "uncertain",
        "action": "FORWARD",
        "confidence": None,
        "evidence_cnt": 0,
        "total_sentences": total_sent,
        "scored_sentences": total_scored,
        "reason": f"low_neg_conf (min_neg_conf={weakest:.4f} < {skip_conf:.2f}, fail_open)",
    }


def main():
    df_docs = load_dev_documents()
    nb_model_path = OUT_DIR / "c2_naive_bayes_model.joblib"
    nb_pipeline = joblib.load(nb_model_path)

    scored_records = pre_score_documents(df_docs, nb_pipeline)

    # 1. Evaluate baseline C0 (Direct Llama)
    c0_metrics = {
        "config_name": "C0 (Direct Llama)",
        "model": "None (bypass filter)",
        "threshold": None,
        "skip_conf": None,
        "min_scored": 0,
        "rescue_enabled": False,
        "forwarded": 30,
        "skipped": 0,
        "has_forwarded": 15,
        "has_missed_fn": 0,
        "no_skipped_tn": 0,
        "no_forwarded_fp": 10,
        "nc_forwarded": 5,
        "nc_skipped": 0,
        "filter_latency_mean_ms": 0.0,
        "filter_latency_total_ms": 0.0,
        "skip_ids": [],
        "fn_ids": [],
        "tn_ids": [],
    }

    # 2. Evaluate baseline C1 (PhoBERT B0: threshold=0.20, skip_conf=0.85, min_scored=3, rescue=False)
    c1_decisions = []
    c1_lats = []
    for rec in scored_records:
        dec = evaluate_filter_decision(rec["phobert_windows"], 0.20, 0.85, 3, False, False, "")
        c1_decisions.append({**dec, "doc_id": rec["doc_id"], "label": rec["extension_label"]})
        c1_lats.append(rec["phobert_lat_ms"])

    c1_metrics = {
        "config_name": "C1 (PhoBERT B0 locked)",
        "model": "PhoBERT Schedule Gate",
        "threshold": 0.20,
        "skip_conf": 0.85,
        "min_scored": 3,
        "rescue_enabled": False,
        "forwarded": sum(1 for d in c1_decisions if d["action"] == "FORWARD"),
        "skipped": sum(1 for d in c1_decisions if d["action"] == "SKIP"),
        "has_forwarded": sum(1 for d in c1_decisions if d["label"] == "HAS_SCHEDULE_CONTENT" and d["action"] == "FORWARD"),
        "has_missed_fn": sum(1 for d in c1_decisions if d["label"] == "HAS_SCHEDULE_CONTENT" and d["action"] == "SKIP"),
        "no_skipped_tn": sum(1 for d in c1_decisions if d["label"] == "NO_SCHEDULE_CONTENT" and d["action"] == "SKIP"),
        "no_forwarded_fp": sum(1 for d in c1_decisions if d["label"] == "NO_SCHEDULE_CONTENT" and d["action"] == "FORWARD"),
        "nc_forwarded": sum(1 for d in c1_decisions if d["label"] == "NEEDS_CONTEXT" and d["action"] == "FORWARD"),
        "nc_skipped": sum(1 for d in c1_decisions if d["label"] == "NEEDS_CONTEXT" and d["action"] == "SKIP"),
        "filter_latency_mean_ms": round(float(np.mean(c1_lats)), 4),
        "filter_latency_total_ms": round(float(np.sum(c1_lats)), 4),
        "skip_ids": [d["doc_id"] for d in c1_decisions if d["action"] == "SKIP"],
        "fn_ids": [d["doc_id"] for d in c1_decisions if d["label"] == "HAS_SCHEDULE_CONTENT" and d["action"] == "SKIP"],
        "tn_ids": [d["doc_id"] for d in c1_decisions if d["label"] == "NO_SCHEDULE_CONTENT" and d["action"] == "SKIP"],
    }

    # 3. Comprehensive Grid Search for C2 (Naive Bayes)
    candidate_thresholds = [0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50, 0.55, 0.60]
    candidate_skip_confs = [0.60, 0.65, 0.70, 0.75, 0.80, 0.85, 0.90]
    candidate_min_scored = [2, 3]
    candidate_rescue = [False, True]

    candidates_results = []
    for th in candidate_thresholds:
        for sc in candidate_skip_confs:
            for ms in candidate_min_scored:
                for rsc in candidate_rescue:
                    decs = []
                    lats = []
                    for rec in scored_records:
                        d = evaluate_filter_decision(
                            rec["nb_windows"],
                            th,
                            sc,
                            ms,
                            rsc,
                            rec["rescued_b1"],
                            rec["rescue_reason"],
                        )
                        lat = rec["nb_lat_ms"] + (rec["rescue_lat_ms"] if rsc and d["action"] == "SKIP" else 0.0)
                        decs.append({**d, "doc_id": rec["doc_id"], "label": rec["extension_label"]})
                        lats.append(lat)

                    has_fwd = sum(1 for d in decs if d["label"] == "HAS_SCHEDULE_CONTENT" and d["action"] == "FORWARD")
                    has_fn = sum(1 for d in decs if d["label"] == "HAS_SCHEDULE_CONTENT" and d["action"] == "SKIP")
                    no_tn = sum(1 for d in decs if d["label"] == "NO_SCHEDULE_CONTENT" and d["action"] == "SKIP")
                    no_fp = sum(1 for d in decs if d["label"] == "NO_SCHEDULE_CONTENT" and d["action"] == "FORWARD")
                    nc_fwd = sum(1 for d in decs if d["label"] == "NEEDS_CONTEXT" and d["action"] == "FORWARD")
                    nc_skip = sum(1 for d in decs if d["label"] == "NEEDS_CONTEXT" and d["action"] == "SKIP")

                    # Primary criteria: 1) has_fn == 0 AND nc_skip == 0 (All required forwarded)
                    # Secondary criteria: maximize no_tn (skip correct)
                    # Tertiary criteria: maximize safety margin / lower latency
                    is_safe = (has_fn == 0 and nc_skip == 0)

                    c_name = f"C2_th{int(th*100):02d}_sc{int(sc*100):02d}_ms{ms}_{'guarded' if rsc else 'pure'}"

                    candidates_results.append({
                        "config_name": c_name,
                        "model": "TF-IDF + Naive Bayes",
                        "threshold": th,
                        "skip_conf": sc,
                        "min_scored": ms,
                        "rescue_enabled": rsc,
                        "is_safe_zero_fn": is_safe,
                        "forwarded": sum(1 for d in decs if d["action"] == "FORWARD"),
                        "skipped": sum(1 for d in decs if d["action"] == "SKIP"),
                        "has_forwarded": has_fwd,
                        "has_missed_fn": has_fn,
                        "no_skipped_tn": no_tn,
                        "no_forwarded_fp": no_fp,
                        "nc_forwarded": nc_fwd,
                        "nc_skipped": nc_skip,
                        "filter_latency_mean_ms": round(float(np.mean(lats)), 4),
                        "filter_latency_total_ms": round(float(np.sum(lats)), 4),
                        "skip_ids": [d["doc_id"] for d in decs if d["action"] == "SKIP"],
                        "fn_ids": [d["doc_id"] for d in decs if d["label"] == "HAS_SCHEDULE_CONTENT" and d["action"] == "SKIP"],
                        "tn_ids": [d["doc_id"] for d in decs if d["label"] == "NO_SCHEDULE_CONTENT" and d["action"] == "SKIP"],
                        "_decisions": decs,
                    })

    # Sort candidates strictly by user's ranking criteria:
    # 1. is_safe_zero_fn (True first)
    # 2. has_missed_fn (0 is best, ascending)
    # 3. nc_skipped (0 is best, ascending)
    # 4. no_skipped_tn (descending - maximize correct skip)
    # 5. threshold (lower threshold = more conservative, ascending)
    # 6. skip_conf (higher skip confidence = more conservative, descending)
    # 7. filter_latency_mean_ms (ascending)
    ranked_candidates = sorted(
        candidates_results,
        key=lambda x: (
            -int(x["is_safe_zero_fn"]),
            x["has_missed_fn"],
            x["nc_skipped"],
            -x["no_skipped_tn"],
            x["threshold"],
            -x["skip_conf"],
            x["filter_latency_mean_ms"],
        )
    )

    # Save summary tables
    summary_list = [c0_metrics, c1_metrics] + [
        {k: v for k, v in c.items() if k != "_decisions"}
        for c in ranked_candidates
    ]

    ranked_csv_rows = []
    for c in [c0_metrics, c1_metrics] + ranked_candidates:
        row = {
            "config_name": c["config_name"],
            "model": c["model"],
            "threshold": c["threshold"],
            "skip_conf": c["skip_conf"],
            "min_scored": c["min_scored"],
            "rescue_enabled": c.get("rescue_enabled", False),
            "is_safe_zero_fn": c.get("is_safe_zero_fn", (c["has_missed_fn"] == 0 and c["nc_skipped"] == 0)),
            "forwarded": c["forwarded"],
            "skipped": c["skipped"],
            "has_forwarded_of_15": c["has_forwarded"],
            "has_missed_fn": c["has_missed_fn"],
            "no_skipped_tn_of_10": c["no_skipped_tn"],
            "no_forwarded_fp": c["no_forwarded_fp"],
            "nc_forwarded_of_5": c["nc_forwarded"],
            "nc_skipped": c["nc_skipped"],
            "filter_lat_mean_ms": c["filter_latency_mean_ms"],
            "filter_lat_total_ms": c["filter_latency_total_ms"],
            "skip_ids": ";".join(c["skip_ids"]),
            "fn_ids": ";".join(c["fn_ids"]),
            "tn_ids": ";".join(c["tn_ids"]),
        }
        ranked_csv_rows.append(row)

    df_ranked = pd.DataFrame(ranked_csv_rows)
    df_ranked.to_csv(OUT_DIR / "c_a_dev_candidates_ranked.csv", index=False, encoding="utf-8-sig")

    # Pick top recommended candidate C2
    top_c2 = next((c for c in ranked_candidates if c["is_safe_zero_fn"]), ranked_candidates[0])

    # Per-ID predictions table on 30 Dev Docs for C0, C1, Top C2 Pure, Top C2 Guarded
    top_pure = next((c for c in ranked_candidates if c["is_safe_zero_fn"] and not c["rescue_enabled"]), None)
    top_guarded = next((c for c in ranked_candidates if c["is_safe_zero_fn"] and c["rescue_enabled"]), None)

    per_id_rows = []
    for idx, row in df_docs.iterrows():
        did = row["doc_id"]
        c1_d = c1_decisions[idx]
        top_d = top_c2["_decisions"][idx]

        per_id_rows.append({
            "doc_id": did,
            "origin_batch": row["origin_batch"],
            "label_status": row["label_status"],
            "is_provisional": row["is_provisional"],
            "provenance_type": row["provenance_type"],
            "extension_label": row["extension_label"],
            "raw_label": row["raw_label"],
            "scenario_tags": row["scenario_tags"],
            "c0_action": "FORWARD",
            "c0_decision": "not_run",
            "c1_action": c1_d["action"],
            "c1_decision": c1_d["decision"],
            "c1_confidence": c1_d["confidence"],
            "c1_reason": c1_d["reason"],
            "c1_lat_ms": round(scored_records[idx]["phobert_lat_ms"], 4),
            "c2_recommended_action": top_d["action"],
            "c2_recommended_decision": top_d["decision"],
            "c2_recommended_confidence": top_d["confidence"],
            "c2_recommended_reason": top_d["reason"],
            "c2_lat_ms": round(scored_records[idx]["nb_lat_ms"], 4),
            "rescued_by_b1_rule": scored_records[idx]["rescued_b1"],
            "rescue_reason": scored_records[idx]["rescue_reason"],
        })

    df_per_id = pd.DataFrame(per_id_rows)
    df_per_id.to_csv(OUT_DIR / "c_a_dev_predictions_by_id.csv", index=False, encoding="utf-8-sig")

    # Provisional label audit
    provisional_audit = []
    for idx, row in df_docs.iterrows():
        if row["is_provisional"]:
            did = row["doc_id"]
            top_d = top_c2["_decisions"][idx]
            provisional_audit.append({
                "doc_id": did,
                "origin_batch": row["origin_batch"],
                "provenance_type": row["provenance_type"],
                "working_ext_label": row["extension_label"],
                "scenario_tags": row["scenario_tags"],
                "c1_action": c1_decisions[idx]["action"],
                "c2_action": top_d["action"],
                "c2_decision": top_d["decision"],
                "c2_confidence": top_d["confidence"],
                "c2_reason": top_d["reason"],
                "impact_analysis": (
                    "Đổi nhãn từ NO -> HAS hoặc NEEDS_CONTEXT sẽ biến ca SKIP thành FN"
                    if top_d["action"] == "SKIP"
                    else "Đang FORWARD an toàn, đổi nhãn không gây rủi ro FN"
                ),
            })

    df_prov = pd.DataFrame(provisional_audit)
    df_prov.to_csv(OUT_DIR / "c_a_dev_provisional_audit.csv", index=False, encoding="utf-8-sig")

    # Borderline cases audit
    borderline_cases = []
    for idx, rec in enumerate(scored_records):
        did = rec["doc_id"]
        lbl = rec["extension_label"]
        top_d = top_c2["_decisions"][idx]

        # Extract all sentence probabilities for Naive Bayes
        all_sents = []
        for w in rec["nb_windows"]:
            for s in w["sentences"]:
                if not s["social"] and s["prob"] is not None:
                    all_sents.append({"idx": s["idx"], "prob": s["prob"], "text": s["text"][:100]})

        max_p = max((s["prob"] for s in all_sents), default=0.0)
        min_neg_p = min((1.0 - s["prob"] for s in all_sents), default=0.0)

        # Flag borderline if max_p is between 0.15 and 0.45, or min_neg_p near skip_conf
        is_borderline = (0.15 <= max_p <= 0.45) or (abs(min_neg_p - top_c2["skip_conf"]) <= 0.15) or (lbl == "NEEDS_CONTEXT")

        if is_borderline:
            borderline_cases.append({
                "doc_id": did,
                "label": lbl,
                "c2_action": top_d["action"],
                "c2_decision": top_d["decision"],
                "c2_confidence": top_d["confidence"],
                "c2_reason": top_d["reason"],
                "max_p_has": round(max_p, 4),
                "min_neg_conf": round(min_neg_p, 4),
                "sentence_count": len(all_sents),
                "rescued_by_b1": rec["rescued_b1"],
                "rescue_reason": rec["rescue_reason"],
                "top_sentences": sorted(all_sents, key=lambda x: x["prob"], reverse=True)[:3],
            })

    with open(OUT_DIR / "c_a_dev_borderline_cases.json", "w", encoding="utf-8") as f:
        json.dump(borderline_cases, f, indent=2, ensure_ascii=False)

    print("Dev sweep completed successfully!")
    print(f"Top Recommended C2 Candidate: {top_c2['config_name']}")
    print(f"  - Threshold: {top_c2['threshold']}, Skip Conf: {top_c2['skip_conf']}, Min Scored: {top_c2['min_scored']}, Rescue: {top_c2['rescue_enabled']}")
    print(f"  - FORWARD: {top_c2['forwarded']}/30, SKIP: {top_c2['skipped']}/30")
    print(f"  - HAS Forwarded: {top_c2['has_forwarded']}/15 (FN={top_c2['has_missed_fn']})")
    print(f"  - NO Skipped: {top_c2['no_skipped_tn']}/10 (FP Forwarded={top_c2['no_forwarded_fp']})")
    print(f"  - NEEDS_CONTEXT: Forwarded {top_c2['nc_forwarded']}/5 (Skipped={top_c2['nc_skipped']})")
    print(f"  - Filter Latency Mean: {top_c2['filter_latency_mean_ms']:.2f} ms vs PhoBERT B0 {c1_metrics['filter_latency_mean_ms']:.2f} ms")


if __name__ == "__main__":
    main()
