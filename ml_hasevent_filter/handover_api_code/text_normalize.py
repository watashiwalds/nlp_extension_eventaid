import re


def chuan_hoa_thoi_gian_viet_nam(text: str) -> str:
    """
    Chuẩn hóa tiếng Việt đời thường trước khi tách từ (ViTokenizer) và trích xuất đặc trưng.
    Dùng chung cho cả bước train và inference ở cổng 8081 (PhoBERT) và 8082 (TF-IDF + NB).
    """
    s = str(text).strip().lower()
    s = re.sub(r"\s+", " ", s)

    # Quy đổi giờ lóng / viết tắt
    s = re.sub(r"\b(\d{1,2})\s*r\b", r"\1h30", s)
    s = re.sub(r"\b(\d{1,2})\s*h\s*rưởi\b", r"\1h30", s)
    s = re.sub(r"\b(\d{1,2})\s*h?\s*kém\s*(\d{1,2})\b", r"\1h kém \2", s)
    s = re.sub(r"\b(\d{1,2}):(\d{2})\b", r"\1h\2", s)
    s = re.sub(r"\b(\d{1,2})\s*h\s*hơn\b", r"\1h00", s)

    # Quy đổi thứ & từ viết tắt phổ biến
    s = re.sub(r"\bt([2-7])\b", r"thứ \1", s)
    s = re.sub(r"\bcn\b", "chủ nhật", s)
    s = re.sub(r"\bhnay\b", "hôm nay", s)
    s = re.sub(r"\bko\b", "không", s)
    s = re.sub(r"\bdc\b", "được", s)

    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"\s+([,.!?;:])", r"\1", s)
    return s.strip()
