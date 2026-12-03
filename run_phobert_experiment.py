import os
import sys
import time
import random
import platform
import json

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
sys.path.insert(0, r"D:\Ky1Nam5\XuLyNNTN\.venv\Lib\site-packages")

import numpy as np
import pandas as pd
import torch
from pyvi import ViTokenizer
import re

import sklearn
from sklearn.pipeline import Pipeline
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.naive_bayes import MultinomialNB
from sklearn.linear_model import LogisticRegression
from sklearn.svm import LinearSVC
from sklearn.metrics import (
    accuracy_score,
    precision_score,
    recall_score,
    f1_score,
    confusion_matrix,
    classification_report
)

import transformers
from transformers import (
    AutoTokenizer,
    AutoModelForSequenceClassification,
    TrainingArguments,
    Trainer,
    EarlyStoppingCallback
)
from torch.utils.data import Dataset

SEED = 42
random.seed(SEED)
np.random.seed(SEED)
torch.manual_seed(SEED)
if torch.cuda.is_available():
    torch.cuda.manual_seed_all(SEED)

print("=" * 80)
print("1. ENVIRONMENT & PACKAGE VERSIONS")
print("=" * 80)
env_info = {
    "OS": platform.platform(),
    "Python": sys.version.split()[0],
    "PyTorch": torch.__version__,
    "Transformers": transformers.__version__,
    "PyVi": getattr(ViTokenizer, "__module__", "pyvi"),
    "Scikit-learn": sklearn.__version__,
    "Pandas": pd.__version__,
    "CUDA_available": torch.cuda.is_available(),
    "Device": "GPU (" + torch.cuda.get_device_name(0) + ")" if torch.cuda.is_available() else "CPU",
    "CPU_count": os.cpu_count(),
    "Random_Seed": SEED
}
for k, v in env_info.items():
    print(f"  {k:18}: {v}")

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "ml_hasevent_filter", "handover_api_code"))
from text_normalize import chuan_hoa_thoi_gian_viet_nam  # noqa: E402

print("\n" + "=" * 80)
print("2. LOADING AND VERIFYING DATASET")
print("=" * 80)
dataset_path = "schedule_filter_dataset.csv"
df_raw = pd.read_csv(dataset_path, encoding="utf-8-sig")
print(f"File loaded: {dataset_path}, Total rows: {len(df_raw)}")

# Check required columns
cot_bat_buoc = {
    "sample_id", "document_id", "text", "schedule_label", "schedule_class",
    "task_label", "task_class", "case_type", "annotation_rationale",
    "source_type", "split", "annotation_status"
}
assert cot_bat_buoc.issubset(set(df_raw.columns)), "Missing required columns in CSV!"

# Normalize columns
df = df_raw.rename(columns={
    "document_id": "doc_id",
    "text": "sentence",
    "schedule_label": "label",
    "source_type": "source",
    "annotation_rationale": "annotation_note"
}).copy()

assert len(df) == 480, f"Expected 480 rows, got {len(df)}"
assert int((df["label"] == 1).sum()) == 240, "Expected 240 positive samples"
assert int((df["label"] == 0).sum()) == 240, "Expected 240 negative samples"

print("Class distribution (schedule_label):")
print(df["label"].value_counts().rename({1: "HAS_SCHEDULE_CONTENT (1)", 0: "NO_SCHEDULE_CONTENT (0)"}))

print("\nSplit distribution:")
split_counts = df["split"].value_counts()
print(split_counts)
assert split_counts.get("train", 0) == 320
assert split_counts.get("validation", 0) == 80
assert split_counts.get("test_holdout", 0) == 80

print("\nCross-tab Split vs Schedule Label:")
print(pd.crosstab(df["split"], df["label"], margins=True))

print("\nCross-tab Task Label vs Schedule Label (Semantic Mismatch Evidence):")
crosstab_task_sched = pd.crosstab(
    df["task_label"].rename({1: "TASK", 0: "NON_TASK"}),
    df["label"].rename({1: "HAS_SCHEDULE", 0: "NO_SCHEDULE"}),
    margins=True
)
print(crosstab_task_sched)

