import json
import re
import urllib.request
from pathlib import Path

URLS = [
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQECiiAlvpHlnDkW3uPUCfTSroaIYv8aaQ4NyBLB_9e08TXxe3w_pJaEVbqKrMIU07L8b0-a9Bl-rl2zOTJMJmYSi10uRqWqDqkhKIO7uG4rQZbSiZJ5qb1Y685oylxo0LDPFMZT7RLe_ciiSMpplTrpyof3lyDIyYPWWINadw85wHbzbRMhx6q95F0k-cSW4px6iiPL",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGZkjoUidHO6JUr-ipf5zB31igMQN9hBatxF_8S03DJG9H1CTHsY5WMPlfUe814-KbHl9cf8-m5CVep0FLUMSMmP7w0nR-pj_vHtPLoBeCUA5p-ApXkwgRpZrEN6pbRdD7nb4GwDs2hGfmsTWQHrMIzvG9MsF0DnQU0zWQhAoPVIFLYccKdjlmYKoWpDqUnYHr1Mk_m_A==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQH6Qc0lgicueBc06F9wBzb92V6Fh2Y9kGOREY0rjbx5b-KYCZ7XYpXhE-PhPKlcRN_38jGYUPcNif-p6Z_wEHhFwm5_pCKW587uZR_svrlv0nqieb3-1Spn_zuEtK4ouTMhgUrEtK1CmADyP3IavFWBtcCS_mHS-ig=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHHFYwqD4WdTWKBNb0EC9GY9uSlvqt0kjGawyq9yVLoZKwTAZx9ouPKFBpJ8XJQ2hvNGW8aFfFp7NmKJV6xq_vLpjBBkIX-mREuRq6u5GljZBj3RUAJI2TkAgPqi7h5KU3jGMrfLxyG-ygwNLfLV5_dXMU4y0BG0Yo=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGVzB_VOp5IvdsF_TLHiNBPqI3ldi_DBUQGSSMZSLUofcngiX2Grq2ebisV7TCPftZTAzRVUo-w5atDyS9fKm-iTUsrknlFSryt2WhUL9IL5Lge3TlUdig-Ng3WzxKjUYt0_7VljHXgZ6784rzdKXw_j-Ero_CwXCQu2cHVBPD6aWvtPquVa2xcfKlGJRAprfXTFltBin1BkyI_Z04=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFkHKA1O7eZOBC3lKqaPNobe78KjZeAqU77wpfFYqUK7qKOLxmktY0fKyKbnqOGB_sMhMlEgGjhhBtNNI6C8mNanca4tB0VBuuPUlsko27Pm1cxZGLinWJnd15olJhxRK5VrwDF8kxNO6esi3VlMlNE08AHD0tp1ZNE5kH6vPKZ6BBZhdzdmMDG1g==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEkWe4y6_K6zJdccKWtkEeatJrhR07bHiZ-RqX_4cMLR4jVQ_fKzqQf20Y0KSQoqZS7vA3xPrxD5-AcOUmlWv8Ad2UJoSrYxp5x8hPoh0KpmbUNZKasEpd-sIbOHFOtP66sW-adIcA5eIN1K2tPCr_OeAPSV7_JPtXYblVm",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHdFxaB4jpxk60hGtz3qcEtYqYZYrKIZWtqXOxuupkCUi8XcaZbJJI9pynrxNai1mcwTaQJjYM8pBTam8WVqlnDPR-2gq1fNRIMnIdDl-Cmcne3FePickQg1muA__Gn2cycbcfQJO7Kg5NrfdRvfT9vq-AeUzWBgPARVamXb9ZT8Q==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGSGM_a7-f-n5bXy_zIqtLuUgTPn8vTucfRBeWpieFOswxI8vQ5weLgqGkRljy8xP8M7WjbDK3B2-v84Q6AO3ckZWjBPBw1Xgxk6WUxyQ4UB1aKn4TLexdhlG8s-2soPlutO-CnoOZV5FiXw2kgakgrLwttJUCi8ik-PDkyTbquqhcaIYC_1pkvCrpRSAWbt_YPVt2QQB_Gk7x-KVnpHlbZdmAAjgFTJQXNO--877eyiTLyhglsD0I=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFVw2L9uQl-w565PJlFROfiNtV0DKybgfRngQzoSLceXBsRB3PXVRpF1S6KvgYgeiAWp6YCA7cnnlB_H3FN7AuNKaJGAeDSZs3ogbdFHxYpvWDwvhKgCcS4BOsF_pTcPin2DdAMBUVnL0IHwgrEu3sihPI8ZVVnasC9PB7oDiqfW9Lvdt77bdXXSbE37BHpbXFsRGF57ul3OKffgkz_RQx_YD9UDIju",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEJCKmAejoodehuRzF7bk0qo1kJgt3P49wVbXbHPQfuwd9Aw0qUHpoCGbSxS0sQI3tHzNlqJMC6Utozxn3IV9KWCaj0m6vYWlCudDZAMQIg7p1W2s4ejEQwFNnZospZ0Rw_weR6g45h59RnD3m0xtmHoK9ha_sPrjU3veo=",
]

out_dir = Path("tools/dot_b/raw_sources")
existing = json.loads((out_dir / "fetched_index.json").read_text(encoding="utf-8"))
seen_urls = {x["url"] for x in existing}

for j, u in enumerate(URLS, 40):
    try:
        req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
        with urllib.request.urlopen(req, timeout=8) as resp:
            final_url = resp.geturl()
            if final_url in seen_urls:
                continue
            ctype = resp.headers.get("Content-Type", "")
            if "text/html" not in ctype:
                continue
            html = resp.read().decode("utf-8", errors="replace")
            if any(x in html.lower() for x in ["cf-turnstile", "g-recaptcha", "just a moment..."]):
                continue
            m_title = re.search(r"<title[^>]*>(.*?)</title>", html, re.I | re.S)
            title = re.sub(r"\s+", " ", m_title.group(1)).strip() if m_title else ""
            html_file = out_dir / f"pub_{j:02d}.html"
            html_file.write_text(html, encoding="utf-8")
            existing.append({"idx": j, "url": final_url, "title": title, "html_file": str(html_file)})
            seen_urls.add(final_url)
            print(f"[{j}] OK: {final_url} | {title[:60]}")
    except Exception as e:
        print(f"[{j}] ERR: {e}")

(out_dir / "fetched_index.json").write_text(json.dumps(existing, ensure_ascii=False, indent=2), encoding="utf-8")
print("Total fetched now:", len(existing))
