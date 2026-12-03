# HƯỚNG DẪN RÀ NHÃN ĐỘC LẬP TẬP `test_final` — MỐC M2 (ĐỢT B v1.0)

**Phiên bản chuẩn nhãn áp dụng:** `LABELING_GUIDELINE_v1.1` (`tools/dot_b/LABELING_GUIDELINE_v1.md`)  
**Trạng thái tập `test_final`:** `PENDING_INDEPENDENT_HUMAN_REVIEW` — Tuyệt đối chưa mở xem `m2_ai_proposals_INTERNAL_ONLY.csv` hoặc chạy PhoBERT trước khi hai người rà nộp phiếu hoàn chỉnh.

---

## 1. Tệp Phiếu Rà Mù Cần Điền

1. **Cấp câu/mẩu (80 dòng):** [`m2_blind_test_final_fragments.csv`](./m2_blind_test_final_fragments.csv)
   - Mỗi dòng chỉ hiển thị `fragment_id`, `split`, `exact_input`, `source` (không kèm nhãn đề xuất hay dự đoán model).
2. **Cấp đoạn/tài liệu (64 đầu vào cho 60 tài liệu `test_final`):** [`m2_blind_test_final_documents_inputs.csv`](./m2_blind_test_final_documents_inputs.csv)
   - Các đầu vào `BLIND-TF-DOC-01..64` được xáo trộn độc lập. Với 4 tài liệu có `raw_text != extension_text` (`M2D-TEST-13, 15, 16, 21`), hai bản được tách thành hai dòng riêng để người rà đánh giá độc lập từng bản văn bản thực nhận, không bị nhìn chéo giữa `raw` và `extension`.

---

## 2. Quy Trình 2 Người Rà Độc Lập & Phân Xử (Trước Khi Mở Khoá `test_final`)

1. **Bước 1 — Rà độc lập lượt 1 (`Reviewer 1`, ví dụ Dương):**
   - Mở hai file CSV mù, chỉ đọc `exact_input` (hoặc `input_text` + `reference_date`), điền `reviewer1_label` (`HAS_SCHEDULE_CONTENT` | `NO_SCHEDULE_CONTENT` | `NEEDS_CONTEXT`), `reviewer1_missing_detail` / `reviewer1_evidence_or_missing` (ví dụ: thiếu ngày, thiếu giờ, mất header, lỗi dính bảng), và `reviewer1_note`.
2. **Bước 2 — Rà độc lập lượt 2 (`Reviewer 2`, người rà độc lập khác không trao đổi trước):**
   - Điền độc lập `reviewer2_label`, `reviewer2_missing_detail` / `reviewer2_evidence_or_missing`, `reviewer2_note`. Không xem cột của `Reviewer 1` khi tự gán nhãn.
3. **Bước 3 — Đối chiếu & Phân xử:**
   - Sau khi đủ 2 cột nhãn độc lập, điền `agreement` (`AGREE` | `DISAGREE`), tính tỷ lệ đồng thuận liên rà (inter-annotator agreement / Cohen's kappa).
   - Với các dòng `DISAGREE`, PO/hai người rà thảo luận căn cứ theo `LABELING_GUIDELINE_v1.1` và chốt vào `final_label` + `adjudication_reason`.
4. **Bước 4 — QA Nghiệm thu & Khóa `test_final`:**
   - Tổng hợp `final_label` vào `m2_fragments.csv` và `m2_documents.csv`, tính lại phân bố thực tế và SHA-256, QA nghiệm thu xong mới khóa `test_final` và cho phép chạy đánh giá PhoBERT ở **M3**.

---

## 3. Nhắc Nhanh 5 Quy Tắc Quan Trọng của `LABELING_GUIDELINE_v1.1`

- **Q1 (Hành động + giờ thiếu ngày):** *"Nộp ... trước 17:00"* ở cấp mẩu = `HAS_SCHEDULE_CONTENT` (ghi thiếu ngày vào cột `missing_detail`); *"Trước 17:00."* đứng riêng thiếu hành động = `NEEDS_CONTEXT`.
- **Q2 (Dính bảng / mất ranh giới dòng):** Vẫn xác định được hoạt động + mốc lịch = `HAS_SCHEDULE_CONTENT` + ghi chú lỗi thu văn bản; chỉ còn mảnh rời không rõ quan hệ = `NEEDS_CONTEXT`.
- **Q3 (`raw_label` vs `extension_label`):** Gán độc lập theo đúng nội dung của từng bản `BLIND-TF-DOC-*`; mất `<header>` hay mất ngày không tự động làm đổi nhãn nếu hoạt động + mốc lịch trong bản đó vẫn đủ rõ.
- **Q4 (Giờ phục vụ & ngày ban hành):** Giờ phục vụ định kỳ hằng ngày/tuần và ngày ký ban hành văn bản (kể cả có `HH:MM`) là `NO_SCHEDULE_CONTENT`; thông báo đóng/mở/điều chỉnh gắn một ngày cụ thể là `HAS_SCHEDULE_CONTENT`.
- **Đổi lịch:** Không yêu cầu biết thời điểm cũ; chỉ cần rõ sự kiện đang dời/hủy + mốc mới (hoặc thông báo đổi/hủy) = `HAS_SCHEDULE_CONTENT`.
