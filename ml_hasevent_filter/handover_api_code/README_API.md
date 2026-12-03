# Vietnamese PhoBERT Schedule Gate API

API sử dụng PhoBERT để phát hiện câu chứa thông tin lịch trình (Schedule Gate - nhãn `schedule_label`) trong đoạn văn tiếng Việt phục vụ bước sàng lọc tài liệu trước khi gọi LLM trích xuất.

## 1. Cấu trúc thư mục

```text
handover_api_code/
├── app.py
├── model_config.json
├── requirements.txt
├── README_API.md
├── postman_collection.json
└── models/
    └── phobert_schedule_classifier_final/
        ├── config.json
        ├── model.safetensors
        ├── vocab.txt
        ├── bpe.codes
        ├── tokenizer_config.json
        ├── added_tokens.json
        └── special_tokens_map.json
```

## 2. Thông số mô hình & Ngưỡng quyết định

- Checkpoint: `phobert_schedule_classifier_final` (vinai/phobert-base-v2).
- Trọng số SHA-256: `b3956c04e56b642416e92580099a09e22b864da81b7929fc3274f6d4bdf7d0c1`.
- Nhãn nhị phân:
  - `0`: `NO_SCHEDULE_CONTENT`
  - `1`: `HAS_SCHEDULE_CONTENT`
- Ngưỡng kích hoạt lịch trình (`TASK_THRESHOLD`): `0.20` (được tối ưu hóa để ưu tiên recall lịch trình).
- Công thức độ tin cậy âm: `min(1 - p_schedule)` trên các câu thực tế được mô hình chấm điểm (loại trừ câu xã giao thuần túy).

## 3. Khởi chạy dịch vụ

```bash
uvicorn app:app --host 127.0.0.1 --port 8081
```

(Hoặc dùng cổng 8000 đã được khai báo làm alias trong Extension).

## 4. Hợp đồng API & Tương thích ngược

### 4.1. Cấu trúc phản hồi `/analyze`
```json
{
  "has_task": true,
  "task_confidence": 0.9233,
  "confidence": 0.9233,
  "needs_review": false,
  "evidence": [
    {
      "sentence_index": 1,
      "sentence": "Họp lúc 14:00 thứ Sáu.",
      "task_confidence": 0.9233
    }
  ],
  "total_sentences": 1,
  "scored_sentences": 1
}
```

### 4.2. Quy tắc tương thích và Fail-Open
1. **Tiếp nhận API cũ:** Trường `scored_sentences` là trường tùy chọn (optional) trong schema phản hồi để duy trì khả năng tương thích với các bản build API cũ.
2. **Xử lý thiếu `scored_sentences`:** Extension tuyệt đối không điền `total_sentences` thay thế cho `scored_sentences`. Nếu phản hồi âm thiếu `scored_sentences`, Extension tự động chuyển về trạng thái `uncertain` (fail-open sang LLM trích xuất toàn bộ).
3. **Ràng buộc quan hệ số học:** Khi `scored_sentences` có mặt, bắt buộc thỏa mãn `0 <= scored_sentences <= total_sentences`. Bất kỳ vi phạm nào (như `scored_sentences > total_sentences`) sẽ bị Zod Schema từ chối và kích hoạt đường fail-open sang LLM.
4. **Xác thực mô hình:** Endpoint `/health` và `/analyze` trả về HTTP 503 nếu mô hình chưa sẵn sàng hoặc cấu hình `id2label` không đúng chuẩn 2 lớp (`NO_SCHEDULE_CONTENT`, `HAS_SCHEDULE_CONTENT`).

