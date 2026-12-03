import csv
import hashlib
import json
import os
import platform
import random
import re
import statistics
import sys
import time
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"

import numpy as np
import pandas as pd
import sklearn
import torch
import transformers
from pyvi import ViTokenizer
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_score, recall_score
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import Pipeline
from sklearn.svm import LinearSVC

ROOT = Path(__file__).resolve().parents[2]
DOT_B = ROOT / "tools/dot_b"
QA_M2_DIR = DOT_B / "m2_qa_accepted"
OUT_DIR = DOT_B / "data_m3"
OUT_DIR.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(ROOT / "ml_hasevent_filter/handover_api_code"))
import app as phobert_api  # noqa: E402

SEED = 42
random.seed(SEED)
np.random.seed(SEED)
torch.manual_seed(SEED)

LABELS = ["HAS_SCHEDULE_CONTENT", "NO_SCHEDULE_CONTENT"]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_qa_archive_checksums():
    sums_path = QA_M2_DIR / "SHA256SUMS"
    for line in sums_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        expected_hash, rel_path = line.split(None, 1)
        actual_hash = sha256_file(QA_M2_DIR / rel_path.strip())
        assert actual_hash == expected_hash, f"Checksum mismatch for {rel_path}: {actual_hash} != {expected_hash}"


