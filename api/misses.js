// Vercel Serverless Function — most-missed searches.
// GET /api/misses  ->  { kvConfigured, misses: [{ query, count }, ...] }
// Reads the tally api/search.js keeps in Vercel KV (Upstash REST) for every
// search that returned zero results. Those are the tracks to add next.
// Returns an empty list with kvConfigured:false until a KV database is
// created in the Vercel dashboard and connected to this project.

module.exports = async (req, res) => {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  res.setHeader("Content-Type", "application/json");
  if (!url || !token) {
    return res.status(200).json({ kvConfigured: false, misses: [] });
  }
  try {
    const r = await fetch(`${url}/zrevrange/misses/0/19/WITHSCORES`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await r.json();
    const flat = data.result || [];
    const misses = [];
    for (let i = 0; i < flat.length; i += 2) {
      misses.push({ query: flat[i], count: parseInt(flat[i + 1], 10) });
    }
    res.status(200).json({ kvConfigured: true, misses });
  } catch (e) {
    res.status(502).json({ error: `Could not read misses: ${e.message}` });
  }
};
