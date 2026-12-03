import json
import os
import sys
from pathlib import Path

# Add project root and handover_api_code to sys.path
BASE_DIR = Path(__file__).resolve().parent.parent
API_DIR = BASE_DIR / "ml_hasevent_filter" / "handover_api_code"
sys.path.insert(0, str(API_DIR))

from fastapi import HTTPException
import app
from app import (
    AnalyzeRequest,
    analyze,
    health_check,
    la_cau_xa_giao,
    tach_cau_tieng_viet,
    validate_checkpoint_config,
)

print("=" * 70)
print("KIỂM THỬ ĐỘC LẬP TẦNG PYTHON API — EVENTAID ĐỢT A (BỔ SUNG QA AUDIT)")
print("=" * 70)

test_results = []

def record(test_id, name, passed, detail=""):
    test_results.append({
        "id": test_id,
        "name": name,
        "passed": passed,
        "detail": detail
    })
    status = "PASS" if passed else "FAIL"
    print(f"[{status}] {test_id}: {name}")
    if detail:
        print(f"       Detail: {detail}")

# =========================================================================
# NHÓM 1: Xác thực checkpoint, từ chối fallback & cấu hình 3 lớp (Yêu cầu QA 1 & 2)
# =========================================================================

# TC-PY-01: Cấu hình chuẩn 2 lớp Schedule Gate
cfg_valid = {
    "id2label": {"0": "NO_SCHEDULE_CONTENT", "1": "HAS_SCHEDULE_CONTENT"}
}
ok_valid, msg_valid = validate_checkpoint_config(cfg_valid)
record(
    "TC-PY-01",
    "Chấp nhận cấu hình chuẩn 2 lớp Schedule Gate",
    ok_valid is True,
    f"ok={ok_valid}, msg='{msg_valid}'"
)

# TC-PY-02: Từ chối cấu hình TASK/NON_TASK cũ
cfg_old_task = {
    "id2label": {"0": "NON_TASK", "1": "TASK"}
}
ok_old, msg_old = validate_checkpoint_config(cfg_old_task)
record(
    "TC-PY-02",
    "Từ chối cấu hình mang nhãn TASK/NON_TASK cũ",
    ok_old is False and "sai nhãn" in msg_old,
    f"ok={ok_old}, msg='{msg_old}'"
)

# TC-PY-03: Từ chối cấu hình có lớp thứ ba (3 classes)
cfg_three_classes = {
    "id2label": {
        "0": "NO_SCHEDULE_CONTENT",
        "1": "HAS_SCHEDULE_CONTENT",
        "2": "EXTRA_CLASS"
    }
}
ok_three, msg_three = validate_checkpoint_config(cfg_three_classes)
record(
    "TC-PY-03",
    "Từ chối cấu hình có lớp thứ ba (3 classes)",
    ok_three is False and "đúng 2 lớp" in msg_three,
    f"ok={ok_three}, msg='{msg_three}'"
)

# TC-PY-04: Loại bỏ đường fallback ngầm về phobert_task_classifier_final
# Đọc mã nguồn app.py để kiểm tra không còn chuỗi fallback ngầm
with open(API_DIR / "app.py", "r", encoding="utf-8") as f:
    app_source = f.read()

has_fallback_code = "fallback_dir" in app_source or "phobert_task_classifier_final" in app_source
record(
    "TC-PY-04",
    "Loại bỏ hoàn toàn đường fallback ngầm về phobert_task_classifier_final trong app.py",
    has_fallback_code is False,
    f"phobert_task_classifier_final found in app.py: {has_fallback_code}"
)

