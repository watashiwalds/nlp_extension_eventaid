import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOT_B = ROOT / "tools/dot_b"
DOT_C = ROOT / "tools/dot_c"
OUT_DIR = ROOT / "scratch/dot_c"
OUT_DIR.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(DOT_B))
sys.path.insert(0, str(ROOT / "ml_hasevent_filter/handover_api_code"))
import app as phobert_api  # noqa: E402
import joblib
from pyvi import ViTokenizer
import run_m4_dev_doc_eval as m4  # noqa: E402


def evaluate_c2_decision(
    win_analyses: list[dict],
    threshold: float = 0.30,
    skip_conf: float = 0.70,
    min_scored: int = 2,
    rescue_enabled: bool = True,
    is_rescued: bool = False,
    rescue_reason: str = "",
    expected_window_count: int = None,
) -> dict:
    """Canonical C2 aggregation logic with fail-open safety guards."""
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

    # Guard 1: Missing window verification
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

    # Guard 2: Window-level data integrity / scoring error checks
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

    # Positive evidence detected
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

    # Skip candidate check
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


def test_1_pure_vs_guarded_divergence():
    """
    Test 1: Cùng đầu vào và cùng điểm mô hình:
    - Pure trả SKIP (vì điểm các câu đều âm, conf >= 0.70, scored >= 2)
    - Guarded trả FORWARD (vì luật cứu kích hoạt trên tín hiệu phân tán)
    - Log ghi rõ luật cứu đã kích hoạt.
    """
    print("------------------------------------------------------------")
    print("TEST 1: Pure vs Guarded Divergence on Identical Model Scores")
    print("------------------------------------------------------------")

    # Văn bản có tín hiệu dời lịch phân tán qua các dòng nhưng các câu riêng rẽ
    # đều có điểm xác suất Naive Bayes < 0.30 (ví dụ prob_task = 0.15 và 0.20)
    # Độ tin cậy âm của cửa sổ: min(1 - 0.20, 1 - 0.15) = 0.80 >= 0.70.
    sample_text = (
        "Khoa thông báo về việc tiếp nhận sinh viên thực tập.\n"
        "Do phòng họp đang sửa chữa, phiên trao đổi dời sang 14h chiều mai."
    )

    # 1. Kiểm tra luật cứu trên text
    rescued, rescue_reason = m4.b1_cross_line_rescue_check(sample_text)
    print(f"B1 Rescue check: rescued={rescued}, reason={rescue_reason}")
    assert rescued is True, "Expected B1 rescue rule to trigger on reschedule signal!"
    assert rescue_reason == "b1_cross_line_reschedule", f"Unexpected rescue reason: {rescue_reason}"

    # 2. Cùng điểm mô hình: giả lập 2 câu đều âm với xác suất thấp [0.15, 0.20]
    # conf âm = min(1 - 0.20, 1 - 0.15) = 0.80 >= skip_conf 0.70
    win_scores = [{
        "has_task": False,
        "confidence": 0.80,
        "evidence_count": 0,
        "total_sentences": 2,
        "scored_sentences": 2,
    }]

    # 3. Chạy theo Pure (rescue_enabled=False)
    res_pure = evaluate_c2_decision(
        win_scores,
        threshold=0.30,
        skip_conf=0.70,
        min_scored=2,
        rescue_enabled=False,
        is_rescued=rescued,
        rescue_reason=rescue_reason,
    )
    print("Result PURE:", res_pure)

    # 4. Chạy theo Guarded (rescue_enabled=True)
    res_guarded = evaluate_c2_decision(
        win_scores,
        threshold=0.30,
        skip_conf=0.70,
        min_scored=2,
        rescue_enabled=True,
        is_rescued=rescued,
        rescue_reason=rescue_reason,
    )
    print("Result GUARDED:", res_guarded)

    # ASSERTIONS
    assert res_pure["action"] == "SKIP", f"Pure must return SKIP, got {res_pure['action']}"
    assert res_pure["decision"] == "no_event", f"Pure decision must be no_event, got {res_pure['decision']}"

    assert res_guarded["action"] == "FORWARD", f"Guarded must return FORWARD, got {res_guarded['action']}"
    assert res_guarded["decision"] == "uncertain", f"Guarded decision must be uncertain, got {res_guarded['decision']}"
    assert "uncertain_rescued (b1_cross_line_reschedule)" in res_guarded["reason"], (
        f"Guarded reason must log activated rescue rule: {res_guarded['reason']}"
    )

    print(">>> TEST 1 PASSED: Pure=SKIP, Guarded=FORWARD, Reason logged b1_cross_line_reschedule.")
    return {
        "test_name": "test_1_pure_vs_guarded_divergence",
        "input_text": sample_text,
        "pure_result": res_pure,
        "guarded_result": res_guarded,
        "passed": True,
    }


