# Kết quả Benchmark End-to-End 3 Kịch bản (Chương 5)

- **Tập mẫu:** 40 mẫu cân bằng (`seed=42`, 20 POS + 20 NEG từ `test_holdout` của `schedule_filter_dataset.csv` + 1 mẫu chat bàn giao thực tế; số `hard_negative` = 18/20).
- **Ngày tham chiếu:** `2026-12-03 (Thứ năm)`.

| Kịch bản | Schedule Recall (POS=20) | Hallucination Rate (NEG=20) | Accuracy (40) | F1-score | LLM Calls | Tiết kiệm LLM | Mean Latency / mẫu | Tổng thời gian |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1. Không sàng lọc (Direct LLM 8080) | 90.0% (18/20) | 0.0% (0/20) | 95.0% | 94.7% | 40/40 | 0.0% | 3741 ms | 149.64 s |
| 2. Sàng lọc PhoBERT (8081) → LLM | 90.0% (18/20) | 0.0% (0/20) | 95.0% | 94.7% | 21/40 | 47.5% | 2972 ms | 118.88 s |
| 3. Sàng lọc TF-IDF + NB (8082) → LLM | 85.0% (17/20) | 0.0% (0/20) | 92.5% | 91.9% | 33/40 | 17.5% | 3106 ms | 124.25 s |

## Các mẫu NEG bị LLM trích xuất nhầm ở Kịch bản 1 & khả năng chặn của Gate

- Không có mẫu NEG nào bị LLM trích xuất nhầm ở Kịch bản 1.
