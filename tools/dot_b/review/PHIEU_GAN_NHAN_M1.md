# PHIẾU GÁN NHÃN MÙ PILOT M1 — EVENTAID ĐỢT B

**Phiên bản Guideline áp dụng:** `LABELING_GUIDELINE_v1.md` (`v1.0-pilot`)  
**Quy tắc bảo mật quy trình:** Hai người rà (Dương và QA / Người rà 2) rà độc lập và điền nhãn vào cột trống **TRƯỚC KHI** mở bảng đề xuất của AI hoặc chạy bất kỳ mô hình dự đoán nào.  
**Tệp CSV điền trực tiếp:**  
- Cấp câu/mẩu: `tools/dot_b/review/m1_blind_review_fragments.csv`
- Cấp tài liệu: `tools/dot_b/review/m1_blind_review_documents.csv`

---

## Phần A — 8 Mẫu Cấp Câu / Mẩu (`fragments`, `split = dev`)

*Nguyên tắc: CHỈ đọc `exact_input`, tuyệt đối không suy diễn từ ngữ cảnh tài liệu.*

| ID | doc_id | group_id | Đầu vào chính xác (`exact_input`) | Nguồn | Người rà 1 | Người rà 2 | Quyết định cuối & Lý do |
|---|---|---|---|---|---|---|---|
| `M1-F01` | — | `G-M1-01` | Hội thảo Giáo dục trực tuyến toàn cầu GMC 2026 diễn ra từ ngày 02/11 đến 04/11/2026 tại cơ sở 144 Xuân Thủy, Cầu Giấy, Hà Nội. | `vnu.edu.vn` (rút gọn, 2026-11-29) | [ ] | [ ] | |
| `M1-F02` | `M1-D01` | `G-M1-02` | Nhớ rà soát lại phần phụ lục số liệu trước khi gửi bản cuối nhé. | Tự dựng (thành phần `M1-D01`) | [ ] | [ ] | |
| `M1-F03` | `M1-D01` | `G-M1-02` | Hạn cuối vào chiều mai. | Tự dựng (thành phần `M1-D01`) | [ ] | [ ] | |
| `M1-F04` | `M1-D01` | `G-M1-02` | Nộp qua cổng nộp bài trước 17:00. | Tự dựng (thành phần `M1-D01`) | [ ] | [ ] | |
| `M1-F05` | — | `G-M1-03` | Thư viện Trung tâm ĐHQG TP.HCM mở cửa phục vụ tiêu chuẩn từ Thứ Hai đến Thứ Bảy khung 08:00 - 18:00, Chủ nhật và ngày lễ nghỉ. | `vnulib.edu.vn` (rút gọn, 2026-11-29) | [ ] | [ ] | |
| `M1-F06` | — | `G-M1-04` | Sáng ngày 12/10/2026, lễ khai giảng khóa mới đã diễn ra thành công tốt đẹp lúc 08:00 tại hội trường lớn. | Tự dựng (tường thuật quá khứ) | [ ] | [ ] | |
| `M1-F07` | — | `G-M1-05` | Ban tổ chức xin phép dời lịch họp sang sáng thứ Sáu nhé mọi người. | Tự dựng (dời lịch thiếu gốc) | [ ] | [ ] | |
| `M1-F08` | `M1-D02` | `G-M1-06` | Lịch bảo vệ thử nhóm NLP lúc 14:00 thứ Tư 02/12/2026 được chuyển sang 09:00 sáng hôm sau tại phòng 302. | Tự dựng (thành phần `M1-D02`) | [ ] | [ ] | |

---

## Phần B — 7 Mẫu Cấp Tài liệu (`documents`, `split = dev`)

*Nguyên tắc: Được nối thông tin giữa các câu trong tài liệu + `reference_date`. Đánh dấu `evidence_fragments`. Nếu bản Extension đọc được mất cấu trúc làm đổi nghĩa lịch, gán riêng `raw_label` và `extension_label`.*