# TC-PY-05: Khi mô hình không sẵn sàng, /health trả lỗi 503 và /analyze từ chối suy luận
orig_model_ready = app.model_ready
orig_error = app.model_error
try:
    app.model_ready = False
    app.model_error = "Checkpoint lỗi giả lập để kiểm thử"

    h_res = health_check()
    h_code = getattr(h_res, "status_code", None)
    h_body = json.loads(h_res.body.decode("utf-8")) if hasattr(h_res, "body") else h_res

    analyze_rejected = False
    try:
        analyze(AnalyzeRequest(text="Kiểm tra câu bất kỳ"))
    except HTTPException as e:
        analyze_rejected = (e.status_code == 503)

    record(
        "TC-PY-05",
        "Khi checkpoint lỗi: /health trả 503 và /analyze từ chối suy luận (HTTP 503)",
        h_code == 503 and h_body.get("status") == "error" and analyze_rejected,
        f"health_code={h_code}, health_status={h_body.get('status')}, analyze_rejected_503={analyze_rejected}"
    )
finally:
    app.model_ready = orig_model_ready
    app.model_error = orig_error

# =========================================================================
# NHÓM 2: Điểm giả lập ngay dưới 0.20 và đúng 0.20 (Yêu cầu QA 2)
# =========================================================================

# TC-PY-06: Điểm giả lập ngay dưới 0.20 (0.1999) => has_task = False, evidence = []
orig_predict = app.du_doan_xac_suat_task
try:
    app.du_doan_xac_suat_task = lambda cau: 0.1999
    res_under = analyze(AnalyzeRequest(text="Cuộc thảo luận diễn ra bình thường."))
    record(
        "TC-PY-06",
        "Điểm giả lập 0.1999 (< 0.20) không kích hoạt TASK (has_task=False, evidence=[])",
        res_under["has_task"] is False and len(res_under["evidence"]) == 0 and res_under["confidence"] == 0.8001,
        f"has_task={res_under['has_task']}, confidence={res_under['confidence']}, evidence_len={len(res_under['evidence'])}"
    )

    # TC-PY-07: Điểm giả lập đúng 0.2000 => has_task = True, sentence xuất hiện trong evidence
    app.du_doan_xac_suat_task = lambda cau: 0.2000
    res_exact = analyze(AnalyzeRequest(text="Cuộc thảo luận diễn ra lúc 14h."))
    record(
        "TC-PY-07",
        "Điểm giả lập 0.2000 (== 0.20) kích hoạt TASK (has_task=True, có trong evidence)",
        res_exact["has_task"] is True and len(res_exact["evidence"]) == 1 and res_exact["confidence"] == 0.2,
        f"has_task={res_exact['has_task']}, confidence={res_exact['confidence']}, evidence_len={len(res_exact['evidence'])}"
    )
finally:
    app.du_doan_xac_suat_task = orig_predict

# =========================================================================
# NHÓM 3: Kiểm thử suy luận trực tiếp trên trọng số thật (Live Checkpoint)
# =========================================================================

# TC-PY-08: /health với trọng số thật đang nạp
health = health_check()
record(
    "TC-PY-08",
    "Nạp checkpoint thật thành công, /health báo sẵn sàng (threshold=0.20, device=cpu)",
    health.get("status") == "ok" and health.get("threshold") == 0.20,
    f"model='{health.get('model')}', threshold={health.get('threshold')}"
)

# TC-PY-09: Kiểm tra id2label của file config.json thật trên đĩa
cfg_file = app.MODEL_DIR / "config.json"
with open(cfg_file, "r", encoding="utf-8") as f:
    real_cfg = json.load(f)
ok_real, msg_real = validate_checkpoint_config(real_cfg)
record(
    "TC-PY-09",
    "Xác thực config.json của checkpoint phục vụ: đúng 2 nhãn Schedule Gate",
    ok_real is True,
    f"id2label={real_cfg.get('id2label')}"
)

# TC-PY-10: Câu xã giao thuần túy
pure_courtesy = "Cảm ơn mọi người."
record(
    "TC-PY-10",
    "Phân biệt câu xã giao thuần túy (khớp độc lập, toàn câu)",
    la_cau_xa_giao(pure_courtesy) is True,
    f"'{pure_courtesy}' -> la_cau_xa_giao = {la_cau_xa_giao(pure_courtesy)}"
)

