import json
import ssl
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW_DIR = ROOT / "raw_sources"
RAW_DIR.mkdir(parents=True, exist_ok=True)

URLS = [
    # Batch 6: tuition/research notices & wifi/service hours
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEDfS4rnWzB8cexzyXNHY62rdut8Lpl0vvCECfMW9m4-gSfeSwqLJ_cZl2zA3ijID4xG75NTHBTJfwwsQO4bT0YgkLv912rBTNUpSrsJ7ef4ZzFB4V9kQ5FXWwDkQt6Al_IpZnkSWW57CItVt1LIOmR45kA0mK6tuCyyIK5CMjGrhJDSxs18NjGjtysoeP8",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHPdhL9iaTYx0cVBqM2K0csk4jjv6H4yGg8w5FdpVb870VJa16qaMdy0KsKg2_n1rc974Zf1Oq83YgmIVaeldh1gzELTxKwkr3QXXM8TYtNrCPdQ1rsZ0GbzMWQCNJ7SS2KvamQeXIVDLMrmA==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHSd5QlKCwoxy_hhS7bc1UKegqESfUNc-_asj9kAer5i2dSuUMNT524skakxUP6_V4ktB43RZtJCsMpMf7ZD-etfKH25ebF93_Awl6hqhBSb0aufL7BFa-6nZiza4ux_R5VeVuVP6wPVsrKrxda",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHueH-SrYpDTlhPK6Vqns9TG5fQY9UYUKgO4CvqAISEt_SlMqcZFpmgOT28EmHgY0zgmzjVbOKXNwWku9BG_eVQX7hid0H7o7LZ7oYjE_dOdmaig2jvipZbZ1fG2UUEt-sKf1llYmrrKQotA7S75IU9mjczRdTtAk1R-qosmZmOoIM8j1B0XTehjgbxJYHZX4TQc-SP9d3PM60tOtt_MyNQbOiPUJnisiN7",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHG2y8FzC8cNpfZeNpL8iZychAmFhQgClpmhN4iri1XZ013-36Y-FvuFv_RqShB8E_9DDC3ndMCEEW5R6iH4KZl5zWE-ZfMv4XiLcsho-1HAUIKHTCjGKm1YL_wK3fBz7mGY2HbBwYevNMuyKEnag--BZC_heWaff98HVmtsUj9-lQadIAdQaFI-9VpLkwt",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQF-XlUE_4A1GaJkkZfFJr2XfTi18M4XmLFngMoyZqQFMgSWaAgCCk2_BoL1TtlDqsL4DCmzXRlob-bzabZfhrsDt5ELwf62uPmOxCzGexA8rmt7usahm24Z-zhVewEKYRE33fDq8_kH3On5LsywKHDOw08CrqhQHsQLlXZaoPDJ1ls4vHkbtMoHXhXZUcSNjwo1F5rinCXVu-35nPjrVlehJTg=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFNYORC33kJidGI-e4sW--D3taYDyzRt2AxIDRJEgmzuZOw3HGd8uBPR1E2oxN2S3ESQOpF8N6IpzB9tD-ufelr4AawB5GaVL3QWxBBHsXXq4QUJXu6JAhde1w-r_C1a_fzLWVPscRezPRkr6uUw_9ZSCq8",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFAMzc14E_cO2h8L3mg5G_le41bcLv-Ofv_lLbEJuMiqZ3Nq3mvGctgSCbQ_BDL-WYQ3dB-MoiJleMtxk9AhRqNQ1NeQNe106KLODePkscvceWPwFUzj37wRZDivmYg24xF6WUtmA6Q_Rl9hNaBKHT4_fxl9JXmPTD680X0dWjuhSAySUK9Xgytikc=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEbAUFJJ_BM-GPHszc0UMFAuP7HkDqMeHNctVB3uKDl_tDIronNqRfMNEz1dAV4LNAdS4VBFoOovwSgxGZi5LjqT4ZHmOcxLKcCy53wf-9v1rDT3D3rFhZSXrEedNpFRq7sMbw=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEmgIjh1LSFlff03HaVM1Sj_LdDTRYtjUiCQiINXnSSfAyVKYncXGfJgvvJTduXUj15qIjdrYq7pQpucXFnHWZoMIU1NxtpBX7CjYE5N4mKDyHgeSdJPb_5cDSzj0gk",
]

existing_urls = set()
for p in [RAW_DIR / "extracted_corpus.json", RAW_DIR / "batch5_extracted.json"]:
    if p.exists():
        for item in json.loads(p.read_text(encoding="utf-8")):
            existing_urls.add(item["url"])

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

results = []
for i, u in enumerate(URLS, 1):
    try:
        req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=20, context=ctx) as resp:
            final_url = resp.geturl()
            ct = resp.headers.get("Content-Type", "")
            raw = resp.read()
            if "pdf" in ct.lower() or final_url.lower().endswith(".pdf"):
                print(f"[{i}] SKIP PDF: {final_url}")
                continue
            if final_url in existing_urls:
                print(f"[{i}] SKIP EXISTS: {final_url}")
                continue
            html = raw.decode("utf-8", errors="replace")
            fname = RAW_DIR / f"batch6_{i:02d}.html"
            fname.write_text(html, encoding="utf-8")
            results.append({"id": f"batch6_{i:02d}", "url": final_url, "html_file": str(fname)})
            print(f"[{i}] OK -> {final_url} ({len(html)} chars)")
    except Exception as e:
        print(f"[{i}] ERR -> {e}")

out = RAW_DIR / "batch6_manifest.json"
out.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
print(f"Saved {len(results)} batch6 HTML files.")
