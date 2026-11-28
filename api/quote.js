// GET /api/quote — proxy to the Socket Swap V3 quote endpoint.
//
// Uses the public backend (https://public-backend.socket.tech) by default.
// When SOCKET_API_KEY + SOCKET_AFFILIATE_ID are set as server-side env vars,
// forwards to the dedicated production backend with x-api-key + affiliate
// headers. The key is never sent to the browser and never appears in
// frontend code or client bundles.
const PUBLIC_BACKEND = "https://public-backend.socket.tech";
const DEDICATED_BACKEND = "https://dedicated-backend.socket.tech";

const ALLOWED = new Set([
  "userOps", "originChainId", "destinationChainId", "inputToken", "inputAmount",
  "outputToken", "receiverAddress", "userAddress", "slippage", "refundAddress",
  "contractCaller", "feeBps", "feeTakerAddress", "refuel", "destinationPayload",
  "destinationGasLimit", "includeProvider", "excludeProvider", "quoteType",
  "includeQuoteRejections", "incognito", "simulatedQuotesRequired",
  "solanaSponsorAddress",
]);

const REQUIRED = [
  "userOps", "originChainId", "destinationChainId", "inputToken",
  "inputAmount", "outputToken", "receiverAddress", "userAddress",
];

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    res.status(405).json({ error: "method not allowed" });
    return;
  }

  const apiKey = process.env.SOCKET_API_KEY;
  const affiliate = process.env.SOCKET_AFFILIATE_ID;
  const useProduction = Boolean(apiKey && affiliate);
  const base = useProduction ? DEDICATED_BACKEND : PUBLIC_BACKEND;

  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(req.query || {})) {
    if (ALLOWED.has(k) && v !== undefined && v !== "") params.append(k, String(v));
  }
  for (const k of REQUIRED) {
    if (!params.get(k)) {
      res.status(400).json({ error: "missing param: " + k });
      return;
    }
  }

  const headers = {};
  if (useProduction) {
    headers["x-api-key"] = apiKey;
    headers["affiliate"] = affiliate;
  }

  try {
    const upstream = await fetch(base + "/v3/swap/quote?" + params.toString(), { headers });
    const body = await upstream.text();
    res.status(upstream.status);
    res.setHeader("content-type", "application/json");
    res.setHeader("x-socket-backend", useProduction ? "dedicated" : "public");
    res.send(body);
  } catch (e) {
    res.status(502).json({ error: "upstream unavailable", detail: String((e && e.message) || e) });
  }
};
