// GET /api/chains — proxy to the Socket Swap V3 supported-chains endpoint.
// Cached in memory for 10 minutes; same backend/key rules as /api/quote.
const PUBLIC_BACKEND = "https://public-backend.socket.tech";
const DEDICATED_BACKEND = "https://dedicated-backend.socket.tech";

let cache = null;
let cacheAt = 0;
const TTL_MS = 10 * 60 * 1000;

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    res.status(405).json({ error: "method not allowed" });
    return;
  }

  const now = Date.now();
  if (cache && now - cacheAt < TTL_MS) {
    res.status(200).setHeader("content-type", "application/json");
    res.send(cache);
    return;
  }

  const apiKey = process.env.SOCKET_API_KEY;
  const affiliate = process.env.SOCKET_AFFILIATE_ID;
  const useProduction = Boolean(apiKey && affiliate);
  const base = useProduction ? DEDICATED_BACKEND : PUBLIC_BACKEND;

  const headers = {};
  if (useProduction) {
    headers["x-api-key"] = apiKey;
    headers["affiliate"] = affiliate;
  }

  try {
    const upstream = await fetch(base + "/v3/swap/supported-chains", { headers });
    const body = await upstream.text();
    if (upstream.status === 200) {
      cache = body;
      cacheAt = now;
    }
    res.status(upstream.status);
    res.setHeader("content-type", "application/json");
    res.send(body);
  } catch (e) {
    res.status(502).json({ error: "upstream unavailable", detail: String((e && e.message) || e) });
  }
};
