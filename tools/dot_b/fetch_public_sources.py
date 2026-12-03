import json
import re
import urllib.request
import urllib.error
from pathlib import Path

# Public grounding URLs from search_web results in this session
URLS = [
    # Library / service hours
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFoVJM8iWMlt8Syl8RQ_ml9RaurlgXcBuVaDG1y53ron7FK3U-PmjErNqZQFx1vCnBWMI9xdv4-OFMlrcTUT0YBgHfcBhbRh19jjPuVBmhMIKRIele4OQK1QuIM8es=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFv7_V0Z3OHh4G1SWV7JC78pva-NxUsoLpLdsi4AsifIq-IQjMR_ij6NGMxI6hZaQbelTZrfnXVd0UPokY-sieBKLjlG_TQhhn7DKwEPP_-oyOByH0ZzRPCzZT6khUyqYH09_cG1q7uFw8YmHAYE4bs1E87aKcLDUEx2RMvy9DSCkzQ71spNr-TOWTQMhybQ3FwntE9HcBmmrNUchT7WHgW-vwIcRA=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQF34aLhF13bfyAZxYPEqClj7_B7haQqmselyhcvCvUNkHK4p9l6qh7e2YzlRaPSzlUoYj1IekHsjROBPYEJF6JxbBB1sG8gByJTJ9TbmUn2hR1Sfa0_cPsFFekZy-rqsWLFVDrBNYrMDBOfTbNIeVEFacMqFIv4Cazfe5p58Lw9tXZBxVQPHpxrcip1xmmMVKDttEEvhGl4m9g=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQG0a7IWfEJNBZ_ZNiKx-O-Q_7N3v40W258bxjKnuFiP9HK0y_FIfmE5_udkUKhbSHnOOCXfLrLK6WOUzx7bBE522uwziRWUlcbiI00COyN2kZTELKiO9qKBbsYD9rDtDbXq_vtXqYg9h3_fFpF_vlqBX5ZVzGXfM2kUHa4mfzyNJW3c_SqEFauZ7-8mAbdMp0wvsXfTDVygLqhxYEIaW5twb6HC9UJiclLtNN0w4CQgD-ySDWFCiKfhqoQyxXd-Stci97-9m3tIXbkxRq4ObCIcixgXqNkZ1JmKWb13ST9y2OLxeSrwKgcl",
    # Conferences / workshops
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHTiHt-H9kL8O6BQhnkrmCnGrb8pTQE-3EPxQLsL6Ai7H4mwIsQZB6ADIrXL8kRGhUum4h9r_ukve9yZ531lSczW4fsmAK8EaJOvsE_FW4Z0g9bmum3Y9AgRj-GjXcaybiQtPk2mDl4xjg5H1JfZ7AdioX3XCZ6kiB7LR1Z2ZIGOzjovDUztal9990JJkFJdxnzWD_0dtDTjGG0s05_aLgsi-ogP0oqOdyKYrihqQzz2RZn0VSDib1bEo3u3OgaYSXxc2OYOkXcyA==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQE994ZhU0XOrG3zOwugzSkpBokd7mWJLVAmYs6BiMvW7xULq6FS_mSz1LsYKy3W_T27hu-cYgAdtuDif_iPQ7p_nNSD2oAsIfZAnUYSu_3A-smMZccy7Q6CGvJpEVMMYf9DwmuKv73bGRcLx3rNGfm9LgVCI1djZz4K3eOGAiBozPzJIUkr39Gk2sIOPmXcZrirpOxYsMgTMze8mWN45IbS_po3BYm3ifpHrKx3bcoHkKNUvXUMYCVlIvZ2LPo0",
    # Academic plans / thesis / withdrawal / transcripts
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHOefoFfG4CFQJOHe-YgcTtD25Ke9Udfl7_O84nrFp3rRyhj-4TlkSb1uwAbrozfu1MxsCvwGpIGZaQbRIeLcrYjj_lXp4J9ffQzvAlCj1LTklfPz_KJinsdjA38SERcf8bJNvtjxuWUTU3zhA2Ie6y-kp3JVTzR-alRXyMefbsJmbI43kuaNqxhP5XeWCGC3aI0jGo8IRlbsu0Qg==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQEqnVRxyNrLeM9n74zFc9-Hedv21zTDAMmSL6zahbu73bUkzyz91q37TM_tvaZ-1lVgAbICi_R-3Sh9sAKWpdlwo0iTfi5cvhjkFSn7zTZiaiyqjOJuAKS1KIHyXJQlrqvGHQeL-AgONEaKDofPs0zDATkvzJilEsFzgCl7SKpuRW23r2NNLR4-ic4bn7XNWP1Yq5-9lYwQbyjmxLuNkIWa_cseeRWX3iiUHm7EacSgGY0m4tWrjwLrlQBoFHsMFMDDVvwdFw==",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHdIJ0RWCnBYNSqf1GtRy8Ao4axWSCKxHFYW3w9yfQ8IpIP10sedz4xyQ-vP3_cxL-u0LR1fqc7cFlu5VabwFtybDF3mYDcv7ZV9hQ6L-K0ldRuJXR4zEe3_hw=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFJVvwmWo4HyUcbghe5QwmK9rJ4VtiLk1PxNd9Vp1rDv0jM6mERTnQpex0ruYIVQu-ze9BPltuQKbf69BXc10AR7OORKz1leohii9Qm4q6cB0E1zRAU3ls4RrVtSdd4LqQ8xe6RADl03K1Gnr8_A7Fe_y-APuT5RocLwT_ovCsGoAU=",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQHXSwwWeCiCK99hNCeyz907pxOSSKwoMU5Xl-8wAUctXdFY60pOuq4nlotWEo5TGYuMh_LtfyzzgLv0vlNKC3kOXoR_HxZcW-oxObxOiWlMBR6v1Qlk_A73RYozMlnPV61VtSHQVjl9C_l3Y2X1XE9F639gOJCJUdmDkRdVjZKS-3e3UhSvKvgSyKuAk3xvSNLbIM6w",
    "https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQFETo0eJ-repMbGKkx5m_CsSnUyfpN849XD4PnwYDELnkz26C6oAH15KywXTReWpeD3XXZzoTBgTq7gcALW8r1qk_V7iHyb1RGlFtivnrTv0BCd-yTKCJsiukr4xH9ysLIQjg==",
]

