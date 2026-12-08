#!/usr/bin/env python3
"""Build GitHub Pages static addon site from the single source of truth,
../tracks.json (repo root). Copies it to pages-site/tracks.json (the file
GitHub Pages serves, and the file the Cloudflare Worker fetches), then
writes search/index.html and stream/<id>/index.html.

All tracks are permanent direct files (pillows.su) — no yt-dlp, no expiry,
nothing to refresh. The yt-dlp path below only exists for legacy
youtubeVideoId tracks; there are currently none.
Run: python3 build_site.py  (in pages-site/)
"""
import json, os, shutil, subprocess, sys
ROOT = os.path.dirname(os.path.abspath(__file__))
SOURCE = os.path.join(ROOT, "..", "tracks.json")
TRACKS = json.load(open(SOURCE))
shutil.copyfile(SOURCE, os.path.join(ROOT, "tracks.json"))
def get_url(video_id):
    out = subprocess.check_output(
        ["yt-dlp", "-f", "140", "--get-url", f"https://www.youtube.com/watch?v={video_id}"],
        text=True, timeout=60).strip().splitlines()
    return out[-1].strip()
def public(t, stream_url=None):
    artist = f"{t['artist']} ✨" if t.get("authenticity") == "ai-ariana" else t["artist"]
    d = {"id": t["id"], "title": t["title"], "artist": artist, "album": t.get("album",""),
         "duration": float(t.get("duration",0)), "artworkURL": t.get("artworkURL"),
         "albumArtworkURL": t.get("albumArtworkURL") or t.get("artworkURL"),
         "format": t.get("format","m4a"), "audioQuality": t.get("audioQuality","HIGH"),
         "authenticity": t.get("authenticity","real")}
    if stream_url: d["streamURL"] = stream_url
    return d
tracks_out=[]
for t in TRACKS:
    # Direct source (e.g. unreleased.world / pillows): no expiry, no yt-dlp needed.
    if t.get("streamURL"):
        url = t["streamURL"]
        fmt = t.get("format","mp3")
        codec = t.get("codec", fmt)
    else:
        try:
            url = get_url(t["youtubeVideoId"])
        except Exception as e:
            print(f"WARN {t['id']}: {e}", file=sys.stderr); continue
        fmt, codec = "m4a", "aac"
    tracks_out.append(public(t, url))
    stream = {"url": url, "format": fmt, "quality": "HIGH", "audioQuality": t.get("audioQuality","HIGH"),
              "codec": codec, "container": "none", "manifest": "none",
              # Verified specs (ffprobe) — Laya reads these for its quality
              # display and comparisons. None values are dropped below.
              "sampleRate": t.get("sampleRate"), "bitDepth": t.get("bitDepth"),
              "bitrate": t.get("bitrateKbps")}
    stream = {k: v for k, v in stream.items() if v is not None}
    d = os.path.join(ROOT, "stream", t["id"]); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, "index.html"), "w").write(json.dumps(stream))
    print(t["id"], "ok", url[:60])
os.makedirs(os.path.join(ROOT, "search"), exist_ok=True)
open(os.path.join(ROOT, "search", "index.html"), "w").write(json.dumps({"tracks": tracks_out}))
print(f"Wrote {len(tracks_out)} tracks")

# Status page: catalogue stats + last link-check result (health.json).
# Served at /status/ on both GitHub Pages and Vercel.
from collections import Counter
def _esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
fmt = Counter(t.get("format", "?") for t in TRACKS)
lossless = sum(1 for t in TRACKS if str(t.get("audioQuality") or "").startswith("LOSSLESS"))
snippets = sum(1 for t in TRACKS if "(Snippet)" in t.get("title", "") or "(Partial)" in t.get("title", ""))
eras = Counter(t.get("era", "?") for t in TRACKS)
health = {}
hp = os.path.join(ROOT, "health.json")
if os.path.exists(hp):
    health = json.load(open(hp))
manifest = json.load(open(os.path.join(ROOT, "manifest.json")))
checked = health.get("checked_at", "not recorded yet")
alive = health.get("alive", "?")
total = health.get("total", len(TRACKS))
dead = health.get("dead", [])
dead_html = "" if not dead else "<p><b>Dead links:</b> " + _esc(", ".join(f"{d['id']} ({d['code']})" for d in dead)) + "</p>"
era_rows = "".join(f"<tr><td>{_esc(e)}</td><td>{c}</td></tr>" for e, c in sorted(eras.items(), key=lambda kv: -kv[1]))
fmt_rows = "".join(f"<tr><td>{_esc(f)}</td><td>{c}</td></tr>" for f, c in sorted(fmt.items(), key=lambda kv: -kv[1]))
hires = sum(1 for t in TRACKS if t.get("audioQuality") in ("LOSSLESS 24-bit", "LOSSLESS Hi-Res"))
status_html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ariana Grande — Unreleased (Best Quality) · Addon status</title>
<style>body{{font-family:-apple-system,system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px 16px;color:#111}}h1{{font-size:22px}}h2{{font-size:17px;margin-top:28px}}table{{border-collapse:collapse}}td{{padding:3px 18px 3px 0}}.ok{{color:#0a7d2c;font-weight:700}}code{{background:#f0f0f0;padding:1px 5px;border-radius:4px}}</style>
</head><body>
<h1>Ariana Grande — Unreleased (Best Quality)</h1>
<p>Laya addon status · manifest v{_esc(manifest.get("version","?"))}</p>
<p><span class="ok">{_esc(alive)}/{_esc(total)} stream links alive</span> · last full link check: {_esc(checked)} (UTC, daily check runs automatically)</p>
{dead_html}
<h2>Catalogue</h2>
<p>{len(TRACKS)} tracks · {lossless} lossless ({hires} hi-res: 24-bit / Hi-Res) · {snippets} marked snippets · all tracks permanent direct files, no expiring links.</p>
<h2>By format</h2>
<table>{fmt_rows}</table>
<h2>By era</h2>
<table>{era_rows}</table>
<h2>Add in Laya</h2>
<p>Paste this URL as a custom addon in Laya:</p>
<p><code>https://laya-ariana-addon.vercel.app</code></p>
<p>Search is filtered server-side (ranked, typo-tolerant, lossless-first). In Laya, clear the search box first, tap Addons, then search.</p>
<p><a href="https://github.com/versedguardian/laya-ariana-addon">GitHub repo</a></p>
</body></html>"""
sd = os.path.join(ROOT, "status"); os.makedirs(sd, exist_ok=True)
open(os.path.join(sd, "index.html"), "w").write(status_html)
print(f"Wrote status page ({len(TRACKS)} tracks, {alive}/{total} alive)")
