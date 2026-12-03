import hashlib
import json
import os
import platform
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOT_B = ROOT / "tools/dot_b"
LOCK_PATH = DOT_B / "M5_PROTOCOL_LOCK.json"
OUT_DIR = ROOT / "scratch/dot_c"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def sha256_file(path: Path) -> str:
    if not path.exists():
        return "MISSING"
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def get_git_info():
    commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT).decode().strip()
    status = subprocess.check_output(["git", "status", "--short"], cwd=ROOT).decode().strip()
    branch = subprocess.check_output(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=ROOT).decode().strip()
    modified_files = [line[3:] for line in status.splitlines() if line.startswith(" M ")]
    untracked_files = [line[3:] for line in status.splitlines() if line.startswith("?? ")]
    return {
        "commit": commit,
        "branch": branch,
        "is_clean": len(status) == 0,
        "modified_count": len(modified_files),
        "untracked_count": len(untracked_files),
        "modified_files": modified_files,
        "untracked_files": untracked_files,
    }


def get_runtime_versions():
    import numpy as np
    import pandas as pd
    import pyvi
    import sklearn
    import torch
    import transformers

    try:
        node_v = subprocess.check_output(["node", "-v"], cwd=ROOT).decode().strip()
        npm_v = subprocess.check_output(["npm", "-v"], cwd=ROOT).decode().strip()
    except Exception:
        node_v = "unavailable"
        npm_v = "unavailable"

    return {
        "python_version": sys.version,
        "platform": platform.platform(),
        "os_name": platform.system(),
        "os_release": platform.release(),
        "processor": platform.processor(),
        "torch_version": torch.__version__,
        "torch_device": "cuda" if torch.cuda.is_available() else "cpu",
        "sklearn_version": sklearn.__version__,
        "transformers_version": transformers.__version__,
        "numpy_version": np.__version__,
        "pandas_version": pd.__version__,
        "pyvi_version": getattr(pyvi, "__version__", "installed"),
        "node_version": node_v,
        "npm_version": npm_v,
    }


def verify_against_m5_lock():
    lock = json.loads(LOCK_PATH.read_text(encoding="utf-8"))
    locked_hashes = lock["file_hashes"]

    comparisons = {}
    mismatches = []
    for rel_path, expected in locked_hashes.items():
        actual = sha256_file(ROOT / rel_path)
        is_match = (actual == expected)
        comparisons[rel_path] = {
            "expected_m5_sha256": expected,
            "actual_sha256": actual,
            "match": is_match,
        }
        if not is_match:
            mismatches.append(rel_path)

    # Check weights explicitly
    weights_path = ROOT / "ml_hasevent_filter/handover_api_code/models/phobert_schedule_classifier_final/model.safetensors"
    weights_sha256 = sha256_file(weights_path)
    expected_weights = "b3956c04e56b642416e92580099a09e22b864da81b7929fc3274f6d4bdf7d0c1"

    # Preprocessing and windowing configuration
    preprocessing_config = {
        "window_chars": 4000,
        "chunk_chars": 12000,
        "max_chunks": 12,
        "budget_chars": 144000,
        "find_window_end_strategy": "paragraph(\\n\\n) -> newline(\\n) -> punctuation([.!?…]) -> whitespace(\\s) -> hard target",
        "c1_phobert_threshold": 0.20,
        "c1_phobert_skip_conf": 0.85,
        "c1_min_sentences_to_skip": 3,
        "c1_b0_mode": "document-level skip decision, fail-open to FORWARD",
        "default_product_mode": "report (all documents forwarded to Llama unless user toggles screen)",
    }

    return {
        "locked_config": lock["locked_config"],
        "preprocessing_config": preprocessing_config,
        "file_checksums": comparisons,
        "mismatches": mismatches,
        "weights_sha256": weights_sha256,
        "weights_match": (weights_sha256 == expected_weights),
    }


def main():
    git_info = get_git_info()
    runtimes = get_runtime_versions()
    audit = verify_against_m5_lock()

    out = {
        "audit_name": "EventAid C-A Environment & M5 Lock Audit",
        "created_at": "2026-11-30T01:35:00+07:00",
        "status": "DEV_RUN_ONLY_M5_HOLD",
        "m5_test_status": "UNTOUCHED_AND_HELD (per PO request, M5 test set 60 docs + 80 frags is NOT opened)",
        "git_info": git_info,
        "runtime_versions": runtimes,
        "audit_results": audit,
    }

    json_path = OUT_DIR / "c_a_environment_audit.json"
    json_path.write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Audit written to {json_path}")
    print(f"Git commit: {git_info['commit']}")
    print(f"Branch: {git_info['branch']}")
    print(f"Mismatches against M5 lock: {len(audit['mismatches'])}")
    if audit["mismatches"]:
        for m in audit["mismatches"]:
            print(f"  - {m}")
    else:
        print("All locked M5 files match 100%!")


if __name__ == "__main__":
    main()