print("\n" + "=" * 80)
print("3. PREPROCESSING (PYVI TOKENIZER)")
print("=" * 80)
def lam_sach_van_ban(cau):
    cau = str(cau).strip()
    cau = re.sub(r"\s+", " ", cau)
    cau = re.sub(r"\s+([,.!?;:])", r"\1", cau)
    return chuan_hoa_thoi_gian_viet_nam(cau)

df["text_clean"] = df["sentence"].apply(lam_sach_van_ban)
df["text_tokenized"] = df["text_clean"].apply(ViTokenizer.tokenize)

df_train = df[df["split"] == "train"].copy()
df_val = df[df["split"] == "validation"].copy()
df_test = df[df["split"] == "test_holdout"].copy()

print(f"Train samples     : {len(df_train)} (Pos: {(df_train['label']==1).sum()}, Neg: {(df_train['label']==0).sum()})")
print(f"Validation samples: {len(df_val)} (Pos: {(df_val['label']==1).sum()}, Neg: {(df_val['label']==0).sum()})")
print(f"Test Holdout      : {len(df_test)} (Pos: {(df_test['label']==1).sum()}, Neg: {(df_test['label']==0).sum()})")

X_train, y_train = df_train["text_tokenized"], df_train["label"]
X_val, y_val = df_val["text_tokenized"], df_val["label"]
X_test, y_test = df_test["text_tokenized"], df_test["label"]

print("\n" + "=" * 80)
print("4. BASELINE: TF-IDF + LINEAR SVM (AND NAIVE BAYES, LOGISTIC REGRESSION)")
print("=" * 80)
# Tune Linear SVM on Validation
cau_hinh_svm = [
    {"ngram_range": (1, 1), "C": 0.5, "class_weight": "balanced"},
    {"ngram_range": (1, 1), "C": 1.0, "class_weight": "balanced"},
    {"ngram_range": (1, 1), "C": 2.0, "class_weight": "balanced"},
    {"ngram_range": (1, 2), "C": 0.5, "class_weight": "balanced"},
    {"ngram_range": (1, 2), "C": 1.0, "class_weight": "balanced"},
    {"ngram_range": (1, 2), "C": 2.0, "class_weight": "balanced"},
    {"ngram_range": (1, 2), "C": 1.0, "class_weight": None}
]

ket_qua_svm_val = []
model_svm_dict = {}

for ch in cau_hinh_svm:
    model = Pipeline([
        ("tfidf", TfidfVectorizer(ngram_range=ch["ngram_range"])),
        ("svm", LinearSVC(C=ch["C"], class_weight=ch["class_weight"], random_state=SEED))
    ])
    model.fit(X_train, y_train)
    preds = model.predict(X_val)
    f1 = f1_score(y_val, preds, pos_label=1, zero_division=0)
    rec = recall_score(y_val, preds, pos_label=1, zero_division=0)
    prec = precision_score(y_val, preds, pos_label=1, zero_division=0)
    acc = accuracy_score(y_val, preds)
    name = f"ngram={ch['ngram_range']}, C={ch['C']}, cw={ch['class_weight']}"
    ket_qua_svm_val.append({"Config": name, "F1": f1, "Recall": rec, "Precision": prec, "Accuracy": acc})
    model_svm_dict[name] = model

df_svm_val = pd.DataFrame(ket_qua_svm_val).sort_values(by=["F1", "Recall", "Precision"], ascending=False)
best_svm_config = df_svm_val.iloc[0]["Config"]
best_svm_model = model_svm_dict[best_svm_config]

print("Top Linear SVM configs on Validation:")
print(df_svm_val.head(3).to_string(index=False))
print(f"Selected Linear SVM config: {best_svm_config}")

# Also train best Naive Bayes & Logistic Regression for full baseline comparison
model_nb = Pipeline([
    ("tfidf", TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)),
    ("nb", MultinomialNB(alpha=0.5))
]).fit(X_train, y_train)

model_lr = Pipeline([
    ("tfidf", TfidfVectorizer(ngram_range=(1, 2))),
    ("lr", LogisticRegression(C=2.0, class_weight="balanced", max_iter=2000, random_state=SEED))
]).fit(X_train, y_train)

