import json
import re
import urllib.request
from pathlib import Path

URLS = [
    # Batch 2: UET, USSH, PTIT, HCMUS, DTHU, UHD, ULIS, IU, UIT, HUIT, CTU
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFgIszSOqUb9ecYlOABhbUO6yI_n8HOeoBMlWJCtqJFo1jodpss3BSO7k64o2gL8EQgpgnhgC2ifc2vWxzMVHXo29WDlI2xPXI0i0-8fbahihgqK2kdtIPF1BPb7BRLNOCdKUYtOn3uF3Wde5vejXeSuSV4m_sfQhxx",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEvf5g54HWUViur4MoyLpwl-Kmj_AzkyUb_BlwxlKwxH4fiho9-VBEysrP9MKHeCMeFg-AuUKKmL-_jNTn6kzu-EsJIxhYLWS7NO_zyEG4QEghAl-yNq9DktXWcUQOTi33siqkzvsLsRiyIh0sIDsATA5qkc54FY-id3bT9oed_hY92s11IUJtwiW_tGZqfMAHZdjk-Kl8WBJ1S1TlFJeWcIgQPDfR09ujIG3A=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHPW6Ea6-7sRyuXtSdh5hAVSwy_4TnZvg9v-uK_lRk9NOzZFWBBBSc3HnOdfCLPp_rg_mUjeQDDHj2jLRbmdyLbKIcSCbTSI9cnRGxKQrnkpgpg5Dxk847oC8XohoUP3dUwEMKIL6-WEZYpQAOOKbyLeLkaML-7heK_ESij6mkRnI6qmBHy-CWf",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGXDQa4BvmY16SbeVCe_Y1y1wFMrKQteRWDyAZHPJ4KiQGpihq8Sdac6_iXkpo52P_YLAC2gd_L822F6eFV2GZyQPMZDv0Pup4I6HmtBAmZDmj5Yft-3MYx5z35FVxuduxp4eEELtqXv909-U8s-ghxV9L4hqis7T6HUZgqmEedpXFOLAuyosqqOeiGY3dBkbiFuL8bfBqrKWCFxYHQtSwIUO4uHdd12X1GHD5pu1gGNYZmXj6mQP2C8u6mkYxmlaRNhaB1aZzPvfA=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEDDmrUL4HBJwqdPMBI8Nljq293iPrTeNTWDyWDyA86eMmBm6oPh1CAmxinAwyVT2gHzwUQuYFhF2CCyx4rW282Lkv9kwBUBjZGWB0-5nGBGVnvG9gIA1_25FTlciIDjVnneTli5NaukyGF1XQfszX-tL6fktQZn79HGk3Alcf9leJCIK-GQJ8OGjO-_1d-z5_FHBO6RzbwHeUhui7j_yvdkrtB5Jv0pTIT3O1wfzO28u9pco7WTwYX1fUIfmrXc9V35I0ePUq5zUt7awfzuA8vqZI-s8AP4EoHjw==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEfJbuE2qOKxcl9OX2IMgjtr2PfbUWZaB5Kfi1j26MizWJKPp7A_Gayl4V1coYNMoYg16ViZ1UcnFOwxIp8eQYPBTgG5CPB7hIJt2v92wWHVT1gV08R8OHpAGpB70tpflhXU-4hI_L0sYiMLkMFLqxFizvDNDtqSZ_HgHvLYY_uMfBBKlqqSSia1LC_QstClKepAWXEWT9GoNQb6O4CIXwRV6XxW-AvgQ==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQH-YfMelo2IPyq4amI1TQQSS-9XE73jFLmTRPG1gY1zMIeCdXhkRzBOKVX8EtWV9X6iCzgAl6mQBUAoVDnf2_PQPmoXPJJDN1FVywgEp5qvbpzlL4NPaoIfWmG5C4UoAQEPbJkJdb9AYKqdz18TfVk3V7mh5AX6MSYAZWF4BMAuDMJtmApSTaDy3j3urWmQtIiVKKdRlQjOKLkhrNGLrzTbEQWu_LMYqW45_t9Dg6mda24D0JvLUXLE-c0LV53YioQIVxdUPZnPAHUngeC8Aqk=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEdMzNxCOKcUdrPsGnLBPv2VfDdOcK3WXqTWn69TqLTd_VmfffVPTuCCiCVjIJhzWlsqD7sqYkupE9C6UW5bwh3BqVmLZ4nev2X4-KTHbJGUIPI7X42g-UbR9KnYU_w7eEOqLdd48mTuyR54N97xnCDl_eflOnuStMMWd-zwmGJrLhf6eo7mgAj1pozrMQT",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQE9Ge_qa6hNr09fzpXNEKsXrJsoTxjWfjhY_KbmsekDzRBo9RMBGeb8mJO8ibEH6ayjioNhNQMmgPCCSSAeTBYZsvVcv9Utx8xxb_LTSprJGVEoHFEIo3GmViES6tl3dEpJ74EPx9JyMSx6ihRCMO7UaK34nd9LVR0C849sQ1_YVYJl-4i78aI=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGCPcUPzXBVUZSKp4es8LdhgtJkr8THatMTEYb5-CdW_Z-lc9xGCprAJZ2hpKSUvrI3Xbe5ZzFrqI6wPhwU9cBvRsiUIwNHFwcXGPS4jMEMFgC0N5F79cIHVDFGGmz0kkTYtnYPmzvnO80jig==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHm4TMAoXVKjou-3UatWD0ZzmyxNT84iyWkhmoOuIgAmO27uzfR8_8MrNoumM09paJWxLRnZjzb8IgU20onRGmxaU1ec9Yz8ieWfnejHPH9TO7U_VUeEhqjfdIhqOJ_1Up6AAKBheoAgQ==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFozKLzfHwY1153SrErbMli4_Pjcs3ausOHNe7qs8lo6s30afGaYGv6U8tcO0yE02lJ5drjvC2bhDtUWI35ubGtlG52fdEKGem_6QXMly-0dFidNpQCCH8MhGpSsYtHH6RNJO5biA64KRqRz7Uhiw_Tn033Krn4kJHuvsfSAAHL-Vqzq7VArpFCGzxm62GynVK8hEnMvJ9II91Rf0MSMtZ6n5Jvd1zJkUN_SlP344MjcRPC1SaI4ckEfcQdq-n1iHHH3dCZ_JX_98KoPR9o-_9w4j5DhpwdDJdeW0zWL3c=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFUdub6g2tM6uTwe26N9lKiAheDjPKDly-78gOun0xO4yaeB_fRd7pog9Kq2htUkQ-BnJg6pCdbblq_XE6MqzV1FL2AWjF7KMsEn34MiSbZ8heDdhEKztf4yySNeu8PcgJPz3A-0yvku1WSJl1nw1qsjKQPwMn6xJTLxW5mJGlYuHs2Ap8oMffeALjwni_vHnaffpQNA1kMjqjESIhkrw==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHGx3ROjV0DIBXuxiUNrlTpk5q7q01Zo97dzCfiE-f5-MD2_H3OXSF8o41KygwC4pECXU7Z9UfqyA-KtkEcO5nmMJzT2AWhG_1hQk76sFu_TaNGGDZGUQ6E5xpHDVJD6gYwlhLEtZOKfKcI2_0xUKOlYZ_x30YHDxIe27SFdnf5hTZsez6hhDou7Jx9txXef2u6NYUAPwdwk7lTc6U=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHnNWEdkBqxp-VlORo7ABhlY0ulmaXu1DhyT-MhokMtn6D6uogzj22KOT9D_dXpAM8vI2KHenv_WH3gKBgowFauouCz1W0LAr14N3V_dgiHbsAhHwge44DoJEjbE5jWGiTIVB-kT9PVXmYGnSKjc3JCr2QBXzxSBm2PgtST9z07jxDuzrGdX-B3-PCImLRHhQIomTdcICB5NbRDm-_Wzw==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEfGG-rY26IQMkTDD9G5qYfL_PSryH7qKtJqO-jIIUYCgo_bVkQauI5iQU5C0iZ2WUal_CK3UTzYiTP-M20l8Y9vyaR1fGPuKh5h6-qFYLpguzamTZB0hwMTkkUf93QdWh-iYzaYQczi2cB6iZF5sw0f6bqT0eps4EjiqHrpeA17Mgt8PGJ5A==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHaoztF8RUBPBuOOKcCNW-Jhug3OIUkD4yQx6StAJMVFHdVYBMz3n_rO1KL5hwxQkWk6ThA68lF9Zkw4looinUp6o06VTMqGjlM8v75U_8NDMoatWNk1VPq2cmRA5-E41JIaR9Z-NTDm_06YdNqy1xEUmrW7xpckineBg6QDDRaz_BnE3y9aGAWCPamy9g-",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGRjWteHZdaQprIeeFLqlO3gL_jimTIQK7kVKZCiOTrp4TnZmEyU3SRDpkTL6mWJKOar56zYaHf-J1GRNTeF0bMsbLFfalZrIA4cIcgAEotd1xBgi1jICJ2mAyVEIcQNvQkgaWzlV1V1nuNoo-gefnXyuuZqi9c1mgOLCkB4sMWz4xL2ju8TfIc6xTFDgUcCeuoWXtVWqnH_tl56AaWitJ3uL3LHDB6b8gtWpaW74ZwQXUrd6nqDgPdQvWi7vLeW2Yfs9yWdKwVV4jFz-qRdGlPM_kK6HnX6CrM7mwwoxmxf4rYgVgRPIk4sAyJ0Cc3",
]

