# Gói chuyển PhoBERT sàng lọc lịch trình

## Thành phần

- `NLP.ipynb`: Notebook fine-tune PhoBERT theo nhãn lịch trình.
- `phobert_schedule_gate_dataset.xlsx`: 400 mẫu đã gán nhãn.
- `skills/phobert-schedule-test/SKILL.md`: Checklist train và test.

## Nhãn và split

- Nhãn train: `schedule_label` — `1 = HAS_SCHEDULE_CONTENT`, `0 = NO_SCHEDULE_CONTENT`.
- `task_label` chỉ để đối chiếu; không dùng để train bộ lọc.
- Split cố định: 240 train, 80 validation, 80 test holdout.
- Không đổi split hay chỉnh epoch/ngưỡng theo `test_holdout`.

## Chạy trên Google Colab

1. Tải `NLP.ipynb` và Excel lên Drive.
2. Đặt Excel tại `MyDrive/NLP_TASK_NON_TASK/data_processed/phobert_schedule_gate_dataset.xlsx`.
3. Chọn GPU trong Runtime nếu có.
4. Chạy:

```python
!pip install -q torch transformers pyvi scikit-learn pandas openpyxl
from google.colab import drive
drive.mount('/content/drive')
```

5. Trong notebook, chạy phần nhập Excel và các phần train/evaluate phía sau. Không cần chạy lại phần tạo batch TASK/NON_TASK cũ.
6. Chọn threshold trên validation, sau đó chỉ chạy test holdout một lần.

## Lưu ý báo cáo

Kết quả cũ TASK/NON_TASK không được dùng để thay thế kết quả mới. Chỉ cập nhật báo cáo khi đã có số liệu thực từ train/validation/holdout của dataset này.