print("\n" + "=" * 80)
print("5. PHOBERT FINE-TUNING (vinai/phobert-base-v2)")
print("=" * 80)
MODEL_PHOBERT = "vinai/phobert-base-v2"
tokenizer_phobert = AutoTokenizer.from_pretrained(MODEL_PHOBERT, use_fast=False)

class ScheduleDatasetPhoBERT(Dataset):
    def __init__(self, texts, labels, tokenizer, max_length=128):
        self.texts = list(texts)
        self.labels = list(labels)
        self.tokenizer = tokenizer
        self.max_length = max_length

    def __len__(self):
        return len(self.texts)

    def __getitem__(self, index):
        encoding = self.tokenizer(
            str(self.texts[index]),
            truncation=True,
            padding="max_length",
            max_length=self.max_length,
            return_tensors="pt"
        )
        return {
            "input_ids": encoding["input_ids"].squeeze(0),
            "attention_mask": encoding["attention_mask"].squeeze(0),
            "labels": torch.tensor(int(self.labels[index]), dtype=torch.long)
        }

train_dataset = ScheduleDatasetPhoBERT(X_train, y_train, tokenizer_phobert)
val_dataset = ScheduleDatasetPhoBERT(X_val, y_val, tokenizer_phobert)
test_dataset = ScheduleDatasetPhoBERT(X_test, y_test, tokenizer_phobert)

def compute_metrics(eval_pred):
    logits, labels = eval_pred
    preds = np.argmax(logits, axis=-1)
    return {
        "accuracy": accuracy_score(labels, preds),
        "precision_schedule": precision_score(labels, preds, pos_label=1, zero_division=0),
        "recall_schedule": recall_score(labels, preds, pos_label=1, zero_division=0),
        "f1_schedule": f1_score(labels, preds, pos_label=1, zero_division=0)
    }

model_phobert = AutoModelForSequenceClassification.from_pretrained(
    MODEL_PHOBERT,
    num_labels=2,
    id2label={0: "NO_SCHEDULE_CONTENT", 1: "HAS_SCHEDULE_CONTENT"},
    label2id={"NO_SCHEDULE_CONTENT": 0, "HAS_SCHEDULE_CONTENT": 1}
)

os.makedirs("results_phobert/models", exist_ok=True)

training_args = TrainingArguments(
    output_dir="results_phobert/models/phobert_runs",
    learning_rate=2e-5,
    num_train_epochs=5,
    per_device_train_batch_size=8,
    per_device_eval_batch_size=16,
    weight_decay=0.01,
    eval_strategy="epoch",
    save_strategy="epoch",
    logging_strategy="epoch",
    load_best_model_at_end=True,
    metric_for_best_model="f1_schedule",
    greater_is_better=True,
    save_total_limit=1,
    fp16=False,
    use_cpu=True,
    report_to="none",
    seed=SEED,
    data_seed=SEED
)

trainer = Trainer(
    model=model_phobert,
    args=training_args,
    train_dataset=train_dataset,
    eval_dataset=val_dataset,
    compute_metrics=compute_metrics,
    callbacks=[EarlyStoppingCallback(early_stopping_patience=2)]
)

print("Starting PhoBERT fine-tuning on train (240 samples)...")
t0_train = time.perf_counter()
train_result = trainer.train()
t_train_total = time.perf_counter() - t0_train
print(f"PhoBERT training completed in {t_train_total:.2f} seconds ({t_train_total/60:.2f} minutes).")

print("\n" + "=" * 80)
print("6. THRESHOLD SELECTION ON VALIDATION SET")
print("=" * 80)
val_preds_raw = trainer.predict(val_dataset)
val_logits = val_preds_raw.predictions
val_probs = torch.softmax(torch.tensor(val_logits), dim=-1)[:, 1].numpy()

thresholds = [0.10, 0.20, 0.30, 0.40, 0.50, 0.60, 0.70, 0.80, 0.90]
val_thresh_results = []