out_dir = Path("tools/dot_b/raw_sources")
out_dir.mkdir(parents=True, exist_ok=True)
existing = json.loads((out_dir / "fetched_index.json").read_text(encoding="utf-8"))
seen_urls = {x["url"] for x in existing}

for j, u in enumerate(URLS, 20):
    try:
        req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
        with urllib.request.urlopen(req, timeout=8) as resp:
            final_url = resp.geturl()
            if final_url in seen_urls:
                continue
            ctype = resp.headers.get("Content-Type", "")
            if "text/html" not in ctype:
                print(f"[{j}] SKIP non-html ({ctype}): {final_url}")
                continue
            html = resp.read().decode("utf-8", errors="replace")
            if any(x in html.lower() for x in ["cf-turnstile", "g-recaptcha", "just a moment..."]):
                print(f"[{j}] SKIP gated: {final_url}")
                continue
            m_title = re.search(r"<title[^>]*>(.*?)</title>", html, re.I | re.S)
            title = re.sub(r"\s+", " ", m_title.group(1)).strip() if m_title else ""
            html_file = out_dir / f"pub_{j:02d}.html"
            html_file.write_text(html, encoding="utf-8")
            existing.append({"idx": j, "url": final_url, "title": title, "html_file": str(html_file)})
            seen_urls.add(final_url)
            print(f"[{j}] OK ({len(html)} bytes): {final_url} | {title[:60]}")
    except Exception as e:
        print(f"[{j}] ERR: {e}")

(out_dir / "fetched_index.json").write_text(json.dumps(existing, ensure_ascii=False, indent=2), encoding="utf-8")
print("Total fetched now:", len(existing))