| ID | group_id | Ngày tham chiếu | Văn bản gốc (`raw_text`) | Văn bản Extension thu (`extension_text`) & mất mát | Người rà 1 (Raw / Ext) | Người rà 2 (Raw / Ext) | Bằng chứng & Chốt cuối |
|---|---|---|---|---|---|---|---|
| `M1-D01` | `G-M1-02` | `2026-11-29` | Chào cả nhóm,<br>Nhớ rà soát lại phần phụ lục số liệu trước khi gửi bản cuối nhé.<br>Hạn cuối vào chiều mai.<br>Nộp qua cổng nộp bài trước 17:00. | *(Giống raw_text)* | [ ] / [ ] | [ ] / [ ] | |
| `M1-D02` | `G-M1-06` | `2026-11-29` | Thân gửi các bạn thành viên,<br>Cảm ơn mọi người đã hoàn thành bản nháp đúng tiến độ. Hy vọng tuần này cả đội giữ vững phong độ nhé.<br>Lịch bảo vệ thử nhóm NLP lúc 14:00 thứ Tư 02/12/2026 được chuyển sang 09:00 sáng hôm sau tại phòng 302.<br>Mọi thắc mắc vui lòng phản hồi lại email này.<br>Trân trọng. | *(Giống raw_text)* | [ ] / [ ] | [ ] / [ ] | |
| `M1-D03` | `G-M1-07` | `2026-11-29` | Lịch thi kết thúc học phần Kỳ 2026.1<br>Sinh viên có mặt trước giờ thi 15 phút và mang theo thẻ sinh viên.<br>Học phần \| Ngày thi \| Giờ thi \| Phòng<br>Xử lý ngôn ngữ tự nhiên \| 18/12/2026 \| 07:30 \| D3-201<br>Học máy nâng cao \| 21/12/2026 \| 13:30 \| C1-305 | **Mất dấu ngăn cột bảng HTML (dính chữ):**<br>`...Học phầnNgày thiGiờ thiPhòng\n Xử lý ngôn ngữ tự nhiên18/12/202607:30D3-201\n Học máy nâng cao21/12/202613:30C1-305` | [ ] / [ ] | [ ] / [ ] | |
| `M1-D04` | `G-M1-08` | `2026-11-29` | LỊCH BẢO VỆ ĐỒ ÁN TỐT NGHIỆP NGÀY 10/12/2026<br>Các nhóm sinh viên có mặt đúng khung giờ phân công tại phòng B1-204 để hội đồng kiểm tra máy và chạy thử demo trước khi trình bày:<br>- 08:00 – Nhóm 01: Hệ thống gợi ý học tập<br>- 09:30 – Nhóm 02: Trợ lý tóm tắt văn bản hành chính | **Mất thẻ `<header>` chứa ngày `10/12/2026` và tên lịch bảo vệ:**<br>`Các nhóm sinh viên có mặt đúng khung giờ phân công tại phòng B1-204 để hội đồng kiểm tra máy và chạy thử demo trước khi trình bày:\n\n08:00 – Nhóm 01: Hệ thống gợi ý học tập\n09:30 – Nhóm 02: Trợ lý tóm tắt văn bản hành chính` | [ ] / [ ] | [ ] / [ ] | |
| `M1-D05` | `G-M1-09` | `2026-11-29` | THÔNG TIN GIỜ PHỤC VỤ VÀ QUY TRÌNH ĐĂNG KÝ THẺ THƯ VIỆN<br>1. Giờ phục vụ:<br>- Trụ sở chính: Thứ Hai đến Thứ Bảy từ 08:00 đến 18:00 (Chủ nhật và ngày lễ nghỉ).<br>- Chi nhánh Ký túc xá: Thứ Hai đến Thứ Sáu từ 14:00 đến 21:00; cuối tuần từ 08:00 đến 16:00.<br>2. Trình tự thực hiện:<br>Bước 1: Sinh viên điền thông tin trực tuyến trên cổng dịch vụ.<br>Bước 2: Mang thẻ sinh viên đến quầy tiếp nhận để đối chiếu và kích hoạt quyền mượn sách. | *(Giống raw_text)* | [ ] / [ ] | [ ] / [ ] | |
| `M1-D06` | `G-M1-10` | `2026-11-29` | TỔNG KẾT HỘI THẢO QUỐC TẾ SIC 2026<br>Ngày 06/11/2026, từ 08:30 đến 17:00, Trường Đại học Kinh tế – ĐHQGHN đã tổ chức thành công Hội thảo Quốc tế SIC 2026 với chủ đề Kinh doanh số trong kỷ nguyên AI tại phòng 801 nhà E4.<br>Chương trình được duy trì thường niên từ năm 2019 và thu hút hơn 200 lượt tham dự trực tiếp lẫn trực tuyến.<br>Toàn văn kỷ yếu và hình ảnh sự kiện đã được đăng tải trên cổng thông tin khoa để bạn đọc tham khảo. | *(Giống raw_text)* | [ ] / [ ] | [ ] / [ ] | |
| `M1-D07` | `G-M1-11` | *(trống)* | Thông báo gửi thành viên ban tổ chức:<br>Buổi tổng duyệt chương trình xin phép dời sang thứ Sáu nhé.<br>Địa điểm phòng đa năng vẫn giữ nguyên, giờ bắt đầu cụ thể và ngày chính thức trưởng ban sẽ chốt lại sau. | *(Giống raw_text)* | [ ] / [ ] | [ ] / [ ] | |

---

## Phần C — 4 Câu hỏi Phân xử & Chỉnh sửa Guideline Cần Dương và QA Chốt tại M1

1. **`M1-F04` ("Nộp qua cổng nộp bài trước 17:00."):** Chốt là `NEEDS_CONTEXT` (thiếu ngày nộp) hay `HAS_SCHEDULE_CONTENT`?
2. **`M1-D03` (bảng HTML bị dính chữ `...tự nhiên18/12/202607:30D3-201`):** Chốt `extension_label` là `HAS_SCHEDULE_CONTENT` (vẫn đọc được ngày/giờ nhưng ghi nhận lỗi thu văn bản `capture_glued_cells`) hay chuyển `NEEDS_CONTEXT`?
3. **`M1-D04` (mất `<header>` chứa ngày `10/12/2026` khi Extension lọc):** Chốt quy tắc phân tách nhãn `raw_label = HAS_SCHEDULE_CONTENT` và `extension_label = NEEDS_CONTEXT`?
4. **Thông báo điều chỉnh/mở lại giờ phục vụ có gắn một ngày cụ thể** (như *mở cửa trở lại từ ngày 04/01/2027* gặp trên trang thư viện): xếp vào `HAS_SCHEDULE_CONTENT` hay vẫn gộp vào giờ phục vụ (`NO_SCHEDULE_CONTENT`)?
