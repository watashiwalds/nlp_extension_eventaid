import json
import re
import urllib.request
from pathlib import Path

URLS = [
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHs1l2EVi-dIrZ6gCc9UgwvQvIpOgEODzlp223AQg7v1hbOxKNMYAkQuVN-uYTGSWg3YEnV38mQg01MbYT-DmQmju0Vu6vAEVWjXZGmK_qj9G403B1U6RDGmclixOk7jToWGSVDxvWeKyX1kor1AD3D8TDGkija3nBEvhykjiTd5Oc6-8sPe3KXqAM0BKw=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGQYeLxiQmIcifOdtS_gFBQCoY8OtOMzLrZEYoc6u9d1bOw2t706EoP_RQdTRmCJtgbHIXcNp3S-FFdpZR71cibkSZhwp1yQdqqO6G1yZkNCTGJfBfa6zGUtJeGq8dC5nhBt3xlaCbSMq1za4F-vj9ZVmrJ-AZhMxPW0vnAMVjNdPcgrAklyQ==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFRQeP5hIGFxB7kyAW4horibW52-colFQzYnJgNk1bZ8julKTlAshYYjHLy41s4jISgP68bj1FGqpomxwZqYuMjRfcrem831oVRjgpwi5Tlrqx-kNnLquzqEVLOnfjEPIKjXsv0R3exvG49eSLyvAg8JPCu1AMkRSug9bba8-vx_JS3glpb_shYChcHm1Qe1atkU8QjDsxrNrSI38Rr9ps=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFhin8lORh7WkJyO4hDoBN3Aj6eubHSMwv-yTMKCWPxIDWG7Tw8X273uk2VxLkzDGtUYIeeiTxdc1uJP45NrnOYrvb32dTPLpzeN6M_JM7rZyPpx_p_DZjzqLgZgZPoUs6H3My6b4tIPfjP_sUJXhBbOTKtRFO7iAhhEkkj3rki2mA4hMTgDPpq8hTLM0PmZ3jF",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGdnkzIqK99FBhSS4QxyJMDV0cnQxbJztZnBAhi9fLjRAPR2qhrEKiJuPMXp4MvMuJzzVYx0ORK3yZNckjhotZfidC3G8oZTzeBg5lsnqOtjqUdaNZUgavVywHA4nTJVQI4uoRnkFHPsPzmsyOt4BoBnnUOAWsY9Zu-9yI46w==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGf9gV4kldavwEJUx-c6ZSxnoQ0HPOk9KwGxqcmgBIiPj15pjJ6T1qqidX4YOejkD6DbLHJNqapV6tqLRnei-jNCHO32UESgEqpIAhc-BtPe1qqO4hyuatruNawse6spCOkdTw9bYS_4YCv_ijP",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQG2b1MefzidBF2MauftxICcd4B8pRMCiFM9zdqztKciuph_I6cE0d5Dsw9X_YPzZXqnj09oIUDI7oG2fmjQoyippwWhZPseqSrHw4sSF0ZxRq-dHJCTRmJmW41rSEk1_7I=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQGE6yS19-4Y91j3DoYWh1QKpZ0eMVxjG4nbmwfMU3T-v3h7ZYJclntpSYPaVInv4mOfHfOuLKwHC7PQMhZfuwiIQhhSSrf0EFQbrhDHQS8oJ78bBmnhzIMtbKy9_mosExlg",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFvVjwMIJQJ6k3LQ9Khcr7xo0b2J1z-HVC68yPqYUpr82MIzHE1xL73ZokKAmB2zXCXd_KDGdg8xDh9Y3WnmDMSwxXTwKnWlvCF0gBxi2yb44OZWRMXfbkY6bhJn1LFlZUsYL8PWSsRnwcrkg6SQYdLH99J9YtzTdTcRRRXww7PRROsjKd40-bYYiU=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEbFv8_SZiTS14W9ntwHUl-Dcpe3A-tThlitftkEDGhJTfFnWEpTDUe2Sc1jJ-9NPe4cg01Qy-2ozIiSqX8KjvogSyTjDKI54KrtJVHWrR0GMIBAlvbIg==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEcheKzBg6i_KmzbT0ZzMx-Ty8vL0vcFnxthhzEWX6l21bGeG2iIRT9f_wxVFdja1GPmWhxirh2bhGXngbALwkgd-DZtwBNXcI79-ZAweaW3m5w18c1nfqyI0LIj6Cl1gfPO-L4FA==",
]

out_dir = Path("tools/dot_b/raw_sources")
existing = json.loads((out_dir / "fetched_index.json").read_text(encoding="utf-8"))
seen_urls = {x["url"] for x in existing}

for j, u in enumerate(URLS, 55):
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
