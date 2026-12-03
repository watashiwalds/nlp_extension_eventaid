"""
tools/dot_c/test_two_window_paired_verification.py
QA Parity and Two-Window Paired Contrast Test for C2-Rec.
Verifies that:
1. Full valid 2-window document -> SKIP
2. Scoring error injected in window 2 -> FORWARD (fail-open)
3. Missing window 2 result -> FORWARD (fail-open)
Using the single shared C2 decision core.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOT_C = ROOT / "tools/dot_c"
OUT_DIR = ROOT / "scratch/dot_c"
OUT_DIR.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(DOT_C))
from c2_decision_core import (
    C2_REC_MIN_SCORED_SENTENCES,
    C2_REC_RESCUE_ENABLED,
    C2_REC_SKIP_CONFIDENCE,
    C2_REC_THRESHOLD,
    decide_c2_rec_from_window_analyses,
)


def run_two_window_paired_test():
    print("============================================================")
    print("QA PARITY TEST: TWO-WINDOW PAIRED CONTRAST (C2-REC)")
    print("============================================================")

    # Cấu hình cửa sổ tài liệu 2 cửa sổ:
    # Cửa sổ 1: 3 câu, 3 câu chấm âm, conf = 0.82 >= 0.70
    # Cửa sổ 2: 3 câu, 3 câu chấm âm, conf = 0.78 >= 0.70
    win1_valid = {
        "has_task": False,
        "confidence": 0.82,
        "evidence_count": 0,
        "total_sentences": 3,
        "scored_sentences": 3,
    }
    win2_valid = {
        "has_task": False,
        "confidence": 0.78,
        "evidence_count": 0,
        "total_sentences": 3,
        "scored_sentences": 3,
    }

    # ------------------------------------------------------------
    # KỊCH BẢN A: KẾT QUẢ ĐẦY ĐỦ HỢP LỆ (VALID FULL 2 WINDOWS) -> PHẢI SKIP
    # ------------------------------------------------------------
    res_valid = decide_c2_rec_from_window_analyses(
        [win1_valid, win2_valid],
        expected_window_count=2,
        threshold=C2_REC_THRESHOLD,
        skip_conf=C2_REC_SKIP_CONFIDENCE,
        min_scored=C2_REC_MIN_SCORED_SENTENCES,
        rescue_enabled=C2_REC_RESCUE_ENABLED,
    )
    print("\n[A] Valid Full 2 Windows Result:")
    print(res_valid)

    assert res_valid["action"] == "SKIP", f"Expected SKIP for valid 2-window negative doc, got {res_valid['action']}"
    assert res_valid["decision"] == "no_event", f"Expected no_event, got {res_valid['decision']}"
    assert res_valid["confidence"] == 0.78, f"Expected weakest conf 0.78, got {res_valid['confidence']}"
    assert res_valid["scored_sentences"] == 6, f"Expected 6 scored sentences, got {res_valid['scored_sentences']}"
    print(">>> KỊCH BẢN A ĐẠT: Tài liệu 2 cửa sổ hợp lệ đầy đủ -> Ra quyết định SKIP (no_event).")

    # ------------------------------------------------------------
    # KỊCH BẢN B: TIÊM LỖI CHẤM Ở CỬA SỔ 2 (SCORING ERROR IN WINDOW 2) -> PHẢI FORWARD
    # ------------------------------------------------------------
    win2_error = {
        "error": "FastAPI_PhoBERT_HTTP_500: Sentence tokenizer worker crashed",
    }
    res_error = decide_c2_rec_from_window_analyses(
        [win1_valid, win2_error],
        expected_window_count=2,
        threshold=C2_REC_THRESHOLD,
        skip_conf=C2_REC_SKIP_CONFIDENCE,
        min_scored=C2_REC_MIN_SCORED_SENTENCES,
        rescue_enabled=C2_REC_RESCUE_ENABLED,
    )
    print("\n[B] Scoring Error in Window 2 Result:")
    print(res_error)

    assert res_error["action"] == "FORWARD", f"Expected FORWARD on window scoring error, got {res_error['action']}"
    assert res_error["decision"] == "uncertain", f"Expected uncertain, got {res_error['decision']}"
    assert "scoring_error_in_window_fail_open" in res_error["reason"], f"Reason must log scoring error fail-open, got {res_error['reason']}"
    print(">>> KỊCH BẢN B ĐẠT: Tiêm lỗi chấm ở cửa sổ 2 -> Ra quyết định FORWARD (fail-open) kèm lý do rõ ràng.")

    # ------------------------------------------------------------
    # KỊCH BẢN C: THIẾU KẾT QUẢ CỬA SỔ 2 (MISSING WINDOW 2) -> PHẢI FORWARD
    # ------------------------------------------------------------
    res_missing = decide_c2_rec_from_window_analyses(
        [win1_valid],  # Chỉ có 1 cửa sổ trong khi expected là 2
        expected_window_count=2,
        threshold=C2_REC_THRESHOLD,
        skip_conf=C2_REC_SKIP_CONFIDENCE,
        min_scored=C2_REC_MIN_SCORED_SENTENCES,
        rescue_enabled=C2_REC_RESCUE_ENABLED,
    )
    print("\n[C] Missing Window 2 Result:")
    print(res_missing)

    assert res_missing["action"] == "FORWARD", f"Expected FORWARD on missing window, got {res_missing['action']}"
    assert res_missing["decision"] == "uncertain", f"Expected uncertain, got {res_missing['decision']}"
    assert "missing_window_results_fail_open (got 1 of 2)" in res_missing["reason"], f"Reason must log missing window fail-open, got {res_missing['reason']}"
    print(">>> KỊCH BẢN C ĐẠT: Thiếu kết quả cửa sổ 2 -> Ra quyết định FORWARD (fail-open) kèm lý do rõ ràng.")

    report = {
        "test_name": "two_window_paired_contrast_test",
        "timestamp": "2026-11-30T02:15:00+07:00",
        "module": "tools/dot_c/c2_decision_core.py",
        "function": "decide_c2_rec_from_window_analyses",
        "hyperparameters": {
            "threshold": C2_REC_THRESHOLD,
            "skip_confidence": C2_REC_SKIP_CONFIDENCE,
            "min_scored_sentences": C2_REC_MIN_SCORED_SENTENCES,
            "rescue_enabled": C2_REC_RESCUE_ENABLED,
        },
        "scenarios": {
            "scenario_a_valid_full_windows": res_valid,
            "scenario_b_scoring_error_injected": res_error,
            "scenario_c_missing_window_injected": res_missing,
        },
        "all_assertions_passed": True,
    }

    out_path = OUT_DIR / "two_window_paired_test_report.json"
    out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"\nReport written to: {out_path}")
    print("============================================================")
    print("QA VERIFICATION: 100% ASSERTIONS PASSED")
    print("============================================================")


if __name__ == "__main__":
    run_two_window_paired_test()
