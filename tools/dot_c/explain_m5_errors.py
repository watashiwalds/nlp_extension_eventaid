"""
tools/dot_c/explain_m5_errors.py
Explain M5 retrospective screening behavior using 80 M5 fragments (without tuning on M5).
"""

import csv
import json
import pandas as pd
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOT_B = ROOT / "tools/dot_b"
OUT_DIR = ROOT / "scratch/dot_c"

# Load M5 test fragments evaluation from Dot B
frags_path = DOT_B / "data_m5/m5_test_frag_predictions_by_id.csv"
assert frags_path.exists()

with open(frags_path, "r", encoding="utf-8-sig", newline="") as f:
    frags = list(csv.DictReader(f))

print(f"Total M5 test fragments: {len(frags)}")
labels = [r["final_label"].strip() for r in frags]
print(f"Fragment labels distribution: {pd.Series(labels).value_counts().to_dict()}")

# Inspect tfidf_nb behavior on 33 NO_SCHEDULE_CONTENT fragments
neg_frags = [r for r in frags if r["final_label"].strip() == "NO_SCHEDULE_CONTENT"]
print(f"\nTotal negative fragments: {len(neg_frags)}")

nb_preds = [r["tfidf_nb_pred"] for r in neg_frags]
nb_fps = [r for r in neg_frags if r["tfidf_nb_pred"] == "HAS_SCHEDULE_CONTENT"]
nb_tns = [r for r in neg_frags if r["tfidf_nb_pred"] == "NO_SCHEDULE_CONTENT"]

print(f"TF-IDF NB on NO fragments: {len(nb_tns)} TN, {len(nb_fps)} FP (False Alarm Rate: {len(nb_fps)/len(neg_frags)*100:.1f}%)")
print("Top 5 False Alarm Fragments in M5:")
for r in nb_fps[:5]:
    text_sample = r.get("exact_input") or r.get("fragment_text") or str(r)
    print(f"  - {r['fragment_id']}: {text_sample[:80]}...")

# Inspect M5 19 negative documents
m5_docs_path = OUT_DIR / "m5_c_a_predictions_by_id.csv"
df_m5 = pd.read_csv(m5_docs_path)
neg_docs = df_m5[df_m5["extension_label"] == "NO_SCHEDULE_CONTENT"]
print(f"\nTotal negative M5 documents: {len(neg_docs)}")
print("Negative M5 document reasons under C2-Rec:")
for _, r in neg_docs.head(10).iterrows():
    print(f"  - {r['doc_id']}: action={r['c2_action']}, dec={r['c2_decision']}, conf={r['c2_confidence']}, reason={r['c2_reason']}")
