import hashlib
import json
import os
import random
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOT_C = ROOT / "tools/dot_c"
OUT_DIR = ROOT / "ml_hasevent_filter/handover_api_code/models"
OUT_DIR.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(ROOT / "ml_hasevent_filter/handover_api_code"))
import app as phobert_api  # noqa: E402
import joblib
import numpy as np
import pandas as pd
from pyvi import ViTokenizer
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_score, recall_score
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import Pipeline

SEED = 42
random.seed(SEED)
np.random.seed(SEED)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def load_dataset():
    dataset_path = ROOT / "schedule_filter_dataset.csv"
    df_raw = pd.read_csv(dataset_path, encoding="utf-8-sig")
    assert len(df_raw) == 480, f"Expected 480 rows, got {len(df_raw)}"

    df = df_raw.rename(columns={"text": "sentence", "schedule_label": "label"}).copy()
    df["text_clean"] = df["sentence"].apply(
        lambda s: phobert_api.chuan_hoa_thoi_gian_viet_nam(phobert_api.lam_sach_van_ban(s))
    )
    df["text_tokenized"] = df["text_clean"].apply(ViTokenizer.tokenize)

    df_train = df[df["split"] == "train"].copy()
    df_val = df[df["split"] == "validation"].copy()
    df_test = df[df["split"] == "test_holdout"].copy()

    assert len(df_train) == 320, f"Expected 320 train rows, got {len(df_train)}"
    assert len(df_val) == 80, f"Expected 80 val rows, got {len(df_val)}"
    assert len(df_test) == 80, f"Expected 80 test_holdout rows, got {len(df_test)}"

    return df_train, df_val, df_test


def main():
    df_train, df_val, df_test = load_dataset()

    X_train, y_train = df_train["text_tokenized"], df_train["label"]
    X_val, y_val = df_val["text_tokenized"], df_val["label"]
    X_test, y_test = df_test["text_tokenized"], df_test["label"]

    # Model pipeline locked from Dot B / run_phobert_experiment.py
    nb_pipeline = Pipeline([
        ("tfidf", TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)),
        ("nb", MultinomialNB(alpha=0.5)),
    ])
    nb_pipeline.fit(X_train, y_train)

    # Validate on validation set
    val_preds = nb_pipeline.predict(X_val)
    val_probs = nb_pipeline.predict_proba(X_val)[:, 1]

    val_acc = float(accuracy_score(y_val, val_preds))
    val_prec = float(precision_score(y_val, val_preds, pos_label=1, zero_division=0))
    val_rec = float(recall_score(y_val, val_preds, pos_label=1, zero_division=0))
    val_f1 = float(f1_score(y_val, val_preds, pos_label=1, zero_division=0))
    tn, fp, fn, tp = confusion_matrix(y_val, val_preds).ravel()

    # Save artifact
    artifact_path = OUT_DIR / "c2_naive_bayes_model.joblib"
    joblib.dump(nb_pipeline, artifact_path)
    artifact_hash = sha256_file(artifact_path)

    meta = {
        "model_name": "c2_tfidf_naive_bayes",
        "dataset_source": "schedule_filter_dataset.csv",
        "dataset_sha256": sha256_file(ROOT / "schedule_filter_dataset.csv"),
        "train_samples": len(df_train),
        "val_samples": len(df_val),
        "test_samples": len(df_test),
        "seed": SEED,
        "config": {
            "vectorizer": "TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)",
            "classifier": "MultinomialNB(alpha=0.5)",
            "tokenizer": "pyvi.ViTokenizer",
            "preprocessor": "chuan_hoa_thoi_gian_viet_nam + lam_sach_van_ban",
        },
        "artifact_path": str(artifact_path),
        "artifact_sha256": artifact_hash,
        "classes": [int(c) for c in nb_pipeline.classes_],
        "validation_metrics": {
            "accuracy": val_acc,
            "precision": val_prec,
            "recall": val_rec,
            "f1": val_f1,
            "tp": int(tp),
            "fp": int(fp),
            "tn": int(tn),
            "fn": int(fn),
        },
    }

    meta_path = OUT_DIR / "c2_naive_bayes_manifest.json"
    meta_path.write_text(json.dumps(meta, indent=2, ensure_ascii=False), encoding="utf-8")

    print(f"Artifact saved: {artifact_path}")
    print(f"Artifact SHA-256: {artifact_hash}")
    print(f"Validation Acc: {val_acc:.4f}, Prec: {val_prec:.4f}, Rec: {val_rec:.4f}, F1: {val_f1:.4f}")
    print(f"Validation CM: TP={tp}, FP={fp}, TN={tn}, FN={fn}")

    test_preds = nb_pipeline.predict(X_test)
    t_acc = float(accuracy_score(y_test, test_preds))
    t_prec = float(precision_score(y_test, test_preds, pos_label=1, zero_division=0))
    t_rec = float(recall_score(y_test, test_preds, pos_label=1, zero_division=0))
    t_f1 = float(f1_score(y_test, test_preds, pos_label=1, zero_division=0))
    t_tn, t_fp, t_fn, t_tp = confusion_matrix(y_test, test_preds).ravel()
    print(f"Test Holdout Acc: {t_acc:.4f}, Prec: {t_prec:.4f}, Rec: {t_rec:.4f}, F1: {t_f1:.4f}")
    print(f"Test Holdout CM: TP={t_tp}, FP={t_fp}, TN={t_tn}, FN={t_fn}")
    fn_rows = df_test[(df_test["label"] == 1) & (test_preds == 0)]
    if len(fn_rows) > 0:
        print("False Negatives on test_holdout:")
        for _, r in fn_rows.iterrows():
            print(f"  - {r['sample_id']}: {r['sentence']}")


if __name__ == "__main__":
    main()
