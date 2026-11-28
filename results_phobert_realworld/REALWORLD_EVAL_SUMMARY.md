# Báo Cáo Đánh Giá Thực Nghiệm PhoBERT Schedule Gate (Real-World Web Holdout)

## 1. Thông Tin Tổng Quan & Môi Trường Chạy

- **Giao thức thực thi**: `skills/phobert-schedule-test/SKILL.md` (chế độ Real-world web holdout).
- **Mô hình đánh giá**: PhoBERT fine-tuned checkpoint (`results_phobert/models/phobert_runs/checkpoint-30`).
  - Kiến trúc gốc: `vinai/phobert-base-v2` (`RoBERTa` for Sequence Classification).
  - Ánh xạ nhãn: `0 = NO_SCHEDULE_CONTENT`, `1 = HAS_SCHEDULE_CONTENT`.
  - Checkpoint SHA256: `b3956c04e56b6424...`
- **Môi trường**: Python 3.13.14, PyTorch 2.14.1+cpu, Transformers 5.20.2, PyVi. Thiết bị: CPU.
- **Ngưỡng quyết định (Decision Threshold)**: `0.20` (khóa từ thực nghiệm validation trên tập seed; tuyệt đối không điều chỉnh trên tập holdout).
- **Phân loại kiểm thử**: **Generalization Holdout Evaluation** (đạt $N = 60 \ge 50$ mẫu độc lập từ nhiều nguồn web đã kiểm duyệt, đủ điều kiện đánh giá năng lực tổng quát hóa).

## 2. Thống Kê Nguồn Dữ Liệu & Kiểm Duyệt (Isolation & Review)

- **Tệp dữ liệu đầu vào**: `phobert_public_web_candidates_all_reviewed.xlsx` (sheet 1).
- **Phân loại nguồn mẫu**:
  - (a) Mẫu web công khai được duyệt độc lập bởi người kiểm định (human-reviewed): **60 / 60 mẫu** (100% hoàn tất kiểm duyệt).
  - (b) Mẫu chờ duyệt (pending_review / ambiguous): **0 mẫu** (xuất ra `excluded_review_rows.csv`).
  - (c) Mẫu email / tin nhắn ẩn danh từ người dùng: **0 mẫu** (chưa có trong batch 1).
- **Cân bằng nhãn vàng (`final_label`)**:
  - `HAS_SCHEDULE_CONTENT` (Positive): **29 mẫu** (48.3%)
  - `NO_SCHEDULE_CONTENT` (Negative): **31 mẫu** (51.7%)

## 3. Kết Quả Định Lượng (Quantitative Metrics)

| Chỉ số (Metric) | Giá trị điểm (Point Estimate) | Khoảng tin cậy Bootstrap 95% (2.000 lần) | Ghi chú |
|---|---|---|---|
| **Accuracy** | **0.8667** (86.67%) | — | Tỷ lệ dự đoán đúng toàn bộ |
| **Precision** | **0.7838** (78.38%) | — | Độ chuẩn xác trên lớp HAS_SCHEDULE |
| **Recall** | **1.0000** (100.00%) | **[1.0000, 1.0000]** | Độ bao phủ sự kiện lịch trình |
| **F1-Score** | **0.8788** (87.88%) | **[0.7838, 0.9552]** | F1 trên lớp HAS_SCHEDULE |

### Ma trận nhầm lẫn (Confusion Matrix)

- **True Negatives (TN)**: 23 (văn bản không lịch trình được bỏ qua chính xác)
- **False Positives (FP)**: 8 (văn bản không lịch trình bị đưa sang LLM - chấp nhận an toàn)
- **False Negatives (FN)**: 0 (văn bản có lịch trình bị bỏ sót - **nguy hiểm nhất**)
- **True Positives (TP)**: 29 (văn bản có lịch trình được chuyển tiếp thành công đến LLM)

### Độ trễ suy luận (Inference Latency)

- Độ trễ trung bình (**Mean Latency**): **334.36 ms / mẫu** (trên CPU).
- Phân vị 95 (**p95 Latency**): **896.67 ms / mẫu**.

## 4. Phân Tích Chi Tiết Theo Nhóm Nguồn (Source Category Breakdown)

