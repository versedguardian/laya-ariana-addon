// Vercel Serverless Function — Laya addon stream.
// GET /stream/<id>  ->  { url, format, quality, audioQuality, codec, ... }
// (rewritten from /stream/:id by vercel.json).
// All tracks are permanent direct files (pillows.su), so this just looks the
// track up in tracks.json and hands back its URL. No yt-dlp, no expiry.

const TRACKS_URL =
  "https://versedguardian.github.io/laya-ariana-addon/tracks.json";
const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedTracks = null;
let cachedAt = 0;

async function loadTracks() {
  const now = Date.now();
  if (cachedTracks && now - cachedAt < CACHE_TTL_MS) return cachedTracks;
  const r = await fetch(TRACKS_URL);
  if (!r.ok) throw new Error(`tracks.json fetch failed: ${r.status}`);
  cachedTracks = await r.json();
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
    });
  } catch (e) {
    res.status(502).json({ error: `Could not load catalogue: ${e.message}` });
  }
};