for th in thresholds:
    th_preds = (val_probs >= th).astype(int)
    acc = accuracy_score(y_val, th_preds)
    prec = precision_score(y_val, th_preds, pos_label=1, zero_division=0)
    rec = recall_score(y_val, th_preds, pos_label=1, zero_division=0)
    f1 = f1_score(y_val, th_preds, pos_label=1, zero_division=0)
    cm = confusion_matrix(y_val, th_preds)
    fn = cm[1, 0] # True Pos classified as Neg (False Negative)
    fp = cm[0, 1] # True Neg classified as Pos (False Positive)
    val_thresh_results.append({
        "Threshold": th,
        "Accuracy": acc,
        "Precision": prec,
        "Recall": rec,
        "F1": f1,
        "FN (Missed Schedule)": fn,
        "FP (Extra LLM Call)": fp
    })

df_val_thresh = pd.DataFrame(val_thresh_results)
print("Validation Threshold Search:")
print(df_val_thresh.to_string(index=False, formatters={
    "Accuracy": "{:.2%}".format,
    "Precision": "{:.2%}".format,
    "Recall": "{:.2%}".format,
    "F1": "{:.2%}".format
}))

# Pick optimal threshold: highest F1 on validation, breaking ties by Recall (conservative gate)
df_sorted = df_val_thresh.sort_values(by=["F1", "Recall", "Precision"], ascending=False)
best_threshold = df_sorted.iloc[0]["Threshold"]
print(f"\nSelected Optimal Threshold from Validation: {best_threshold:.2f} (F1: {df_sorted.iloc[0]['F1']:.2%}, Recall: {df_sorted.iloc[0]['Recall']:.2%})")

print("\n" + "=" * 80)
print("7. FINAL EVALUATION ON TEST HOLDOUT (RUN EXACTLY ONCE)")
print("=" * 80)

# Evaluate Baselines on Holdout
def eval_sklearn_test(model, name):
    t0 = time.perf_counter()
    preds = model.predict(X_test)
    lat = (time.perf_counter() - t0) * 1000 / len(X_test)
    acc = accuracy_score(y_test, preds)
    prec = precision_score(y_test, preds, pos_label=1, zero_division=0)
    rec = recall_score(y_test, preds, pos_label=1, zero_division=0)
    f1 = f1_score(y_test, preds, pos_label=1, zero_division=0)
    cm = confusion_matrix(y_test, preds)
    return {
        "Model": name,
        "Accuracy": acc,
        "Precision": prec,
        "Recall": rec,
        "F1": f1,
        "Latency_ms": lat,
        "Confusion_Matrix": cm,
        "Predictions": preds
    }

res_nb = eval_sklearn_test(model_nb, "TF-IDF + Multinomial Naive Bayes")
res_lr = eval_sklearn_test(model_lr, "TF-IDF + Logistic Regression")
res_svm = eval_sklearn_test(best_svm_model, f"TF-IDF + Linear SVM ({best_svm_config})")

# Evaluate PhoBERT on Holdout
t0_test_phobert = time.perf_counter()
test_preds_raw = trainer.predict(test_dataset)
t_test_phobert = time.perf_counter() - t0_test_phobert
latency_phobert_ms = (t_test_phobert * 1000) / len(test_dataset)

test_logits = test_preds_raw.predictions
test_probs = torch.softmax(torch.tensor(test_logits), dim=-1)[:, 1].numpy()

# Apply selected threshold
test_preds_selected_th = (test_probs >= best_threshold).astype(int)
acc_phobert = accuracy_score(y_test, test_preds_selected_th)
prec_phobert = precision_score(y_test, test_preds_selected_th, pos_label=1, zero_division=0)
rec_phobert = recall_score(y_test, test_preds_selected_th, pos_label=1, zero_division=0)
f1_phobert = f1_score(y_test, test_preds_selected_th, pos_label=1, zero_division=0)
cm_phobert = confusion_matrix(y_test, test_preds_selected_th)

