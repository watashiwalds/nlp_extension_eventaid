import json
import os
import re
from pathlib import Path

import torch
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from pyvi import ViTokenizer
from transformers import AutoModelForSequenceClassification, AutoTokenizer
from text_normalize import chuan_hoa_thoi_gian_viet_nam


# ============================================================
# 1. CẤU HÌNH VÀ THIẾT LẬP
# ============================================================
BASE_DIR = Path(__file__).resolve().parent

CONFIG_FILE = BASE_DIR / "model_config.json"
MODEL_CONFIG = {}
if CONFIG_FILE.exists():
    try:
        with open(CONFIG_FILE, "r", encoding="utf-8") as f:
            MODEL_CONFIG = json.load(f)
    except Exception as e:
        print(f"Warning: Không đọc được {CONFIG_FILE}: {e}")

default_rel_path = MODEL_CONFIG.get("model_path", "./models/phobert_schedule_classifier_final")
default_model_dir = (BASE_DIR / default_rel_path).resolve()

# Khóa cứng đường dẫn, LOẠI BỎ hoàn toàn đường fallback ngầm về mô hình phân loại cũ (Audit A1)
MODEL_DIR = Path(os.getenv("MODEL_DIR", str(default_model_dir))).resolve()

MAX_LENGTH = int(MODEL_CONFIG.get("max_length", 128))
TASK_THRESHOLD = float(os.getenv("TASK_THRESHOLD", str(MODEL_CONFIG.get("task_threshold", 0.20))))
REVIEW_THRESHOLD = float(os.getenv("REVIEW_THRESHOLD", str(MODEL_CONFIG.get("review_threshold", 0.65))))

DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")


# ============================================================
# 2. NẠP MODEL VÀ XÁC THỰC CHECKPOINT (A1)
# ============================================================
model_ready = False
model_error = None
tokenizer = None
model = None

def validate_checkpoint_config(raw_cfg: dict) -> tuple[bool, str]:
    id2label = raw_cfg.get("id2label", {})
    if not id2label:
        return False, "config.json không có trường id2label."
    if len(id2label) != 2:
        return False, (
            f"Checkpoint sai số lượng lớp! Bài toán Schedule Gate yêu cầu đúng 2 lớp nhị phân. "
            f"Thực tế cấu hình có {len(id2label)} lớp: {id2label}."
        )
    l0 = id2label.get(0, id2label.get("0"))
    l1 = id2label.get(1, id2label.get("1"))
    if l0 != "NO_SCHEDULE_CONTENT" or l1 != "HAS_SCHEDULE_CONTENT":
        return False, (
            f"Checkpoint sai nhãn bài toán Schedule Gate! "
            f"Yêu cầu: 0='NO_SCHEDULE_CONTENT', 1='HAS_SCHEDULE_CONTENT'. "
            f"Thực tế: 0='{l0}', 1='{l1}'."
        )
    return True, ""


if not MODEL_DIR.exists():
    model_error = (
        f"Không tìm thấy model tại: {MODEL_DIR}. "
        "Hãy đảm bảo checkpoint phobert_schedule_classifier_final đã được xuất hoặc thiết lập biến môi trường MODEL_DIR."
    )
    print(f"ERROR: {model_error}")
else:
    try:
        # Kiểm tra config.json trước khi nạp trọng số
        cfg_path = MODEL_DIR / "config.json"
        if not cfg_path.exists():
            raise FileNotFoundError(f"Không tìm thấy config.json tại {MODEL_DIR}")

        with open(cfg_path, "r", encoding="utf-8") as f:
            raw_cfg = json.load(f)

        valid_cfg, cfg_err = validate_checkpoint_config(raw_cfg)
        if not valid_cfg:
            raise ValueError(cfg_err)

        tokenizer = AutoTokenizer.from_pretrained(str(MODEL_DIR), use_fast=False, local_files_only=True)
        model = AutoModelForSequenceClassification.from_pretrained(str(MODEL_DIR), local_files_only=True)
        model.to(DEVICE)
        model.eval()
        model_ready = True
    except Exception as e:
        model_error = f"Lỗi nạp checkpoint tại {MODEL_DIR}: {e}"
        print(f"ERROR: {model_error}")
        tokenizer = None
        model = None
        model_ready = False


# ============================================================
# 3. KHỞI TẠO API + CORS
# ============================================================
app = FastAPI(
    title="Vietnamese PhoBERT Schedule Gate API",
    version="1.2.0",
    description="Phát hiện các câu chứa thông tin lịch trình (Schedule Gate) trong đoạn văn tiếng Việt phục vụ sàng lọc tài liệu trước khi gọi LLM trích xuất."
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ============================================================
# 4. SCHEMAS
# ============================================================
class AnalyzeRequest(BaseModel):
    text: str = Field(
        ...,
        min_length=1,
        max_length=5000,
        description="Đoạn văn tiếng Việt cần phân tích."
    )


class SentenceEvidence(BaseModel):
    sentence_index: int
    sentence: str
    task_confidence: float


class AnalyzeResponse(BaseModel):
    has_task: bool
    confidence: float
    needs_review: bool
    evidence: list[SentenceEvidence]
    total_sentences: int
    scored_sentences: int


# ============================================================
# 5. XỬ LÝ VĂN BẢN VÀ LUẬT XÃ GIAO (A2)
# ============================================================
def lam_sach_van_ban(text: str) -> str:
    text = str(text).strip()
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"\s+([,.!?;:])", r"\1", text)
    return text