def load_dev_dataset() -> pd.DataFrame:
    qa_frags_path = QA_M2_DIR / "data_m2/m2_fragments.csv"
    with open(qa_frags_path, "r", encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    dev_rows = [r for r in rows if r["split"] == "dev"]
    assert len(dev_rows) == 40, f"Expected exactly 40 dev fragments, got {len(dev_rows)}"
    assert all(r["split"] == "dev" for r in dev_rows), "Non-dev row detected!"

    # Load working reference labels cleanly without ever touching test_final
    prop_path = DOT_B / "data_m2/m2_ai_proposals_INTERNAL_ONLY.csv"
    with open(prop_path, "r", encoding="utf-8-sig", newline="") as f:
        prop_map = {
            r["item_id"]: r["proposed_label"]
            for r in csv.DictReader(f)
            if r["item_level"] == "fragment" and r["split"] == "dev"
        }

    enriched = []
    for r in dev_rows:
        fid = r["fragment_id"]
        qa_final = r["final_label"].strip()
        origin = r["origin_batch"]
        if qa_final:
            working_ref = qa_final
            ref_prov = "QA_OR_PO_ADJUDICATED_FINAL"
        elif origin == "M1_original_pilot":
            working_ref = prop_map[fid]
            ref_prov = "M1_GUIDELINE_V1_1_PROPOSAL"
        else:
            working_ref = prop_map[fid]
            ref_prov = "M2_PROVISIONAL_AI_PROPOSAL"

        enriched.append({
            "fragment_id": fid,
            "doc_id": r["doc_id"],
            "group_id": r["group_id"],
            "split": r["split"],
            "origin_batch": origin,
            "label_status": r["label_status"],
            "exact_input": r["exact_input"],
            "source": r["source"],
            "modification_level": r["modification_level"],
            "has_hhmm_syntax": r["has_hhmm_syntax"],
            "qa_final_label": qa_final,
            "working_ref_label": working_ref,
            "ref_label_provenance": ref_prov,
        })
    return pd.DataFrame(enriched)


def load_train_and_val():
    df_raw = pd.read_excel(ROOT / "phobert_schedule_gate_dataset.xlsx", sheet_name="Dataset")
    assert len(df_raw) == 400
    df = df_raw.rename(columns={"text": "sentence", "schedule_label": "label"}).copy()
    df["text_clean"] = df["sentence"].apply(phobert_api.lam_sach_van_ban)
    df["text_tokenized"] = df["text_clean"].apply(ViTokenizer.tokenize)
    df_train = df[df["split"] == "train"].copy()
    df_val = df[df["split"] == "validation"].copy()
    assert len(df_train) == 240 and len(df_val) == 80
    return df_train, df_val


def train_classical_baselines(df_train: pd.DataFrame, df_val: pd.DataFrame):
    X_train, y_train = df_train["text_tokenized"], df_train["label"]
    X_val, y_val = df_val["text_tokenized"], df_val["label"]

    # 1. Naive Bayes (matching run_phobert_experiment.py)
    t0 = time.perf_counter()
    model_nb = Pipeline([
        ("tfidf", TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)),
        ("nb", MultinomialNB(alpha=0.5)),
    ]).fit(X_train, y_train)
    nb_fit_ms = (time.perf_counter() - t0) * 1000.0

    # 2. Logistic Regression (matching run_phobert_experiment.py)
    t0 = time.perf_counter()
    model_lr = Pipeline([
        ("tfidf", TfidfVectorizer(ngram_range=(1, 2))),
        ("lr", LogisticRegression(C=2.0, class_weight="balanced", max_iter=2000, random_state=SEED)),
    ]).fit(X_train, y_train)
    lr_fit_ms = (time.perf_counter() - t0) * 1000.0

    # 3. Linear SVM (exact validation selection from run_phobert_experiment.py)
    svm_grid = [
        {"ngram_range": (1, 1), "C": 0.5, "class_weight": "balanced"},
        {"ngram_range": (1, 1), "C": 1.0, "class_weight": "balanced"},
        {"ngram_range": (1, 1), "C": 2.0, "class_weight": "balanced"},
        {"ngram_range": (1, 2), "C": 0.5, "class_weight": "balanced"},
        {"ngram_range": (1, 2), "C": 1.0, "class_weight": "balanced"},
        {"ngram_range": (1, 2), "C": 2.0, "class_weight": "balanced"},
        {"ngram_range": (1, 2), "C": 1.0, "class_weight": None},
    ]
    best_score = None
    best_cfg = None
    best_svm = None
    for ch in svm_grid:
        clf = Pipeline([
            ("tfidf", TfidfVectorizer(ngram_range=ch["ngram_range"])),
            ("svm", LinearSVC(C=ch["C"], class_weight=ch["class_weight"], random_state=SEED)),
        ]).fit(X_train, y_train)
        preds = clf.predict(X_val)
        key = (
            round(f1_score(y_val, preds, pos_label=1, zero_division=0), 8),
            round(recall_score(y_val, preds, pos_label=1, zero_division=0), 8),
            round(precision_score(y_val, preds, pos_label=1, zero_division=0), 8),
        )
        if best_score is None or key > best_score:
            best_score = key
            best_cfg = ch
            best_svm = clf

    t0 = time.perf_counter()
    best_svm = Pipeline([
        ("tfidf", TfidfVectorizer(ngram_range=best_cfg["ngram_range"])),
        ("svm", LinearSVC(C=best_cfg["C"], class_weight=best_cfg["class_weight"], random_state=SEED)),
    ]).fit(X_train, y_train)
    svm_fit_ms = (time.perf_counter() - t0) * 1000.0

    return {
        "nb": (model_nb, nb_fit_ms, "ngram=(1,2), sublinear_tf=True, MultinomialNB(alpha=0.5)"),
        "lr": (model_lr, lr_fit_ms, "ngram=(1,2), LogisticRegression(C=2.0, class_weight=balanced)"),
        "svm": (best_svm, svm_fit_ms, f"ngram={best_cfg['ngram_range']}, LinearSVC(C={best_cfg['C']}, cw={best_cfg['class_weight']})"),
    }


