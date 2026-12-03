import csv
import hashlib
import json
import re
from datetime import datetime, timezone, timedelta
from difflib import SequenceMatcher
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
REVIEW_DIR = BASE_DIR / "review"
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
    # 1. BỘ 15 MẪU GỐC M1 (MINH HỌA & TRUY VẾT LỊCH SỬ v1.0 -> v1.1)
    # ============================================================
    orig_fragments = [
        {
            "fragment_id": "M1-F01",
            "doc_id": "",
            "group_id": "G-M1-01",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "exact_input": "Hội thảo Giáo dục trực tuyến toàn cầu GMC 2026 diễn ra từ ngày 02/11 đến 04/11/2026 tại cơ sở 144 Xuân Thủy, Cầu Giấy, Hà Nội.",
            "source": "vnu.edu.vn (Hội thảo GMC 2026 công khai, thu 2026-11-29)",
            "modification_level": "rut_gon",
            "modification_note": "Rút gọn thông tin chính (tên sự kiện, khoảng ngày 02/11–04/11/2026, địa điểm) từ thông báo hội thảo GMC 2026 công khai trên vnu.edu.vn thành một câu đơn dương không chứa HH:MM.",
            "label": "",
            "rationale": "",
            "scenario_tags": "positive;date_range_no_hhmm;conference_notice",
            "missing_context_detail": "",
            "v1_0_proposed_label": "HAS_SCHEDULE_CONTENT",
            "v1_1_proposed_label": "HAS_SCHEDULE_CONTENT",
            "proposal_change_note": "Không đổi giữa v1.0 và v1.1.",
        },
        {
            "fragment_id": "M1-F02",
            "doc_id": "M1-D01",
            "group_id": "G-M1-02",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "exact_input": "Nhớ rà soát lại phần phụ lục số liệu trước khi gửi bản cuối nhé.",
            "source": "tự dựng (thành phần trích từ M1-D01, 2026-11-29)",
            "modification_level": "tu_dung",
            "modification_note": "Câu tự dựng mô phỏng tin nhắn nhắc việc không có mốc thời gian khi đứng độc lập.",
            "label": "",
            "rationale": "",
            "scenario_tags": "negative;task_without_time;scattered_component",
            "missing_context_detail": "",
            "v1_0_proposed_label": "NO_SCHEDULE_CONTENT",
            "v1_1_proposed_label": "NO_SCHEDULE_CONTENT",
            "proposal_change_note": "Không đổi giữa v1.0 và v1.1.",
        },
        {
            "fragment_id": "M1-F03",
            "doc_id": "M1-D01",
            "group_id": "G-M1-02",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "exact_input": "Hạn cuối vào chiều mai.",
            "source": "tự dựng (thành phần trích từ M1-D01, 2026-11-29)",
            "modification_level": "tu_dung",
            "modification_note": "Mẩu tự dựng chứa thời gian tương đối thiếu hoạt động.",
            "label": "",
            "rationale": "",
            "scenario_tags": "needs_context;relative_time_fragment;scattered_component",
            "missing_context_detail": "Thiếu hoạt động cụ thể, thiếu ngày tham chiếu và giờ cụ thể.",
            "v1_0_proposed_label": "NEEDS_CONTEXT",
            "v1_1_proposed_label": "NEEDS_CONTEXT",
            "proposal_change_note": "Không đổi giữa v1.0 và v1.1.",
        },
        {
            "fragment_id": "M1-F04",
            "doc_id": "M1-D01",
            "group_id": "G-M1-02",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "exact_input": "Nộp qua cổng nộp bài trước 17:00.",
            "source": "tự dựng (thành phần trích từ M1-D01, 2026-11-29)",
            "modification_level": "tu_dung",
            "modification_note": "Mẩu tự dựng kiểm thử hành động nộp bài gắn hạn giờ 17:00 nhưng thiếu ngày.",
            "label": "",
            "rationale": "",
            "scenario_tags": "positive;action_hhmm_missing_date;q1_guideline_update;scattered_component",
            "missing_context_detail": "missing_date_in_deadline (thiếu ngày nộp ở thuộc tính deadline theo Q1 v1.1)",
            "v1_0_proposed_label": "NEEDS_CONTEXT",
            "v1_1_proposed_label": "HAS_SCHEDULE_CONTENT",
            "proposal_change_note": "Đổi theo Q1 v1.1 (Dương duyệt): gắn hành động nộp bài với hạn 17:00 là HAS_SCHEDULE_CONTENT ở cấp mẩu, ghi thiếu ngày ở thuộc tính deadline.",
        },
        {
            "fragment_id": "M1-F05",
            "doc_id": "",
            "group_id": "G-M1-03",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "exact_input": "Thư viện Trung tâm ĐHQG TP.HCM mở cửa phục vụ tiêu chuẩn từ Thứ Hai đến Thứ Bảy khung 08:00 - 18:00, Chủ nhật và ngày lễ nghỉ.",
            "source": "vnulib.edu.vn (Giờ phục vụ Thư viện Trung tâm ĐHQG TP.HCM, thu 2026-11-29)",
            "modification_level": "rut_gon",
            "modification_note": "Rút gọn câu giờ phục vụ tiêu chuẩn từ trang công khai vnulib.edu.vn (chuẩn hóa 8h00 - 18h00 thành 08:00 - 18:00).",
            "label": "",
            "rationale": "",
            "scenario_tags": "negative_with_hhmm;service_hours;q4_guideline",
            "missing_context_detail": "",
            "v1_0_proposed_label": "NO_SCHEDULE_CONTENT",
            "v1_1_proposed_label": "NO_SCHEDULE_CONTENT",
            "proposal_change_note": "Không đổi; khớp Q4 v1.1 (giờ phục vụ định kỳ là âm).",
        },
        {
            "fragment_id": "M1-F06",
            "doc_id": "",
            "group_id": "G-M1-04",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "exact_input": "Sáng ngày 12/10/2026, lễ khai giảng khóa mới đã diễn ra thành công tốt đẹp lúc 08:00 tại hội trường lớn.",
            "source": "tự dựng (2026-11-29)",
            "modification_level": "tu_dung",
            "modification_note": "Câu tự dựng mô phỏng bản tin tường thuật sự kiện đã kết thúc trong quá khứ có kèm ngày và HH:MM.",
            "label": "",
            "rationale": "",
            "scenario_tags": "negative_with_hhmm;past_event_narrative",
            "missing_context_detail": "",
            "v1_0_proposed_label": "NO_SCHEDULE_CONTENT",
            "v1_1_proposed_label": "NO_SCHEDULE_CONTENT",
            "proposal_change_note": "Không đổi giữa v1.0 và v1.1.",
        },
        {
            "fragment_id": "M1-F07",
            "doc_id": "",
            "group_id": "G-M1-05",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "exact_input": "Ban tổ chức xin phép dời lịch họp sang sáng thứ Sáu nhé mọi người.",
            "source": "tự dựng (2026-11-29)",
            "modification_level": "tu_dung",
            "modification_note": "Câu tự dựng kiểm thử quy tắc đổi lịch không nêu thời điểm cũ.",
            "label": "",
            "rationale": "",
            "scenario_tags": "positive;reschedule_without_old_time;reschedule_rule_update",
            "missing_context_detail": "Thiếu giờ cụ thể sáng thứ Sáu và không nêu giờ cũ, nhưng đã xác định lịch họp của Ban tổ chức được cập nhật dời lịch.",
            "v1_0_proposed_label": "NEEDS_CONTEXT",
            "v1_1_proposed_label": "HAS_SCHEDULE_CONTENT",
            "proposal_change_note": "Đổi theo quy tắc Đổi lịch v1.1 (Dương duyệt): Không yêu cầu thời điểm cũ; 'dời lịch họp [của Ban tổ chức] sang sáng thứ Sáu' xác định được lịch đang đổi và là thông báo cập nhật -> dương.",
        },
        {
            "fragment_id": "M1-F08",
            "doc_id": "M1-D02",
            "group_id": "G-M1-06",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "exact_input": "Lịch bảo vệ thử nhóm NLP lúc 14:00 thứ Tư 02/12/2026 được chuyển sang 09:00 sáng hôm sau tại phòng 302.",
            "source": "tự dựng (thành phần trích từ M1-D02, 2026-11-29)",
            "modification_level": "tu_dung",
            "modification_note": "Câu tự dựng đổi lịch có đủ mốc cũ, sự kiện và mốc mới tương đối.",
            "label": "",
            "rationale": "",
            "scenario_tags": "positive;reschedule_with_anchor;relative_from_anchor",
            "missing_context_detail": "",
            "v1_0_proposed_label": "HAS_SCHEDULE_CONTENT",
            "v1_1_proposed_label": "HAS_SCHEDULE_CONTENT",
            "proposal_change_note": "Không đổi giữa v1.0 và v1.1.",
        },
    ]

    d03_cap = captures["M1-D03"]
    d04_cap = captures["M1-D04"]

    orig_documents = [
        {
            "doc_id": "M1-D01",
            "group_id": "G-M1-02",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "source_collected_date": "tự dựng (mô phỏng tin nhắn nhóm ẩn danh) | 2026-11-29",
            "modification_level": "tu_dung",
            "modification_note": "Tài liệu tự dựng ghép từ M1-F02, M1-F03, M1-F04 để kiểm thử deadline phân tán liên câu.",
            "raw_text": "Chào cả nhóm,\nNhớ rà soát lại phần phụ lục số liệu trước khi gửi bản cuối nhé.\nHạn cuối vào chiều mai.\nNộp qua cổng nộp bài trước 17:00.",
            "extension_text": "Chào cả nhóm,\nNhớ rà soát lại phần phụ lục số liệu trước khi gửi bản cuối nhé.\nHạn cuối vào chiều mai.\nNộp qua cổng nộp bài trước 17:00.",
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "M1-F02; M1-F03; M1-F04",
            "lost_structure_or_truncation": "Không mất cấu trúc (văn bản giữ nguyên ranh giới dòng).",
            "reference_date": "2026-11-29",
            "scenario_tags": "positive;scattered_deadline;cross_sentence",
            "v1_0_proposed_raw_label": "HAS_SCHEDULE_CONTENT",
            "v1_0_proposed_ext_label": "HAS_SCHEDULE_CONTENT",
            "v1_1_proposed_raw_label": "HAS_SCHEDULE_CONTENT",
            "v1_1_proposed_ext_label": "HAS_SCHEDULE_CONTENT",
            "proposal_change_note": "Không đổi ở cấp tài liệu (ghép toàn văn xác định hạn 17:00 ngày 30/11/2026).",
        },
        {
            "doc_id": "M1-D02",
            "group_id": "G-M1-06",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "source_collected_date": "tự dựng (mô phỏng email nội bộ) | 2026-11-29",
            "modification_level": "tu_dung",
            "modification_note": "Email tự dựng chứa lời chào, khen ngợi xã giao và một câu đổi lịch (M1-F08).",
            "raw_text": "Thân gửi các bạn thành viên,\nCảm ơn mọi người đã hoàn thành bản nháp đúng tiến độ. Hy vọng tuần này cả đội giữ vững phong độ nhé.\nLịch bảo vệ thử nhóm NLP lúc 14:00 thứ Tư 02/12/2026 được chuyển sang 09:00 sáng hôm sau tại phòng 302.\nMọi thắc mắc vui lòng phản hồi lại email này.\nTrân trọng.",
            "extension_text": "Thân gửi các bạn thành viên,\nCảm ơn mọi người đã hoàn thành bản nháp đúng tiến độ. Hy vọng tuần này cả đội giữ vững phong độ nhé.\nLịch bảo vệ thử nhóm NLP lúc 14:00 thứ Tư 02/12/2026 được chuyển sang 09:00 sáng hôm sau tại phòng 302.\nMọi thắc mắc vui lòng phản hồi lại email này.\nTrân trọng.",
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "M1-F08",
            "lost_structure_or_truncation": "Không mất cấu trúc.",
            "reference_date": "2026-11-29",
            "scenario_tags": "positive;reschedule_with_noise;courtesy_prefix",
            "v1_0_proposed_raw_label": "HAS_SCHEDULE_CONTENT",
            "v1_0_proposed_ext_label": "HAS_SCHEDULE_CONTENT",
            "v1_1_proposed_raw_label": "HAS_SCHEDULE_CONTENT",
            "v1_1_proposed_ext_label": "HAS_SCHEDULE_CONTENT",
            "proposal_change_note": "Không đổi giữa v1.0 và v1.1.",
        },
        {
            "doc_id": "M1-D03",
            "group_id": "G-M1-07",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "source_collected_date": "tự dựng HTML fixture (m1_d03_exam_table.html) | 2026-11-29",
            "modification_level": "tu_dung",
            "modification_note": "HTML bảng lịch thi tự dựng; extension_text thu trực tiếp qua snapshotPage + Readability.",
            "raw_text": "Lịch thi kết thúc học phần Kỳ 2026.1\nSinh viên có mặt trước giờ thi 15 phút và mang theo thẻ sinh viên.\nHọc phần | Ngày thi | Giờ thi | Phòng\nXử lý ngôn ngữ tự nhiên | 18/12/2026 | 07:30 | D3-201\nHọc máy nâng cao | 21/12/2026 | 13:30 | C1-305",
            "extension_text": d03_cap["extensionText"],
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "Xử lý ngôn ngữ tự nhiên | 18/12/2026 | 07:30 | D3-201; Học máy nâng cao | 21/12/2026 | 13:30 | C1-305",
            "lost_structure_or_truncation": "ISSUE-CAP-01: Readability + textContent làm mất dấu ngăn cách cột bảng HTML, dính chuỗi ('Xử lý ngôn ngữ tự nhiên18/12/202607:30D3-201').",
            "reference_date": "2026-11-29",
            "scenario_tags": "positive;multi_line_table;issue_cap_01;multi_event",
            "v1_0_proposed_raw_label": "HAS_SCHEDULE_CONTENT",
            "v1_0_proposed_ext_label": "HAS_SCHEDULE_CONTENT",
            "v1_1_proposed_raw_label": "HAS_SCHEDULE_CONTENT",
            "v1_1_proposed_ext_label": "HAS_SCHEDULE_CONTENT",
            "proposal_change_note": "Khớp Q2 v1.1: dính chữ ô bảng nhưng vẫn rõ hoạt động thi & mốc ngày/giờ -> giữ HAS_SCHEDULE_CONTENT, ghi ISSUE-CAP-01.",
        },
        {
            "doc_id": "M1-D04",
            "group_id": "G-M1-08",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "source_collected_date": "tự dựng HTML fixture (m1_d04_header_list.html) | 2026-11-29",
            "modification_level": "tu_dung",
            "modification_note": "HTML tự dựng đặt tiêu đề ngày bảo vệ trong thẻ <header> và danh sách khung giờ trong <main>; extension_text thu trực tiếp qua snapshotPage + Readability.",
            "raw_text": "LỊCH BẢO VỆ ĐỒ ÁN TỐT NGHIỆP NGÀY 10/12/2026\nCác nhóm sinh viên có mặt đúng khung giờ phân công tại phòng B1-204 để hội đồng kiểm tra máy và chạy thử demo trước khi trình bày:\n- 08:00 – Nhóm 01: Hệ thống gợi ý học tập\n- 09:30 – Nhóm 02: Trợ lý tóm tắt văn bản hành chính",
            "extension_text": d04_cap["extensionText"],
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "LỊCH BẢO VỆ ĐỒ ÁN TỐT NGHIỆP NGÀY 10/12/2026 (mất ở ext); 08:00 – Nhóm 01...; 09:30 – Nhóm 02...",
            "lost_structure_or_truncation": "ISSUE-CAP-02: snapshotPage NOISE_SELECTOR cắt bỏ <header> chứa ngày 10/12/2026 và tiêu đề 'LỊCH BẢO VỆ ĐỒ ÁN', đồng thời mất bullet <li>.",
            "reference_date": "2026-11-29",
            "scenario_tags": "positive;issue_cap_02;q3_guideline_update;multi_line_list",
            "v1_0_proposed_raw_label": "HAS_SCHEDULE_CONTENT",
            "v1_0_proposed_ext_label": "NEEDS_CONTEXT",
            "v1_1_proposed_raw_label": "HAS_SCHEDULE_CONTENT",
            "v1_1_proposed_ext_label": "HAS_SCHEDULE_CONTENT",
            "proposal_change_note": "Đổi extension_label theo Q1+Q3 v1.1 (Dương duyệt): mất ngày/header không tự động đổi nhãn; bản ext vẫn rõ hoạt động kiểm tra máy/demo tại B1-204 lúc 08:00, 09:30 -> giữ HAS_SCHEDULE_CONTENT, ghi ISSUE-CAP-02.",
        },
        {
            "doc_id": "M1-D05",
            "group_id": "G-M1-09",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "source_collected_date": "vnulib.edu.vn + vnkgu.edu.vn (kết hợp & rút gọn từ trang giờ phục vụ công khai) | 2026-11-29",
            "modification_level": "phai_sinh",
            "modification_note": "Phái sinh từ giờ phục vụ thư viện công khai của vnulib.edu.vn (8h00-18h00, KTX 14h00-21h00) kết hợp trình tự 2 bước đăng ký thẻ để kiểm thử âm có nhiều HH:MM + hướng dẫn trình tự.",
            "raw_text": "THÔNG TIN GIỜ PHỤC VỤ VÀ QUY TRÌNH ĐĂNG KÝ THẺ THƯ VIỆN\n1. Giờ phục vụ:\n- Trụ sở chính: Thứ Hai đến Thứ Bảy từ 08:00 đến 18:00 (Chủ nhật và ngày lễ nghỉ).\n- Chi nhánh Ký túc xá: Thứ Hai đến Thứ Sáu từ 14:00 đến 21:00; cuối tuần từ 08:00 đến 16:00.\n2. Trình tự thực hiện:\nBước 1: Sinh viên điền thông tin trực tuyến trên cổng dịch vụ.\nBước 2: Mang thẻ sinh viên đến quầy tiếp nhận để đối chiếu và kích hoạt quyền mượn sách.",
            "extension_text": "THÔNG TIN GIỜ PHỤC VỤ VÀ QUY TRÌNH ĐĂNG KÝ THẺ THƯ VIỆN\n1. Giờ phục vụ:\n- Trụ sở chính: Thứ Hai đến Thứ Bảy từ 08:00 đến 18:00 (Chủ nhật và ngày lễ nghỉ).\n- Chi nhánh Ký túc xá: Thứ Hai đến Thứ Sáu từ 14:00 đến 21:00; cuối tuần từ 08:00 đến 16:00.\n2. Trình tự thực hiện:\nBước 1: Sinh viên điền thông tin trực tuyến trên cổng dịch vụ.\nBước 2: Mang thẻ sinh viên đến quầy tiếp nhận để đối chiếu và kích hoạt quyền mượn sách.",
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "",
            "lost_structure_or_truncation": "Không mất cấu trúc.",
            "reference_date": "2026-11-29",
            "scenario_tags": "negative_with_hhmm;service_hours;sequence_instructions;multi_line",
            "v1_0_proposed_raw_label": "NO_SCHEDULE_CONTENT",
            "v1_0_proposed_ext_label": "NO_SCHEDULE_CONTENT",
            "v1_1_proposed_raw_label": "NO_SCHEDULE_CONTENT",
            "v1_1_proposed_ext_label": "NO_SCHEDULE_CONTENT",
            "proposal_change_note": "Không đổi; khớp Q4 v1.1.",
        },
        {
            "doc_id": "M1-D06",
            "group_id": "G-M1-10",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "source_collected_date": "vnu.edu.vn (Thông tin Hội thảo Quốc tế SIC 2026 tại UEB-VNU) | 2026-11-29",
            "modification_level": "phai_sinh",
            "modification_note": "XUẤT XỨ: Tin thông báo Hội thảo Quốc tế SIC 2026 công khai trên vnu.edu.vn (ngày 06/11/2026, 08:30–17:00, phòng 801 nhà E4, chủ đề Kinh doanh số trong kỷ nguyên AI). PHẦN VIẾT LẠI: Chuyển thông báo tổ chức sang văn phong tường thuật sự kiện đã kết thúc ('TỔNG KẾT...', 'đã tổ chức thành công...', 'đã được đăng tải') và bổ sung câu mô tả lịch sử ('duy trì thường niên từ năm 2019') để tạo ca âm tường thuật quá khứ có ngày/giờ thật.",
            "raw_text": "TỔNG KẾT HỘI THẢO QUỐC TẾ SIC 2026\nNgày 06/11/2026, từ 08:30 đến 17:00, Trường Đại học Kinh tế – ĐHQGHN đã tổ chức thành công Hội thảo Quốc tế SIC 2026 với chủ đề Kinh doanh số trong kỷ nguyên AI tại phòng 801 nhà E4.\nChương trình được duy trì thường niên từ năm 2019 và thu hút hơn 200 lượt tham dự trực tiếp lẫn trực tuyến.\nToàn văn kỷ yếu và hình ảnh sự kiện đã được đăng tải trên cổng thông tin khoa để bạn đọc tham khảo.",
            "extension_text": "TỔNG KẾT HỘI THẢO QUỐC TẾ SIC 2026\nNgày 06/11/2026, từ 08:30 đến 17:00, Trường Đại học Kinh tế – ĐHQGHN đã tổ chức thành công Hội thảo Quốc tế SIC 2026 với chủ đề Kinh doanh số trong kỷ nguyên AI tại phòng 801 nhà E4.\nChương trình được duy trì thường niên từ năm 2019 và thu hút hơn 200 lượt tham dự trực tiếp lẫn trực tuyến.\nToàn văn kỷ yếu và hình ảnh sự kiện đã được đăng tải trên cổng thông tin khoa để bạn đọc tham khảo.",
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "",
            "lost_structure_or_truncation": "Không mất cấu trúc.",
            "reference_date": "2026-11-29",
            "scenario_tags": "negative_with_hhmm;past_event_narrative;historical_year_noise;derived_rewrite",
            "v1_0_proposed_raw_label": "NO_SCHEDULE_CONTENT",
            "v1_0_proposed_ext_label": "NO_SCHEDULE_CONTENT",
            "v1_1_proposed_raw_label": "NO_SCHEDULE_CONTENT",
            "v1_1_proposed_ext_label": "NO_SCHEDULE_CONTENT",
            "proposal_change_note": "Không đổi giữa v1.0 và v1.1.",
        },
        {
            "doc_id": "M1-D07",
            "group_id": "G-M1-11",
            "split": "dev",
            "pilot_role": "original_15_traceability",
            "source_collected_date": "tự dựng (mô phỏng tin nhắn nhóm ẩn danh) | 2026-11-29",
            "modification_level": "tu_dung",
            "modification_note": "Tài liệu tự dựng cố tình thiếu ngày chính thức, thiếu giờ cụ thể và không có reference_date.",
            "raw_text": "Thông báo gửi thành viên ban tổ chức:\nBuổi tổng duyệt chương trình xin phép dời sang thứ Sáu nhé.\nĐịa điểm phòng đa năng vẫn giữ nguyên, giờ bắt đầu cụ thể và ngày chính thức trưởng ban sẽ chốt lại sau.",
            "extension_text": "Thông báo gửi thành viên ban tổ chức:\nBuổi tổng duyệt chương trình xin phép dời sang thứ Sáu nhé.\nĐịa điểm phòng đa năng vẫn giữ nguyên, giờ bắt đầu cụ thể và ngày chính thức trưởng ban sẽ chốt lại sau.",
            "raw_label": "",
            "extension_label": "",
            "evidence_fragments": "Buổi tổng duyệt chương trình xin phép dời sang thứ Sáu nhé.; giờ bắt đầu cụ thể và ngày chính thức trưởng ban sẽ chốt lại sau.",
            "lost_structure_or_truncation": "Không mất cấu trúc.",
            "reference_date": "",
            "scenario_tags": "reschedule_discussion_candidate;needs_context_or_positive",
            "v1_0_proposed_raw_label": "NEEDS_CONTEXT",
            "v1_0_proposed_ext_label": "NEEDS_CONTEXT",
            "v1_1_proposed_raw_label": "HAS_SCHEDULE_CONTENT",
            "v1_1_proposed_ext_label": "HAS_SCHEDULE_CONTENT",
            "proposal_change_note": "Cần lưu ý theo quy tắc Đổi lịch v1.1: có sự kiện ('Buổi tổng duyệt chương trình') và thông báo cập nhật ('dời sang thứ Sáu') dù giờ/ngày cụ thể chốt lại sau -> theo v1.1 có thể thiên về HAS_SCHEDULE_CONTENT (hoặc tranh luận biên với cụm 'chốt lại sau' -> giữ ghi chú truy vết để so sánh).",
        },
    ]

    # ============================================================
    # 2. NHÓM BỔ SUNG M1: 8 MẪU DEV MỚI (4 CẶP DỄ NHẦM) - CHƯA LỘ NHÃN
    # ============================================================
    supp_fragments = [
        {
            "fragment_id": "M1S-F01",
            "doc_id": "",
            "group_id": "G-M1S-01",
            "split": "dev",
            "pair_id": "PAIR-1-ACTION-TIME-VS-TIME-ONLY",
            "exact_input": "Ban cán sự lớp xác nhận danh sách đăng ký thực tập qua biểu mẫu trước 20:00.",
            "source": "tự dựng | 2026-11-29 (mục đích: kiểm thử cặp hành động gắn hạn giờ thiếu ngày theo Q1 v1.1)",
            "modification_level": "tu_dung",
            "modification_note": "Tự dựng cho Cặp 1 (mẫu A: có hành động xác nhận danh sách + hạn 20:00, thiếu ngày).",
            "scenario_tags": "pair1;action_hhmm_missing_date",
        },
        {
            "fragment_id": "M1S-F02",
            "doc_id": "",
            "group_id": "G-M1S-02",
            "split": "dev",
            "pair_id": "PAIR-1-ACTION-TIME-VS-TIME-ONLY",
            "exact_input": "Trước 20:00.",
            "source": "tự dựng | 2026-11-29 (mục đích: kiểm thử cặp mẩu chỉ có giờ đứng riêng theo Q1 v1.1)",
            "modification_level": "tu_dung",
            "modification_note": "Tự dựng cho Cặp 1 (mẫu B: chỉ có mốc giờ, không có hành động/sự kiện).",
            "scenario_tags": "pair1;time_only_fragment",
        },
        {
            "fragment_id": "M1S-F03",
            "doc_id": "",
            "group_id": "G-M1S-03",
            "split": "dev",
            "pair_id": "PAIR-2-RESCHEDULE-WITH-VS-WITHOUT-EVENT",
            "exact_input": "Phiên họp kiểm thử tích hợp của nhóm EventAid được dời sang chiều thứ Năm tuần tới tại phòng C2-304.",
            "source": "tự dựng | 2026-11-29 (mục đích: kiểm thử cặp đổi lịch xác định rõ sự kiện dù thiếu giờ cũ)",
            "modification_level": "tu_dung",
            "modification_note": "Tự dựng cho Cặp 2 (mẫu A: xác định rõ sự kiện đổi lịch + mốc mới, không nêu thời điểm cũ).",
            "scenario_tags": "pair2;reschedule_known_event_no_old_time",
        },
        {
            "fragment_id": "M1S-F04",
            "doc_id": "",
            "group_id": "G-M1S-04",
            "split": "dev",
            "pair_id": "PAIR-2-RESCHEDULE-WITH-VS-WITHOUT-EVENT",
            "exact_input": "Xin phép dời sang chiều thứ Năm tuần tới nhé mọi người.",
            "source": "tự dựng | 2026-11-29 (mục đích: kiểm thử cặp đổi lịch thiếu đối tượng sự kiện)",
            "modification_level": "tu_dung",
            "modification_note": "Tự dựng cho Cặp 2 (mẫu B: chỉ có động từ dời và mốc thời gian, không rõ sự kiện nào đang đổi).",
            "scenario_tags": "pair2;reschedule_missing_event",
        },
        {
            "fragment_id": "M1S-F05",
            "doc_id": "",
            "group_id": "G-M1S-05",
            "split": "dev",
            "pair_id": "PAIR-3-RECURRING-HOURS-VS-DATED-CHANGE",
            "exact_input": "Phòng Đào tạo và Khảo thí tiếp nhận giải đáp thắc mắc sinh viên từ Thứ Hai đến Thứ Sáu hàng tuần trong khung giờ 08:00 - 11:30 và 13:30 - 17:00, Thứ Bảy và Chủ nhật nghỉ.",
            "source": "tự dựng theo mẫu giờ hành chính đại học công khai | 2026-11-29",
            "modification_level": "tu_dung",
            "modification_note": "Tự dựng cho Cặp 3 (mẫu A: giờ phục vụ định kỳ hàng tuần theo Q4 v1.1).",
            "scenario_tags": "pair3;recurring_service_hours",
        },
        {
            "fragment_id": "M1S-F06",
            "doc_id": "",
            "group_id": "G-M1S-06",
            "split": "dev",
            "pair_id": "PAIR-3-RECURRING-HOURS-VS-DATED-CHANGE",
            "exact_input": "Thông báo điều chỉnh lịch phục vụ: Trụ sở chính Thư viện Trung tâm tạm ngưng đón bạn đọc để nâng cấp hạ tầng và sẽ mở cửa phục vụ trở lại từ 08:00 Thứ Hai ngày 04/01/2027.",
            "source": "vnulib.edu.vn (thông báo mở cửa trở lại ngày 04/01/2027, thu 2026-11-29)",
            "modification_level": "rut_gon",
            "modification_note": "Rút gọn từ thông báo điều chỉnh giờ phục vụ mở cửa trở lại ngày 04/01/2027 của vnulib.edu.vn cho Cặp 3 (mẫu B: thay đổi phục vụ gắn ngày cụ thể theo Q4 v1.1).",
            "scenario_tags": "pair3;dated_service_reopening",
        },
    ]

    sd01_cap = captures["M1S-D01"]
    sd02_cap = captures["M1S-D02"]

    supp_documents = [
        {
            "doc_id": "M1S-D01",
            "group_id": "G-M1S-07",
            "split": "dev",
            "pair_id": "PAIR-4-HTML-PRESERVED-VS-LOST",
            "source_collected_date": "tự dựng HTML fixture (m1s_d01_seminar_table.html) | 2026-11-29",
            "modification_level": "tu_dung",
            "modification_note": "HTML bảng lịch seminar tự dựng; extension_text thu trực tiếp qua snapshotPage + Readability (dính chữ các ô bảng nhưng giữ nguyên nội dung hoạt động, ngày và khung giờ).",
            "raw_text": "Lịch báo cáo chuyên đề Nghiên cứu khoa học sinh viên\nCác nhóm tham dự đầy đủ đúng giờ tại giảng đường Tạ Quang Bửu và gửi slide cho ban thư ký trước buổi báo cáo.\nChuyên đề | Ngày báo cáo | Khung giờ | Địa điểm\nPhân tích cảm xúc bình luận tiếng Việt | 12/12/2026 | 09:00 - 10:30 | B1-402\nTóm tắt văn bản đa nguồn | 14/12/2026 | 14:00 - 15:30 | B1-402",
            "extension_text": sd01_cap["extensionText"],
            "lost_structure_or_truncation": "Dính chữ ranh giới các ô <th>/<td> nhưng vẫn bảo toàn đủ tên chuyên đề, ngày báo cáo và khung giờ.",
            "reference_date": "2026-11-29",
            "scenario_tags": "pair4;html_capture_sufficient",
        },
        {
            "doc_id": "M1S-D02",
            "group_id": "G-M1S-08",
            "split": "dev",
            "pair_id": "PAIR-4-HTML-PRESERVED-VS-LOST",
            "source_collected_date": "tự dựng HTML fixture (m1s_d02_lost_credit_header.html) | 2026-11-29",
            "modification_level": "tu_dung",
            "modification_note": "HTML tự dựng đặt tiêu đề mở cổng đăng ký tín chỉ ngày 15/01/2027 trong <header>; extension_text mất hoàn toàn <header> do NOISE_SELECTOR, chỉ còn khung giờ truy cập Nhóm A/B không rõ hoạt động và ngày.",
            "raw_text": "THÔNG BÁO MỞ CỔNG ĐĂNG KÝ TÍN CHỈ HỌC KỲ II NGÀY 15/01/2027\nPhân luồng khung giờ truy cập cổng hệ thống theo nhóm tài khoản sinh viên nhằm tránh nghẽn mạng:\n- Nhóm A: 08:00 – 10:00\n- Nhóm B: 14:00 – 16:00\nMọi người chủ động kiểm tra kết nối mạng ổn định trước khi đăng nhập thao tác trên cổng.",
            "extension_text": sd02_cap["extensionText"],
            "lost_structure_or_truncation": "snapshotPage cắt bỏ <header> khiến extension_text mất hoàn toàn tên sự kiện ('MỞ CỔNG ĐĂNG KÝ TÍN CHỈ HỌC KỲ II') và ngày ('15/01/2027'), chỉ còn khung giờ truy cập Nhóm A/B.",
            "reference_date": "2026-11-29",
            "scenario_tags": "pair4;html_capture_lost_essential",
        },
    ]

    # Đề xuất AI tách riêng hoàn toàn khỏi phiếu mù (INTERNAL_ONLY)
    supp_proposals = [
        {"item_id": "M1S-F01", "level": "fragment", "v1_1_proposed_label": "HAS_SCHEDULE_CONTENT", "rationale": "Hành động xác nhận danh sách gắn hạn 20:00 (ghi thuộc tính thiếu ngày theo Q1)."},
        {"item_id": "M1S-F02", "level": "fragment", "v1_1_proposed_label": "NEEDS_CONTEXT", "rationale": "Chỉ có giờ 'Trước 20:00.', thiếu cả hành động lẫn ngày theo Q1."},
        {"item_id": "M1S-F03", "level": "fragment", "v1_1_proposed_label": "HAS_SCHEDULE_CONTENT", "rationale": "Đổi lịch xác định rõ sự kiện (Phiên họp kiểm thử tích hợp EventAid) và cập nhật sang chiều thứ Năm tuần tới (không cần giờ cũ)."},
        {"item_id": "M1S-F04", "level": "fragment", "v1_1_proposed_label": "NEEDS_CONTEXT", "rationale": "Đổi lịch thiếu đối tượng/tên sự kiện."},
        {"item_id": "M1S-F05", "level": "fragment", "v1_1_proposed_label": "NO_SCHEDULE_CONTENT", "rationale": "Giờ phục vụ hành chính định kỳ hàng tuần theo Q4."},
        {"item_id": "M1S-F06", "level": "fragment", "v1_1_proposed_label": "HAS_SCHEDULE_CONTENT", "rationale": "Thông báo mở cửa phục vụ trở lại gắn ngày cụ thể 04/01/2027 và giờ 08:00 theo Q4."},
        {"item_id": "M1S-D01 (RAW)", "level": "document_raw", "v1_1_proposed_label": "HAS_SCHEDULE_CONTENT", "rationale": "Bảng lịch báo cáo chuyên đề đủ ngày giờ địa điểm."},
        {"item_id": "M1S-D01 (EXT)", "level": "document_ext", "v1_1_proposed_label": "HAS_SCHEDULE_CONTENT", "rationale": "Dù dính chữ ô bảng vẫn xác định rõ chuyên đề, ngày báo cáo và khung giờ (theo Q2)."},
        {"item_id": "M1S-D02 (RAW)", "level": "document_raw", "v1_1_proposed_label": "HAS_SCHEDULE_CONTENT", "rationale": "Tiêu đề nêu rõ mở cổng đăng ký tín chỉ ngày 15/01/2027 cùng khung giờ Nhóm A/B."},
        {"item_id": "M1S-D02 (EXT)", "level": "document_ext", "v1_1_proposed_label": "NEEDS_CONTEXT", "rationale": "Mất thẻ <header> chứa tên sự kiện đăng ký tín chỉ và ngày; đoạn còn lại chỉ nói phân luồng truy cập hệ thống khung 08:00-10:00/14:00-16:00 không rõ hoạt động gì và ngày nào (theo Q2/Q3)."},
    ]

    # ============================================================
    # 3. KIỂM TRA TRÙNG LẶP TOÀN DIỆN (SEED 400 + WEB 60 + CHÉO TRONG M1)
    # ============================================================
    seed_df = pd.read_excel(ROOT / "phobert_schedule_gate_dataset.xlsx", sheet_name="Dataset")
    web_df = pd.read_excel(ROOT / "phobert_public_web_candidates_all_reviewed.xlsx", sheet_name=0)

    existing_corpus = []
    for t in seed_df["text"].dropna().astype(str):
        existing_corpus.append(("seed_400", normalize_for_dedup(t)))
    for t in web_df["text_anonymized"].dropna().astype(str):
        existing_corpus.append(("web_eval_60", normalize_for_dedup(t)))

    all_m1_texts = (
        [("orig_frag", f["fragment_id"], f["exact_input"]) for f in orig_fragments]
        + [("orig_doc_raw", d["doc_id"], d["raw_text"]) for d in orig_documents]
        + [("supp_frag", f["fragment_id"], f["exact_input"]) for f in supp_fragments]
        + [("supp_doc_raw", d["doc_id"], d["raw_text"]) for d in supp_documents]
    )

    dedup_rows = []
    for kind, pid, text in all_m1_texts:
        norm_p = normalize_for_dedup(text)
        max_ext_sim = 0.0
        ext_src = None
        for src_name, norm_e in existing_corpus:
            sim = 1.0 if norm_p == norm_e else SequenceMatcher(None, norm_p, norm_e).ratio()
            if sim > max_ext_sim:
                max_ext_sim = sim
                ext_src = src_name

        # Kiểm tra chéo giữa 8 mẫu bổ sung và 15 mẫu gốc
        max_cross_sim = 0.0
        cross_id = None
        if pid.startswith("M1S-"):
            for k2, pid2, t2 in all_m1_texts:
                if not pid2.startswith("M1S-"):
                    s2 = SequenceMatcher(None, norm_p, normalize_for_dedup(t2)).ratio()
                    if s2 > max_cross_sim:
                        max_cross_sim = s2
                        cross_id = pid2

        dedup_rows.append({
            "item_id": pid,
            "kind": kind,
            "max_similarity_vs_seed_or_web": round(max_ext_sim, 4),
            "closest_external_source": ext_src,
            "max_similarity_vs_orig15": round(max_cross_sim, 4) if pid.startswith("M1S-") else None,
            "closest_orig_id": cross_id,
            "exact_duplicate": max_ext_sim >= 0.99,
            "near_duplicate_ge_080": max_ext_sim >= 0.80 or max_cross_sim >= 0.80,
        })

    dedup_report = {
        "method": "Lowercase + strip punctuation + collapse whitespace -> difflib.SequenceMatcher.ratio()",
        "thresholds": {"exact_duplicate": ">= 0.99", "near_duplicate": ">= 0.80"},
        "reference_corpora": {"seed_400": len(seed_df), "web_eval_60": len(web_df)},
        "summary": {
            "total_checked": len(dedup_rows),
            "exact_duplicates": sum(1 for r in dedup_rows if r["exact_duplicate"]),
            "near_duplicates_ge_080": sum(1 for r in dedup_rows if r["near_duplicate_ge_080"]),
            "max_external_similarity": max(r["max_similarity_vs_seed_or_web"] for r in dedup_rows),
        },
        "items": dedup_rows,
    }

    with open(DATA_DIR / "m1_dedup_report.json", "w", encoding="utf-8") as f:
        json.dump(dedup_report, f, ensure_ascii=False, indent=2)

    # ============================================================
    # 4. XUẤT CÁC BẢNG DỮ LIỆU CHÍNH THỨC (BẢNG 1, 2, 3 + BỔ SUNG)
    # ============================================================
    def write_csv(path: Path, fieldnames: list[str], rows: list[dict]):
        with open(path, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=fieldnames)
            w.writeheader()
            w.writerows(rows)

    write_csv(
        DATA_DIR / "m1_pilot_fragments.csv",
        [
            "fragment_id", "doc_id", "group_id", "split", "pilot_role", "exact_input",
            "source", "modification_level", "modification_note",
            "label", "rationale", "scenario_tags", "missing_context_detail",
            "v1_0_proposed_label", "v1_1_proposed_label", "proposal_change_note",
        ],
        orig_fragments,
    )

    write_csv(
        DATA_DIR / "m1_pilot_documents.csv",
        [
            "doc_id", "group_id", "split", "pilot_role", "source_collected_date",
            "modification_level", "modification_note",
            "raw_text", "extension_text", "raw_label", "extension_label",
            "evidence_fragments", "lost_structure_or_truncation", "reference_date",
            "scenario_tags",
            "v1_0_proposed_raw_label", "v1_0_proposed_ext_label",
            "v1_1_proposed_raw_label", "v1_1_proposed_ext_label", "proposal_change_note",
        ],
        orig_documents,
    )

    write_csv(
        DATA_DIR / "m1_supplementary_fragments.csv",
        [
            "fragment_id", "doc_id", "group_id", "split", "pair_id", "exact_input",
            "source", "modification_level", "modification_note", "scenario_tags",
        ],
        supp_fragments,
    )

    write_csv(
        DATA_DIR / "m1_supplementary_documents.csv",
        [
            "doc_id", "group_id", "split", "pair_id", "source_collected_date",
            "modification_level", "modification_note",
            "raw_text", "extension_text", "lost_structure_or_truncation",
            "reference_date", "scenario_tags",
        ],
        supp_documents,
    )

    write_csv(
        DATA_DIR / "m1_supplementary_proposals_INTERNAL_ONLY.csv",
        ["item_id", "level", "v1_1_proposed_label", "rationale"],
        supp_proposals,
    )

    # Bảng 3: runs (trống 0 dòng ở M1)
    write_csv(
        DATA_DIR / "m1_pilot_runs.csv",
        [
            "run_id", "item_id", "item_level", "method", "version", "threshold",
            "score", "raw_decision", "doc_action", "scoring_calls", "latency_ms", "error",
        ],
        [],
    )

    # ============================================================
    # 5. XUẤT PHIẾU RÀ MÙ SẠCH CHO 8 MẪU BỔ SUNG (KHÔNG LỘ AI, KHÔNG LỘ RAW CHO EXT)
    # ============================================================
    blind_supp_frag_rows = [
        {
            "fragment_id": f["fragment_id"],
            "split": f["split"],
            "exact_input": f["exact_input"],
            "source": f["source"],
            "reviewer1_label": "",
            "reviewer1_missing_detail": "",
            "reviewer1_note": "",
            "reviewer2_label": "",
            "reviewer2_missing_detail": "",
            "reviewer2_note": "",
            "agreement": "",
            "final_label": "",
            "adjudication_reason": "",
        }
        for f in supp_fragments
    ]
    write_csv(
        REVIEW_DIR / "m1_blind_supplementary_fragments.csv",
        [
            "fragment_id", "split", "exact_input", "source",
            "reviewer1_label", "reviewer1_missing_detail", "reviewer1_note",
            "reviewer2_label", "reviewer2_missing_detail", "reviewer2_note",
            "agreement", "final_label", "adjudication_reason",
        ],
        blind_supp_frag_rows,
    )

    # Trình bày 4 đầu vào tài liệu (2 RAW, 2 EXT) dưới dạng 4 dòng mù độc lập xen kẽ
    # để người rà chấm extension_text KHÔNG thể nhìn chéo raw_text!
    blind_doc_inputs = [
        {
            "blind_input_id": "BLIND-DOC-01",
            "split": "dev",
            "reference_date": "2026-11-29",
            "input_text": sd02_cap["extensionText"],
            "reviewer1_label": "",
            "reviewer1_evidence_or_missing": "",
            "reviewer1_note": "",
            "reviewer2_label": "",
            "reviewer2_evidence_or_missing": "",
            "reviewer2_note": "",
            "agreement": "",
            "final_label": "",
            "adjudication_reason": "",
        },
        {
            "blind_input_id": "BLIND-DOC-02",
            "split": "dev",
            "reference_date": "2026-11-29",
            "input_text": supp_documents[0]["raw_text"],
            "reviewer1_label": "",
            "reviewer1_evidence_or_missing": "",
            "reviewer1_note": "",
            "reviewer2_label": "",
            "reviewer2_evidence_or_missing": "",
            "reviewer2_note": "",
            "agreement": "",
            "final_label": "",
            "adjudication_reason": "",
        },
        {
            "blind_input_id": "BLIND-DOC-03",
            "split": "dev",
            "reference_date": "2026-11-29",
            "input_text": sd01_cap["extensionText"],
            "reviewer1_label": "",
            "reviewer1_evidence_or_missing": "",
            "reviewer1_note": "",
            "reviewer2_label": "",
            "reviewer2_evidence_or_missing": "",
            "reviewer2_note": "",
            "agreement": "",
            "final_label": "",
            "adjudication_reason": "",
        },
        {
            "blind_input_id": "BLIND-DOC-04",
            "split": "dev",
            "reference_date": "2026-11-29",
            "input_text": supp_documents[1]["raw_text"],
            "reviewer1_label": "",
            "reviewer1_evidence_or_missing": "",
            "reviewer1_note": "",
            "reviewer2_label": "",
            "reviewer2_evidence_or_missing": "",
            "reviewer2_note": "",
            "agreement": "",
            "final_label": "",
            "adjudication_reason": "",
        },
    ]
    write_csv(
        REVIEW_DIR / "m1_blind_supplementary_inputs_docs.csv",
        [
            "blind_input_id", "split", "reference_date", "input_text",
            "reviewer1_label", "reviewer1_evidence_or_missing", "reviewer1_note",
            "reviewer2_label", "reviewer2_evidence_or_missing", "reviewer2_note",
            "agreement", "final_label", "adjudication_reason",
        ],
        blind_doc_inputs,
    )

    blind_doc_key = [
        {"blind_input_id": "BLIND-DOC-01", "doc_id": "M1S-D02", "version": "extension_text"},
        {"blind_input_id": "BLIND-DOC-02", "doc_id": "M1S-D01", "version": "raw_text"},
        {"blind_input_id": "BLIND-DOC-03", "doc_id": "M1S-D01", "version": "extension_text"},
        {"blind_input_id": "BLIND-DOC-04", "doc_id": "M1S-D02", "version": "raw_text"},
    ]
    write_csv(
        DATA_DIR / "m1_blind_doc_key_INTERNAL_ONLY.csv",
        ["blind_input_id", "doc_id", "version"],
        blind_doc_key,
    )

    # Xuất bảng truy vết thay đổi v1.0 -> v1.1 trên 15 mẫu gốc
    trace_rows = []
    for f in orig_fragments:
        trace_rows.append({
            "item_id": f["fragment_id"],
            "level": "fragment",
            "v1_0_proposed": f["v1_0_proposed_label"],
            "v1_1_proposed": f["v1_1_proposed_label"],
            "changed": str(f["v1_0_proposed_label"] != f["v1_1_proposed_label"]),
            "note": f["proposal_change_note"],
        })
    for d in orig_documents:
        trace_rows.append({
            "item_id": f"{d['doc_id']} (RAW)",
            "level": "document_raw",
            "v1_0_proposed": d["v1_0_proposed_raw_label"],
            "v1_1_proposed": d["v1_1_proposed_raw_label"],
            "changed": str(d["v1_0_proposed_raw_label"] != d["v1_1_proposed_raw_label"]),
            "note": d["proposal_change_note"],
        })
        if d["raw_text"] != d["extension_text"]:
            trace_rows.append({
                "item_id": f"{d['doc_id']} (EXT)",
                "level": "document_ext",
                "v1_0_proposed": d["v1_0_proposed_ext_label"],
                "v1_1_proposed": d["v1_1_proposed_ext_label"],
                "changed": str(d["v1_0_proposed_ext_label"] != d["v1_1_proposed_ext_label"]),
                "note": d["proposal_change_note"],
            })
    write_csv(
        REVIEW_DIR / "TRACUU_VA_PHAN_XU_15_MAU_GOC.csv",
        ["item_id", "level", "v1_0_proposed", "v1_1_proposed", "changed", "note"],
        trace_rows,
    )

    # ============================================================
    # 6. MANIFEST & CHECKSUM SHA-256 TOÀN BỘ VẬT CHỨNG M1
    # ============================================================
    weights_path = ROOT / "ml_hasevent_filter/handover_api_code/models/phobert_schedule_classifier_final/model.safetensors"
    ckpt30_dir = ROOT / "results_phobert/models/phobert_runs/checkpoint-30"
    ckpt30_files = list(ckpt30_dir.iterdir()) if ckpt30_dir.exists() else []

    files_to_hash = [
        BASE_DIR / "LABELING_GUIDELINE_v1.md",
        BASE_DIR / "ISSUE_TRACKER.md",
        DATA_DIR / "issue_tracker.json",
        DATA_DIR / "m1_html_captures.json",
        DATA_DIR / "m1_dedup_report.json",
        DATA_DIR / "m1_pilot_fragments.csv",
        DATA_DIR / "m1_pilot_documents.csv",
        DATA_DIR / "m1_pilot_runs.csv",
        DATA_DIR / "m1_supplementary_fragments.csv",
        DATA_DIR / "m1_supplementary_documents.csv",
        DATA_DIR / "m1_supplementary_proposals_INTERNAL_ONLY.csv",
        DATA_DIR / "m1_blind_doc_key_INTERNAL_ONLY.csv",
        REVIEW_DIR / "m1_blind_supplementary_fragments.csv",
        REVIEW_DIR / "m1_blind_supplementary_inputs_docs.csv",
        REVIEW_DIR / "TRACUU_VA_PHAN_XU_15_MAU_GOC.csv",
        BASE_DIR / "fixtures/m1_d03_exam_table.html",
        BASE_DIR / "fixtures/m1_d04_header_list.html",
        BASE_DIR / "fixtures/m1s_d01_seminar_table.html",
        BASE_DIR / "fixtures/m1s_d02_lost_credit_header.html",
    ]
    checksums = {str(p.relative_to(ROOT)).replace("\\", "/"): sha256_file(p) for p in files_to_hash}

    manifest = {
        "milestone": "M1",
        "generated_at": datetime.now(timezone(timedelta(hours=7))).isoformat(),
        "guideline_version": "v1.1",
        "review_verification_status": {
            "original_15_pilot": "ILLUSTRATION_AND_TRACEABILITY_ONLY (AI proposals exposed during guideline discussion; cannot serve as blind dual-human gold)",
            "supplementary_8_pilot": "PENDING (0/2 independent human review sheets submitted; ready for blind dual review)",
            "overall_m1_gate": "PENDING_QA_AND_DUAL_HUMAN_REVIEW",
        },
        "counts": {
            "original_pilot_fragments": len(orig_fragments),
            "original_pilot_documents": len(orig_documents),
            "supplementary_dev_fragments": len(supp_fragments),
            "supplementary_dev_documents": len(supp_documents),
            "supplementary_blind_doc_inputs": len(blind_doc_inputs),
            "runs_rows_at_m1": 0,
            "runs_status": "NOT_RUN (cấm chạy PhoBERT ở M1 trước khi rà độc lập xong)",
        },
        "dot_a_baseline_reference": {
            "git_head": "8674e52370b792a017b6bb681a66db828a3e6cd4",
            "serving_checkpoint_dir": "ml_hasevent_filter/handover_api_code/models/phobert_schedule_classifier_final",
            "serving_weights_sha256": sha256_file(weights_path),
            "checkpoint_30_status": "UNVERIFIED (directory empty on disk)" if len(ckpt30_files) == 0 else "PRESENT",
            "api_threshold": 0.20,
            "extension_default_mode": "report",
            "extension_skip_confidence": 0.85,
            "extension_min_scored_sentences": 3,
        },
        "dedup_summary": dedup_report["summary"],
        "checksums": checksums,
    }

    with open(DATA_DIR / "m1_manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)

    print("M1 complete build finished:")
    print(f"  Original traceability items: {len(orig_fragments)} frags + {len(orig_documents)} docs = 15")
    print(f"  Supplementary blind dev items: {len(supp_fragments)} frags + {len(supp_documents)} docs ({len(blind_doc_inputs)} separate blind inputs) = 8")
    print(f"  Exact duplicates vs seed/web: {dedup_report['summary']['exact_duplicates']}")
    print(f"  Near duplicates (>=0.80): {dedup_report['summary']['near_duplicates_ge_080']} (max sim = {dedup_report['summary']['max_external_similarity']})")


if __name__ == "__main__":
    main()