def tach_cau_tieng_viet(text: str) -> list[str]:
    # Tách trước khi làm sạch để vẫn nhận biết được ký tự xuống dòng.
    cac_cau = re.split(r"(?<=[.!?])\s+|\n+", str(text).strip())

    return [
        lam_sach_van_ban(cau)
        for cau in cac_cau
        if len(lam_sach_van_ban(cau)) >= 2
    ]


def la_cau_xa_giao(cau: str) -> bool:
    """
    Kiểm tra xem câu có phải là câu xã giao thuần túy hay không.
    CHỈ áp dụng với các cụm độc lập, khớp toàn câu, không có nội dung bổ sung.
    TUYỆT ĐỐI không dùng .startswith() để tránh bỏ qua các câu có chứa lịch trình
    (ví dụ: 'Cảm ơn mọi người, cuộc họp chuyển sang 14:00 thứ Sáu.').
    """
    cau_chuan = re.sub(r"[^\w\s]", "", str(cau).lower())
    cau_chuan = re.sub(r"\s+", " ", cau_chuan).strip()

    cac_cum_xa_giao_thuan_tuy = {
        "mãi iu", "mai iu", "haha", "hihi", "hehe",
        "ok", "oke", "okey", "ok nha", "oki",
        "cảm ơn", "xin cảm ơn", "cảm ơn nhiều", "cảm ơn nha", "cảm ơn nhé",
        "cảm ơn mọi người", "cảm ơn cả nhà", "cảm ơn tất cả mọi người",
        "xin cảm ơn mọi người", "xin cảm ơn cả nhà",
        "thanks", "thank you", "thank u",
        "chúc mọi người", "chúc cả nhà", "chúc một ngày tốt lành",
        "chào mọi người", "chào cả nhà", "xin chào"
    }

    return cau_chuan in cac_cum_xa_giao_thuan_tuy


# ============================================================
# 6. DỰ ĐOÁN MỘT CÂU
# ============================================================
def du_doan_xac_suat_task(cau: str) -> float:
    if model is None or tokenizer is None:
        raise RuntimeError("Mô hình PhoBERT chưa được nạp.")
    cau_sach = chuan_hoa_thoi_gian_viet_nam(lam_sach_van_ban(cau))
    cau_da_tach_tu = ViTokenizer.tokenize(cau_sach)

    dau_vao = tokenizer(
        cau_da_tach_tu,
        return_tensors="pt",
        truncation=True,
        max_length=MAX_LENGTH,
        padding=True
    )

    dau_vao = {
        key: value.to(DEVICE)
        for key, value in dau_vao.items()
    }

    with torch.no_grad():
        logits = model(**dau_vao).logits
        xac_suat = torch.softmax(logits, dim=1)[0]

    # label 0 = NO_SCHEDULE_CONTENT, label 1 = HAS_SCHEDULE_CONTENT
    return float(xac_suat[1].detach().cpu().item())


# ============================================================
# 7. ENDPOINTS (A1, A2, A3)
# ============================================================
@app.get("/health")
def health_check():
    if not model_ready:
        return JSONResponse(
            status_code=503,
            content={
                "status": "error",
                "model": None,
                "error": model_error,
                "threshold": TASK_THRESHOLD
            }
        )
    return {
        "status": "ok",
        "model": "PhoBERT Schedule Gate (schedule_label)",
        "device": str(DEVICE),
        "threshold": TASK_THRESHOLD
    }


@app.post("/analyze", response_model=AnalyzeResponse)
def analyze(request: AnalyzeRequest):
    if not model_ready or model is None or tokenizer is None:
        raise HTTPException(
            status_code=503,
            detail=f"Dịch vụ PhoBERT chưa sẵn sàng: {model_error}"
        )

    cac_cau = tach_cau_tieng_viet(request.text)

    if not cac_cau:
        return {
            "has_task": False,
            "confidence": 0.0,
            "needs_review": False,
            "evidence": [],
            "total_sentences": 0,
            "scored_sentences": 0
        }

    bang_chung = []
    xac_suat_non_task = []

    for chi_so, cau in enumerate(cac_cau, start=1):
        # Câu xã giao thuần túy được bỏ qua:
        # - KHÔNG gọi model PhoBERT
        # - KHÔNG gán điểm âm giả 1.0 vào xac_suat_non_task
        # - KHÔNG tính vào scored_sentences
        if la_cau_xa_giao(cau):
            continue

        prob_task = du_doan_xac_suat_task(cau)
        prob_non_task = 1.0 - prob_task
        xac_suat_non_task.append(prob_non_task)

        if prob_task >= TASK_THRESHOLD:
            bang_chung.append({
                "sentence_index": chi_so,
                "sentence": cau,
                "task_confidence": round(prob_task, 4)
            })

    has_task = len(bang_chung) > 0
    scored_sentences = len(xac_suat_non_task)

    # Nếu có TASK: confidence = xác suất TASK cao nhất.
    # Nếu không có TASK:
    #   - Không có câu nào được chấm: confidence = 0.0 (không đủ bằng chứng để tự tin bỏ qua)
    #   - Có câu được chấm: confidence = min(xac_suat_non_task) (câu yếu nhất quyết định)
    if has_task:
        confidence = max(
            item["task_confidence"]
            for item in bang_chung
        )
    else:
        if scored_sentences == 0:
            confidence = 0.0
        else:
            confidence = min(xac_suat_non_task)

    return {
        "has_task": has_task,
        "confidence": round(confidence, 4),
        "needs_review": bool(
            has_task and confidence < REVIEW_THRESHOLD
        ),
        "evidence": bang_chung,
        "total_sentences": len(cac_cau),
        "scored_sentences": scored_sentences
    }
