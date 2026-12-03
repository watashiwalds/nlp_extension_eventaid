import csv
import hashlib
import json
import os
import re
import sys
from datetime import datetime, timezone, timedelta
from difflib import SequenceMatcher
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = Path(__file__).resolve().parent / "data"
REVIEW_DIR = Path(__file__).resolve().parent / "review"
CAPTURES_PATH = DATA_DIR / "m1_html_captures.json"

DATA_DIR.mkdir(parents=True, exist_ok=True)
REVIEW_DIR.mkdir(parents=True, exist_ok=True)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def normalize_for_dedup(text: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", text.lower())).strip()


def load_html_captures() -> dict:
    with open(CAPTURES_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def main():
    captures = load_html_captures()

    # ============================================================
    # 1. ĐỊNH NGHĨA 8 MẪU CÂU / MẨU (FRAGMENTS) - split = dev
    # ============================================================
    fragments = [
        {
            "fragment_id": "M1-F01",
            "doc_id": "",
            "group_id": "G-M1-01",
            "split": "dev",
            "exact_input": "Hội thảo Giáo dục trực tuyến toàn cầu GMC 2026 diễn ra từ ngày 02/11 đến 04/11/2026 tại cơ sở 144 Xuân Thủy, Cầu Giấy, Hà Nội.",
            "source": "adapted_public_web: vnu.edu.vn | 2026-11-29 (rút gọn từ tin hội thảo GMC 2026 công khai, kiểm thử dương dạng khoảng ngày không có HH:MM)",
            "label": "",  # Chờ 2 người rà M1 chốt
            "rationale": "",
            "scenario_tags": "positive;date_range_no_hhmm;public_web_adapted;conference_notice",
            "missing_context_detail": "",
            "ai_proposed_label": "HAS_SCHEDULE_CONTENT",
            "ai_proposed_rationale": "Thông báo sự kiện hội thảo gắn hoạt động cụ thể và khoảng ngày 02/11 đến 04/11/2026, không chứa HH:MM.",
        },
        {
            "fragment_id": "M1-F02",
            "doc_id": "M1-D01",
            "group_id": "G-M1-02",
            "split": "dev",
            "exact_input": "Nhớ rà soát lại phần phụ lục số liệu trước khi gửi bản cuối nhé.",
            "source": "constructed_anonymized_chat | 2026-11-29 (trích từ M1-D01, mục đích kiểm thử câu thành phần deadline phân tán)",
            "label": "",
            "rationale": "",
            "scenario_tags": "negative;task_without_time;scattered_component",
            "missing_context_detail": "",
            "ai_proposed_label": "NO_SCHEDULE_CONTENT",
            "ai_proposed_rationale": "Việc cần làm không kèm bất kỳ mốc ngày hay giờ nào khi đứng độc lập ở cấp câu.",
        },
        {
            "fragment_id": "M1-F03",
            "doc_id": "M1-D01",
            "group_id": "G-M1-02",
            "split": "dev",
            "exact_input": "Hạn cuối vào chiều mai.",
            "source": "constructed_anonymized_chat | 2026-11-29 (trích từ M1-D01, mục đích kiểm thử mảnh thời gian tương đối thiếu ngữ cảnh)",
            "label": "",
            "rationale": "",
            "scenario_tags": "needs_context;relative_time_fragment;scattered_component",
            "missing_context_detail": "Thiếu tên công việc/hoạt động cụ thể, thiếu ngày tham chiếu (hôm nay) và thiếu giờ cụ thể.",
            "ai_proposed_label": "NEEDS_CONTEXT",
            "ai_proposed_rationale": "Có tín hiệu hạn chót tương đối ('chiều mai') nhưng đứng riêng không rõ hạn cho việc gì và ngày tham chiếu nào.",
        },
        {
            "fragment_id": "M1-F04",
            "doc_id": "M1-D01",
            "group_id": "G-M1-02",
            "split": "dev",
            "exact_input": "Nộp qua cổng nộp bài trước 17:00.",
            "source": "constructed_anonymized_chat | 2026-11-29 (trích từ M1-D01, ca biên kiểm thử HH:MM nhưng thiếu ngày)",
            "label": "",
            "rationale": "",
            "scenario_tags": "needs_context;hhmm_missing_date;edge_case;scattered_component",
            "missing_context_detail": "Thiếu ngày nộp cụ thể và đối tượng bài cần nộp (ca biên cần hai người rà chốt).",
            "ai_proposed_label": "NEEDS_CONTEXT",
            "ai_proposed_rationale": "Có hành động và mốc giờ 17:00 nhưng đứng độc lập thiếu ngày nộp; cần rà chốt theo guideline.",
        },
        {
            "fragment_id": "M1-F05",
            "doc_id": "",
            "group_id": "G-M1-03",
            "split": "dev",
            "exact_input": "Thư viện Trung tâm ĐHQG TP.HCM mở cửa phục vụ tiêu chuẩn từ Thứ Hai đến Thứ Bảy khung 08:00 - 18:00, Chủ nhật và ngày lễ nghỉ.",
            "source": "adapted_public_web: vnulib.edu.vn | 2026-11-29 (rút gọn chuẩn hóa từ trang giờ phục vụ công khai, kiểm thử âm có HH:MM)",
            "label": "",
            "rationale": "",
            "scenario_tags": "negative_with_hhmm;service_hours;public_web_adapted",
            "missing_context_detail": "",
            "ai_proposed_label": "NO_SCHEDULE_CONTENT",
            "ai_proposed_rationale": "Giờ phục vụ chung cố định của thư viện, không phải sự kiện hay lịch hẹn cá nhân (âm có HH:MM).",
        },
        {
            "fragment_id": "M1-F06",
            "doc_id": "",
            "group_id": "G-M1-04",
            "split": "dev",
            "exact_input": "Sáng ngày 12/10/2026, lễ khai giảng khóa mới đã diễn ra thành công tốt đẹp lúc 08:00 tại hội trường lớn.",
            "source": "constructed_news_recap | 2026-11-29 (tự dựng, kiểm thử bài tường thuật sự kiện đã kết thúc có ngày giờ HH:MM)",
            "label": "",
            "rationale": "",
            "scenario_tags": "negative_with_hhmm;past_event_narrative",
            "missing_context_detail": "",
            "ai_proposed_label": "NO_SCHEDULE_CONTENT",
            "ai_proposed_rationale": "Tường thuật sự kiện đã diễn ra và kết thúc trong quá khứ ('đã diễn ra'), dù chứa ngày và 08:00.",
        },
        {
            "fragment_id": "M1-F07",
            "doc_id": "",
            "group_id": "G-M1-05",
            "split": "dev",
            "exact_input": "Ban tổ chức xin phép dời lịch họp sang sáng thứ Sáu nhé mọi người.",
            "source": "constructed_anonymized_chat | 2026-11-29 (tự dựng, kiểm thử dời lịch không gắn được lịch gốc)",
            "label": "",
            "rationale": "",
            "scenario_tags": "needs_context;reschedule_without_anchor",
            "missing_context_detail": "Không gắn được với cuộc họp gốc nào, thiếu ngày cụ thể của thứ Sáu và thiếu khung giờ buổi sáng.",
            "ai_proposed_label": "NEEDS_CONTEXT",
            "ai_proposed_rationale": "Có tín hiệu dời lịch sang sáng thứ Sáu nhưng thiếu lịch gốc và mốc ngày/giờ xác định.",
        },
        {
            "fragment_id": "M1-F08",
            "doc_id": "M1-D02",
            "group_id": "G-M1-06",
            "split": "dev",
            "exact_input": "Lịch bảo vệ thử nhóm NLP lúc 14:00 thứ Tư 02/12/2026 được chuyển sang 09:00 sáng hôm sau tại phòng 302.",
            "source": "constructed_anonymized_email | 2026-11-29 (trích từ M1-D02, kiểm thử đổi lịch có neo lịch gốc và mốc tương đối)",
            "label": "",
            "rationale": "",
            "scenario_tags": "positive;reschedule_with_anchor;relative_from_anchor",
            "missing_context_detail": "",
            "ai_proposed_label": "HAS_SCHEDULE_CONTENT",
            "ai_proposed_rationale": "Thông báo chuyển lịch gắn trực tiếp được với lịch gốc ('14:00 thứ Tư 02/12/2026') và xác định rõ mốc mới ('09:00 sáng hôm sau').",
        },
    ]

    # ============================================================
    # 2. ĐỊNH NGHĨA 7 MẪU TÀI LIỆU (DOCUMENTS) - split = dev
    # ============================================================
    d03_cap = captures["M1-D03"]
    d04_cap = captures["M1-D04"]

    documents = [
        {
            "doc_id": "M1-D01",
            "group_id": "G-M1-02",
            "split": "dev",
            "source_collected_date": "constructed_anonymized_chat | 2026-11-29",
            "raw_text": "Chào cả nhóm,\nNhớ rà soát lại phần phụ lục số liệu trước khi gửi bản cuối nhé.\nHạn cuối vào chiều mai.\nNộp qua cổng nộp bài trước 17:00.",
            "extension_text": "Chào cả nhóm,\nNhớ rà soát lại phần phụ lục số liệu trước khi gửi bản cuối nhé.\nHạn cuối vào chiều mai.\nNộp qua cổng nộp bài trước 17:00.",
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "M1-F02; M1-F03; M1-F04",
            "lost_structure_or_truncation": "Không mất cấu trúc (văn bản giữ nguyên ranh giới dòng).",
            "reference_date": "2026-11-29",
            "scenario_tags": "positive;scattered_deadline;cross_sentence;edge_case",
            "ai_proposed_raw_label": "HAS_SCHEDULE_CONTENT",
            "ai_proposed_extension_label": "HAS_SCHEDULE_CONTENT",
            "ai_proposed_rationale": "Từng câu rời là âm (M1-F02) hoặc thiếu ngữ cảnh (M1-F03, M1-F04), nhưng ghép toàn tài liệu kèm reference_date 2026-11-29 xác định rõ hạn nộp phụ lục bản cuối trước 17:00 chiều 30/11/2026.",
        },
        {
            "doc_id": "M1-D02",
            "group_id": "G-M1-06",
            "split": "dev",
            "source_collected_date": "constructed_anonymized_email | 2026-11-29",
            "raw_text": "Thân gửi các bạn thành viên,\nCảm ơn mọi người đã hoàn thành bản nháp đúng tiến độ. Hy vọng tuần này cả đội giữ vững phong độ nhé.\nLịch bảo vệ thử nhóm NLP lúc 14:00 thứ Tư 02/12/2026 được chuyển sang 09:00 sáng hôm sau tại phòng 302.\nMọi thắc mắc vui lòng phản hồi lại email này.\nTrân trọng.",
            "extension_text": "Thân gửi các bạn thành viên,\nCảm ơn mọi người đã hoàn thành bản nháp đúng tiến độ. Hy vọng tuần này cả đội giữ vững phong độ nhé.\nLịch bảo vệ thử nhóm NLP lúc 14:00 thứ Tư 02/12/2026 được chuyển sang 09:00 sáng hôm sau tại phòng 302.\nMọi thắc mắc vui lòng phản hồi lại email này.\nTrân trọng.",
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "M1-F08",
            "lost_structure_or_truncation": "Không mất cấu trúc.",
            "reference_date": "2026-11-29",
            "scenario_tags": "positive;reschedule_with_noise;courtesy_prefix",
            "ai_proposed_raw_label": "HAS_SCHEDULE_CONTENT",
            "ai_proposed_extension_label": "HAS_SCHEDULE_CONTENT",
            "ai_proposed_rationale": "Email chứa nhiễu xã giao đầu/cuối nhưng câu M1-F08 thông báo dời lịch gắn được lịch gốc và mốc mới cụ thể.",
        },
        {
            "doc_id": "M1-D03",
            "group_id": "G-M1-07",
            "split": "dev",
            "source_collected_date": "constructed_html_table | 2026-11-29",
            "raw_text": "Lịch thi kết thúc học phần Kỳ 2026.1\nSinh viên có mặt trước giờ thi 15 phút và mang theo thẻ sinh viên.\nHọc phần | Ngày thi | Giờ thi | Phòng\nXử lý ngôn ngữ tự nhiên | 18/12/2026 | 07:30 | D3-201\nHọc máy nâng cao | 21/12/2026 | 13:30 | C1-305",
            "extension_text": d03_cap["extensionText"],
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "Xử lý ngôn ngữ tự nhiên | 18/12/2026 | 07:30 | D3-201; Học máy nâng cao | 21/12/2026 | 13:30 | C1-305",
            "lost_structure_or_truncation": "Readability + textContent làm mất dấu ngăn cách cột bảng HTML, dính chuỗi ('Xử lý ngôn ngữ tự nhiên18/12/202607:30D3-201').",
            "reference_date": "2026-11-29",
            "scenario_tags": "positive;multi_line_table;extension_capture_degradation;multi_event",
            "ai_proposed_raw_label": "HAS_SCHEDULE_CONTENT",
            "ai_proposed_extension_label": "HAS_SCHEDULE_CONTENT",
            "ai_proposed_rationale": "Cả hai bản đều chứa lịch thi hai môn cụ thể ngày 18/12 và 21/12/2026; bản Extension bị dính chữ các ô bảng HTML (ca biên cần rà lỗi thu văn bản).",
        },
        {
            "doc_id": "M1-D04",
            "group_id": "G-M1-08",
            "split": "dev",
            "source_collected_date": "constructed_html_header_list | 2026-11-29",
            "raw_text": "LỊCH BẢO VỆ ĐỒ ÁN TỐT NGHIỆP NGÀY 10/12/2026\nCác nhóm sinh viên có mặt đúng khung giờ phân công tại phòng B1-204 để hội đồng kiểm tra máy và chạy thử demo trước khi trình bày:\n- 08:00 – Nhóm 01: Hệ thống gợi ý học tập\n- 09:30 – Nhóm 02: Trợ lý tóm tắt văn bản hành chính",
            "extension_text": d04_cap["extensionText"],
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "LỊCH BẢO VỆ ĐỒ ÁN TỐT NGHIỆP NGÀY 10/12/2026 (bị mất ở extension_text); 08:00 – Nhóm 01...; 09:30 – Nhóm 02...",
            "lost_structure_or_truncation": "Bước snapshotPage lọc bỏ thẻ <header> (NOISE_SELECTOR) nên extension_text mất hoàn toàn ngày 10/12/2026 và tiêu đề 'LỊCH BẢO VỆ ĐỒ ÁN', đồng thời dính các thẻ <li>.",
            "reference_date": "2026-11-29",
            "scenario_tags": "positive_raw;needs_context_extension;capture_loss_divergence;multi_line_list",
            "ai_proposed_raw_label": "HAS_SCHEDULE_CONTENT",
            "ai_proposed_extension_label": "NEEDS_CONTEXT",
            "ai_proposed_rationale": "Văn bản gốc có đủ tiêu đề lịch bảo vệ ngày 10/12/2026 -> HAS_SCHEDULE_CONTENT; bản Extension thu được bị cắt mất <header> chứa ngày -> chỉ còn giờ 08:00, 09:30 và tên nhóm nên thiếu ngày (NEEDS_CONTEXT).",
        },
        {
            "doc_id": "M1-D05",
            "group_id": "G-M1-09",
            "split": "dev",
            "source_collected_date": "adapted_public_web: vnulib.edu.vn + vnkgu.edu.vn | 2026-11-29",
            "raw_text": "THÔNG TIN GIỜ PHỤC VỤ VÀ QUY TRÌNH ĐĂNG KÝ THẺ THƯ VIỆN\n1. Giờ phục vụ:\n- Trụ sở chính: Thứ Hai đến Thứ Bảy từ 08:00 đến 18:00 (Chủ nhật và ngày lễ nghỉ).\n- Chi nhánh Ký túc xá: Thứ Hai đến Thứ Sáu từ 14:00 đến 21:00; cuối tuần từ 08:00 đến 16:00.\n2. Trình tự thực hiện:\nBước 1: Sinh viên điền thông tin trực tuyến trên cổng dịch vụ.\nBước 2: Mang thẻ sinh viên đến quầy tiếp nhận để đối chiếu và kích hoạt quyền mượn sách.",
            "extension_text": "THÔNG TIN GIỜ PHỤC VỤ VÀ QUY TRÌNH ĐĂNG KÝ THẺ THƯ VIỆN\n1. Giờ phục vụ:\n- Trụ sở chính: Thứ Hai đến Thứ Bảy từ 08:00 đến 18:00 (Chủ nhật và ngày lễ nghỉ).\n- Chi nhánh Ký túc xá: Thứ Hai đến Thứ Sáu từ 14:00 đến 21:00; cuối tuần từ 08:00 đến 16:00.\n2. Trình tự thực hiện:\nBước 1: Sinh viên điền thông tin trực tuyến trên cổng dịch vụ.\nBước 2: Mang thẻ sinh viên đến quầy tiếp nhận để đối chiếu và kích hoạt quyền mượn sách.",
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "",
            "lost_structure_or_truncation": "Không mất cấu trúc.",
            "reference_date": "2026-11-29",
            "scenario_tags": "negative_with_hhmm;service_hours;sequence_instructions;multi_line;public_web_adapted",
            "ai_proposed_raw_label": "NO_SCHEDULE_CONTENT",
            "ai_proposed_extension_label": "NO_SCHEDULE_CONTENT",
            "ai_proposed_rationale": "Tài liệu nhiều dòng chứa nhiều khung giờ HH:MM nhưng toàn bộ là giờ phục vụ cố định và hướng dẫn trình tự chung.",
        },
        {
            "doc_id": "M1-D06",
            "group_id": "G-M1-10",
            "split": "dev",
            "source_collected_date": "adapted_public_web: vnu.edu.vn (SIC 2026 bài tổng kết) | 2026-11-29",
            "raw_text": "TỔNG KẾT HỘI THẢO QUỐC TẾ SIC 2026\nNgày 06/11/2026, từ 08:30 đến 17:00, Trường Đại học Kinh tế – ĐHQGHN đã tổ chức thành công Hội thảo Quốc tế SIC 2026 với chủ đề Kinh doanh số trong kỷ nguyên AI tại phòng 801 nhà E4.\nChương trình được duy trì thường niên từ năm 2019 và thu hút hơn 200 lượt tham dự trực tiếp lẫn trực tuyến.\nToàn văn kỷ yếu và hình ảnh sự kiện đã được đăng tải trên cổng thông tin khoa để bạn đọc tham khảo.",
            "extension_text": "TỔNG KẾT HỘI THẢO QUỐC TẾ SIC 2026\nNgày 06/11/2026, từ 08:30 đến 17:00, Trường Đại học Kinh tế – ĐHQGHN đã tổ chức thành công Hội thảo Quốc tế SIC 2026 với chủ đề Kinh doanh số trong kỷ nguyên AI tại phòng 801 nhà E4.\nChương trình được duy trì thường niên từ năm 2019 và thu hút hơn 200 lượt tham dự trực tiếp lẫn trực tuyến.\nToàn văn kỷ yếu và hình ảnh sự kiện đã được đăng tải trên cổng thông tin khoa để bạn đọc tham khảo.",
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "",
            "lost_structure_or_truncation": "Không mất cấu trúc.",
            "reference_date": "2026-11-29",
            "scenario_tags": "negative_with_hhmm;past_event_narrative;historical_year_noise;public_web_adapted",
            "ai_proposed_raw_label": "NO_SCHEDULE_CONTENT",
            "ai_proposed_extension_label": "NO_SCHEDULE_CONTENT",
            "ai_proposed_rationale": "Bài tổng kết sự kiện đã diễn ra xong ('đã tổ chức thành công', 'đã được đăng tải') kèm năm lịch sử 2019 -> âm theo guideline.",
        },
        {
            "doc_id": "M1-D07",
            "group_id": "G-M1-11",
            "split": "dev",
            "source_collected_date": "constructed_anonymized_chat | 2026-11-29",
            "raw_text": "Thông báo gửi thành viên ban tổ chức:\nBuổi tổng duyệt chương trình xin phép dời sang thứ Sáu nhé.\nĐịa điểm phòng đa năng vẫn giữ nguyên, giờ bắt đầu cụ thể và ngày chính thức trưởng ban sẽ chốt lại sau.",
            "extension_text": "Thông báo gửi thành viên ban tổ chức:\nBuổi tổng duyệt chương trình xin phép dời sang thứ Sáu nhé.\nĐịa điểm phòng đa năng vẫn giữ nguyên, giờ bắt đầu cụ thể và ngày chính thức trưởng ban sẽ chốt lại sau.",
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "Buổi tổng duyệt chương trình xin phép dời sang thứ Sáu nhé.; giờ bắt đầu cụ thể và ngày chính thức trưởng ban sẽ chốt lại sau.",
            "lost_structure_or_truncation": "Không mất cấu trúc.",
            "reference_date": "",
            "scenario_tags": "needs_context_document;missing_date_time;ambiguous_reschedule;expected_forward",
            "ai_proposed_raw_label": "NEEDS_CONTEXT",
            "ai_proposed_extension_label": "NEEDS_CONTEXT",
            "ai_proposed_rationale": "Cả tài liệu vẫn thiếu ngày chính thức, thiếu giờ bắt đầu và không có lịch gốc cụ thể -> giữ NEEDS_CONTEXT (kỳ vọng FORWARD).",
        },
    ]

    # ============================================================
    # 3. KIỂM TRA TRÙNG LẶP VỚI SEED (400) VÀ WEB (60)
    # ============================================================
    seed_df = pd.read_excel(ROOT / "phobert_schedule_gate_dataset.xlsx", sheet_name="Dataset")
    web_df = pd.read_excel(ROOT / "phobert_public_web_candidates_all_reviewed.xlsx", sheet_name=0)

    existing_texts = []
    for t in seed_df["text"].dropna().astype(str):
        existing_texts.append(("seed", normalize_for_dedup(t), t))
    for t in web_df["text_anonymized"].dropna().astype(str):
        existing_texts.append(("web_eval_60", normalize_for_dedup(t), t))

    dedup_findings = []
    all_pilot_items = [
        ("fragment", f["fragment_id"], f["exact_input"]) for f in fragments
    ] + [
        ("document_raw", d["doc_id"], d["raw_text"]) for d in documents
    ]

    for kind, pid, text in all_pilot_items:
        norm_p = normalize_for_dedup(text)
        max_sim = 0.0
        best_match = None
        for src_name, norm_e, raw_e in existing_texts:
            if norm_p == norm_e:
                max_sim = 1.0
                best_match = (src_name, raw_e[:80])
                break
            sim = SequenceMatcher(None, norm_p, norm_e).ratio()
            if sim > max_sim:
                max_sim = sim
                best_match = (src_name, raw_e[:80])
        dedup_findings.append({
            "item_id": pid,
            "kind": kind,
            "max_similarity_vs_seed_or_web": round(max_sim, 4),
            "closest_source": best_match[0] if best_match else None,
            "exact_duplicate": max_sim >= 0.99,
            "near_duplicate_gt_080": max_sim >= 0.80,
        })

    # ============================================================
    # 4. KIỂM TRA TÍNH NHẤT QUÁN GROUP_ID & SPLIT
    # ============================================================
    doc_map = {d["doc_id"]: d for d in documents}
    consistency_errors = []
    for f in fragments:
        if f["doc_id"]:
            d = doc_map.get(f["doc_id"])
            if not d:
                consistency_errors.append(f"{f['fragment_id']}: doc_id {f['doc_id']} không tồn tại")
            else:
                if f["group_id"] != d["group_id"]:
                    consistency_errors.append(f"{f['fragment_id']}: lệch group_id với {f['doc_id']}")
                if f["split"] != d["split"]:
                    consistency_errors.append(f"{f['fragment_id']}: lệch split với {f['doc_id']}")

    assert not consistency_errors, f"Consistency errors: {consistency_errors}"
    assert len(fragments) + len(documents) == 15, "Total M1 pilot items must be 15"

    # ============================================================
    # 5. XUẤT 3 BẢNG DỮ LIỆU ĐỢT B (BẢNG 1, 2, 3)
    # ============================================================
    frag_path = DATA_DIR / "m1_pilot_fragments.csv"
    frag_fields = [
        "fragment_id", "doc_id", "group_id", "split", "exact_input",
        "source", "label", "rationale", "scenario_tags", "missing_context_detail",
        "ai_proposed_label", "ai_proposed_rationale",
    ]
    with open(frag_path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=frag_fields)
        w.writeheader()
        w.writerows(fragments)

    doc_path = DATA_DIR / "m1_pilot_documents.csv"
    doc_fields = [
        "doc_id", "group_id", "split", "source_collected_date",
        "raw_text", "extension_text", "raw_label", "extension_label",
        "evidence_fragments", "lost_structure_or_truncation", "reference_date",
        "scenario_tags", "ai_proposed_raw_label", "ai_proposed_extension_label", "ai_proposed_rationale",
    ]
    with open(doc_path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=doc_fields)
        w.writeheader()
        w.writerows(documents)

    runs_path = DATA_DIR / "m1_pilot_runs.csv"
    runs_fields = [
        "run_id", "item_id", "item_level", "method", "version", "threshold",
        "score", "raw_decision", "doc_action", "scoring_calls", "latency_ms", "error",
    ]
    with open(runs_path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=runs_fields)
        w.writeheader()
        # Trống hoàn toàn ở M1 để đảm bảo không lộ dự đoán trước khi 2 người rà độc lập.

    # ============================================================
    # 6. XUẤT PHIẾU GÁN NHÃN MÙ CHO HAI NGƯỜI RÀ (DƯƠNG & QA)
    # ============================================================
    blind_frag_path = REVIEW_DIR / "m1_blind_review_fragments.csv"
    blind_frag_fields = [
        "fragment_id", "doc_id", "group_id", "split", "exact_input", "source",
        "reviewer1_label", "reviewer1_missing_detail", "reviewer1_note",
        "reviewer2_label", "reviewer2_missing_detail", "reviewer2_note",
        "agreement", "final_label", "adjudication_reason",
    ]
    with open(blind_frag_path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=blind_frag_fields)
        w.writeheader()
        for item in fragments:
            w.writerow({
                "fragment_id": item["fragment_id"],
                "doc_id": item["doc_id"],
                "group_id": item["group_id"],
                "split": item["split"],
                "exact_input": item["exact_input"],
                "source": item["source"],
                "reviewer1_label": "",
                "reviewer1_missing_detail": "",
                "reviewer1_note": "",
                "reviewer2_label": "",
                "reviewer2_missing_detail": "",
                "reviewer2_note": "",
                "agreement": "",
                "final_label": "",
                "adjudication_reason": "",
            })

    blind_doc_path = REVIEW_DIR / "m1_blind_review_documents.csv"
    blind_doc_fields = [
        "doc_id", "group_id", "split", "source_collected_date", "reference_date",
        "raw_text", "extension_text", "lost_structure_or_truncation",
        "reviewer1_raw_label", "reviewer1_ext_label", "reviewer1_evidence", "reviewer1_note",
        "reviewer2_raw_label", "reviewer2_ext_label", "reviewer2_evidence", "reviewer2_note",
        "agreement", "final_raw_label", "final_ext_label", "adjudication_reason",
    ]
    with open(blind_doc_path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=blind_doc_fields)
        w.writeheader()
        for item in documents:
            w.writerow({
                "doc_id": item["doc_id"],
                "group_id": item["group_id"],
                "split": item["split"],
                "source_collected_date": item["source_collected_date"],
                "reference_date": item["reference_date"],
                "raw_text": item["raw_text"],
                "extension_text": item["extension_text"],
                "lost_structure_or_truncation": item["lost_structure_or_truncation"],
                "reviewer1_raw_label": "",
                "reviewer1_ext_label": "",
                "reviewer1_evidence": "",
                "reviewer1_note": "",
                "reviewer2_raw_label": "",
                "reviewer2_ext_label": "",
                "reviewer2_evidence": "",
                "reviewer2_note": "",
                "agreement": "",
                "final_raw_label": "",
                "final_ext_label": "",
                "adjudication_reason": "",
            })

    # ============================================================
    # 7. XUẤT MANIFEST M1 & CHECKSUM
    # ============================================================
    weights_path = ROOT / "ml_hasevent_filter/handover_api_code/models/phobert_schedule_classifier_final/model.safetensors"
    checkpoint30_dir = ROOT / "results_phobert/models/phobert_runs/checkpoint-30"
    ckpt30_files = list(checkpoint30_dir.iterdir()) if checkpoint30_dir.exists() else []

    manifest = {
        "milestone": "M1",
        "generated_at": datetime.now(timezone(timedelta(hours=7))).isoformat(),
        "status": "AWAITING_DUAL_HUMAN_REVIEW",
        "guideline_version": "v1.0-pilot",
        "counts": {
            "total_pilot_items": len(fragments) + len(documents),
            "fragments": len(fragments),
            "documents": len(documents),
            "runs_rows_at_m1": 0,
        },
        "dot_a_baseline_reference": {
            "git_head": "8674e52370b792a017b6bb681a66db828a3e6cd4",
            "serving_checkpoint_dir": "ml_hasevent_filter/handover_api_code/models/phobert_schedule_classifier_final",
            "serving_weights_sha256": sha256_file(weights_path),
            "checkpoint_30_status": "UNVERIFIED (directory exists on disk but contains 0 files)" if len(ckpt30_files) == 0 else "PRESENT",
            "api_threshold": 0.20,
            "extension_default_mode": "report",
            "extension_skip_confidence": 0.85,
            "extension_min_scored_sentences": 3,
        },
        "dedup_check": {
            "exact_duplicates": sum(1 for x in dedup_findings if x["exact_duplicate"]),
            "near_duplicates_ge_080": sum(1 for x in dedup_findings if x["near_duplicate_gt_080"]),
            "max_similarity_observed": max(x["max_similarity_vs_seed_or_web"] for x in dedup_findings),
            "details": dedup_findings,
        },
        "checksums": {
            "m1_pilot_fragments.csv": sha256_file(frag_path),
            "m1_pilot_documents.csv": sha256_file(doc_path),
            "m1_pilot_runs.csv": sha256_file(runs_path),
            "m1_blind_review_fragments.csv": sha256_file(blind_frag_path),
            "m1_blind_review_documents.csv": sha256_file(blind_doc_path),
            "LABELING_GUIDELINE_v1.md": sha256_file(Path(__file__).resolve().parent / "LABELING_GUIDELINE_v1.md"),
        },
    }

    manifest_path = DATA_DIR / "m1_manifest.json"
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print("M1 pilot build complete:")
    print(f"  Fragments: {len(fragments)} -> {frag_path}")
    print(f"  Documents: {len(documents)} -> {doc_path}")
    print(f"  Runs (empty): 0 -> {runs_path}")
    print(f"  Blind review sheets -> {REVIEW_DIR}")
    print(f"  Exact duplicates vs seed/web: {manifest['dedup_check']['exact_duplicates']}")
    print(f"  Near duplicates (>=0.80): {manifest['dedup_check']['near_duplicates_ge_080']} (max sim = {manifest['dedup_check']['max_similarity_observed']})")
    print(f"  Manifest -> {manifest_path}")


if __name__ == "__main__":
    main()
