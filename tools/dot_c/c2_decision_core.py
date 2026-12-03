"""
tools/dot_c/c2_decision_core.py
Single Source of Truth for C2-Rec Decision Logic (TF-IDF + Naive Bayes, Guarded)
Shared identically across test suites and benchmark runners.
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOT_B = ROOT / "tools/dot_b"
sys.path.insert(0, str(DOT_B))
sys.path.insert(0, str(ROOT / "ml_hasevent_filter/handover_api_code"))

import app as phobert_api  # noqa: E402
from pyvi import ViTokenizer
import run_m4_dev_doc_eval as m4  # noqa: E402

# Locked C2-Rec Candidate Hyperparameters
C2_REC_THRESHOLD = 0.30
C2_REC_SKIP_CONFIDENCE = 0.70
C2_REC_MIN_SCORED_SENTENCES = 2
C2_REC_RESCUE_ENABLED = True
WINDOW_CHARS = 4000


def decide_c2_rec_from_window_analyses(
    win_analyses: list[dict],
    is_rescued: bool = False,
    rescue_reason: str = "",
    expected_window_count: int = None,
    threshold: float = C2_REC_THRESHOLD,
    skip_conf: float = C2_REC_SKIP_CONFIDENCE,
    min_scored: int = C2_REC_MIN_SCORED_SENTENCES,
    rescue_enabled: bool = C2_REC_RESCUE_ENABLED,
) -> dict:
    """
    Pure aggregation decision function for C2-Rec.
    Strict fail-open guarantees on:
    1. Empty windows
    2. Missing window results (expected vs actual window count)
    3. Window-level scoring errors or exceptions
    4. Invalid scored sentence relationships (scored < 0 or scored > total)
    5. Insufficient scored sentences (< min_scored)
    6. Low negative confidence (< skip_conf)
    7. Cross-line distributed schedule signals (rescued by B1 rule)
    """
    if not win_analyses:
        return {
            "decision": "uncertain",
            "action": "FORWARD",
            "confidence": None,
            "evidence_count": 0,
            "total_sentences": 0,
            "scored_sentences": 0,
            "window_count": 0,
            "reason": "empty_windows_fail_open",
        }

    # Guard 1: Missing window result check
    if expected_window_count is not None and len(win_analyses) < expected_window_count:
        return {
            "decision": "uncertain",
            "action": "FORWARD",
            "confidence": None,
            "evidence_count": 0,
            "total_sentences": sum(w.get("total_sentences", 0) for w in win_analyses),
            "scored_sentences": sum(w.get("scored_sentences", 0) for w in win_analyses),
            "window_count": len(win_analyses),
            "reason": f"missing_window_results_fail_open (got {len(win_analyses)} of {expected_window_count})",
        }

    # Guard 2: Window-level data integrity and error check
    for w in win_analyses:
        if w.get("error"):
            return {
                "decision": "uncertain",
                "action": "FORWARD",
                "confidence": None,
                "evidence_count": 0,
                "total_sentences": 0,
                "scored_sentences": 0,
                "window_count": len(win_analyses),
                "reason": f"scoring_error_in_window_fail_open ({w['error']})",
            }
        tot = w.get("total_sentences", 0)
        sc = w.get("scored_sentences", 0)
        if sc < 0 or sc > tot:
            return {
                "decision": "uncertain",
                "action": "FORWARD",
                "confidence": None,
                "evidence_count": 0,
                "total_sentences": tot,
                "scored_sentences": sc,
                "window_count": len(win_analyses),
                "reason": f"invalid_scored_relation_fail_open (scored={sc}, total={tot})",
            }

    total_sent = sum(w["total_sentences"] for w in win_analyses)
    total_scored = sum(w["scored_sentences"] for w in win_analyses)
    ev_count = sum(w["evidence_count"] for w in win_analyses)

    # Positive evidence check
    if any(w["has_task"] for w in win_analyses):
        max_c = max(w["confidence"] for w in win_analyses if w["has_task"])
        return {
            "decision": "has_event",
            "action": "FORWARD",
            "confidence": round(max_c, 4),
            "evidence_count": ev_count,
            "total_sentences": total_sent,
            "scored_sentences": total_scored,
            "window_count": len(win_analyses),
            "reason": f"has_task (ev={ev_count}, max_p={max_c:.4f} >= {threshold:.2f})",
        }

    # Guard 3: Minimum scored sentences check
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

    # Check for SKIP condition
    if weakest >= skip_conf:
        if rescue_enabled and is_rescued:
            return {
                "decision": "uncertain",
                "action": "FORWARD",
                "confidence": round(weakest, 4),
                "evidence_count": 0,
                "total_sentences": total_sent,
                "scored_sentences": total_scored,
                "window_count": len(win_analyses),
                "reason": f"uncertain_rescued ({rescue_reason})",
            }
        return {
            "decision": "no_event",
            "action": "SKIP",
            "confidence": round(weakest, 4),
            "evidence_count": 0,
            "total_sentences": total_sent,
            "scored_sentences": total_scored,
            "window_count": len(win_analyses),
            "reason": f"no_event (min_neg_conf={weakest:.4f} >= {skip_conf:.2f}, scored={total_scored})",
        }

    return {
        "decision": "uncertain",
        "action": "FORWARD",
        "confidence": None,
        "evidence_count": 0,
        "total_sentences": total_sent,
        "scored_sentences": total_scored,
        "window_count": len(win_analyses),
        "reason": f"low_neg_conf (min_neg_conf={weakest:.4f} < {skip_conf:.2f}, fail_open)",
    }


def score_and_decide_c2_rec(
    text: str,
    nb_pipeline,
    expected_window_count: int = None,
    threshold: float = C2_REC_THRESHOLD,
    skip_conf: float = C2_REC_SKIP_CONFIDENCE,
    min_scored: int = C2_REC_MIN_SCORED_SENTENCES,
    rescue_enabled: bool = C2_REC_RESCUE_ENABLED,
) -> tuple[dict, list[dict], float]:
    """End-to-end windowing, NB scoring, and C2 decision."""
    import time
    t0 = time.perf_counter()
    windows = m4.build_filter_windows(text, WINDOW_CHARS)
    if not windows:
        lat_ms = (time.perf_counter() - t0) * 1000.0
        dec = decide_c2_rec_from_window_analyses([], expected_window_count=expected_window_count)
        return dec, [], lat_ms

    exp_count = expected_window_count if expected_window_count is not None else len(windows)
    rescued, rescue_reason = m4.b1_cross_line_rescue_check(text)

    win_analyses = []
    for w in windows:
        try:
            sents = phobert_api.tach_cau_tieng_viet(w["text"])
            scored_probs = []
            ev = []
            for s in sents:
                if phobert_api.la_cau_xa_giao(s):
                    continue
                clean = phobert_api.chuan_hoa_thoi_gian_viet_nam(phobert_api.lam_sach_van_ban(s))
                tok = ViTokenizer.tokenize(clean)
                p_arr = nb_pipeline.predict_proba([tok])[0]
                p_has = float(p_arr[1])
                scored_probs.append(p_has)
                if p_has >= threshold:
                    ev.append(p_has)

            has_task = len(ev) > 0
            scored_cnt = len(scored_probs)
            if has_task:
                conf = round(max(ev), 4)
            elif scored_cnt == 0:
                conf = 0.0
            else:
                conf = round(min(1.0 - p for p in scored_probs), 4)

            win_analyses.append({
                "has_task": has_task,
                "confidence": conf,
                "evidence_count": len(ev),
                "total_sentences": len(sents),
                "scored_sentences": scored_cnt,
            })
        except Exception as e:
            win_analyses.append({
                "error": f"{type(e).__name__}: {str(e)}",
                "has_task": False,
                "confidence": 0.0,
                "evidence_count": 0,
                "total_sentences": 0,
                "scored_sentences": 0,
            })

    dec = decide_c2_rec_from_window_analyses(
        win_analyses,
        is_rescued=rescued,
        rescue_reason=rescue_reason,
        expected_window_count=exp_count,
        threshold=threshold,
        skip_conf=skip_conf,
        min_scored=min_scored,
        rescue_enabled=rescue_enabled,
    )
    lat_ms = (time.perf_counter() - t0) * 1000.0
    return dec, win_analyses, lat_ms
