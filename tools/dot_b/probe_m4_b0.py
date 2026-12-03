import csv
import os
import sys
from pathlib import Path

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ml_hasevent_filter/handover_api_code"))
import app  # noqa: E402

docs = [
    r for r in csv.DictReader(open(ROOT / "tools/dot_b/m2_qa_accepted/data_m2/m2_documents.csv", encoding="utf-8-sig"))
    if r["split"] == "dev"
]
prop = {
    r["item_id"]: r["proposed_label"]
    for r in csv.DictReader(open(ROOT / "tools/dot_b/data_m2/m2_ai_proposals_INTERNAL_ONLY.csv", encoding="utf-8-sig"))
    if r["item_level"] == "document" and r["split"] == "dev"
}

print("=== EXTENSION_TEXT B0 (thresh=0.20, skipConf=0.85, minSent=3) ===")
for r in docs:
    did = r["doc_id"]
    txt = r["extension_text"]
    cac_cau = app.tach_cau_tieng_viet(txt)
    probs = []
    for c in cac_cau:
        if not app.la_cau_xa_giao(c):
            probs.append((c, app.du_doan_xac_suat_task(c)))
    has_task = any(p >= 0.20 for _, p in probs)
    scored = len(probs)
    conf = max((p for _, p in probs if p >= 0.20), default=(min((1.0 - p for _, p in probs), default=0.0)))
    dec = "has_event" if has_task else ("no_event" if (scored >= 3 and conf >= 0.85) else "uncertain")
    act = "SKIP" if dec == "no_event" else "FORWARD"
    max_p = max((p for _, p in probs), default=0.0)
    print(f"{did:10} | {prop[did]:47} | {act:7} ({dec:9}) | conf={conf:.4f} max_p={max_p:.4f} sc={scored}/{len(cac_cau)}")
