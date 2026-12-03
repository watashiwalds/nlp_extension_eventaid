import json
import pandas as pd

with open("scratch/dot_c/c_a_dev_borderline_cases.json", "r", encoding="utf-8") as f:
    cases = json.load(f)

print(f"Total borderline cases flagged: {len(cases)}")
for c in cases:
    print(f"{c['doc_id']} | {c['label']:20} | max_p={c['max_p_has']:.4f} | min_neg={c['min_neg_conf']:.4f} | sents={c['sentence_count']:2d} | c2={c['c2_action']} ({c['c2_reason']})")

print("\n--- PROVISIONAL AUDIT IMPACT ---")
df_prov = pd.read_csv("scratch/dot_c/c_a_dev_provisional_audit.csv")
print(f"Total provisional documents: {len(df_prov)}")
print(df_prov[["doc_id", "working_ext_label", "c2_action", "c2_decision", "impact_analysis"]].to_string())
