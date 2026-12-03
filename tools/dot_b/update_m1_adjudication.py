import csv
import hashlib
import json
from datetime import datetime, timezone, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
REVIEW_DIR = BASE_DIR / "review"

METHOD_DESC = "Gemini hỗ trợ gán nhãn, GPT phản biện, PO quyết định nhãn cuối. Chưa sử dụng dự đoán PhoBERT để chọn nhãn."
TRANSCRIPT_EVIDENCE_NOTE = (
    "Biên bản tổng hợp kết quả 10 đầu vào (Gemini, GPT, PO_FINAL và căn cứ phân xử BLIND-DOC-01) "
    "đã được QA nghiệm thu và lưu đầy đủ; bản xuất log hội thoại nguyên văn riêng lẻ của từng phiên AI "
    "không lưu thành tệp rời."
)

MINUTES = [
    ("M1S-F01", "M1S-F01", "fragment", "HAS_SCHEDULE_CONTENT", "HAS_SCHEDULE_CONTENT", "HAS_SCHEDULE_CONTENT", "không phát sinh phân xử"),
    ("M1S-F02", "M1S-F02", "fragment", "NEEDS_CONTEXT", "NEEDS_CONTEXT", "NEEDS_CONTEXT", "không phát sinh phân xử"),
    ("M1S-F03", "M1S-F03", "fragment", "HAS_SCHEDULE_CONTENT", "HAS_SCHEDULE_CONTENT", "HAS_SCHEDULE_CONTENT", "không phát sinh phân xử"),
    ("M1S-F04", "M1S-F04", "fragment", "NEEDS_CONTEXT", "NEEDS_CONTEXT", "NEEDS_CONTEXT", "không phát sinh phân xử"),
    ("M1S-F05", "M1S-F05", "fragment", "NO_SCHEDULE_CONTENT", "NO_SCHEDULE_CONTENT", "NO_SCHEDULE_CONTENT", "không phát sinh phân xử"),
    ("M1S-F06", "M1S-F06", "fragment", "HAS_SCHEDULE_CONTENT", "HAS_SCHEDULE_CONTENT", "HAS_SCHEDULE_CONTENT", "không phát sinh phân xử"),
    (
        "BLIND-DOC-01",
        "M1S-D02",
        "extension_text",
        "NEEDS_CONTEXT",
        "HAS_SCHEDULE_CONTENT",
        "HAS_SCHEDULE_CONTENT",
        "Gemini đề xuất NEEDS_CONTEXT vì thiếu ngày áp dụng và mục đích cụ thể của việc truy cập. "
        "GPT đề xuất HAS_SCHEDULE_CONTENT vì văn bản gắn hoạt động truy cập cổng hệ thống với hai nhóm tài khoản sinh viên và khung giờ riêng của từng nhóm. "
        "PO chốt HAS_SCHEDULE_CONTENT: hoạt động, đối tượng và quan hệ với khung giờ đã đủ rõ để gán nhãn nội dung lịch; ngày áp dụng còn thiếu là điểm cần ghi nhận ở bước trích xuất (chưa đủ dữ kiện để tự động tạo lịch).",
    ),
    ("BLIND-DOC-02", "M1S-D01", "raw_text", "HAS_SCHEDULE_CONTENT", "HAS_SCHEDULE_CONTENT", "HAS_SCHEDULE_CONTENT", "không phát sinh phân xử"),
    ("BLIND-DOC-03", "M1S-D01", "extension_text", "HAS_SCHEDULE_CONTENT", "HAS_SCHEDULE_CONTENT", "HAS_SCHEDULE_CONTENT", "không phát sinh phân xử"),
    ("BLIND-DOC-04", "M1S-D02", "raw_text", "HAS_SCHEDULE_CONTENT", "HAS_SCHEDULE_CONTENT", "HAS_SCHEDULE_CONTENT", "không phát sinh phân xử"),
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def read_csv(path: Path) -> list[dict]:
    with open(path, "r", encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def write_csv(path: Path, fieldnames: list[str], rows: list[dict]):
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(rows)


def main():
    # Xác minh ánh xạ BLIND-DOC-01..04 với bảng key nội bộ
    key_rows = read_csv(DATA_DIR / "m1_blind_doc_key_INTERNAL_ONLY.csv")
    key_map = {r["blind_input_id"]: (r["doc_id"], r["version"]) for r in key_rows}
    for bid, target_id, ver, *_ in MINUTES:
        if bid.startswith("BLIND-DOC-"):
            assert key_map[bid] == (target_id, ver), f"Mapping mismatch for {bid}"

    # 1. Xuất bảng biên bản phân xử M1 (10 dòng) giữ cột người thật trống
    adj_rows = []
    for bid, target_id, ver, gem, gpt, po, note in MINUTES:
        adj_rows.append({
            "input_id": bid,
            "mapped_item_id": target_id,
            "mapped_version": ver,
            "gemini_label": gem,
            "gpt_label": gpt,
            "ai_agreement": "AGREE" if gem == gpt else "DISAGREE",
            "po_final_label": po,
            "po_adjudication_note": note,
            "human_reviewer1_label": "",
            "human_reviewer2_label": "",
            "human_review_status": "NOT_SUBMITTED_KEPT_BLANK",
            "review_method": METHOD_DESC,
        })
    write_csv(
        DATA_DIR / "m1_po_adjudication_record.csv",
        list(adj_rows[0].keys()),
        adj_rows,
    )

    # 2. Cập nhật m1_supplementary_fragments.csv giữ lịch sử + thêm 3 cột kết quả + cột người thật trống
    by_target = {(r["mapped_item_id"], r["mapped_version"]): r for r in adj_rows}
    supp_frags = read_csv(DATA_DIR / "m1_supplementary_fragments.csv")
    for r in supp_frags:
        m = by_target[(r["fragment_id"], "fragment")]
        r["gemini_label"] = m["gemini_label"]
        r["gpt_label"] = m["gpt_label"]
        r["po_final_label"] = m["po_final_label"]
        r["po_adjudication_note"] = m["po_adjudication_note"]
        r["human_reviewer1_label"] = ""
        r["human_reviewer2_label"] = ""
        r["review_method"] = METHOD_DESC
    write_csv(DATA_DIR / "m1_supplementary_fragments.csv", list(supp_frags[0].keys()), supp_frags)

    # 3. Cập nhật m1_supplementary_documents.csv ánh xạ đúng raw/ext
    supp_docs = read_csv(DATA_DIR / "m1_supplementary_documents.csv")
    for r in supp_docs:
        raw_m = by_target[(r["doc_id"], "raw_text")]
        ext_m = by_target[(r["doc_id"], "extension_text")]
        r["raw_gemini_label"] = raw_m["gemini_label"]
        r["raw_gpt_label"] = raw_m["gpt_label"]
        r["raw_po_final_label"] = raw_m["po_final_label"]
        r["raw_po_adjudication_note"] = raw_m["po_adjudication_note"]
        r["ext_gemini_label"] = ext_m["gemini_label"]
        r["ext_gpt_label"] = ext_m["gpt_label"]
        r["ext_po_final_label"] = ext_m["po_final_label"]
        r["ext_po_adjudication_note"] = ext_m["po_adjudication_note"]
        r["human_reviewer1_raw_label"] = ""
        r["human_reviewer1_ext_label"] = ""
        r["human_reviewer2_raw_label"] = ""
        r["human_reviewer2_ext_label"] = ""
        r["review_method"] = METHOD_DESC
    write_csv(DATA_DIR / "m1_supplementary_documents.csv", list(supp_docs[0].keys()), supp_docs)

    # 4. Cập nhật m1_manifest.json
    manifest_path = DATA_DIR / "m1_manifest.json"
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    manifest["milestone_status"] = "ACCEPTED_BY_QA (AI-assisted pilot + PO adjudication)"
    manifest["generated_at"] = datetime.now(timezone(timedelta(hours=7))).isoformat()
    manifest["review_verification_status"] = {
        "method": METHOD_DESC,
        "ai_agreement_rate": 0.90,
        "ai_agreement_count": "9/10",
        "adjudicated_count": 1,
        "open_disagreements": 0,
        "final_label_distribution_10_inputs": {
            "HAS_SCHEDULE_CONTENT": 7,
            "NO_SCHEDULE_CONTENT": 1,
            "NEEDS_CONTEXT": 2,
        },
        "human_blind_review_columns": "Kept blank where corresponding independent human review sheets were not submitted.",
        "transcript_evidence_note": TRANSCRIPT_EVIDENCE_NOTE,
    }
    manifest["checksums"]["tools/dot_b/data/m1_po_adjudication_record.csv"] = sha256_file(DATA_DIR / "m1_po_adjudication_record.csv")
    manifest["checksums"]["tools/dot_b/data/m1_supplementary_fragments.csv"] = sha256_file(DATA_DIR / "m1_supplementary_fragments.csv")
    manifest["checksums"]["tools/dot_b/data/m1_supplementary_documents.csv"] = sha256_file(DATA_DIR / "m1_supplementary_documents.csv")

    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print("M1 adjudication updated successfully:")
    print("  AI agreement: 9/10 (90%), Adjudicated: 1 (BLIND-DOC-01 -> M1S-D02 extension_text)")
    print("  Final labels (10 inputs): 7 HAS_SCHEDULE_CONTENT, 1 NO_SCHEDULE_CONTENT, 2 NEEDS_CONTEXT")


if __name__ == "__main__":
    main()
