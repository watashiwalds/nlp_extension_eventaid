import json
import ssl
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RAW_DIR = ROOT / "raw_sources"
RAW_DIR.mkdir(parents=True, exist_ok=True)

URLS = [
    # Library service hours (NO_SCHEDULE_CONTENT with HH:MM)
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHwx9FarZJtVEDo81ql8m5AJ1PTHL4MsJSg_kOSG-wl8KUtd942m1OAvePBIJ6RgdHlWvbgICJ5etWK5XHyLDWssTXb-bVYX-mtDWnb87Fr0_GJYHdOJgdr7Ncpg1pFHNMFq_nxdkIPfHpdQg==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFarRC2lI57IYQQcyZxShEZCRGvSeRlSXXQldlNmC_IM-xjAsUlwTyGMms9ZR1N8GK_tWqBpECy81B8Q7tIAmWdESicH8WyNKs0H9BLEG8Xc4lyyWd9M3b8dtz2VuGZDbF5A5VIawsapvtY2-7aNCwMW5Nk43uKWRi7bbFngXvszyv2CLKfgv3jAmGMGdbX6OYWBpDmA75XtCf-3pRiur0r8W4uBgXIsG-aarwCEfbiyB2QS4CQ01fHD23Qsx58I3yY71vOHVf0A1am8M-2Ae_3zIp-da7kP8w9GhITi-SUjkIY0N8gyT528lS9xs5bx84HQwYZ1A2kF7AZE0ftC9CGCdP1TYYeNFIxD_Z7Uz4YVEZKJMbYGLBUnpwgEue3QvkOdyD8LjEAc_qhu0VAzwyi3iMNKGOwQPfefHlzzS03-SuFQj9hMroanoDSWAQlrnYD7xlhcYQ5YIMmdN9lEw0sJmSYLrzeEdVurIR9DWZDrjiU_uhnVWLBroGATiltA8y4DVqr0jY=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFcSHK1YAXArt_bD02cjUdpL7k1fSi3-vpwwyVXMi2Zl8UW8c5MijSUUlWmmjDoXBi4Xd4fWPkQYQOh_LpcPpm30ZBe-sG0hEmGY__RHAGWVC67OefJ80Z28KTyGM79pu_SKdm7QUis_srngQ4fEBf8Mf0LdYodb7s=",
    # Exam regulations (NO_SCHEDULE_CONTENT)
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGJ-DYiexX5MmBZNd7daMlvEA7_3h0M8U-iKnWIW4qYMGIvHAIUmiZU6lyWzx8mXOo3fgTp6ukvTjji78MkBeEAmBNPLghD1wcIrxw4adVU5QXrmMjT6DRURYdbkK0nYayJ0lb4OR4xc2WV5qHFAtQGPBDwb3IOg0s0gAXIIXBA5s2cy_y2RHG_pr9c-ileUmJZxmC2Ch8=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFtEN9maTaC-dr83-7ZvzpiB1MQGo3fnCuOTmUKaH21nQHMTx_iyGN2Gc-b_h3paN4yUEguiOvmBrcG1naHMv7Iwt5fbeMwKCE6eNzw11rgN1CT2K0TF-L5O10NqeRLAt2F1HCeKg8NYjKZJp7BFqSr9OgmHHbBZtGwcqXRx9A5zjh5xwjTOQUb5s5-g69LMA==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGJDXhQ8pF26IPhHEFA11BMKnE3kUicqg9ea6irrg87-haxqlly2CdD2Gxkn97nfX32jH1khRowAVwJDbaBpbqgLHHbMgxO-iBTF3VrKXkv6IC2cxEdsAfRvVYcY1pCZNMZ6oKXIiDGuC6B1PXztncUMrpQ77ENtT51RJNBb_KGOVo0_s0hC-YETwyI_S25TrXdPPBjqXW1SEngeKEL8b7KIs2j",
    # Events/notices/fees (HAS & NO)
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQF_29HenSp3X3yd_OmFZHoC_h_Y3olS8MoTjOM1jpFyVyhyhXDtCNNoyktygsE7dRUDveoh5nG2rnnYlNYK3bYbAMlvzo_D9U9E6iDB3cjiuc4nr-nLfZiIJ0HkAWdH1wx4hSl5R0saxayo2WLIAI4TccJFxwH_wps8",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGlOFNF-7bqSguF8p4J7Xz-j98atC_2hn2FcHDW49FoYaeYNdeqtLvmQCp3-KR3xIyLViLUw4co2EZFOWc_-HHsgFUKS1_aONLkbq8AloclW4stx6UkbhVEZ8cEcoCdQwYUHCiqQWlo43xEMCj7gvw_92ZvNtgY4HWwlNVl7eFTil97yAvr2grniRE5-dBjmFr8Ucdchm9KzGqzLV6zMxfBiV75-zHyEhfwZZB4RfEjNWj__bsbRgVzL6M=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQF-Z7jPDOHyTUrGjGfwipS1fT0blUyoIBzvJtcRgbSHMOmSh_BoO2ZWTcY2Kb86nm0bhEXaiSUEREo9MS-YR5am7LH5tkedazN04l_WMAasUwK1kEsSqGVwP59OsNYWtqDFHa8Vzwo9GDbp5lPn6GWukJLTb3By_TpEcUtVRMvDZefPKS7QUExmpfdHDw_YTqekxF4HzEX2RTblTk2NjZEBSWCF",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEqcozVTq08ywngA-D-HdVqlCVN-sQhni_2ijBA9755I5JlhYf6YCdZUr1CVSzOvTAXZmZNZZP4t_YXekbNo7jfZ3e6d6VNwmVVjUabGvILz4kwYvGKiPgnXPlnDg6SR1H08l2pGJ1nDmtsS0QeTIf7dXsqzv79sXccqLLQ8lNLmxFhNpnPM7tXMokcw0cdmITg-ro0-nqZ",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEsT-y5Jxttgkx0yL9Wvj8fLTtajW8nlpHj44vh5tzrhADTiI34slsvFv2XJIcTTz6jJ02o45CZDIwNY09AKAT356ddY-1veXHwQ_AOeELzP7lLxJC5Em2Kp3Xt_6YJlVTRuq9MZJHGYazVWX0py71LvG7P0yWiNllCTj3ux3HJevsn1PZneBQPlie4-mAYzzOelvCkCsyrwNyweiapRcFT4j3RUyvBbsDgOgYal84u7f4ELaAS9R_pv2f5iW37yP2xVy5IC3-geIkSKFnkvriaLj-IjPyVEyTPtlmxPCsxRDmfElFQnhoTMxzgn5Thz4xkqgVXp4UXG7S1oeTxVmPVlBkryk686kyotdEgyLzzE8hg4nGyA0DiqFoNSfJPUw3weLpe96GImSkRQ24BxyMQYN6OipJ_rcn9E0v0pMt2LobnolTmanTSU5u44KfaGmusATHjy6b77lRFZgFUqGpSlvJjow==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFO-m15mr7E7cNwtvJlvCCEt-jlFMLkpcCIa1M2gPbMYGdw5Ye1xetPYChWqlLMkdCyjccPFs2esXTn4hGEvyXDhYnT7nhNYNHIfati4LAW-YV7sJB2-JjWhlFKJBGtnLjwBPby1mSicfpIRwxjv9vxsBXt4UaFYxtUkrrjMxVect2sNWZ1d5mY2sw=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHLPaSV2FEe-WpgK-jyb0oIyfbqAiZ_PzVUJg1NRvS3Iv1JQdoDhzDkmQVrD4NLq-slILSnQ1XVoqzUBqSLnIZcxhzuBt6rY6wtksULQ4K7qV62N_QFV02HykE3lh6j4syU3A9r0pTSb7adXK4rlaQxmUTxrx4Tz4gmdqpt-geymxHc4nIzyPS4M-7v7tocuAvV2FquhCYa19tvOWn_t8DfTq1MlKc5UZUewyRzo7UyP9sOTU9QoSuJWFL-wrNma89bnuhP4XQfSWM=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHnS4af8RoMmQ7q99w-_zDGyn2sa99dQ2HkdB6xIlX4BGprRPfLg7ewuAViky48mTnpzVi1htR1IPsvg21wHFfG43HcSXbgC0PjBmtE83BTzFSj0RwMHJEwmb6E3K83HIKmth9US_hIp7i9k4IfQp4N9YR28zbKVpC-BsAfSlar_n5uKrAXK3fK-j3WsUBSsuf9kV9euEoq2mSE922yOCKYOcSGqjjA3ZNty3tsNp6h6S8-fiAqklM6Jhcl25W0iU8gDsRLHKUY5iLzPJqWL2o=",
]

existing_raw = set()
ext_corpus = RAW_DIR / "extracted_corpus.json"
if ext_corpus.exists():
    for item in json.loads(ext_corpus.read_text(encoding="utf-8")):
        existing_raw.add(item["url"])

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
            if final_url in existing_raw:
                print(f"[{i}] SKIP ALREADY EXISTS: {final_url}")
                continue
            html = raw.decode("utf-8", errors="replace")
            fname = RAW_DIR / f"batch5_{i:02d}.html"
            fname.write_text(html, encoding="utf-8")
            results.append({"id": f"batch5_{i:02d}", "url": final_url, "html_file": str(fname)})
            print(f"[{i}] OK -> {final_url} ({len(html)} chars)")
    except Exception as e:
        print(f"[{i}] ERR -> {e}")

out = RAW_DIR / "batch5_manifest.json"
out.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
print(f"Saved {len(results)} batch5 HTML files.")
