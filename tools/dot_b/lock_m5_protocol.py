import hashlib
import inspect
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOT_B = ROOT / "tools/dot_b"
SCRATCH = ROOT / "scratch/dot_b"
SCRATCH.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(DOT_B))
sys.path.insert(0, str(ROOT / "ml_hasevent_filter/handover_api_code"))
import run_m4_dev_doc_eval as m4  # noqa: E402


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def main():
    locked_files = [
        "EventAid_M2_QA.zip",
        "tools/dot_b/m2_qa_accepted/SHA256SUMS",
        "tools/dot_b/m2_qa_accepted/01_LABELING_GUIDELINE_v1.1.md",
        "tools/dot_b/m2_qa_accepted/data_m2/m2_fragments.csv",
        "tools/dot_b/m2_qa_accepted/data_m2/m2_documents.csv",
        "phobert_schedule_gate_dataset.xlsx",
        "ml_hasevent_filter/handover_api_code/app.py",
        "ml_hasevent_filter/handover_api_code/model_config.json",
        "ml_hasevent_filter/handover_api_code/models/phobert_schedule_classifier_final/model.safetensors",
        "ml_hasevent_filter/handover_api_code/models/phobert_schedule_classifier_final/config.json",
        "tools/dot_b/run_m3_dev_benchmark.py",
        "tools/dot_b/run_m4_dev_doc_eval.py",
        "tools/dot_b/test_b0_parity.py",
        "tools/dot_b/run_m5_test_final_eval.py",
    ]
    file_hashes = {rel: sha256_file(ROOT / rel) for rel in locked_files}

    b1_spec_text = "\n".join([
        f"RE_B1_TIME_DATE={m4.RE_B1_TIME_DATE.pattern}",
        f"RE_B1_ACTION_EVENT={m4.RE_B1_ACTION_EVENT.pattern}",
        f"RE_B1_RESCHEDULE={m4.RE_B1_RESCHEDULE.pattern}",
        f"RE_B1_SERVICE_RECURRING={m4.RE_B1_SERVICE_RECURRING.pattern}",
        f"RE_B1_SPECIFIC_CHANGE={m4.RE_B1_SPECIFIC_CHANGE.pattern}",
        f"RE_B1_PAST={m4.RE_B1_PAST.pattern}",
        f"RE_B1_FUTURE_OVERRIDE={m4.RE_B1_FUTURE_OVERRIDE.pattern}",
        f"RE_B1_DOC_ISSUE={m4.RE_B1_DOC_ISSUE.pattern}",
        inspect.getsource(m4.b1_cross_line_rescue_check),
    ])
    b1_hash = hashlib.sha256(b1_spec_text.encode("utf-8")).hexdigest()

    tz_vn = timezone(timedelta(hours=7))
    lock_obj = {
        "locked_at": datetime.now(tz_vn).isoformat(),
        "status": "LOCKED_BEFORE_TEST_FINAL_OPEN",
        "locked_config": {
            "threshold": 0.20,
            "skip_confidence": 0.85,
            "min_sentences_to_skip": 3,
            "window_chars": 4000,
            "rounding_decimals": 4,
            "document_models": ["OFF_OFFLINE", "B0", "B1"],
            "b1_scope": "ONLY re-evaluates documents where B0 decides SKIP",
            "b2_enabled": False,
            "threshold_sweep_enabled": False,
            "primary_doc_input": "extension_text",
            "secondary_capture_analysis_input": "raw_text",
            "fragment_models": [
                "phobert_t020",
                "tfidf_nb",
                "tfidf_logreg",
                "tfidf_linearsvm",
                "rule_vi_temporal",
                "diag_hhmm_only (diagnostic_only)",
            ],
            "seed": 42,
            "production_code_and_weights_frozen": True,
        },
        "file_hashes": file_hashes,
        "b1_rule_spec_sha256": b1_hash,
        "b1_rule_patterns": {
            "RE_B1_TIME_DATE": m4.RE_B1_TIME_DATE.pattern,
            "RE_B1_ACTION_EVENT": m4.RE_B1_ACTION_EVENT.pattern,
            "RE_B1_RESCHEDULE": m4.RE_B1_RESCHEDULE.pattern,
            "RE_B1_SERVICE_RECURRING": m4.RE_B1_SERVICE_RECURRING.pattern,
            "RE_B1_SPECIFIC_CHANGE": m4.RE_B1_SPECIFIC_CHANGE.pattern,
            "RE_B1_PAST": m4.RE_B1_PAST.pattern,
            "RE_B1_FUTURE_OVERRIDE": m4.RE_B1_FUTURE_OVERRIDE.pattern,
            "RE_B1_DOC_ISSUE": m4.RE_B1_DOC_ISSUE.pattern,
        },
    }

    lock_json_path = DOT_B / "M5_PROTOCOL_LOCK.json"
    lock_json_path.write_text(json.dumps(lock_obj, ensure_ascii=False, indent=2), encoding="utf-8")

    # Also write human-readable lock record BEFORE test_final runs
    lines = [
        "# HỒ SƠ KHÓA GIAO THỨC THỰC NGHIỆM TRƯỚC KHI MỞ `test_final` — EVENTAID ĐỢT B v1.0",
        "",
        f"**Thời điểm khóa:** {lock_obj['locked_at']}",
        f"**Trạng thái:** `{lock_obj['status']}`",
        "",
        "## 1. Cấu Hình Khóa Cố Định",
        "- Cấp tài liệu (`60` tài liệu `test_final`): so sánh **`OFF-OFFLINE`**, **`B0`** (`threshold = 0.20`, `skipConfidence = 0.85`, `minSentencesToSkip = 3`, `windowChars = 4000`, đồng bộ làm tròn `round(..., 4)` theo API Đợt A), và **`B1`** (`B0` + hậu kiểm liên câu/dòng **chỉ trên tài liệu B0 định SKIP**, kèm rào giờ phục vụ định kỳ, tường thuật quá khứ và ngày ban hành).",
        "- **Bỏ `B2` và dừng khảo sát ngưỡng.**",
        "- **Đo chính bằng `extension_text`**; giữ riêng kết quả trên **`raw_text`** cho phân tích lỗi thu văn bản.",
        "- Cấp câu/mẩu (`80` mẩu `test_final`): giữ nguyên 5 baseline đã chốt ở M3 (`phobert_t020`, `tfidf_nb`, `tfidf_logreg`, `tfidf_linearsvm`, `rule_vi_temporal`) + 1 phép chẩn đoán riêng (`diag_hhmm_only`), train từ `240` mẫu `train` gốc (`seed = 42`).",
        "",
        "## 2. Hash Dữ Liệu, Checkpoint & Script Đã Khóa (`SHA-256`)",
        "",
        "| Thành phần khóa | SHA-256 |",
        "|---|---|",
    ]
    for k, v in file_hashes.items():
        lines.append(f"| `{k}` | `{v}` |")
    lines.append(f"| `B1 rules spec (regex + b1_cross_line_rescue_check)` | `{b1_hash}` |")
    lines.append("")
    lines.append("## 3. Định Nghĩa Luật B1 Đã Khóa")
    for k, pat in lock_obj["b1_rule_patterns"].items():
        lines.append(f"- `{k}`: `{pat}`")
    lines.append("- Điều kiện cứu: chỉ chạy khi `B0 == SKIP`; kiểm tra cửa sổ trượt 3 dòng/câu liên tiếp hoặc toàn văn ngắn `<= 8` đơn vị chứa đồng thời tín hiệu thời gian + hành động/đổi lịch, và **chặn hoàn toàn** nếu khớp rào âm `service_hours` / `past_narrative` / `doc_issue`.")

    (SCRATCH / "M5_PROTOCOL_LOCK.md").write_text("\n".join(lines), encoding="utf-8")
    print(f"Protocol locked -> {lock_json_path} (sha256={sha256_file(lock_json_path)})")


if __name__ == "__main__":
    main()
