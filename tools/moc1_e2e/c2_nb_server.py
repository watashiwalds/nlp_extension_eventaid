"""
tools/moc1_e2e/c2_nb_server.py
Isolated local FastAPI server for C2 (TF-IDF + Naive Bayes, C2-Rec Guarded) on 127.0.0.1:8082.
Wraps tools/dot_c/c2_decision_core.py and scratch/dot_c/c2_naive_bayes_model.joblib without modifying
any existing file in tools/dot_b, tools/dot_c, ml_hasevent_filter, or extension/src.
Enforces strict end-to-end fail-open (uncertain -> FORWARD) on any runtime exception.
"""

import hashlib
import os
import sys
import time
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"

from fastapi import FastAPI
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools/dot_b"))
sys.path.insert(0, str(ROOT / "tools/dot_c"))
sys.path.insert(0, str(ROOT / "ml_hasevent_filter/handover_api_code"))

import app as phobert_api  # noqa: E402
from c2_decision_core import (  # noqa: E402
    C2_REC_MIN_SCORED_SENTENCES,
    C2_REC_RESCUE_ENABLED,
    C2_REC_SKIP_CONFIDENCE,
    C2_REC_THRESHOLD,
    WINDOW_CHARS,
    score_and_decide_c2_rec,
)
import joblib  # noqa: E402
from pyvi import ViTokenizer  # noqa: E402

MODELS_DIR_ARTIFACT = ROOT / "ml_hasevent_filter/handover_api_code/models/c2_naive_bayes_model.joblib"
LEGACY_ARTIFACT = ROOT / "scratch/dot_c/c2_naive_bayes_model.joblib"
MANIFEST_PATH = ROOT / "ml_hasevent_filter/handover_api_code/models/c2_naive_bayes_manifest.json"
MODEL_PATH = MODELS_DIR_ARTIFACT if MODELS_DIR_ARTIFACT.exists() else LEGACY_ARTIFACT
EXPECTED_ARTIFACT_SHA256 = "a90040073782955a0c486b8cadccb48d8e9d22d14466f32ecbf50b5467c83295"
if MANIFEST_PATH.exists():
    try:
        import json as _json
        EXPECTED_ARTIFACT_SHA256 = _json.loads(MANIFEST_PATH.read_text(encoding="utf-8")).get(
            "artifact_sha256", EXPECTED_ARTIFACT_SHA256
        )
    except Exception:
        pass


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


nb_pipeline = None
model_ready = False
model_error = None
artifact_sha256 = None

try:
    artifact_sha256 = sha256_file(MODEL_PATH)
    if artifact_sha256 != EXPECTED_ARTIFACT_SHA256:
        raise ValueError(f"C2 artifact SHA-256 mismatch: {artifact_sha256} != {EXPECTED_ARTIFACT_SHA256}")
    nb_pipeline = joblib.load(MODEL_PATH)
    # Warmup tokenizer + NB classifier once on startup
    _ = nb_pipeline.predict_proba(
        [ViTokenizer.tokenize(phobert_api.chuan_hoa_thoi_gian_viet_nam("Khởi động bộ phân loại lịch trình."))]
    )
    model_ready = True
except Exception as exc:
    model_error = f"{type(exc).__name__}: {exc}"
    model_ready = False

api = FastAPI(title="EventAid C2 TF-IDF + Naive Bayes Gate", version="1.0.0")


class DecideRequest(BaseModel):
    text: str
    effective_chars: int = 20000


class AnalyzeRequest(BaseModel):
    text: str


@api.get("/health")
def health():
    if not model_ready:
        return {"status": "error", "error": model_error}
    return {
        "status": "ok",
        "model": "c2_tfidf_naive_bayes_guarded",
        "artifact_sha256": artifact_sha256,
        "config": {
            "threshold": C2_REC_THRESHOLD,
            "skip_confidence": C2_REC_SKIP_CONFIDENCE,
            "min_scored_sentences": C2_REC_MIN_SCORED_SENTENCES,
            "rescue_enabled": C2_REC_RESCUE_ENABLED,
            "window_chars": WINDOW_CHARS,
        },
    }


@api.post("/decide")
def decide(req: DecideRequest):
    t0 = time.perf_counter()
    if not model_ready or nb_pipeline is None:
        lat_ms = (time.perf_counter() - t0) * 1000.0
        return {
            "applied": False,
            "action": "FORWARD",
            "decision": "uncertain",
            "confidence": None,
            "evidence_count": 0,
            "total_sentences": 0,
            "scored_sentences": 0,
            "window_count": 0,
            "reason": f"model_not_ready_fail_open ({model_error})",
            "server_compute_ms": round(lat_ms, 4),
        }

    try:
        limit = max(0, min(len(req.text), int(req.effective_chars)))
        clipped = req.text[:limit]
        dec, win_analyses, compute_ms = score_and_decide_c2_rec(
            clipped,
            nb_pipeline,
            threshold=C2_REC_THRESHOLD,
            skip_conf=C2_REC_SKIP_CONFIDENCE,
            min_scored=C2_REC_MIN_SCORED_SENTENCES,
            rescue_enabled=C2_REC_RESCUE_ENABLED,
        )
        return {
            "applied": True,
            "action": dec["action"],
            "decision": dec["decision"],
            "confidence": dec["confidence"],
            "evidence_count": dec["evidence_count"],
            "total_sentences": dec["total_sentences"],
            "scored_sentences": dec["scored_sentences"],
            "window_count": dec["window_count"],
            "reason": dec["reason"],
            "server_compute_ms": round(compute_ms, 4),
        }
    except Exception as exc:
        lat_ms = (time.perf_counter() - t0) * 1000.0
        return {
            "applied": False,
            "action": "FORWARD",
            "decision": "uncertain",
            "confidence": None,
            "evidence_count": 0,
            "total_sentences": 0,
            "scored_sentences": 0,
            "window_count": 0,
            "reason": f"outer_exception_fail_open ({type(exc).__name__}: {exc})",
            "server_compute_ms": round(lat_ms, 4),
        }


@api.post("/analyze")
def analyze(req: AnalyzeRequest):
    """Tương thích với PhobertTaskFilter của Extension (cổng 8082)."""
    if not model_ready or nb_pipeline is None:
        return {
            "has_task": False,
            "confidence": 0.0,
            "needs_review": True,
            "evidence": [],
            "total_sentences": 0,
            "scored_sentences": 0,
        }

    sents = phobert_api.tach_cau_tieng_viet(req.text or "")
    scored_probs: list[float] = []
    evidence: list[dict] = []
    for s in sents:
        if phobert_api.la_cau_xa_giao(s):
            continue
        clean = phobert_api.chuan_hoa_thoi_gian_viet_nam(phobert_api.lam_sach_van_ban(s))
        tok = ViTokenizer.tokenize(clean)
        p_has = float(nb_pipeline.predict_proba([tok])[0][1])
        scored_probs.append(p_has)
        if p_has >= C2_REC_THRESHOLD:
            evidence.append({"sentence": s, "task_confidence": round(p_has, 4)})

    has_task = len(evidence) > 0
    scored_cnt = len(scored_probs)
    if has_task:
        conf = round(max(item["task_confidence"] for item in evidence), 4)
    elif scored_cnt == 0:
        conf = 0.0
    else:
        conf = round(min(1.0 - p for p in scored_probs), 4)

    return {
        "has_task": has_task,
        "confidence": conf,
        "needs_review": not has_task and conf < C2_REC_SKIP_CONFIDENCE,
        "evidence": evidence,
        "total_sentences": len(sents),
        "scored_sentences": scored_cnt,
    }
