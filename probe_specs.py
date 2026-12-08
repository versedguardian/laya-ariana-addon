#!/usr/bin/env python3
"""Probe every catalogue track's true audio specs with ffprobe.

Laya reads sampleRate / bitDepth / bitrate (and hi-res hints like "24-bit")
from the addon's /stream answer, but our addon currently sends none of
them — so a genuine 24-bit WAV looks identical to a plain 16-bit one, and
"Stats for nerds" has no numbers. This script measures the real values
straight from the pillows files (Range-capable, browser UA required) so
tracks.json can carry verified specs instead of guesses.

Run: python3 probe_specs.py   (in pages-site/ or repo root, next to tracks.json)
Output: probe-results-20261208.json  { track_id: {codec, sampleRate, bitDepth, bitrateKbps, channels, duration} }
Uses xargs for parallelism; each ffprobe call is capped at 120s.
"""
import json, os, subprocess, sys
from concurrent.futures import ThreadPoolExecutor, as_completed

ROOT = os.path.dirname(os.path.abspath(__file__))
TRACKS = json.load(open(os.path.join(ROOT, "tracks.json")))
UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15"
OUT = os.path.join(ROOT, "probe-results-20261208.json")


def probe(t):
    url = t["streamURL"]
    cmd = [
        "ffprobe", "-v", "error", "-user_agent", UA,
        "-show_entries", "stream=codec_type,codec_name,sample_rate,bits_per_sample,bit_rate,channels",
        "-show_entries", "format=duration",
        "-of", "json", url,
    ]
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
        d = json.loads(r.stdout)
    except Exception as e:
        return t["id"], {"error": str(e)}
    audio = None
    for s in d.get("streams", []):
        if s.get("codec_type") == "audio":
            audio = s
            break
    if not audio:
        return t["id"], {"error": "no audio stream", "raw": d}
    def _int(v):
        try:
            return int(v)
        except (TypeError, ValueError):
            return None
    br = _int(audio.get("bit_rate"))
    result = {
        "codec": audio.get("codec_name"),
        "sampleRate": _int(audio.get("sample_rate")),
        "bitDepth": _int(audio.get("bits_per_sample")) or None,
        "bitrateKbps": (br // 1000) if br else None,
        "channels": _int(audio.get("channels")),
        "duration": float(d.get("format", {}).get("duration") or 0) or None,
    }
    return t["id"], result


results = {}
with ThreadPoolExecutor(max_workers=10) as ex:
    futs = {ex.submit(probe, t): t["id"] for t in TRACKS}
    done = 0
    for f in as_completed(futs):
        tid, res = f.result()
        results[tid] = res
        done += 1
        if done % 20 == 0 or done == len(TRACKS):
            print(f"{done}/{len(TRACKS)} probed", flush=True)

json.dump(results, open(OUT, "w"), indent=2)
bad = {k: v for k, v in results.items() if "error" in v}
print(f"Wrote {OUT}: {len(results) - len(bad)}/{len(results)} ok")
if bad:
    print("FAILED:", json.dumps(bad, indent=2))
    sys.exit(1)
