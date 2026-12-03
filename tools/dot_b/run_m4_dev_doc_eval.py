import csv
import hashlib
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
import torch

ROOT = Path(__file__).resolve().parents[2]
DOT_B = ROOT / "tools/dot_b"
QA_M2_DIR = DOT_B / "m2_qa_accepted"
OUT_DIR = DOT_B / "data_m4"
OUT_DIR.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(ROOT / "ml_hasevent_filter/handover_api_code"))
import app as phobert_api  # noqa: E402

SEED = 42
random.seed(SEED)
np.random.seed(SEED)
torch.manual_seed(SEED)

# Production defaults from extension/src/shared/contracts.ts & run-job.ts
WINDOW_CHARS = 4000
CHUNK_CHARS = 12000
MAX_CHUNKS = 12
DEFAULT_THRESHOLD = 0.20
DEFAULT_SKIP_CONF = 0.85
MIN_SENTENCES_TO_SKIP = 3


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_qa_archive_checksums():
    sums_path = QA_M2_DIR / "SHA256SUMS"
    for line in sums_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        expected_hash, rel_path = line.split(None, 1)
        actual_hash = sha256_file(QA_M2_DIR / rel_path.strip())
        assert actual_hash == expected_hash, f"Checksum mismatch for {rel_path}: {actual_hash} != {expected_hash}"


# Exact port of buildFilterWindows & filterCharBudget from extension/src/core/extraction/prefilter.ts
def filter_char_budget(text_len: int, chunk_chars: int = CHUNK_CHARS, max_chunks: int = MAX_CHUNKS) -> int:
    if text_len <= 0:
        return 0
    return min(text_len, max(1, chunk_chars * max_chunks))


