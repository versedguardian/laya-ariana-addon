// Vercel Serverless Function — Laya addon search (filtered).
// GET /search?q=human  ->  { tracks: [...] } filtered by q.
// The catalogue lives in tracks.json on the GitHub Pages site (single source
// of truth); this function fetches it and caches it in memory for 5 minutes.
// Laya sends GET {base}/search?q=<query> and shows exactly what comes back —
// it does no filtering of its own — so filtering has to happen here.
// Free Vercel Hobby plan: $0, no card, 1M function invocations/month.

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

function publicTrack(t) {
  const artist =
    t.authenticity === "ai-ariana" ? `${t.artist} ✨` : t.artist;
  return {
    id: t.id,
    title: t.title,
    artist,
    album: t.album,
    duration: t.duration,
    artworkURL: t.artworkURL,
    albumArtworkURL: t.albumArtworkURL || t.artworkURL,
    format: t.format,
    audioQuality: t.audioQuality,
    authenticity: t.authenticity,
    ...(t.streamURL ? { streamURL: t.streamURL } : {}),
  };
}

module.exports = async (req, res) => {
  try {
    const tracks = await loadTracks();
    const q = (req.query.q || "").trim().toLowerCase();
    let out = tracks;
    if (q) {
      out = tracks.filter((t) => {
        const hay = [t.title, t.artist, t.album, t.id, t.features || ""]
          .join(" ")
          .toLowerCase();
        return q.split(/\s+/).every((w) => hay.includes(w));
      });
    }
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "s-maxage=300");
    res.status(200).json({ tracks: out.map(publicTrack) });
  } catch (e) {
    res.status(502).json({ error: `Could not load catalogue: ${e.message}` });
  }
};
