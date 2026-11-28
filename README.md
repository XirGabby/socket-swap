# Socket Swap

A minimal [Socket](https://docs.socket.tech) Swap V3 integration: quote and execute
cross-chain swaps, with the **Socket Intents** route picked by default.

Live: https://socket-swap-app.vercel.app

## What it does

- **Quote** — fetches live Socket V3 routes for USDC from Base (8453) to
  Arbitrum (42161) or HyperEVM (999) via our own `/api/quote` proxy.
  Shows every route with provider, output, time and tags.
- **Socket Intents by default** — the app deliberately selects the route whose
  `routeDetails.bridgeDetails.protocol.displayName` is `Socket Intents`.
  That is the Socket-native route, and the one whose volume counts as Socket
  usage. The highest-output route is often another bridge (e.g. LayerZero
  OFT), not Socket — taking max output would not count as Socket usage.
  If no Socket-native route exists for a pair right now (e.g. Base →
  HyperEVM at the time of writing), the app says so plainly instead of
  pretending.
- **Fixed Swap** — `quoteType=EXACT_OUTPUT`: set the exact amount you receive.
- **Refuel** — tops up destination gas in the same transaction.
- **Execute** — via your own connected wallet (MetaMask / Rabby / Coinbase
  Wallet). The app approves the exact swap amount only — never unlimited —
  then sends the route transaction and polls `/v3/swap/status` until the
  destination confirms.
- **Verify** — after a swap, check the origin transaction on the explorer:
  it must call the Allowance Holder `0x50c4E75a512F2A14A7b304787Adf79C4531A5909`
  and the Open Router `0x50cFe7c1938dB66A1a6D2e86D36F39FBef3d5c4a`.

## How the backend works

- `api/quote.js`, `api/status.js`, `api/chains.js` are Vercel serverless
  functions that proxy to Socket's Swap V3 API.
- By default they talk to the public backend
  (`https://public-backend.socket.tech`, no key, shared rate limit).
- When `SOCKET_API_KEY` and `SOCKET_AFFILIATE_ID` are set as **server-side**
  env vars, they switch to the dedicated production backend
  (`https://dedicated-backend.socket.tech`) with `x-api-key` + `affiliate`
  headers. The key never appears in frontend code or client bundles.

## Production API key (the attributable identity)

There is no self-serve portal. Request access with the live app link:

- Form: https://forms.gle/4rE4mEXbnKeVdCeq7
- Fields: email, project name, brief description, link to the live app,
  frontend / backend / both, domains, contact platform + username.
- The Socket team then issues the key + affiliate ID. Set them as Vercel
  env vars (`SOCKET_API_KEY`, `SOCKET_AFFILIATE_ID`) and redeploy — the
  proxy switches to the production backend automatically.

## Cost / funding gate

- Quotes are free. A real swap costs $1–$2 of USDC on Base plus Base gas.
- Executing needs your own wallet funded with USDC on Base. No swap is
  executed by this repo or its deployer — execution is always user-driven
  in the browser.

## Tech

- No framework, no build step, no SDK (the official `socket-v2-sdk` is
  archived — this app calls the REST API directly).
- Frontend: vanilla JS + EIP-1193 (`window.ethereum`). Backend: plain Node
  serverless functions (Node ≥ 18, global `fetch`).
- Swap V3 param names use the current origin/destination naming
  (`originChainId`, `inputToken`, `inputAmount`, `outputToken`,
  `receiverAddress`, `userAddress`). The old Bungee v1 names
  (`fromChainId`, `toChainId`, …) are gone — do not build from old tutorials.

## Deploy

```bash
# Vercel (via the API, source-only — no node_modules in the deploy)
python3 ~/workspace/custom-connectors/custom.vercel/bin/vercel_api.py deploy-dir . --name socket-swap --team team_zXw6dYAzeNeZMtZdtDBboQ8y
```

Not affiliated with Socket Inc. (socket.dev) — a different company.
