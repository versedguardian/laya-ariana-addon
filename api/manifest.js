// Vercel Serverless Function — Laya addon manifest for an Ariana Vault chunk.
// GET /vault/c1/manifest.json -> { id, name, version, resources, ... }
//
// Why chunks exist: Laya caps each addon at 20 search rows per query
// (LayaIosApp.searchAddons limit=20, AddonSource .take(20)), so one addon can
// never show the full 152-track catalogue. The catalogue is therefore served
// as 8 chunk-addons of 19 tracks each, dealt round-robin across the chunks
// (chunk c holds catalogue tracks c, c+8, c+16, ...). Laya interleaves the
// chunks' results round-robin, which reassembles the full catalogue in era
// order — no Laya change needed. Each chunk is added in Laya as its own
// addon: https://laya-ariana-addon.vercel.app/vault/c1 ... /vault/c8

module.exports = async (req, res) => {
  // Accept chunk as "1" or "c1" — the public URLs use /vault/c1 ... /vault/c8.
  const chunk = parseInt(String(req.query.chunk || "").replace(/^c/i, ""), 10);
  if (!(chunk >= 1 && chunk <= 8)) {
    return res.status(400).json({ error: "chunk must be 1-8" });
  }
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "s-maxage=300");
  res.status(200).json({
    id: `ariana-vault-${chunk}`,
    name: `Ariana Vault ${chunk}`,
    version: "1.4.0",
    resources: ["search", "stream"],
    allowDownloads: true,
    checkValidLossless: false,
    settings: [],
  });
};
