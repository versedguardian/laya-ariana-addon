// Vercel Serverless Function — Laya addon stream.
// GET /stream/<id>  ->  { url, format, quality, audioQuality, codec, ... }
// (rewritten from /stream/:id by vercel.json).
// Catalogue: tracks.json is fetched live from GitHub Pages at request time
// (5-minute cache); the bundled copy is only a fallback, so a stale bundle
// can never hide newly added tracks.
// All tracks are permanent direct files (pillows.su), so this just looks the
// track up and hands back its URL. No yt-dlp, no expiry.

const fs = require("fs");
const path = require("path");

const TRACKS_URL =
  "https://versedguardian.github.io/laya-ariana-addon/tracks.json";
const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedTracks = null;
let cachedAt = 0;

function loadBundled() {
  for (const p of [
    path.join(__dirname, "..", "tracks.json"),
    path.join(process.cwd(), "tracks.json"),
  ]) {
    try {
      return JSON.parse(fs.readFileSync(p, "utf-8"));
    } catch (_) {}
  }
  return null;
}

async function loadTracks() {
  const now = Date.now();
  if (cachedTracks && now - cachedAt < CACHE_TTL_MS) return cachedTracks;
  // Fresh from Pages first — the bundled copy is only a fallback, so a
  // deploy that ships a stale bundle can never hide newly added tracks.
  try {
    const r = await fetch(TRACKS_URL, { headers: { "Cache-Control": "no-cache" } });
    if (r.ok) {
      cachedTracks = await r.json();
      cachedAt = now;
      return cachedTracks;
    }
  } catch (_) {}
  cachedTracks = loadBundled();
  if (!cachedTracks) throw new Error("tracks.json unavailable (Pages + bundle)");
  cachedAt = now;
  return cachedTracks;
}

module.exports = async (req, res) => {
  try {
    const tracks = await loadTracks();
    const id = req.query.id;
    const track = tracks.find((t) => t.id === id);
    if (!track || !track.streamURL) {
      return res.status(404).json({ error: `No such track: ${id}` });
    }
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "s-maxage=300");
    res.status(200).json({
      url: track.streamURL,
      format: track.format || "mp3",
      quality: "HIGH",
      audioQuality: track.audioQuality || "HIGH",
      codec: track.codec || track.format || "mp3",
      container: "none",
      manifest: "none",
      // Verified specs (ffprobe, 2026-12-08): Laya reads these for its
      // quality display ("24-bit · 48 kHz", "320 kbps") and comparisons.
      // Undefined values are dropped by JSON.stringify.
      sampleRate: track.sampleRate || undefined,
      bitDepth: track.bitDepth || undefined,
      bitrate: track.bitrateKbps || undefined,
    });
  } catch (e) {
    res.status(502).json({ error: `Could not load catalogue: ${e.message}` });
  }
};
