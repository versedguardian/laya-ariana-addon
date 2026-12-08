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
              "codec": codec, "container": "none", "manifest": "none"}
    d = os.path.join(ROOT, "stream", t["id"]); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, "index.html"), "w").write(json.dumps(stream))
    print(t["id"], "ok", url[:60])
os.makedirs(os.path.join(ROOT, "search"), exist_ok=True)
open(os.path.join(ROOT, "search", "index.html"), "w").write(json.dumps({"tracks": tracks_out}))
print(f"Wrote {len(tracks_out)} tracks")