# ============================================================
# VIETNAMESE TEMPORAL RULE BASELINE & HH:MM DIAGNOSTIC
# ============================================================
RE_EXPLICIT_TIME = re.compile(r"\b\d{1,2}\s*(?::|h|giờ)\s*(?:\d{2})?\b", re.IGNORECASE)
RE_EXPLICIT_DATE = re.compile(
    r"\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b"
    r"|ngày\s+\d{1,2}(?:\s+tháng\s+\d{1,2})?(?:\s+năm\s+\d{4})?"
    r"|tháng\s+\d{1,2}(?:\s*/\s*\d{4}|\s+năm\s+\d{4})?",
    re.IGNORECASE,
)
RE_RELATIVE_DAY = re.compile(
    r"\b(?:thứ\s+(?:hai|ba|tư|năm|sáu|bảy|[2-7])|chủ\s+nhật|hôm\s+nay|ngày\s+mai|ngày\s+kia|chiều\s+mai|sáng\s+mai|sáng\s+hôm\s+sau|tuần\s+(?:này|tới|sau)|tháng\s+(?:này|tới|sau))\b",
    re.IGNORECASE,
)
RE_SCHEDULE_ACTION = re.compile(
    r"(?:họp|phiên\s+họp|cuộc\s+họp|lịch|hạn(?:\s+cuối|\s+chót)?|thời\s+hạn|deadline|nộp|xác\s+nhận|đăng\s+ký|bảo\s+vệ|thi\b|kiểm\s+tra|hội\s+thảo|seminar|workshop|tập\s+huấn|khai\s+mạc|khai\s+giảng|tổ\s+chức|diễn\s+ra|bắt\s+đầu|thu\s+học\s+phí|rời|dời|hoãn|chuyển\s+sang|hủy|tạm\s+hủy|tạm\s+ngưng|tạm\s+đóng|mở\s+(?:cửa\s+)?(?:phục\s+vụ\s+)?(?:trở\s+)?lại|mở\s+cổng|mở\s+khóa|hiến\s+máu|phỏng\s+vấn|tham\s+gia|trình\s+bày|vòng\s+“?lộ\s+diện)",
    re.IGNORECASE,
)
RE_SERVICE_RECURRING = re.compile(
    r"(?:mở\s+cửa|phục\s+vụ|làm\s+việc|trực|tiếp\s+nhận|hoạt\s+động).{0,55}?(?:hàng\s+ngày|hằng\s+ngày|hàng\s+tuần|hằng\s+tuần|tiêu\s+chuẩn|khung\s+giờ|tất\s+cả\s+các\s+ngày|giờ\s+hành\s+chính|ngoài\s+giờ|\bnghỉ\b)",
    re.IGNORECASE,
)
RE_SERVICE_SPECIFIC_CHANGE = re.compile(
    r"(?:tạm\s+ngưng|tạm\s+đóng|mở\s+(?:cửa\s+)?(?:phục\s+vụ\s+)?trở\s+lại|mở\s+lại|điều\s+chỉnh)",
    re.IGNORECASE,
)
RE_PAST_NARRATIVE = re.compile(
    r"(?:\bđã\s+(?:diễn\s+ra|kết\s+thúc|khép\s+lại|tổ\s+chức|hoàn\s+thành|thu\s+về|cập\s+bến|đạt|công\s+bố|được\s+đổi\s+tên)\b|\bvừa\s+qua\b|\bhôm\s+qua\b|\bkết\s+thúc\b.{0,30}\bđã\b|\btham\s+dự\s+lễ\s+tổng\s+kết\b)",
    re.IGNORECASE,
)
RE_FUTURE_OVERRIDE = re.compile(
    r"(?:\bsẽ\b|\bdự\s+kiến\b|\bdời\b|\bchuyển\s+sang\b|\btạm\s+ngưng\b|\bmở\s+lại\b|\bthu\s+học\s+phí\b)",
    re.IGNORECASE,
)
RE_DOC_ISSUE = re.compile(
    r"(?:ban\s+hành|quyết\s+định\s+số|thông\s+báo\s+số|quy\s+chế\s+này|nội\s+quy\b|được\s+đổi\s+tên)",
    re.IGNORECASE,
)
RE_HHMM_DIAG = re.compile(r"\b\d{1,2}[:h]\d{2}\b|\b\d{1,2}\s*giờ\s*\d{2}\b|\b\d{1,2}h\b", re.IGNORECASE)


def predict_rule_vi_temporal(text: str) -> tuple[str, str]:
    has_time = bool(RE_EXPLICIT_TIME.search(text))
    has_date = bool(RE_EXPLICIT_DATE.search(text))
    has_rel = bool(RE_RELATIVE_DAY.search(text))
    has_temporal = has_time or has_date or has_rel
    has_action = bool(RE_SCHEDULE_ACTION.search(text))

    is_service = bool(RE_SERVICE_RECURRING.search(text)) and not bool(RE_SERVICE_SPECIFIC_CHANGE.search(text))
    is_past = bool(RE_PAST_NARRATIVE.search(text)) and not bool(RE_FUTURE_OVERRIDE.search(text))
    is_doc_issue = bool(RE_DOC_ISSUE.search(text)) and not bool(RE_FUTURE_OVERRIDE.search(text))

    if has_temporal and has_action and not (is_service or is_past or is_doc_issue):
        tags = []
        if has_time:
            tags.append("time")
        if has_date:
            tags.append("date")
        if has_rel:
            tags.append("rel")
        return "HAS_SCHEDULE_CONTENT", "+".join(tags) + "+action"
    reasons = []
    if not has_temporal:
        reasons.append("no_temporal")
    if not has_action:
        reasons.append("no_action")
    if is_service:
        reasons.append("guard_service_hours")
    if is_past:
        reasons.append("guard_past_narrative")
    if is_doc_issue:
        reasons.append("guard_doc_issue")
    return "NO_SCHEDULE_CONTENT", ";".join(reasons) or "negative"


