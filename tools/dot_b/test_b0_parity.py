import json
import os
import sys
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools/dot_b"))
import run_m4_dev_doc_eval as m4  # noqa: E402


def make_win(probs_non_social: list[float], social_cnt: int = 0, window_index: int = 0) -> dict:
    sent_scores = []
    idx = 1
    for p in probs_non_social:
        sent_scores.append({"index": idx, "sentence": f"s{idx}", "social_skipped": False, "prob_task": p})
        idx += 1
    for _ in range(social_cnt):
        sent_scores.append({"index": idx, "sentence": "cảm ơn mọi người", "social_skipped": True, "prob_task": None})
        idx += 1
    return {
        "window_index": window_index,
        "char_len": 200,
        "total_sentences": len(sent_scores),
        "sent_scores": sent_scores,
    }


def run_tests():
    cases = []

    # 1. Just below 0.20 vs exact 0.20
    w_below_020 = [make_win([0.19999, 0.05, 0.05])]
    r_below_020 = m4.decide_b0_from_scores(w_below_020, threshold=0.20, skip_conf=0.85, min_scored=3)
    assert r_below_020["decision"] == "uncertain" and r_below_020["action"] == "FORWARD", r_below_020
    cases.append(("just_below_0.20", r_below_020))

    w_exact_020 = [make_win([0.20, 0.05, 0.05])]
    r_exact_020 = m4.decide_b0_from_scores(w_exact_020, threshold=0.20, skip_conf=0.85, min_scored=3)
    assert r_exact_020["decision"] == "has_event" and r_exact_020["action"] == "FORWARD" and r_exact_020["confidence"] == 0.2, r_exact_020
    cases.append(("exact_0.20", r_exact_020))

    # 2. Just below 0.85 vs exact 0.85 AFTER 4-decimal rounding (matching app.py round(..., 4) -> Extension)
    # 1 - 0.15006 = 0.84994 -> round(..., 4) = 0.8499 < 0.85 -> uncertain / FORWARD
    w_below_085_rounded = [make_win([0.15006, 0.01, 0.01])]
    r_below_085 = m4.decide_b0_from_scores(w_below_085_rounded, threshold=0.20, skip_conf=0.85, min_scored=3)
    assert r_below_085["decision"] == "uncertain" and r_below_085["action"] == "FORWARD", r_below_085
    cases.append(("just_below_0.85_after_rounding", r_below_085))

    # 1 - 0.15004 = 0.84996 -> round(..., 4) = 0.8500 >= 0.85 -> no_event / SKIP
    w_exact_085_rounded = [make_win([0.15004, 0.01, 0.01])]
    r_exact_085_rounded = m4.decide_b0_from_scores(w_exact_085_rounded, threshold=0.20, skip_conf=0.85, min_scored=3)
    assert r_exact_085_rounded["decision"] == "no_event" and r_exact_085_rounded["action"] == "SKIP" and r_exact_085_rounded["confidence"] == 0.85, r_exact_085_rounded
    cases.append(("exact_0.85_after_4dec_rounding", r_exact_085_rounded))

    # Exact 0.15 -> 0.8500 -> SKIP
    w_exact_085 = [make_win([0.15, 0.02, 0.03])]
    r_exact_085 = m4.decide_b0_from_scores(w_exact_085, threshold=0.20, skip_conf=0.85, min_scored=3)
    assert r_exact_085["decision"] == "no_event" and r_exact_085["action"] == "SKIP" and r_exact_085["confidence"] == 0.85, r_exact_085
    cases.append(("exact_0.85", r_exact_085))

    # 3. Below 3 scored sentences (2 scored + 1 pure social phrase = 3 total sentences, 2 scored < 3) -> uncertain / FORWARD
    w_lt3 = [make_win([0.01, 0.01], social_cnt=1)]
    r_lt3 = m4.decide_b0_from_scores(w_lt3, threshold=0.20, skip_conf=0.85, min_scored=3)
    assert r_lt3["decision"] == "uncertain" and r_lt3["action"] == "FORWARD" and r_lt3["scored_sentences"] == 2 and r_lt3["total_sentences"] == 3, r_lt3
    cases.append(("below_3_scored_with_social", r_lt3))

    # 4. Multi-window where one window has insufficient evidence:
    # 4a: win0 strong (4 scored, conf=0.95), win1 weak conf (0.8499 after rounding) -> uncertain / FORWARD
    mw_weak = [make_win([0.05, 0.05, 0.05, 0.05], window_index=0), make_win([0.15006, 0.02], window_index=1)]
    r_mw_weak = m4.decide_b0_from_scores(mw_weak, threshold=0.20, skip_conf=0.85, min_scored=3)
    assert r_mw_weak["decision"] == "uncertain" and r_mw_weak["action"] == "FORWARD", r_mw_weak
    cases.append(("multi_window_one_weak_conf", r_mw_weak))

    # 4b: win0 strong (4 scored, conf=0.95), win1 only pure social phrases (0 scored -> conf=0.0) -> uncertain / FORWARD
    mw_zero = [make_win([0.05, 0.05, 0.05, 0.05], window_index=0), make_win([], social_cnt=2, window_index=1)]
    r_mw_zero = m4.decide_b0_from_scores(mw_zero, threshold=0.20, skip_conf=0.85, min_scored=3)
    assert r_mw_zero["decision"] == "uncertain" and r_mw_zero["action"] == "FORWARD", r_mw_zero
    cases.append(("multi_window_one_social_only_0scored", r_mw_zero))

    # 4c: win0 (2 scored, conf=0.95) + win1 (2 scored, conf=0.92) -> total_scored=4 >= 3, weakest=0.92 >= 0.85 -> no_event / SKIP
    mw_pass = [make_win([0.05, 0.05], window_index=0), make_win([0.08, 0.05], window_index=1)]
    r_mw_pass = m4.decide_b0_from_scores(mw_pass, threshold=0.20, skip_conf=0.85, min_scored=3)
    assert r_mw_pass["decision"] == "no_event" and r_mw_pass["action"] == "SKIP" and r_mw_pass["confidence"] == 0.92, r_mw_pass
    cases.append(("multi_window_both_valid_skip", r_mw_pass))

    # Cross-check against live app.py analyze() parity on edge-case texts (valid score contract)
    out = {
        "note": "Bản Python decide_b0_from_scores() mô phỏng quyết định trên đầu vào có điểm hợp lệ (khớp app.py round(..., 4) + prefilter.ts aggregateDecision). Các ca lỗi HTTP/null/sai quan hệ scored_sentences được kiểm tra ở Extension TypeScript (dot-a-regression.test.ts).",
        "all_passed": True,
        "case_count": len(cases),
        "cases": [{"case": k, **v} for k, v in cases],
    }
    out_path = ROOT / "tools/dot_b/data_m4/m4_parity_verification.json"
    out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"ALL {len(cases)} PARITY CASES PASSED -> {out_path}")
    for k, v in cases:
        print(f"  [PASS] {k:38} -> {v['decision']:9} | {v['action']:7} | {v['reason']}")


if __name__ == "__main__":
    run_tests()
