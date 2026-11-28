# PhoBERT real-world evaluation transfer

## Mục đích

Gói này chạy đánh giá PhoBERT `schedule_label` trên tập web công khai đã duyệt.
Đây là đánh giá tổng quát hóa; không dùng dữ liệu này để train, chọn checkpoint hoặc chọn threshold.

## File chính

- `NLP.ipynb`: notebook train PhoBERT theo `schedule_label`.
- `phobert_schedule_gate_dataset.xlsx`: bộ dữ liệu mồi 400 mẫu với split cố định.
- `phobert_public_web_candidates_batch1_reviewed.xlsx`: 30 mẫu web công khai đã có `final_label`.
- `phobert_real_world_test_template.xlsx`: mẫu nhập batch web/email/tin nhắn đã ẩn danh sau này.
- `skills/phobert-schedule-test/SKILL.md`: giao thức chạy và xuất kết quả.

## Bắt buộc trước khi chạy

1. Chỉ dùng checkpoint đã train trên nhãn `schedule_label`:
   `0 = NO_SCHEDULE_CONTENT`, `1 = HAS_SCHEDULE_CONTENT`.
2. Không dùng service `ml_hasevent_filter` hoặc checkpoint TASK/NON_TASK cũ.
3. Không train lại và không chỉnh threshold theo batch web này.
4. Dùng threshold đã khóa: `0.20`.
5. Đọc cột `final_label`, không dùng `suggested_label` làm nhãn vàng.

## Kết quả cần xuất

Xuất vào `results_phobert_realworld/` theo các tên tệp bắt buộc trong skill.
Nếu có false negative, kết luận phải giữ mode `report`; không bật `screen`.