def predict_diag_hhmm(text: str) -> tuple[str, float]:
    matched = bool(RE_HHMM_DIAG.search(text.lower()))
    return ("HAS_SCHEDULE_CONTENT" if matched else "NO_SCHEDULE_CONTENT"), (1.0 if matched else 0.0)


def predict_phobert_serving(text: str) -> tuple[str, float, dict]:
    """Exact replica of handover_api_code/app.py /analyze at frozen TASK_THRESHOLD=0.20."""
    assert abs(phobert_api.TASK_THRESHOLD - 0.20) < 1e-9, f"Unexpected threshold {phobert_api.TASK_THRESHOLD}"
    cac_cau = phobert_api.tach_cau_tieng_viet(text)
    if not cac_cau:
        return "NO_SCHEDULE_CONTENT", 0.0, {"total_sentences": 0, "scored_sentences": 0, "needs_review": False}
    max_task_prob = 0.0
    scored = 0
    has_task = False
    for cau in cac_cau:
        if phobert_api.la_cau_xa_giao(cau):
            continue
        p = phobert_api.du_doan_xac_suat_task(cau)
        scored += 1
        if p > max_task_prob:
            max_task_prob = p
        if p >= phobert_api.TASK_THRESHOLD:
            has_task = True
    pred = "HAS_SCHEDULE_CONTENT" if has_task else "NO_SCHEDULE_CONTENT"
    return pred, round(max_task_prob, 4), {
        "total_sentences": len(cac_cau),
        "scored_sentences": scored,
        "needs_review": bool(has_task and max_task_prob < phobert_api.REVIEW_THRESHOLD),
    }


def benchmark_model(name: str, texts: list[str], fn, warmup: int = 3):
    for i in range(min(warmup, len(texts))):
        fn(texts[i])
    preds, scores, metas, latencies = [], [], [], []
    t_total_0 = time.perf_counter()
    for t in texts:
        t0 = time.perf_counter()
        out = fn(t)
        lat_ms = (time.perf_counter() - t0) * 1000.0
        latencies.append(lat_ms)
        if len(out) == 2:
            pred, score = out
            meta = {}
        else:
            pred, score, meta = out
        preds.append(pred)
        scores.append(score)
        metas.append(meta)
    total_ms = (time.perf_counter() - t_total_0) * 1000.0
    sorted_lat = sorted(latencies)
    p95_idx = min(len(sorted_lat) - 1, int(round(0.95 * (len(sorted_lat) - 1))))
    return {
        "name": name,
        "preds": preds,
        "scores": scores,
        "metas": metas,
        "latencies_ms": [round(x, 4) for x in latencies],
        "latency_stats": {
            "mean_ms": round(statistics.mean(latencies), 4),
            "median_ms": round(statistics.median(latencies), 4),
            "p95_ms": round(sorted_lat[p95_idx], 4),
            "min_ms": round(min(latencies), 4),
            "max_ms": round(max(latencies), 4),
            "total_40_ms": round(total_ms, 4),
        },
    }