# Standard threshold 0.5 for reference
test_preds_05 = (test_probs >= 0.5).astype(int)
acc_phobert_05 = accuracy_score(y_test, test_preds_05)
prec_phobert_05 = precision_score(y_test, test_preds_05, pos_label=1, zero_division=0)
rec_phobert_05 = recall_score(y_test, test_preds_05, pos_label=1, zero_division=0)
f1_phobert_05 = f1_score(y_test, test_preds_05, pos_label=1, zero_division=0)
cm_phobert_05 = confusion_matrix(y_test, test_preds_05)

print("\n" + "-" * 70)
print(f"PhoBERT Final Test Holdout (Threshold = {best_threshold:.2f}):")
print("-" * 70)
print(f"Accuracy : {acc_phobert:.2%}")
print(f"Precision: {prec_phobert:.2%}")
print(f"Recall   : {rec_phobert:.2%}")
print(f"F1-score : {f1_phobert:.2%}")
print(f"Latency  : {latency_phobert_ms:.2f} ms/sample")
print("Confusion Matrix:")
cm_df = pd.DataFrame(cm_phobert,
    index=["True NO_SCHEDULE", "True HAS_SCHEDULE"],
    columns=["Pred NO_SCHEDULE", "Pred HAS_SCHEDULE"]
)
print(cm_df)

if best_threshold != 0.5:
    print("\n" + "-" * 70)
    print("PhoBERT Final Test Holdout (Standard Threshold = 0.50):")
    print("-" * 70)
    print(f"Accuracy : {acc_phobert_05:.2%}")
    print(f"Precision: {prec_phobert_05:.2%}")
    print(f"Recall   : {rec_phobert_05:.2%}")
    print(f"F1-score : {f1_phobert_05:.2%}")
    print(pd.DataFrame(cm_phobert_05,
        index=["True NO_SCHEDULE", "True HAS_SCHEDULE"],
        columns=["Pred NO_SCHEDULE", "Pred HAS_SCHEDULE"]
    ))

print("\n" + "=" * 80)
print("8. COMPREHENSIVE MODEL COMPARISON ON TEST HOLDOUT")
print("=" * 80)
comparison_rows = [
    {
        "Model": res_nb["Model"],
        "Accuracy": res_nb["Accuracy"],
        "Precision": res_nb["Precision"],
        "Recall": res_nb["Recall"],
        "F1": res_nb["F1"],
        "Latency (ms)": res_nb["Latency_ms"],
        "FN (Missed)": res_nb["Confusion_Matrix"][1, 0],
        "FP (Extra)": res_nb["Confusion_Matrix"][0, 1]
    },
    {
        "Model": res_lr["Model"],
        "Accuracy": res_lr["Accuracy"],
        "Precision": res_lr["Precision"],
        "Recall": res_lr["Recall"],
        "F1": res_lr["F1"],
        "Latency (ms)": res_lr["Latency_ms"],
        "FN (Missed)": res_lr["Confusion_Matrix"][1, 0],
        "FP (Extra)": res_lr["Confusion_Matrix"][0, 1]
    },
    {
        "Model": res_svm["Model"],
        "Accuracy": res_svm["Accuracy"],
        "Precision": res_svm["Precision"],
        "Recall": res_svm["Recall"],
        "F1": res_svm["F1"],
        "Latency (ms)": res_svm["Latency_ms"],
        "FN (Missed)": res_svm["Confusion_Matrix"][1, 0],
        "FP (Extra)": res_svm["Confusion_Matrix"][0, 1]
    },
    {
        "Model": f"PhoBERT (vinai/phobert-base-v2, Thresh={best_threshold:.2f})",
        "Accuracy": acc_phobert,
        "Precision": prec_phobert,
        "Recall": rec_phobert,
        "F1": f1_phobert,
        "Latency (ms)": latency_phobert_ms,
        "FN (Missed)": cm_phobert[1, 0],
        "FP (Extra)": cm_phobert[0, 1]
    }
]

df_comp = pd.DataFrame(comparison_rows)
print(df_comp.to_string(index=False, formatters={
    "Accuracy": "{:.2%}".format,
    "Precision": "{:.2%}".format,
    "Recall": "{:.2%}".format,
    "F1": "{:.2%}".format,
    "Latency (ms)": "{:.2f}".format
}))