# TC-PY-11: Câu lịch trình có tiền tố cảm ơn
schedule_courtesy = "Cảm ơn mọi người, cuộc họp chuyển sang 14:00 thứ Sáu."
record(
    "TC-PY-11",
    "Không bỏ qua câu chứa lịch trình có tiền tố cảm ơn",
    la_cau_xa_giao(schedule_courtesy) is False,
    f"'{schedule_courtesy}' -> la_cau_xa_giao = {la_cau_xa_giao(schedule_courtesy)}"
)

# TC-PY-12: Gọi analyze với câu lịch có tiền tố cảm ơn
res_mixed = analyze(AnalyzeRequest(text=schedule_courtesy))
record(
    "TC-PY-12",
    "Câu chứa lịch trình được PhoBERT chấm điểm (scored_sentences=1) và xuất hiện trong evidence",
    res_mixed["scored_sentences"] == 1 and res_mixed["has_task"] is True,
    f"scored_sentences={res_mixed['scored_sentences']}, has_task={res_mixed['has_task']}, confidence={res_mixed['confidence']}"
)

# TC-PY-13: Đoạn văn thuần xã giao không tạo điểm âm giả 1.0
res_pure = analyze(AnalyzeRequest(text="Cảm ơn mọi người. Thanks."))
record(
    "TC-PY-13",
    "Đoạn văn chỉ có câu xã giao không tạo điểm âm giả 1.0, confidence = 0.0, scored_sentences = 0",
    res_pure["confidence"] == 0.0 and res_pure["scored_sentences"] == 0 and res_pure["total_sentences"] == 2,
    f"confidence={res_pure['confidence']}, scored_sentences={res_pure['scored_sentences']}, total_sentences={res_pure['total_sentences']}"
)

# TC-PY-14: Văn bản rỗng
res_empty = analyze(AnalyzeRequest(text="   \n  "))
record(
    "TC-PY-14",
    "Văn bản rỗng trả về confidence = 0.0, scored_sentences = 0",
    res_empty["confidence"] == 0.0 and res_empty["scored_sentences"] == 0 and res_empty["total_sentences"] == 0,
    f"confidence={res_empty['confidence']}, scored_sentences={res_empty['scored_sentences']}"
)

# TC-PY-15: Gộp điểm âm min(1 - p_schedule)
non_schedule_text = (
    "Bản cập nhật hiện đang được triển khai trên môi trường thử nghiệm theo quy trình hiện hành. "
    "Bản cập nhật hiện đang được triển khai trên môi trường thử nghiệm trong nhóm vận hành. "
    "Bản cập nhật hiện đang được triển khai trên môi trường thử nghiệm để bảo đảm chất lượng."
)
res_non_schedule = analyze(AnalyzeRequest(text=non_schedule_text))
record(
    "TC-PY-15",
    "Gộp điểm âm min(1 - p_schedule) trên các câu được chấm điểm (confidence >= 0.85, scored=3)",
    res_non_schedule["has_task"] is False and res_non_schedule["confidence"] >= 0.85 and res_non_schedule["scored_sentences"] == 3,
    f"confidence={res_non_schedule['confidence']}, scored={res_non_schedule['scored_sentences']}, total={res_non_schedule['total_sentences']}"
)

# =========================================================================
# TỔNG KẾT
# =========================================================================
print("=" * 70)
passed_count = sum(1 for r in test_results if r["passed"])
total_count = len(test_results)
print(f"KẾT QUẢ TẦNG PYTHON API: {passed_count}/{total_count} bài kiểm tra đạt (PASS)")
print("=" * 70)

# Save result JSON for audit evidence
out_file = BASE_DIR / "scratch" / "dot_a" / "test_logs" / "python_api_test_results.json"
out_file.parent.mkdir(parents=True, exist_ok=True)
with open(out_file, "w", encoding="utf-8") as f:
    json.dump({
        "passed": passed_count,
        "total": total_count,
        "tests": test_results
    }, f, ensure_ascii=False, indent=2)
print(f"Đã lưu kết quả tại: {out_file}")

if passed_count != total_count:
    sys.exit(1)
