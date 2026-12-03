import json
import os
import sys
import time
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
import numpy as np
import pandas as pd
from pyvi import ViTokenizer
import run_m4_dev_doc_eval as m4  # noqa: E402


def load_c2_model():
    model_path = OUT_DIR / "c2_naive_bayes_model.joblib"
    assert model_path.exists(), f"Model missing: {model_path}"
    return joblib.load(model_path)


def score_and_decide(text: str, nb_pipeline, threshold: float = 0.30, skip_conf: float = 0.70, min_scored: int = 2, rescue_enabled: bool = True):
    windows = m4.build_filter_windows(text, m4.WINDOW_CHARS)
    if not windows:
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

    rescued, rescue_reason = m4.b1_cross_line_rescue_check(text)

    win_analyses = []
    for w in windows:
        sents = phobert_api.tach_cau_tieng_viet(w["text"])
        scored_probs = []
        ev = []
        for idx, s in enumerate(sents, 1):
            if phobert_api.la_cau_xa_giao(s):
                continue
            clean = phobert_api.lam_sach_van_ban(s)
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

    total_sent = sum(w["total_sentences"] for w in win_analyses)
    total_scored = sum(w["scored_sentences"] for w in win_analyses)
    ev_count = sum(w["evidence_count"] for w in win_analyses)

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

    # Negative validation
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
        if rescue_enabled and rescued:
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