out_dir = Path("tools/dot_b/raw_sources")
out_dir.mkdir(parents=True, exist_ok=True)
fetched = []

for i, u in enumerate(URLS, 1):
    try:
        req = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
        with urllib.request.urlopen(req, timeout=8) as resp:
            final_url = resp.geturl()
            ctype = resp.headers.get("Content-Type", "")
            if "text/html" not in ctype:
                print(f"[{i}] SKIP non-html ({ctype}): {final_url}")
                continue
            html = resp.read().decode("utf-8", errors="replace")
            if any(x in html.lower() for x in ["cf-turnstile", "g-recaptcha", "just a moment..."]):
                print(f"[{i}] SKIP gated: {final_url}")
                continue
            m_title = re.search(r"<title[^>]*>(.*?)</title>", html, re.I | re.S)
            title = re.sub(r"\s+", " ", m_title.group(1)).strip() if m_title else ""
            # Save clean raw HTML
            html_file = out_dir / f"pub_{i:02d}.html"
            html_file.write_text(html, encoding="utf-8")
            fetched.append({"idx": i, "url": final_url, "title": title, "html_file": str(html_file)})
            print(f"[{i}] OK ({len(html)} bytes): {final_url} | {title[:60]}")
    except Exception as e:
        print(f"[{i}] ERR: {e}")

(out_dir / "fetched_index.json").write_text(json.dumps(fetched, ensure_ascii=False, indent=2), encoding="utf-8")
print("Fetched total:", len(fetched))
