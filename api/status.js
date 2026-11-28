// GET /api/status — proxy to the Socket Swap V3 status endpoint.
// Query: quoteId=... OR srcTxHash=... , optional includeQuoteDetails=true.
// Same backend/key rules as /api/quote (see quote.js).
const PUBLIC_BACKEND = "https://public-backend.socket.tech";
const DEDICATED_BACKEND = "https://dedicated-backend.socket.tech";

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    res.status(405).json({ error: "method not allowed" });
    return;
  }

  const q = req.query || {};
  if (!q.quoteId && !q.srcTxHash) {
    res.status(400).json({ error: "missing param: quoteId or srcTxHash" });
    return;
  }

  const apiKey = process.env.SOCKET_API_KEY;
  const affiliate = process.env.SOCKET_AFFILIATE_ID;
  const useProduction = Boolean(apiKey && affiliate);
  const base = useProduction ? DEDICATED_BACKEND : PUBLIC_BACKEND;

  const params = new URLSearchParams();
  if (q.quoteId) params.append("quoteId", String(q.quoteId));
  if (q.srcTxHash) params.append("srcTxHash", String(q.srcTxHash));
  if (q.includeQuoteDetails) params.append("includeQuoteDetails", String(q.includeQuoteDetails));

  const headers = {};
  if (useProduction) {
    headers["x-api-key"] = apiKey;
    headers["affiliate"] = affiliate;
  }

  try {
    const upstream = await fetch(base + "/v3/swap/status?" + params.toString(), { headers });
    const body = await upstream.text();
    res.status(upstream.status);
    res.setHeader("content-type", "application/json");
    res.setHeader("x-socket-backend", useProduction ? "dedicated" : "public");
    res.send(body);
  } catch (e) {
    res.status(502).json({ error: "upstream unavailable", detail: String((e && e.message) || e) });
  }
};