def find_window_end(text: str, start: int, target_end: int) -> int:
    min_end = start + -(-(target_end - start) // 2)  # Math.ceil
    tail = text[min_end:target_end]
    p_idx = tail.rfind("\n\n")
    if p_idx >= 0:
        return min_end + p_idx + 2
    l_idx = tail.rfind("\n")
    if l_idx >= 0:
        return min_end + l_idx + 1
    sent_matches = list(re.finditer(r"[.!?…](?=\s)", tail))
    if sent_matches:
        return min_end + sent_matches[-1].end()
    sp = re.search(r"\s\S*$", tail)
    if sp and sp.start() > 0:
        return min_end + sp.start() + 1
    return target_end


def build_filter_windows(text: str, window_chars: int = WINDOW_CHARS) -> list[dict]:
    limit = min(len(text), filter_char_budget(len(text)))
    if limit <= 0 or not text[:limit].strip():
        return []
    windows = []
    cursor = 0
    while cursor < limit:
        target_end = min(cursor + window_chars, limit)
        end = limit if target_end >= limit else find_window_end(text, cursor, target_end)
        sl = text[cursor:end]
        if sl.strip():
            windows.append({"index": len(windows), "text": sl, "charStart": cursor, "charEnd": end})
        if end >= limit:
            break
        cursor = end
    return windows


# ============================================================
# B1 CROSS-SENTENCE / CROSS-LINE RULE + SERVICE-HOUR NEGATIVE GUARD
# ============================================================
RE_B1_TIME_DATE = re.compile(
    r"(?:\b\d{1,2}\s*(?::|h|giờ)\s*(?:\d{2})?\b"
    r"|\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b"
    r"|ngày\s+\d{1,2}"
    r"|\b(?:thứ\s+(?:hai|ba|tư|năm|sáu|bảy|[2-7])|chủ\s+nhật|hôm\s+nay|ngày\s+mai|chiều\s+mai|sáng\s+mai|hôm\s+sau|tuần\s+(?:này|tới|sau))\b)",
    re.IGNORECASE,
)
RE_B1_ACTION_EVENT = re.compile(
    r"(?:họp|phiên\s+họp|lịch|hạn(?:\s+cuối|\s+chót)?|thời\s+hạn|deadline|nộp|đăng\s+ký|bảo\s+vệ|thi\b|kiểm\s+tra|hội\s+thảo|seminar|workshop|tập\s+huấn|khai\s+mạc|tổ\s+chức|diễn\s+ra|bắt\s+đầu|thu\s+học\s+phí|dời|hoãn|chuyển\s+sang|hủy|tạm\s+ngưng|mở\s+(?:cửa\s+)?(?:phục\s+vụ\s+)?lại|mở\s+cổng|mở\s+khóa|hiến\s+máu|trình\s+bày)",
    re.IGNORECASE,
)
RE_B1_RESCHEDULE = re.compile(r"(?:dời|hoãn|chuyển\s+sang|tạm\s+hủy|\bhủy\b|tạm\s+ngưng|mở\s+(?:cửa\s+)?(?:phục\s+vụ\s+)?(?:trở\s+)?lại|học\s+bù)", re.IGNORECASE)
RE_B1_SERVICE_RECURRING = re.compile(
    r"(?:mở\s+cửa|phục\s+vụ|làm\s+việc|trực|tiếp\s+nhận|hoạt\s+động).{0,65}?(?:hàng\s+ngày|hằng\s+ngày|hàng\s+tuần|hằng\s+tuần|tiêu\s+chuẩn|khung\s+giờ|tất\s+cả\s+các\s+ngày|giờ\s+hành\s+chính|ngoài\s+giờ|\bnghỉ\b)",
    re.IGNORECASE,
)
RE_B1_SPECIFIC_CHANGE = re.compile(r"(?:tạm\s+ngưng|tạm\s+đóng|mở\s+(?:cửa\s+)?(?:phục\s+vụ\s+)?(?:trở\s+)?lại|điều\s+chỉnh)", re.IGNORECASE)
RE_B1_PAST = re.compile(
    r"(?:\bđã\s+(?:diễn\s+ra|kết\s+thúc|khép\s+lại|tổ\s+chức|hoàn\s+thành|thu\s+về|cập\s+bến|đạt|công\s+bố|được\s+đổi\s+tên)\b|\bvừa\s+qua\b|\bkết\s+thúc\b.{0,30}\bđã\b|\btham\s+dự\s+lễ\s+tổng\s+kết\b)",
    re.IGNORECASE,
)
RE_B1_FUTURE_OVERRIDE = re.compile(r"(?:\bsẽ\b|\bdự\s+kiến\b|\bdời\b|\bchuyển\s+sang\b|\btạm\s+ngưng\b|\bmở\s+(?:cửa\s+)?(?:phục\s+vụ\s+)?(?:trở\s+)?lại\b|\bthu\s+học\s+phí\b)", re.IGNORECASE)
RE_B1_DOC_ISSUE = re.compile(r"(?:ban\s+hành|quyết\s+định\s+số|thông\s+báo\s+số|quy\s+chế\s+này|\bnội\s+quy\b)", re.IGNORECASE)


def b1_cross_line_rescue_check(text: str) -> tuple[bool, str]:
    """Check distributed schedule signals across sentences/lines while guarding service-hours & past/policy docs."""
    units = [u.strip() for u in re.split(r"\n+|(?<=[.!?])\s+", text.strip()) if len(u.strip()) >= 2]
    if not units:
        return False, "b1_empty_text"

    is_service_doc = bool(RE_B1_SERVICE_RECURRING.search(text)) and not bool(RE_B1_SPECIFIC_CHANGE.search(text))
    is_past_doc = bool(RE_B1_PAST.search(text)) and not bool(RE_B1_FUTURE_OVERRIDE.search(text))
    is_issue_doc = bool(RE_B1_DOC_ISSUE.search(text)) and not bool(RE_B1_FUTURE_OVERRIDE.search(text))

    if is_service_doc:
        return False, "b1_guard_service_hours"
    if is_past_doc:
        return False, "b1_guard_past_narrative"
    if is_issue_doc:
        return False, "b1_guard_doc_issue"

    # Cross-sentence / cross-line sliding window (up to 3 consecutive units, plus reschedule co-occurrence)
    for start in range(len(units)):
        span = " ".join(units[start : start + 3])
        has_td = bool(RE_B1_TIME_DATE.search(span))
        has_act = bool(RE_B1_ACTION_EVENT.search(span))
        has_rsc = bool(RE_B1_RESCHEDULE.search(span))
        if has_td and (has_act or has_rsc):
            tag = "b1_cross_line_reschedule" if has_rsc else "b1_cross_line_action_time"
            return True, tag

    # Also check global action + time if short scattered message (<= 8 lines)
    if len(units) <= 8 and RE_B1_TIME_DATE.search(text) and (RE_B1_ACTION_EVENT.search(text) or RE_B1_RESCHEDULE.search(text)):
        return True, "b1_doc_scattered_action_time"

    return False, "b1_no_scattered_signal"


def score_doc_sentences(text: str) -> list[dict]:
    """Run PhoBERT sentence scoring across production windows once so latency & threshold sweep stay exact."""
    windows = build_filter_windows(text, WINDOW_CHARS)
    win_results = []
    for w in windows:
        cac_cau = phobert_api.tach_cau_tieng_viet(w["text"])
        sent_scores = []
        for idx, c in enumerate(cac_cau, start=1):
            if phobert_api.la_cau_xa_giao(c):
                sent_scores.append({"index": idx, "sentence": c, "social_skipped": True, "prob_task": None})
            else:
                p = phobert_api.du_doan_xac_suat_task(c)
                sent_scores.append({"index": idx, "sentence": c, "social_skipped": False, "prob_task": p})
        win_results.append({
            "window_index": w["index"],
            "char_len": len(w["text"]),
            "total_sentences": len(cac_cau),
            "sent_scores": sent_scores,
        })
    return win_results


def decide_b0_from_scores(win_results: list[dict], threshold: float, skip_conf: float, min_scored: int = MIN_SENTENCES_TO_SKIP) -> dict:
    if not win_results:
        return {"decision": "uncertain", "action": "FORWARD", "confidence": None, "evidence_count": 0, "total_sentences": 0, "scored_sentences": 0, "window_count": 0, "reason": "empty_windows_fail_open"}

    win_analyses = []
    for wr in win_results:
        scored_probs = [s["prob_task"] for s in wr["sent_scores"] if not s["social_skipped"] and s["prob_task"] is not None]
        ev = [s for s in wr["sent_scores"] if not s["social_skipped"] and s["prob_task"] is not None and s["prob_task"] >= threshold]
        has_task = len(ev) > 0
        scored_cnt = len(scored_probs)
        if has_task:
            # app.py rounds each evidence task_confidence and window confidence to 4 decimals before Extension checks
            conf = round(max(round(s["prob_task"], 4) for s in ev), 4)
        elif scored_cnt == 0:
            conf = 0.0
        else:
            # app.py returns round(min(1.0 - p), 4) to Extension, which then compares against skipConfidence
            conf = round(min(1.0 - p for p in scored_probs), 4)
        win_analyses.append({
            "has_task": has_task,
            "confidence": conf,
            "evidence_count": len(ev),
            "total_sentences": wr["total_sentences"],
            "scored_sentences": scored_cnt,
        })

    total_sent = sum(w["total_sentences"] for w in win_analyses)
    total_scored = sum(w["scored_sentences"] for w in win_analyses)
    ev_count = sum(w["evidence_count"] for w in win_analyses)

    if any(w["has_task"] for w in win_analyses):
        max_conf = max(w["confidence"] for w in win_analyses if w["has_task"])
        return {
            "decision": "has_event",
            "action": "FORWARD",
            "confidence": round(max_conf, 4),
            "evidence_count": ev_count,
            "total_sentences": total_sent,
            "scored_sentences": total_scored,
            "window_count": len(win_analyses),
            "reason": f"has_task (ev={ev_count}, max_p={max_conf:.4f} >= {threshold:.2f})",
        }

    # Negative validation checks from prefilter.ts
    for w in win_analyses:
        if w["scored_sentences"] < 0 or w["scored_sentences"] > w["total_sentences"]:
            return {
                "decision": "uncertain",
                "action": "FORWARD",
                "confidence": None,
                "evidence_count": 0,
                "total_sentences": total_sent,
                "scored_sentences": total_scored,
                "window_count": len(win_analyses),
                "reason": "invalid_scored_relation_fail_open",
            }

    if total_scored < min_scored:
        return {
            "decision": "uncertain",
            "action": "FORWARD",
            "confidence": None,
            "evidence_count": 0,
            "total_sentences": total_sent,
            "scored_sentences": total_scored,
            "window_count": len(win_analyses),
            "reason": f"scored_sentences={total_scored} < min={min_scored} (fail_open)",
        }

    weakest = min(w["confidence"] for w in win_analyses)
    if weakest >= skip_conf:
        return {
            "decision": "no_event",
            "action": "SKIP",
            "confidence": round(weakest, 4),
            "evidence_count": 0,
            "total_sentences": total_sent,
            "scored_sentences": total_scored,
            "window_count": len(win_analyses),
            "reason": f"no_event (min_non_task_conf={weakest:.4f} >= {skip_conf:.2f}, scored={total_scored})",
        }

    return {
        "decision": "uncertain",
        "action": "FORWARD",
        "confidence": None,
        "evidence_count": 0,
        "total_sentences": total_sent,
        "scored_sentences": total_scored,
        "window_count": len(win_analyses),
        "reason": f"low_neg_conf (min_non_task_conf={weakest:.4f} < {skip_conf:.2f}, fail_open)",
    }


def load_dev_docs() -> pd.DataFrame:
    qa_docs = [
        r for r in csv.DictReader(open(QA_M2_DIR / "data_m2/m2_documents.csv", "r", encoding="utf-8-sig", newline=""))
        if r["split"] == "dev"
    ]
    assert len(qa_docs) == 30, f"Expected 30 dev documents, got {len(qa_docs)}"
    assert all(r["split"] == "dev" for r in qa_docs), "Non-dev row detected!"

    prop_map = {
        r["item_id"]: r["proposed_label"]
        for r in csv.DictReader(open(DOT_B / "data_m2/m2_ai_proposals_INTERNAL_ONLY.csv", "r", encoding="utf-8-sig", newline=""))
        if r["item_level"] == "document" and r["split"] == "dev"
    }

    rows = []
    for r in qa_docs:
        did = r["doc_id"]
        origin = r["origin_batch"]
        qa_raw = r["raw_label"].strip()
        qa_ext = r["extension_label"].strip()

        raw_p, ext_p = None, None
        m = re.match(r"raw=([^|]+)\|ext=(.+)", prop_map.get(did, ""))
        if m:
            raw_p, ext_p = m.group(1), m.group(2)

        if qa_ext:
            work_raw = qa_raw
            work_ext = qa_ext
            prov = "PO_ADJUDICATED_M1_AI_ASSISTED"
            is_prov = False
        elif origin == "M1_original_pilot":
            work_raw = raw_p
            work_ext = ext_p
            prov = "M1_GUIDELINE_V1_1_PROPOSAL (PROVISIONAL)"
            is_prov = True
        else:
            work_raw = raw_p
            work_ext = ext_p
            prov = "M2_PROVISIONAL_AI_PROPOSAL (PROVISIONAL)"
            is_prov = True

        rows.append({
            "doc_id": did,
            "group_id": r["group_id"],
            "split": r["split"],
            "origin_batch": origin,
            "label_status": r["label_status"],
            "qa_raw_label": qa_raw,
            "qa_ext_label": qa_ext,
            "working_raw_label": work_raw,
            "working_ext_label": work_ext,
            "label_provenance": prov,
            "is_provisional_label": is_prov,
            "same_raw_ext_text": r["raw_text"] == r["extension_text"],
            "raw_char_len": len(r["raw_text"]),
            "ext_char_len": len(r["extension_text"]),
            "scenario_tags": r["scenario_tags"],
            "lost_structure_or_truncation": r["lost_structure_or_truncation"],
            "raw_text": r["raw_text"],
            "extension_text": r["extension_text"],
        })
    return pd.DataFrame(rows)


def compute_doc_summary(df_eval: pd.DataFrame, actions: list[str], decisions: list[str], label_col: str, lat_list: list[float]) -> dict:
    labels = df_eval[label_col].tolist()
    pos_idx = [i for i, y in enumerate(labels) if y == "HAS_SCHEDULE_CONTENT"]
    neg_idx = [i for i, y in enumerate(labels) if y == "NO_SCHEDULE_CONTENT"]
    nc_idx = [i for i, y in enumerate(labels) if y == "NEEDS_CONTEXT"]

    pos_fwd = sum(1 for i in pos_idx if actions[i] == "FORWARD")
    pos_skip = sum(1 for i in pos_idx if actions[i] == "SKIP")
    neg_fwd = sum(1 for i in neg_idx if actions[i] == "FORWARD")
    neg_skip = sum(1 for i in neg_idx if actions[i] == "SKIP")
    nc_fwd = sum(1 for i in nc_idx if actions[i] == "FORWARD")
    nc_skip = sum(1 for i in nc_idx if actions[i] == "SKIP")

    total_fwd = pos_fwd + neg_fwd + nc_fwd
    total_skip = pos_skip + neg_skip + nc_skip

    dec_counts = {}
    for d in decisions:
        dec_counts[d] = dec_counts.get(d, 0) + 1

    sorted_lat = sorted(lat_list)
    p95_idx = min(len(sorted_lat) - 1, int(round(0.95 * (len(sorted_lat) - 1)))) if sorted_lat else 0

    return {
        "n_docs": len(labels),
        "forwarded_total": total_fwd,
        "skipped_total": total_skip,
        "decision_breakdown": dec_counts,
        "pos_total": len(pos_idx),
        "pos_forwarded": pos_fwd,
        "pos_missed_skipped": pos_skip,
        "pos_recall_forward": round(pos_fwd / len(pos_idx), 4) if pos_idx else None,
        "neg_total": len(neg_idx),
        "neg_skipped": neg_skip,
        "neg_forwarded": neg_fwd,
        "neg_skip_rate": round(neg_skip / len(neg_idx), 4) if neg_idx else None,
        "needs_context_total": len(nc_idx),
        "needs_context_forwarded": nc_fwd,
        "needs_context_skipped": nc_skip,
        "needs_context_forward_rate": round(nc_fwd / len(nc_idx), 4) if nc_idx else None,
        "llm_calls_total": total_fwd,
        "llm_calls_saved_vs_off": 30 - total_fwd,
        "filter_latency_mean_ms": round(statistics.mean(lat_list), 4) if lat_list else 0.0,
        "filter_latency_median_ms": round(statistics.median(lat_list), 4) if lat_list else 0.0,
        "filter_latency_p95_ms": round(sorted_lat[p95_idx], 4) if sorted_lat else 0.0,
        "filter_latency_total30_ms": round(sum(lat_list), 4),
    }


def main():
    verify_qa_archive_checksums()
    df_dev = load_dev_docs()

    # 1. Save explicit Label Provenance table BEFORE computing metrics
    prov_cols = [
        "doc_id", "group_id", "origin_batch", "label_status",
        "qa_raw_label", "qa_ext_label", "working_raw_label", "working_ext_label",
        "label_provenance", "is_provisional_label", "same_raw_ext_text",
        "raw_char_len", "ext_char_len", "scenario_tags",
    ]
    df_dev[prov_cols].to_csv(OUT_DIR / "m4_dev_doc_label_provenance.csv", index=False, encoding="utf-8-sig")

    assert phobert_api.model_ready, f"PhoBERT model not ready: {phobert_api.model_error}"
    model_weights_path = ROOT / "ml_hasevent_filter/handover_api_code/models/phobert_schedule_classifier_final/model.safetensors"

    # Warmup PhoBERT twice on first dev doc
    for _ in range(2):
        score_doc_sentences(df_dev["extension_text"].iloc[0])

    # 2. Score all 30 extension_text documents (and separately all 30 raw_text documents) cleanly
    ext_records = []
    for _, row in df_dev.iterrows():
        t0 = time.perf_counter()
        win_scores = score_doc_sentences(row["extension_text"])
        lat_ms = (time.perf_counter() - t0) * 1000.0
        ext_records.append({"doc_id": row["doc_id"], "win_scores": win_scores, "b0_lat_ms": lat_ms})

    raw_records = []
    for _, row in df_dev.iterrows():
        if row["same_raw_ext_text"]:
            match = next(x for x in ext_records if x["doc_id"] == row["doc_id"])
            raw_records.append(match)
        else:
            t0 = time.perf_counter()
            win_scores = score_doc_sentences(row["raw_text"])
            lat_ms = (time.perf_counter() - t0) * 1000.0
            raw_records.append({"doc_id": row["doc_id"], "win_scores": win_scores, "b0_lat_ms": lat_ms})

    # 3. Evaluate OFF-OFFLINE, B0, B1 on extension_text AND raw_text
    per_id_rows = []
    b0_actions, b0_decisions, b0_lats = [], [], []
    b1_actions, b1_decisions, b1_lats = [], [], []
    off_actions, off_decisions, off_lats = ["FORWARD"] * 30, ["not_run"] * 30, [0.0] * 30

    b0_raw_actions, b0_raw_decisions, b0_raw_lats = [], [], []
    b1_raw_actions, b1_raw_decisions, b1_raw_lats = [], [], []

    b1_standalone_service_audit = []

    for i, row in df_dev.iterrows():
        did = row["doc_id"]
        ext_txt = row["extension_text"]
        raw_txt = row["raw_text"]

        # B0 on extension_text
        b0_res = decide_b0_from_scores(ext_records[i]["win_scores"], DEFAULT_THRESHOLD, DEFAULT_SKIP_CONF)
        b0_lat = ext_records[i]["b0_lat_ms"]
        b0_actions.append(b0_res["action"])
        b0_decisions.append(b0_res["decision"])
        b0_lats.append(b0_lat)

        # B1 ONLY checks docs that B0 skips
        t_b1_0 = time.perf_counter()
        if b0_res["action"] == "SKIP":
            rescued, b1_reason = b1_cross_line_rescue_check(ext_txt)
            b1_act = "FORWARD" if rescued else "SKIP"
            b1_dec = "uncertain_rescued_b1" if rescued else "no_event"
            b1_calls = b0_res["window_count"]
        else:
            rescued = False
            b1_reason = f"inherited_b0 ({b0_res['reason']})"
            b1_act = b0_res["action"]
            b1_dec = b0_res["decision"]
            b1_calls = b0_res["window_count"]
        b1_lat = b0_lat + ((time.perf_counter() - t_b1_0) * 1000.0 if b0_res["action"] == "SKIP" else 0.0)
        b1_actions.append(b1_act)
        b1_decisions.append(b1_dec)
        b1_lats.append(b1_lat)

        # Standalone audit of B1 rule directly on ALL 30 docs (especially service-hour negatives)
        standalone_rescued, standalone_reason = b1_cross_line_rescue_check(ext_txt)
        if row["working_ext_label"] == "NO_SCHEDULE_CONTENT":
            b1_standalone_service_audit.append({
                "doc_id": did,
                "scenario_tags": row["scenario_tags"],
                "b0_action": b0_res["action"],
                "b1_rule_triggered_directly": standalone_rescued,
                "b1_rule_reason": standalone_reason,
            })

        # B0 & B1 on raw_text (kept separately for capture-error analysis)
        b0_raw = decide_b0_from_scores(raw_records[i]["win_scores"], DEFAULT_THRESHOLD, DEFAULT_SKIP_CONF)
        b0_raw_lat = raw_records[i]["b0_lat_ms"]
        b0_raw_actions.append(b0_raw["action"])
        b0_raw_decisions.append(b0_raw["decision"])
        b0_raw_lats.append(b0_raw_lat)

        t_b1r_0 = time.perf_counter()
        if b0_raw["action"] == "SKIP":
            r_raw, b1_raw_reason = b1_cross_line_rescue_check(raw_txt)
            b1_raw_act = "FORWARD" if r_raw else "SKIP"
            b1_raw_dec = "uncertain_rescued_b1" if r_raw else "no_event"
        else:
            r_raw = False
            b1_raw_reason = f"inherited_b0 ({b0_raw['reason']})"
            b1_raw_act = b0_raw["action"]
            b1_raw_dec = b0_raw["decision"]
        b1_raw_lat = b0_raw_lat + ((time.perf_counter() - t_b1r_0) * 1000.0 if b0_raw["action"] == "SKIP" else 0.0)
        b1_raw_actions.append(b1_raw_act)
        b1_raw_decisions.append(b1_raw_dec)
        b1_raw_lats.append(b1_raw_lat)

        pos_rescued_b1 = int(row["working_ext_label"] == "HAS_SCHEDULE_CONTENT" and b0_res["action"] == "SKIP" and b1_act == "FORWARD")
        neg_extra_b1 = int(row["working_ext_label"] == "NO_SCHEDULE_CONTENT" and b0_res["action"] == "SKIP" and b1_act == "FORWARD")
        neg_fwd_b0 = int(row["working_ext_label"] == "NO_SCHEDULE_CONTENT" and b0_res["action"] == "FORWARD")

        per_id_rows.append({
            "doc_id": did,
            "origin_batch": row["origin_batch"],
            "label_provenance": row["label_provenance"],
            "is_provisional_label": row["is_provisional_label"],
            "working_ext_label": row["working_ext_label"],
            "working_raw_label": row["working_raw_label"],
            "same_raw_ext_text": row["same_raw_ext_text"],
            "scenario_tags": row["scenario_tags"],
            "off_action": "FORWARD",
            "off_scoring_calls": 0,
            "b0_ext_action": b0_res["action"],
            "b0_ext_decision": b0_res["decision"],
            "b0_ext_confidence": b0_res["confidence"],
            "b0_ext_evidence_cnt": b0_res["evidence_count"],
            "b0_ext_scored_of_total": f"{b0_res['scored_sentences']}/{b0_res['total_sentences']}",
            "b0_ext_scoring_calls": b0_res["window_count"],
            "b0_ext_lat_ms": round(b0_lat, 4),
            "b0_ext_reason": b0_res["reason"],
            "b1_ext_action": b1_act,
            "b1_ext_decision": b1_dec,
            "b1_ext_reason": b1_reason,
            "b1_ext_scoring_calls": b1_calls,
            "b1_ext_lat_ms": round(b1_lat, 4),
            "pos_rescued_by_b1": pos_rescued_b1,
            "neg_forwarded_by_b0": neg_fwd_b0,
            "neg_extra_forwarded_by_b1": neg_extra_b1,
            "nc_behavior_b0_b1": f"{b0_res['action']}/{b1_act}" if row["working_ext_label"] == "NEEDS_CONTEXT" else "",
            "b0_raw_action": b0_raw["action"],
            "b0_raw_decision": b0_raw["decision"],
            "b0_raw_confidence": b0_raw["confidence"],
            "b0_raw_scored_of_total": f"{b0_raw['scored_sentences']}/{b0_raw['total_sentences']}",
            "b1_raw_action": b1_raw_act,
            "b1_raw_decision": b1_raw_dec,
        })

    pd.DataFrame(per_id_rows).to_csv(OUT_DIR / "m4_dev_doc_predictions_by_id.csv", index=False, encoding="utf-8-sig")

    # 4. Separate raw_text vs extension_text comparison on the 6 HTML/diff docs
    raw_diff_rows = [
        r for r in per_id_rows if not r["same_raw_ext_text"]
    ]
    pd.DataFrame(raw_diff_rows).to_csv(OUT_DIR / "m4_dev_raw_vs_ext_diff.csv", index=False, encoding="utf-8-sig")

    # 5. Threshold & SkipConfidence sweep (always keeping 0.20 / 0.85 reference row!)
    sweep_grid = [
        (0.20, 0.85, "REFERENCE_DOT_A"),
        (0.20, 0.80, "sweep"),
        (0.20, 0.90, "sweep"),
        (0.30, 0.85, "sweep"),
        (0.40, 0.85, "sweep"),
        (0.50, 0.85, "sweep"),
        (0.65, 0.85, "sweep"),
        (0.70, 0.85, "sweep"),
        (0.75, 0.85, "sweep"),
        (0.70, 0.80, "sweep"),
        (0.75, 0.80, "sweep"),
    ]
    ref_sweep = [decide_b0_from_scores(ext_records[i]["win_scores"], 0.20, 0.85) for i in range(30)]
    sweep_summary_rows = []
    sweep_changes_detail = []

    for th, sc, tag in sweep_grid:
        cur_acts, cur_decs = [], []
        label_only_changes = []
        action_changes = []
        for i in range(30):
            did = df_dev["doc_id"].iloc[i]
            lbl = df_dev["working_ext_label"].iloc[i]
            r = decide_b0_from_scores(ext_records[i]["win_scores"], th, sc)
            cur_acts.append(r["action"])
            cur_decs.append(r["decision"])
            ref_r = ref_sweep[i]
            if r["action"] != ref_r["action"]:
                action_changes.append(f"{did}({lbl}:{ref_r['decision']}/{ref_r['action']}->{r['decision']}/{r['action']})")
                sweep_changes_detail.append({
                    "threshold": th, "skip_confidence": sc, "doc_id": did,
                    "working_ext_label": lbl,
                    "change_type": "FORWARDING_ACTION_CHANGED",
                    "from_state": f"{ref_r['decision']}|{ref_r['action']}",
                    "to_state": f"{r['decision']}|{r['action']}",
                    "new_conf": r["confidence"],
                })
            elif r["decision"] != ref_r["decision"]:
                label_only_changes.append(f"{did}({lbl}:{ref_r['decision']}->{r['decision']}[still {r['action']}])")
                sweep_changes_detail.append({
                    "threshold": th, "skip_confidence": sc, "doc_id": did,
                    "working_ext_label": lbl,
                    "change_type": "PREDICTED_LABEL_ONLY_CHANGED",
                    "from_state": f"{ref_r['decision']}|{ref_r['action']}",
                    "to_state": f"{r['decision']}|{r['action']}",
                    "new_conf": r["confidence"],
                })

        s = compute_doc_summary(df_dev, cur_acts, cur_decs, "working_ext_label", b0_lats)
        sweep_summary_rows.append({
            "threshold": th,
            "skip_confidence": sc,
            "role": tag,
            "forwarded_total": s["forwarded_total"],
            "skipped_total": s["skipped_total"],
            "pos_forwarded_of_15": s["pos_forwarded"],
            "pos_missed_skipped": s["pos_missed_skipped"],
            "neg_skipped_of_10": s["neg_skipped"],
            "neg_forwarded_of_10": s["neg_forwarded"],
            "nc_forwarded_of_5": s["needs_context_forwarded"],
            "nc_skipped_of_5": s["needs_context_skipped"],
            "only_label_changed_cnt": len(label_only_changes),
            "action_changed_cnt": len(action_changes),
            "only_label_changed_ids": "; ".join(label_only_changes),
            "action_changed_ids": "; ".join(action_changes),
        })

    pd.DataFrame(sweep_summary_rows).to_csv(OUT_DIR / "m4_dev_threshold_sweep.csv", index=False, encoding="utf-8-sig")
    pd.DataFrame(sweep_changes_detail).to_csv(OUT_DIR / "m4_dev_threshold_sweep_changes_by_id.csv", index=False, encoding="utf-8-sig")

    # 6. Build comparative summary JSON & CSV
    summaries_ext = {
        "OFF_OFFLINE": compute_doc_summary(df_dev, off_actions, off_decisions, "working_ext_label", off_lats),
        "B0": compute_doc_summary(df_dev, b0_actions, b0_decisions, "working_ext_label", b0_lats),
        "B1": compute_doc_summary(df_dev, b1_actions, b1_decisions, "working_ext_label", b1_lats),
    }
    summaries_raw = {
        "B0_RAW": compute_doc_summary(df_dev, b0_raw_actions, b0_raw_decisions, "working_raw_label", b0_raw_lats),
        "B1_RAW": compute_doc_summary(df_dev, b1_raw_actions, b1_raw_decisions, "working_raw_label", b1_raw_lats),
    }
    po_only_df = df_dev[df_dev["label_provenance"] == "PO_ADJUDICATED_M1_AI_ASSISTED"]
    po_indices = po_only_df.index.tolist()
    summaries_po2 = {
        "B0_PO2": compute_doc_summary(po_only_df, [b0_actions[i] for i in po_indices], [b0_decisions[i] for i in po_indices], "working_ext_label", [b0_lats[i] for i in po_indices]),
        "B1_PO2": compute_doc_summary(po_only_df, [b1_actions[i] for i in po_indices], [b1_decisions[i] for i in po_indices], "working_ext_label", [b1_lats[i] for i in po_indices]),
    }

    # Check if B0/B1 missed ANY cross-sentence/scattered positive docs -> decide B2 necessity
    missed_scattered = [
        r["doc_id"] for r in per_id_rows
        if r["working_ext_label"] == "HAS_SCHEDULE_CONTENT"
        and r["b1_ext_action"] == "SKIP"
    ]

    # Also test 2-sentence group scoring diagnostically on M1-D01..07 + M2D-DEV to document open-question check if helpful
    summary_payload = {
        "milestone": "M4",
        "dataset": "EventAid_M2_QA.zip -> data_m2/m2_documents.csv (split == 'dev', n = 30; test_final untouched)",
        "provenance_audit": {
            "total_dev_docs": 30,
            "po_adjudicated_final_count": 2,
            "m1_v1_1_provisional_count": 7,
            "m2_provisional_ai_count": 21,
            "raw_ne_ext_count": int((~df_dev["same_raw_ext_text"]).sum()),
        },
        "protocol_frozen_refs": {
            "phobert_weights_sha256": sha256_file(model_weights_path),
            "threshold": DEFAULT_THRESHOLD,
            "skip_confidence": DEFAULT_SKIP_CONF,
            "min_sentences_to_skip": MIN_SENTENCES_TO_SKIP,
            "window_chars": WINDOW_CHARS,
            "environment": {
                "os": platform.platform(),
                "python": sys.version.split()[0],
                "device": str(phobert_api.DEVICE),
                "torch": torch.__version__,
            },
        },
        "extension_text_results": summaries_ext,
        "raw_text_results": summaries_raw,
        "po_final_2docs_subset": summaries_po2,
        "b1_standalone_negative_audit": b1_standalone_service_audit,
        "missed_positive_after_b0_b1": missed_scattered,
        "b2_needed_under_020_085": len(missed_scattered) > 0,
        "threshold_sweep": sweep_summary_rows,
    }
    with open(OUT_DIR / "m4_dev_summary.json", "w", encoding="utf-8") as f:
        json.dump(summary_payload, f, ensure_ascii=False, indent=2)

    print("=== EXTENSION_TEXT SUMMARY ===")
    for k, v in summaries_ext.items():
        print(k, v)
    print("\n=== B1 STANDALONE AUDIT ON NEGATIVES ===")
    for x in b1_standalone_service_audit:
        print(x)
    print("\n=== THRESHOLD SWEEP ===")
    print(pd.DataFrame(sweep_summary_rows)[[
        "threshold", "skip_confidence", "role", "forwarded_total", "skipped_total",
        "pos_forwarded_of_15", "neg_skipped_of_10", "nc_forwarded_of_5",
        "only_label_changed_cnt", "action_changed_cnt"
    ]].to_string(index=False))


if __name__ == "__main__":
    main()