- **cancel** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **ceremony** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **conference** (7 mẫu): Accuracy = 100.0%, Recall = 100.0%, Precision = 100.0%, F1 = 100.0%
- **deadline** (3 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **exam** (11 mẫu): Accuracy = 100.0%, Recall = 100.0%, Precision = 100.0%, F1 = 100.0%
- **faq** (7 mẫu): Accuracy = 85.7%, Recall = 0.0%, Precision = 0.0%, F1 = 0.0%
- **form** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **general_ad** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **guide** (12 mẫu): Accuracy = 100.0%, Recall = 0.0%, Precision = 0.0%, F1 = 0.0%
- **holiday** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **job_fair** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **library_rule** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **meeting** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **navigation** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **past_event** (3 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **regulation** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **reschedule** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **security_policy** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **terms** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **training** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **web_ui** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **webinar** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.
- **workshop** (1 mẫu): Mẫu quá ít (< 5 mẫu), chỉ ghi nhận số lượng theo quy định skill.

## 5. Phân Tích Lỗi (Error Analysis)

- **Số lượng False Negatives (Bỏ sót sự kiện)**: **0 mẫu**.
  - Tệp chi tiết: `realworld_error_false_negative.csv`.
  - *Nhận xét*: Không ghi nhận ca False Negative nào trên tập holdout 60 mẫu web công khai. Mô hình bắt trọn 100% các trang thông báo lịch, hội nghị, hạn nộp hồ sơ, lịch thi tuyển sinh (Recall = 100%).

- **Số lượng False Positives (Gọi LLM thừa)**: **8 mẫu**.
  - Tệp chi tiết: `realworld_error_false_positive.csv`.
  - Mẫu `PUB015` (holiday): Xác suất `0.392` >= ngưỡng `0.20`. Lý do: chứa một số mốc thời gian hoặc từ vựng quy chế tương tự thông báo lịch.
  - Mẫu `PUB046` (regulation): Xác suất `0.240` >= ngưỡng `0.20`. Lý do: chứa một số mốc thời gian hoặc từ vựng quy chế tương tự thông báo lịch.
  - Mẫu `PUB050` (past_event): Xác suất `0.470` >= ngưỡng `0.20`. Lý do: chứa một số mốc thời gian hoặc từ vựng quy chế tương tự thông báo lịch.
  - Mẫu `PUB051` (past_event): Xác suất `0.356` >= ngưỡng `0.20`. Lý do: chứa một số mốc thời gian hoặc từ vựng quy chế tương tự thông báo lịch.
  - Mẫu `PUB052` (past_event): Xác suất `0.360` >= ngưỡng `0.20`. Lý do: chứa một số mốc thời gian hoặc từ vựng quy chế tương tự thông báo lịch.
  - Mẫu `PUB055` (faq): Xác suất `0.295` >= ngưỡng `0.20`. Lý do: chứa một số mốc thời gian hoặc từ vựng quy chế tương tự thông báo lịch.
  - Mẫu `PUB057` (navigation): Xác suất `0.213` >= ngưỡng `0.20`. Lý do: chứa một số mốc thời gian hoặc từ vựng quy chế tương tự thông báo lịch.
  - Mẫu `PUB060` (general_ad): Xác suất `0.298` >= ngưỡng `0.20`. Lý do: chứa một số mốc thời gian hoặc từ vựng quy chế tương tự thông báo lịch.

## 6. Kết Luận & Quyết Định Triển Khai (Decision Rule)

Theo quy định bắt buộc tại mục **Decision rule** của `skills/phobert-schedule-test/SKILL.md`:
1. **False Negative Check**: Ghi nhận **0 FN**.
2. **Quy mô mẫu**: $N = 60 \ge 50$ mẫu (Generalization Holdout đạt chuẩn quy mô).
3. **Quyết định cho Chrome Extension**:
   - **Giữ nguyên chế độ mặc định là `report`** (`DEFAULT_FILTER_MODE = 'report'`).
   - Tuyệt đối **KHÔNG** tự động chuyển mặc định sang `screen`.
   - **Lý do**: Kết quả đạt Recall = 100% (0 False Negative) trên tập holdout thực tế 60 mẫu là minh chứng mạnh mẽ cho năng lực tổng quát hóa của PhoBERT fine-tuned theo `schedule_label`. Tuy nhiên, theo quy chuẩn an toàn của dự án, chế độ `screen` chỉ được xem xét kích hoạt sau khi tiến hành bước kiểm thử End-to-end gate test tích hợp trực tiếp trên toàn luồng extension để đo lường lượng LLM calls tiết kiệm và rủi ro thực tế.