def compute_subset_metrics(y_true_series: list[str], y_pred_series: list[str]) -> dict:
    # 1. Decided binary subset (HAS vs NO)
    bin_idx = [i for i, y in enumerate(y_true_series) if y in LABELS]
    y_bin_true = [1 if y_true_series[i] == "HAS_SCHEDULE_CONTENT" else 0 for i in bin_idx]
    y_bin_pred = [1 if y_pred_series[i] == "HAS_SCHEDULE_CONTENT" else 0 for i in bin_idx]
    cm = confusion_matrix(y_bin_true, y_bin_pred, labels=[0, 1])  # rows=[NO, HAS], cols=[NO, HAS]
    tn, fp, fn, tp = int(cm[0, 0]), int(cm[0, 1]), int(cm[1, 0]), int(cm[1, 1])

    # 2. NEEDS_CONTEXT routing
    nc_idx = [i for i, y in enumerate(y_true_series) if y == "NEEDS_CONTEXT"]
    nc_pred_has = sum(1 for i in nc_idx if y_pred_series[i] == "HAS_SCHEDULE_CONTENT")
    nc_pred_no = sum(1 for i in nc_idx if y_pred_series[i] == "NO_SCHEDULE_CONTENT")

    # 3. 3x2 sensitivity view (NEEDS_CONTEXT treated as should-forward=1)
    y_sens_true = [0 if y == "NO_SCHEDULE_CONTENT" else 1 for y in y_true_series]
    y_sens_pred = [1 if y == "HAS_SCHEDULE_CONTENT" else 0 for y in y_pred_series]

    return {
        "n_total": len(y_true_series),
        "n_binary": len(bin_idx),
        "n_pos_binary": sum(y_bin_true),
        "n_neg_binary": len(bin_idx) - sum(y_bin_true),
        "binary_accuracy": round(float(accuracy_score(y_bin_true, y_bin_pred)), 4) if bin_idx else None,
        "binary_precision_has": round(float(precision_score(y_bin_true, y_bin_pred, pos_label=1, zero_division=0)), 4) if bin_idx else None,
        "binary_recall_has": round(float(recall_score(y_bin_true, y_bin_pred, pos_label=1, zero_division=0)), 4) if bin_idx else None,
        "binary_f1_has": round(float(f1_score(y_bin_true, y_bin_pred, pos_label=1, zero_division=0)), 4) if bin_idx else None,
        "binary_macro_f1": round(float(f1_score(y_bin_true, y_bin_pred, average="macro", zero_division=0)), 4) if bin_idx else None,
        "confusion_matrix_binary": {"tn_trueNO_predNO": tn, "fp_trueNO_predHAS": fp, "fn_trueHAS_predNO": fn, "tp_trueHAS_predHAS": tp},
        "needs_context": {
            "n_needs_context": len(nc_idx),
            "pred_has_forwarded": nc_pred_has,
            "pred_no_dropped": nc_pred_no,
            "forward_rate_pct": round((nc_pred_has / len(nc_idx) * 100.0), 2) if nc_idx else None,
            "drop_rate_pct": round((nc_pred_no / len(nc_idx) * 100.0), 2) if nc_idx else None,
        },
        "matrix_3x2": {
            "true_HAS": {"pred_HAS": tp, "pred_NO": fn},
            "true_NO": {"pred_HAS": fp, "pred_NO": tn},
            "true_NEEDS_CONTEXT": {"pred_HAS": nc_pred_has, "pred_NO": nc_pred_no},
        },
        "sensitivity_forward_non_no_all": {
            "n_should_forward": sum(y_sens_true),
            "precision": round(float(precision_score(y_sens_true, y_sens_pred, pos_label=1, zero_division=0)), 4),
            "recall": round(float(recall_score(y_sens_true, y_sens_pred, pos_label=1, zero_division=0)), 4),
            "f1": round(float(f1_score(y_sens_true, y_sens_pred, pos_label=1, zero_division=0)), 4),
        },
    }


