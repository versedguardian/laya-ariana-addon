#!/usr/bin/env python3
"""Health check for the Laya addon catalogue.

Checks every track's streamURL with a Range request (curl, browser UA —
Python urllib gets 403 from pillows' Cloudflare). Exits 1 if any link is
dead, so GitHub Actions (health.yml) can alert on it.

Run: python3 health_check.py   (in pages-site/ or repo root, next to tracks.json)
"""
import json, os, subprocess, sys
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.abspath(__file__))
TRACKS = json.load(open(os.path.join(ROOT, "tracks.json")))
UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15"

def check(url):
    r = subprocess.run(
        ["curl", "-s", "-o", "/dev/null", "-w", "%{http_code}",
         "-A", UA, "-H", "Range: bytes=0-1023", "--max-time", "20", url],
        capture_output=True, text=True)
    return r.stdout.strip()

bad = []
for t in TRACKS:
    code = check(t["streamURL"])
    status = "ok" if code in ("200", "206") else "FAIL"
    print(f"{status} {code} {t['id']} {t['title']}")
    if status == "FAIL":
        bad.append((t["id"], code))

print(f"\n{len(TRACKS) - len(bad)}/{len(TRACKS)} stream URLs alive")
# Record the result for the status page (status/index.html reads health.json).
health = {
    "checked_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "total": len(TRACKS),
    "alive": len(TRACKS) - len(bad),
    "dead": [{"id": i, "code": c} for i, c in bad],
}
with open(os.path.join(ROOT, "health.json"), "w") as f:
    json.dump(health, f, indent=2)
print(f"Wrote health.json ({health['alive']}/{health['total']} alive)")
if bad:
    print("DEAD:", ", ".join(f"{i} ({c})" for i, c in bad), file=sys.stderr)
    sys.exit(1)