def run_tests():
    nb = load_c2_model()
    test_results = []

    print("============================================================")
    print("RUNNING C2 BOUNDARY & STRESS TEST SUITE (EVENTAID C-A)")
    print("============================================================")

    # ------------------------------------------------------------
    # 1. Mẩu thiếu ngữ cảnh (NEEDS_CONTEXT)
    # ------------------------------------------------------------
    nc_cases = [
        ("NC-01", "Cuộc họp đã được dời lại vào sáng mai.", "Thiếu tên sự kiện cụ thể"),
        ("NC-02", "Hạn nộp báo cáo tiến độ tuần này trước 17h.", "Thiếu ngày cụ thể"),
        ("NC-03", "Lịch học bù môn Hệ phân tán chuyển sang phòng 204.", "Thiếu giờ và ngày"),
        ("NC-04", "Deadline đăng ký thực tập đã mở lại.", "Thiếu mốc thời hạn chót"),
    ]
    for cid, text, desc in nc_cases:
        res = score_and_decide(text, nb)
        passed = (res["action"] == "FORWARD")
        test_results.append({
            "test_id": cid,
            "category": "1_needs_context",
            "description": desc,
            "input_preview": text,
            "action": res["action"],
            "decision": res["decision"],
            "confidence": res["confidence"],
            "reason": res["reason"],
            "passed": passed,
        })
        print(f"[{'PASS' if passed else 'FAIL'}] {cid} ({desc}): action={res['action']}, dec={res['decision']}")

    # ------------------------------------------------------------
    # 2. Tín hiệu qua nhiều mẩu / phân tán (cross-sentence/line signals)
    # ------------------------------------------------------------
    cross_cases = [
        (
            "CROSS-01",
            "KHOA CÔNG NGHỆ THÔNG TIN\nTHÔNG BÁO VỀ KẾ HOẠCH BẢO VỆ ĐỒ ÁN\nThời gian: 08:30 ngày 25/12/2026.\nĐịa điểm: Hội trường A.",
            "Tín hiệu tiêu đề ở dòng 1-2, thời gian ở dòng 3"
        ),
        (
            "CROSS-02",
            "Kính gửi các bạn sinh viên.\nLịch thi kết thúc học phần môn Học máy.\nThứ Sáu tuần tới lúc 14h00 tại phòng P301.\nYêu cầu mang theo thẻ sinh viên.",
            "Tín hiệu rải rác qua 4 dòng"
        ),
        (
            "CROSS-03",
            "Do giảng viên có việc đột xuất.\nBuổi hội thảo chuyên đề tạm ngưng ngày 12/12/2026.\nSẽ mở lại sau khi có thông báo mới.",
            "Tín hiệu dời lịch rải rác kèm lý do"
        ),
    ]
    for cid, text, desc in cross_cases:
        res = score_and_decide(text, nb)
        passed = (res["action"] == "FORWARD")
        test_results.append({
            "test_id": cid,
            "category": "2_cross_sentence_signals",
            "description": desc,
            "input_preview": text.replace("\n", " "),
            "action": res["action"],
            "decision": res["decision"],
            "confidence": res["confidence"],
            "reason": res["reason"],
            "passed": passed,
        })
        print(f"[{'PASS' if passed else 'FAIL'}] {cid} ({desc}): action={res['action']}, dec={res['decision']}")

    # ------------------------------------------------------------
    # 3. Văn bản ngắn (short text, ít câu, fail-open)
    # ------------------------------------------------------------
    short_cases = [
        ("SHORT-01", "Hạn nộp bài 15h chiều nay.", "1 câu duy nhất có lịch"),
        ("SHORT-02", "Xem tài liệu hướng dẫn tại cổng thông tin.", "1 câu không lịch (< min_scored 2/3)"),
        ("SHORT-03", "Học phí kỳ 1. Cổng mở từ hôm nay.", "2 câu ngắn, có lịch"),
        ("SHORT-04", "Xin chào các bạn.", "1 câu ngắn (< min_scored)"),
    ]
    for cid, text, desc in short_cases:
        res = score_and_decide(text, nb)
        # All short cases must FORWARD (either because has_event or fail-open under min_scored!)
        passed = (res["action"] == "FORWARD")
        test_results.append({
            "test_id": cid,
            "category": "3_short_text_fail_open",
            "description": desc,
            "input_preview": text,
            "action": res["action"],
            "decision": res["decision"],
            "confidence": res["confidence"],
            "reason": res["reason"],
            "passed": passed,
        })
        print(f"[{'PASS' if passed else 'FAIL'}] {cid} ({desc}): action={res['action']}, dec={res['decision']}")

    # ------------------------------------------------------------
    # 4. Lỗi phân tích, dính chữ, HTML table noise
    # ------------------------------------------------------------
    noisy_cases = [
        (
            "NOISE-01",
            "ThứSáu09:00HọpchiđoànPhòng201. Vui lòng tham dự đông đủ.",
            "Dính chữ do Readability bóc tách td/th thiếu khoảng trắng"
        ),
        (
            "NOISE-02",
            "&nbsp;&nbsp;LỊCH TRÌNH WORKSHOP&nbsp;&nbsp;<br/>Thời gian: 14h - 17h ngày 18-12-2026.<br/>Đăng ký tại link.",
            "Mã HTML thô chưa khử sạch thẻ br và nbsp"
        ),
        (
            "NOISE-03",
            "Môn học: Xử lý ngôn ngữ tự nhiên | Lớp: CNTT1 | Tiết: 1-3 | Phòng: 305-A1 | Giảng viên: TS. Nguyễn Quang Trung | Ngày thi: 28/12/2026 07:30",
            "Bảng điểm danh / lịch thi phân cách bằng dấu gạch đứng"
        ),
    ]
    for cid, text, desc in noisy_cases:
        res = score_and_decide(text, nb)
        passed = (res["action"] == "FORWARD")
        test_results.append({
            "test_id": cid,
            "category": "4_parser_noise_and_mangled_text",
            "description": desc,
            "input_preview": text[:80],
            "action": res["action"],
            "decision": res["decision"],
            "confidence": res["confidence"],
            "reason": res["reason"],
            "passed": passed,
        })
        print(f"[{'PASS' if passed else 'FAIL'}] {cid} ({desc}): action={res['action']}, dec={res['decision']}")

    # ------------------------------------------------------------
    # 5. Cửa sổ thiếu kết quả / rỗng (empty windows / social-only)
    # ------------------------------------------------------------
    empty_cases = [
        ("EMPTY-01", "", "Chuỗi rỗng hoàn toàn"),
        ("EMPTY-02", "   \n\n\t   \n  ", "Khoảng trắng và xuống dòng"),
        (
            "EMPTY-03",
            "Kính gửi thầy cô và các bạn đồng nghiệp.\nEm xin kính chúc thầy cô một ngày làm việc thật nhiều năng lượng và hiệu quả ạ!\nTrân trọng cảm ơn.",
            "Toàn bộ câu là câu xã giao, social-skipped 100%"
        ),
    ]
    for cid, text, desc in empty_cases:
        res = score_and_decide(text, nb)
        passed = (res["action"] == "FORWARD")  # Must fail open!
        test_results.append({
            "test_id": cid,
            "category": "5_empty_and_courtesy_windows",
            "description": desc,
            "input_preview": text.strip()[:60] if text.strip() else "<EMPTY>",
            "action": res["action"],
            "decision": res["decision"],
            "confidence": res["confidence"],
            "reason": res["reason"],
            "passed": passed,
        })
        print(f"[{'PASS' if passed else 'FAIL'}] {cid} ({desc}): action={res['action']}, dec={res['decision']}")

    # Write test report
    total = len(test_results)
    passed_cnt = sum(1 for t in test_results if t["passed"])
    failed_cnt = total - passed_cnt

    summary = {
        "suite_name": "C2 Boundary and Stress Test Suite",
        "timestamp": "2026-11-30T01:50:00+07:00",
        "total_tests": total,
        "passed": passed_cnt,
        "failed": failed_cnt,
        "all_passed": (failed_cnt == 0),
        "results": test_results,
    }

    report_path = OUT_DIR / "c_a_stress_test_report.json"
    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(summary, f, indent=2, ensure_ascii=False)

    df_res = pd.DataFrame(test_results)
    df_res.to_csv(OUT_DIR / "c_a_stress_test_results.csv", index=False, encoding="utf-8-sig")

    print("\n============================================================")
    print(f"SUMMARY: {passed_cnt}/{total} tests PASSED ({'100% OK' if failed_cnt == 0 else 'FAILURES DETECTED'})")
    print(f"Results written to: {report_path}")
    print("============================================================")


if __name__ == "__main__":
    run_tests()