def test_2_fault_injection_and_missing_window_fail_open():
    """
    Test 2: Tiêm lỗi chấm hoặc mô phỏng thiếu kết quả một cửa sổ trong tài liệu vốn đủ điều kiện SKIP.
    Xác nhận quyết định cuối là FORWARD và log ghi lý do fail-open.
    """
    print("\n------------------------------------------------------------")
    print("TEST 2: Fault Injection & Missing Window Result Fail-Open")
    print("------------------------------------------------------------")

    # Cấu hình cửa sổ vốn đủ điều kiện SKIP:
    # 2 cửa sổ, mỗi cửa sổ 2 câu âm, conf = 0.85 >= 0.70, scored = 4 >= 2
    normal_windows = [
        {"has_task": False, "confidence": 0.85, "evidence_count": 0, "total_sentences": 2, "scored_sentences": 2},
        {"has_task": False, "confidence": 0.85, "evidence_count": 0, "total_sentences": 2, "scored_sentences": 2},
    ]

    # Kiểm tra trạng thái bình thường -> phải SKIP
    normal_res = evaluate_c2_decision(normal_windows, threshold=0.30, skip_conf=0.70, min_scored=2, rescue_enabled=True)
    print("Baseline normal result (qualifies for SKIP):", normal_res)
    assert normal_res["action"] == "SKIP"
    assert normal_res["decision"] == "no_event"

    # --- KỊCH BẢN 2A: Tiêm lỗi chấm / scoring exception trong cửa sổ 2 ---
    faulty_windows = [
        {"has_task": False, "confidence": 0.85, "evidence_count": 0, "total_sentences": 2, "scored_sentences": 2},
        {"error": "TokenizerRuntimeError: Out of memory or invalid token"},
    ]
    res_fault = evaluate_c2_decision(faulty_windows, threshold=0.30, skip_conf=0.70, min_scored=2, rescue_enabled=True)
    print("Fault Injection 2A result:", res_fault)

    assert res_fault["action"] == "FORWARD", f"Expected FORWARD on scoring error, got {res_fault['action']}"
    assert res_fault["decision"] == "uncertain", f"Expected uncertain, got {res_fault['decision']}"
    assert "fail_open" in res_fault["reason"], f"Reason must log fail_open, got: {res_fault['reason']}"

    # --- KỊCH BẢN 2B: Mô phỏng thiếu kết quả cửa sổ 2 (expected 2 windows nhưng chỉ có 1) ---
    res_missing_win = evaluate_c2_decision(
        [normal_windows[0]],
        threshold=0.30,
        skip_conf=0.70,
        min_scored=2,
        rescue_enabled=True,
        expected_window_count=2,
    )
    print("Missing Window 2B result:", res_missing_win)

    assert res_missing_win["action"] == "FORWARD", f"Expected FORWARD on missing window, got {res_missing_win['action']}"
    assert res_missing_win["decision"] == "uncertain", f"Expected uncertain, got {res_missing_win['decision']}"
    assert "missing_window_results_fail_open" in res_missing_win["reason"], (
        f"Reason must log missing window fail-open, got: {res_missing_win['reason']}"
    )

    # --- KỊCH BẢN 2C: Tiêm lỗi quan hệ bất hợp lệ (scored > total) ---
    invalid_relation_windows = [
        {"has_task": False, "confidence": 0.85, "evidence_count": 0, "total_sentences": 2, "scored_sentences": 5},
    ]
    res_invalid = evaluate_c2_decision(invalid_relation_windows, threshold=0.30, skip_conf=0.70, min_scored=2, rescue_enabled=True)
    print("Invalid Relation 2C result:", res_invalid)

    assert res_invalid["action"] == "FORWARD", f"Expected FORWARD on invalid relation, got {res_invalid['action']}"
    assert res_invalid["decision"] == "uncertain", f"Expected uncertain, got {res_invalid['decision']}"
    assert "invalid_scored_relation_fail_open" in res_invalid["reason"], (
        f"Reason must log invalid relation fail-open, got: {res_invalid['reason']}"
    )

    print(">>> TEST 2 PASSED: All 3 fault injection scenarios safely failed-open to FORWARD with explicit logging.")
    return {
        "test_name": "test_2_fault_injection_and_missing_window_fail_open",
        "scenario_2a_scoring_error": res_fault,
        "scenario_2b_missing_window": res_missing_win,
        "scenario_2c_invalid_relation": res_invalid,
        "passed": True,
    }


def main():
    t1 = test_1_pure_vs_guarded_divergence()
    t2 = test_2_fault_injection_and_missing_window_fail_open()

    report = {
        "suite_name": "C2-Rec Special Assertion Tests (Requested by User)",
        "timestamp": "2026-11-30T02:05:00+07:00",
        "m5_status": "HELD",
        "c2_configuration": {
            "name": "C2-Rec",
            "threshold": 0.30,
            "skip_confidence": 0.70,
            "min_scored_sentences": 2,
            "rescue_enabled": True,
        },
        "tests": [t1, t2],
        "all_passed": (t1["passed"] and t2["passed"]),
    }

    out_file = OUT_DIR / "c_a_two_requested_tests_report.json"
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)

    print("\n============================================================")
    print("ALL REQUESTED ASSERTION TESTS COMPLETED SUCCESSFULLY (100% PASS)")
    print(f"Log report written to: {out_file}")
    print("============================================================")


if __name__ == "__main__":
    main()