print("\n" + "=" * 80)
print("9. DETAILED ERROR ANALYSIS (FALSE NEGATIVES & FALSE POSITIVES)")
print("=" * 80)
df_test_errors = df_test.copy()
df_test_errors["prob_schedule"] = test_probs
df_test_errors["pred_phobert"] = test_preds_selected_th
df_test_errors["pred_svm"] = res_svm["Predictions"]

fn_phobert = df_test_errors[(df_test_errors["label"] == 1) & (df_test_errors["pred_phobert"] == 0)]
fp_phobert = df_test_errors[(df_test_errors["label"] == 0) & (df_test_errors["pred_phobert"] == 1)]

print(f"PhoBERT False Negatives (True HAS_SCHEDULE, Pred NO_SCHEDULE): {len(fn_phobert)}")
if len(fn_phobert) > 0:
    for idx, row in fn_phobert.iterrows():
        print(f"  - Sample ID: {row['sample_id']} | Case: {row['case_type']}")
        print(f"    Text: {row['sentence']}")
        print(f"    Prob: {row['prob_schedule']:.4f} | Task label: {row['task_label']} ({row['task_class']})")
        print(f"    Annotation note: {row['annotation_note']}")

print(f"\nPhoBERT False Positives (True NO_SCHEDULE, Pred HAS_SCHEDULE): {len(fp_phobert)}")
if len(fp_phobert) > 0:
    for idx, row in fp_phobert.iterrows():
        print(f"  - Sample ID: {row['sample_id']} | Case: {row['case_type']}")
        print(f"    Text: {row['sentence']}")
        print(f"    Prob: {row['prob_schedule']:.4f} | Task label: {row['task_label']} ({row['task_class']})")
        print(f"    Annotation note: {row['annotation_note']}")

# Save full results to JSON and CSV
out_dir = "results_phobert"
os.makedirs(out_dir, exist_ok=True)
df_comp.to_csv(os.path.join(out_dir, "model_comparison_holdout.csv"), index=False, encoding="utf-8-sig")
df_val_thresh.to_csv(os.path.join(out_dir, "validation_threshold_search.csv"), index=False, encoding="utf-8-sig")
df_test_errors.to_csv(os.path.join(out_dir, "test_holdout_detailed_predictions.csv"), index=False, encoding="utf-8-sig")

final_summary = {
    "environment": env_info,
    "train_time_seconds": t_train_total,
    "best_threshold_validation": float(best_threshold),
    "comparison": comparison_rows,
    "phobert_fn_count": len(fn_phobert),
    "phobert_fp_count": len(fp_phobert),
    "phobert_false_negatives": fn_phobert[["sample_id", "sentence", "case_type", "prob_schedule", "annotation_note"]].to_dict(orient="records")
}
with open(os.path.join(out_dir, "experiment_summary.json"), "w", encoding="utf-8") as f:
    json.dump(
        final_summary,
        f,
        ensure_ascii=False,
        indent=2,
        default=lambda o: int(o)
        if isinstance(o, np.integer)
        else float(o)
        if isinstance(o, np.floating)
        else o.tolist()
        if isinstance(o, np.ndarray)
        else str(o),
    )

# Export updated PhoBERT model & config for FastAPI (port 8081)
export_dir = os.path.join("ml_hasevent_filter", "handover_api_code", "models", "phobert_schedule_classifier_final")
os.makedirs(export_dir, exist_ok=True)
trainer.save_model(export_dir)
tokenizer_phobert.save_pretrained(export_dir)
cfg_file = os.path.join("ml_hasevent_filter", "handover_api_code", "model_config.json")
if os.path.exists(cfg_file):
    with open(cfg_file, "r", encoding="utf-8") as f:
        api_cfg = json.load(f)
else:
    api_cfg = {}
api_cfg["task_threshold"] = float(best_threshold)
with open(cfg_file, "w", encoding="utf-8") as f:
    json.dump(api_cfg, f, ensure_ascii=False, indent=2)

print(f"Exported PhoBERT checkpoint to {export_dir} (threshold={best_threshold:.2f})")

print("\n" + "=" * 80)
print("EXPERIMENT COMPLETE! Summary saved to results_phobert/")
print("=" * 80)