def main():
    verify_qa_archive_checksums()
    df_dev = load_dev_dataset()
    df_train, df_val = load_train_and_val()
    classical = train_classical_baselines(df_train, df_val)

    texts = df_dev["exact_input"].tolist()
    model_weights_path = ROOT / "ml_hasevent_filter/handover_api_code/models/phobert_schedule_classifier_final/model.safetensors"
    train_xlsx_path = ROOT / "phobert_schedule_gate_dataset.xlsx"

    assert phobert_api.model_ready, f"PhoBERT model not ready: {phobert_api.model_error}"

    # Pre-clean + tokenize once for TF-IDF wrapper timing or inside fn?
    # Same protocol: inside fn(t), include full preprocessing from raw text so latency compares end-to-end text->label!
    def make_sklearn_fn(clf):
        def _fn(t: str):
            tok = ViTokenizer.tokenize(phobert_api.lam_sach_van_ban(t))
            if hasattr(clf, "predict_proba"):
                p1 = float(clf.predict_proba([tok])[0][1])
                pred = "HAS_SCHEDULE_CONTENT" if p1 >= 0.5 else "NO_SCHEDULE_CONTENT"
                return pred, round(p1, 4)
            score = float(clf.decision_function([tok])[0])
            pred = "HAS_SCHEDULE_CONTENT" if score >= 0.0 else "NO_SCHEDULE_CONTENT"
            return pred, round(score, 4)
        return _fn

    models_to_run = [
        ("phobert_t020", "PhoBERT Schedule Gate (thresh=0.20, serving app.py)", predict_phobert_serving, "official_baseline"),
        ("tfidf_nb", f"TF-IDF + MultinomialNB ({classical['nb'][2]})", make_sklearn_fn(classical["nb"][0]), "official_baseline"),
        ("tfidf_logreg", f"TF-IDF + LogisticRegression ({classical['lr'][2]})", make_sklearn_fn(classical["lr"][0]), "official_baseline"),
        ("tfidf_linearsvm", f"TF-IDF + LinearSVM ({classical['svm'][2]})", make_sklearn_fn(classical["svm"][0]), "official_baseline"),
        ("rule_vi_temporal", "Baseline luật thời gian tiếng Việt (Guideline v1.1)", predict_rule_vi_temporal, "official_baseline"),
        ("diag_hhmm_only", "Chẩn đoán riêng: Luật HH:MM thuần cú pháp", predict_diag_hhmm, "diagnostic_only"),
    ]

    runs = {}
    for key, desc, fn, role in models_to_run:
        res = benchmark_model(key, texts, fn)
        res["description"] = desc
        res["role"] = role
        runs[key] = res

    # Save predictions by ID
    pred_rows = []
    ref_working = df_dev["working_ref_label"].tolist()
    po_idx = [i for i, v in enumerate(df_dev["qa_final_label"].tolist()) if v]

    for i, row in df_dev.iterrows():
        rec = {
            "fragment_id": row["fragment_id"],
            "origin_batch": row["origin_batch"],
            "group_id": row["group_id"],
            "label_status": row["label_status"],
            "qa_final_label": row["qa_final_label"],
            "working_ref_label": row["working_ref_label"],
            "ref_label_provenance": row["ref_label_provenance"],
            "has_hhmm_syntax": row["has_hhmm_syntax"],
            "exact_input": row["exact_input"],
        }
        for key, _, _, _ in models_to_run:
            rec[f"{key}_pred"] = runs[key]["preds"][i]
            rec[f"{key}_score_or_cue"] = runs[key]["scores"][i]
            rec[f"{key}_lat_ms"] = runs[key]["latencies_ms"][i]
        rec["phobert_t020_needs_review"] = runs["phobert_t020"]["metas"][i].get("needs_review")
        pred_rows.append(rec)

    pd.DataFrame(pred_rows).to_csv(OUT_DIR / "m3_dev_predictions_by_id.csv", index=False, encoding="utf-8-sig")

    # Save metrics summary
    comp_rows = []
    nc_rows = []
    full_summary = {
        "milestone": "M3",
        "dataset_source": "EventAid_M2_QA.zip -> data_m2/m2_fragments.csv (split == 'dev', n = 40; test_final untouched)",
        "qa_dev_label_audit": {
            "total_dev": 40,
            "qa_final_label_populated": len(po_idx),
            "qa_final_label_blank": 40 - len(po_idx),
            "note": "Trong EventAid_M2_QA.zip chỉ 6 mẫu M1S-F01..F06 có final_label PO chốt; 34 mẫu còn lại (8 M1 gốc + 26 M2 dev mới) giữ final_label trống và dùng nhãn tham chiếu làm việc tạm từ M1 v1.1 + m2_ai_proposals_INTERNAL_ONLY.csv khi tính chỉ số định lượng toàn tập 40 mẫu dev.",
        },
        "protocol": {
            "unit": "fragment / sentence level (exact_input)",
            "phobert_checkpoint": str(phobert_api.MODEL_DIR),
            "phobert_weights_sha256": sha256_file(model_weights_path),
            "phobert_threshold": phobert_api.TASK_THRESHOLD,
            "train_dataset": str(train_xlsx_path),
            "train_dataset_sha256": sha256_file(train_xlsx_path),
            "train_rows": len(df_train),
            "val_rows_for_svm_selection": len(df_val),
            "seed": SEED,
            "latency_protocol": "Sequential single-sample wall-clock perf_counter() over 40 dev fragments after 3 warmup calls, end-to-end from raw exact_input string to final binary prediction.",
            "environment": {
                "os": platform.platform(),
                "python": sys.version.split()[0],
                "device": str(phobert_api.DEVICE),
                "torch": torch.__version__,
                "transformers": transformers.__version__,
                "sklearn": sklearn.__version__,
                "pandas": pd.__version__,
            },
        },
        "models": {},
    }

    for key, desc, _, role in models_to_run:
        m_all = compute_subset_metrics(ref_working, runs[key]["preds"])
        m_po6 = compute_subset_metrics(
            [df_dev["qa_final_label"].iloc[i] for i in po_idx],
            [runs[key]["preds"][i] for i in po_idx],
        )
        full_summary["models"][key] = {
            "description": desc,
            "role": role,
            "latency_stats": runs[key]["latency_stats"],
            "metrics_dev40_working_ref": m_all,
            "metrics_dev6_po_final": m_po6,
        }
        cm = m_all["confusion_matrix_binary"]
        nc = m_all["needs_context"]
        lat = runs[key]["latency_stats"]
        comp_rows.append({
            "model_key": key,
            "role": role,
            "description": desc,
            "n_binary_decided": m_all["n_binary"],
            "binary_precision_has": m_all["binary_precision_has"],
            "binary_recall_has": m_all["binary_recall_has"],
            "binary_f1_has": m_all["binary_f1_has"],
            "binary_accuracy": m_all["binary_accuracy"],
            "binary_macro_f1": m_all["binary_macro_f1"],
            "TP": cm["tp_trueHAS_predHAS"],
            "FP": cm["fp_trueNO_predHAS"],
            "TN": cm["tn_trueNO_predNO"],
            "FN": cm["fn_trueHAS_predNO"],
            "nc_total": nc["n_needs_context"],
            "nc_pred_has": nc["pred_has_forwarded"],
            "nc_pred_no": nc["pred_no_dropped"],
            "nc_forward_rate_pct": nc["forward_rate_pct"],
            "sens40_recall_forward": m_all["sensitivity_forward_non_no_all"]["recall"],
            "sens40_f1_forward": m_all["sensitivity_forward_non_no_all"]["f1"],
            "lat_mean_ms": lat["mean_ms"],
            "lat_median_ms": lat["median_ms"],
            "lat_p95_ms": lat["p95_ms"],
            "lat_total40_ms": lat["total_40_ms"],
        })

        for i in range(len(df_dev)):
            if ref_working[i] == "NEEDS_CONTEXT":
                nc_rows.append({
                    "model_key": key,
                    "role": role,
                    "fragment_id": df_dev["fragment_id"].iloc[i],
                    "qa_final_label": df_dev["qa_final_label"].iloc[i],
                    "ref_label_provenance": df_dev["ref_label_provenance"].iloc[i],
                    "has_hhmm_syntax": df_dev["has_hhmm_syntax"].iloc[i],
                    "exact_input": df_dev["exact_input"].iloc[i],
                    "pred": runs[key]["preds"][i],
                    "score_or_cue": runs[key]["scores"][i],
                })

    pd.DataFrame(comp_rows).to_csv(OUT_DIR / "m3_dev_model_comparison.csv", index=False, encoding="utf-8-sig")
    pd.DataFrame(nc_rows).to_csv(OUT_DIR / "m3_dev_needs_context_breakdown.csv", index=False, encoding="utf-8-sig")
    with open(OUT_DIR / "m3_dev_metrics_summary.json", "w", encoding="utf-8") as f:
        json.dump(full_summary, f, ensure_ascii=False, indent=2)

    print("M3 dev benchmark complete!")
    print(pd.DataFrame(comp_rows)[[
        "model_key", "role", "binary_precision_has", "binary_recall_has", "binary_f1_has",
        "TP", "FP", "TN", "FN", "nc_pred_has", "nc_pred_no", "lat_mean_ms", "lat_p95_ms"
    ]].to_string(index=False))


if __name__ == "__main__":
    main()
