// Vercel Serverless Function — Laya addon search (filtered + ranked).
// GET /search?q=human  ->  { tracks: [...] } filtered by q, best match first.
//
// Catalogue: tracks.json is fetched live from GitHub Pages at request time
// (5-minute in-memory cache) so search always reflects the latest push.
// The copy bundled with the deployment (vercel.json includeFiles) is only a
// fallback if the Pages fetch fails — a stale bundle must never hide new
// tracks, which is what happened to batch 4 (59 served while Pages had 79).
//
// Ranking: exact title > title starts with query > all words in title >
// per-word matches (title > features > album > artist), with typo-tolerant
// fuzzy matching (edit distance) so "fantasise" still finds Fantasize.
// When Laya asks with quality=LOSSLESS, lossless tracks sort first.
// Zero-result queries are tallied in Vercel KV (when configured) so the
// misses endpoint can show what to add next — see api/misses.js.
// Laya sends GET {base}/search?q=<query> and shows exactly what comes back.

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

// --- "Ariana Vault" living playlist ---------------------------------------
// The Addons tab IS the dynamic playlist: it reads the live catalogue, so a
// new track appears automatically after a push. These magic queries return
// the whole catalogue in file order (era order, oldest to newest) with no
// ranking, so searching "ariana vault" in Laya is the 152-track playlist.
// (Laya still caps what it shows at 20 rows per search — that cap is in the
// app, not here; the server always returns the full list.)
const MAGIC_QUERIES = new Set([
  "ariana vault",
  "the ariana vault",
  "vault",
  "all",
  "unreleased",
  "ariana grande unreleased",
]);

// --- matching ---------------------------------------------------------------

function norm(s) {
  // Coerce: a non-string value (e.g. a features array) must never throw and
  // take down the whole search — one bad record broke every query in v1.1.0.
  return String(s == null ? "" : s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = cur;
  }
  return prev[n];
}

function scoreTrack(t, q, words) {
  const title = norm(t.title);
  const album = norm(t.album);
  const artist = norm(t.artist);
  const features = norm(t.features || "");
  const id = norm(t.id);
  if (title === q) return 1000;
  if (title.startsWith(q)) return 500;
  const titleWords = title.split(" ");
  if (words.every((w) => title.includes(w))) return 300 + 10 * words.length;
  let score = 0;
  for (const w of words) {
    if (title.includes(w)) score += 20;
    else if (features.includes(w)) score += 10;
    else if (album.includes(w)) score += 8;
    else if (artist.includes(w)) score += 5;
    else if (id.includes(w)) score += 5;
    else {
      // typo-tolerant: close to a word in the title?
      const best = Math.min(...titleWords.map((tw) => levenshtein(w, tw)));
      const allowed = Math.max(1, Math.floor(w.length / 4));
      if (best <= allowed && w.length >= 4) score += 12;
    }
  }
  return score;
}

// --- miss tally (Vercel KV via Upstash REST; no-op when not configured) -----

async function recordMiss(q) {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) return;
  try {
    await fetch(`${url}/zincrby/misses/1/${encodeURIComponent(q)}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch (_) {}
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
    let tracks = await loadTracks();
    // Ariana Vault chunking: Laya caps each addon at 20 search rows, so the
    // catalogue is dealt across 8 chunk-addons (chunk c holds tracks c, c+8,
    // c+16, ... in file order). Laya interleaves chunk results round-robin,
    // which reassembles the full catalogue in era order. See api/manifest.js.
    const chunk = parseInt(String(req.query.chunk || "").replace(/^c/i, ""), 10);
    const isChunk = chunk >= 1 && chunk <= 8;
    if (isChunk) tracks = tracks.filter((_, i) => i % 8 === chunk - 1);
    const rawQ = (req.query.q || "").trim();
    const q = norm(rawQ);
    let out = tracks;
    if (q && !MAGIC_QUERIES.has(q)) {
      const words = q.split(" ");
      const losslessFirst =
        String(req.query.quality || "").toUpperCase() === "LOSSLESS";
      out = tracks
        .map((t, i) => ({
          t,
          i,
          s:
            scoreTrack(t, q, words) +
            // Lossless labels include "LOSSLESS 24-bit" / "LOSSLESS Hi-Res"
            // (verified specs from ffprobe), so match on the prefix.
            (losslessFirst && String(t.audioQuality || "").startsWith("LOSSLESS") ? 50 : 0),
        }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s || a.i - b.i)
        .map((x) => x.t);
      if (out.length === 0 && !isChunk) await recordMiss(q);
    }
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "s-maxage=300");
    res.status(200).json({ tracks: out.map(publicTrack) });
  } catch (e) {
    res.status(502).json({ error: `Could not load catalogue: ${e.message}` });
  }
};
