"use strict";
// Socket Swap — frontend. No build step, no keys in the browser.
// Quotes go through our own /api/* proxy; execution uses the user's wallet.
// The app never holds keys and never sees a private key.

const CHAINS = {
  8453: { name: "Base", explorer: "https://basescan.org", currency: "ETH" },
  42161: { name: "Arbitrum", explorer: "https://arbiscan.io", currency: "ETH" },
  999: { name: "HyperEVM", explorer: "https://hyperevmscan.io", currency: "HYPE" },
};
const TOKENS = {
  8453: { symbol: "USDC", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6 },
  42161: { symbol: "USDC", address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", decimals: 6 },
  999: { symbol: "USDC", address: "0xb88339cb7199b77e23db6e890353e22632ba630f", decimals: 6 },
};
const ALLOWANCE_HOLDER = "0x50c4E75a512F2A14A7b304787Adf79C4531A5909";
const OPEN_ROUTER = "0x50cFe7c1938dB66A1a6D2e86D36F39FBef3d5c4a";
// Public address used ONLY to fetch preview quotes before a wallet is
// connected. Quotes are per-address, so execution always re-quotes with
// the connected wallet's address.
const PREVIEW_ADDRESS = "0x6Ff90F36913Cd898254C0BAAE4c15d1FE856a7C0";
const SOCKET_INTENTS = "Socket Intents";
const ORIGIN_CHAIN = 8453;

const $ = (id) => document.getElementById(id);
const state = {
  account: null,
  routes: [],
  selectedQuoteId: null,
  selectedRoute: null,
  executing: false,
  statusTimer: null,
};

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}
function short(addr) {
  return addr ? addr.slice(0, 6) + "…" + addr.slice(-4) : "";
}
function pad32(hex) {
  return hex.replace(/^0x/, "").padStart(64, "0");
}
function parseAmount(str, decimals) {
  const m = /^(\d*)(?:\.(\d*))?$/.exec(String(str).trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  const intPart = m[1] || "0";
  let frac = (m[2] || "").slice(0, decimals);
  while (frac.length < decimals) frac += "0";
  return BigInt(intPart + frac);
}
function fmtAmount(baseUnits, decimals) {
  const s = BigInt(baseUnits).toString().padStart(decimals + 1, "0");
  const int = s.slice(0, -decimals);
  const frac = s.slice(-decimals).replace(/0+$/, "");
  return frac ? int + "." + frac : int;
}
function fmtTime(sec) {
  if (sec === null || sec === undefined) return "—";
  if (sec < 60) return sec + "s";
  return Math.round(sec / 60) + "m";
}
function showError(msg) {
  const e = $("error");
  e.textContent = msg;
  e.hidden = !msg;
}
function txLink(chainId, hash, label) {
  const a = document.createElement("a");
  a.href = CHAINS[chainId].explorer + "/tx/" + hash;
  a.target = "_blank";
  a.rel = "noopener";
  a.textContent = label + " " + short(hash);
  return a;
}

function currentParams() {
  const destChainId = Number($("destChain").value);
  const fixed = $("fixedSwap").checked;
  const amountStr = $("amount").value;
  const token = TOKENS[ORIGIN_CHAIN];
  const amount = parseAmount(amountStr, token.decimals);
  return { destChainId, fixed, amountStr, amount, token };
}

async function fetchQuote() {
  const { destChainId, fixed, amount, token } = currentParams();
  if (amount === null || amount <= 0n) {
    showError("Enter an amount greater than 0.");
    return;
  }
  showError("");
  $("quoteBtn").disabled = true;
  $("quoteBtn").textContent = "Getting quotes…";
  try {
    const addr = state.account || PREVIEW_ADDRESS;
    const params = new URLSearchParams({
      userOps: "tx",
      originChainId: String(ORIGIN_CHAIN),
      destinationChainId: String(destChainId),
      inputToken: token.address,
      inputAmount: amount.toString(),
      outputToken: TOKENS[destChainId].address,
      receiverAddress: addr,
      userAddress: addr,
      slippage: "1",
      quoteType: fixed ? "EXACT_OUTPUT" : "EXACT_INPUT",
    });
    if ($("refuel").checked) params.set("refuel", "true");
    const res = await fetch("/api/quote?" + params.toString());
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error((data && (data.message || data.error)) || ("quote failed: HTTP " + res.status));
    }
    const backend = res.headers.get("x-socket-backend");
    if (backend) $("backendBadge").textContent = "backend: " + backend;
    state.routes = data.result.routes || [];
    $("quoteMeta").textContent = state.routes.length + " routes · quotes expire in ~5 min";
    renderRoutes();
  } catch (e) {
    showError("Quote failed: " + (e.message || e));
    state.routes = [];
    renderRoutes();
  } finally {
    $("quoteBtn").disabled = false;
    $("quoteBtn").textContent = "Get quotes";
  }
}

function isSocketIntents(route) {
  return route.routeDetails &&
    route.routeDetails.bridgeDetails &&
    route.routeDetails.bridgeDetails.protocol &&
    route.routeDetails.bridgeDetails.protocol.displayName === SOCKET_INTENTS;
}

function renderRoutes() {
  const { fixed } = currentParams();
  const wrap = $("routes");
  wrap.innerHTML = "";
  const card = $("routesCard");
  const execCard = $("execCard");
  if (!state.routes.length) {
    card.hidden = true;
    execCard.hidden = true;
    return;
  }
  card.hidden = false;
  $("routeCount").textContent = "· " + state.routes.length + " routes";

  const socketRoute = state.routes.find(isSocketIntents);
  const note = $("socketNote");
  if (socketRoute) {
    note.hidden = false;
    note.textContent = "Socket Intents is the default pick — it is the Socket-native route, and the one whose volume counts as Socket usage. The highest-output route is often another bridge, not Socket.";
  } else {
    note.hidden = false;
    note.textContent = "No Socket-native route is available for this pair right now — these routes use other bridges. Picking one still swaps, but it does not count as Socket usage.";
  }

  const selected = socketRoute || state.routes[0];
  state.selectedRoute = selected;
  state.selectedQuoteId = selected.quoteId;

  for (const route of state.routes) {
    const isSocket = isSocketIntents(route);
    const destToken = TOKENS[Number($("destChain").value)];
    const out = fixed
      ? fmtAmount(route.routeDetails.bridgeDetails.amountIn, TOKENS[ORIGIN_CHAIN].decimals)
      : fmtAmount(route.output.amount, destToken.decimals);
    const node = el("div", "route" + (route.quoteId === state.selectedQuoteId ? " selected" : ""));
    const head = el("div", "head");
    const prov = el("span", "provider", route.routeDetails.bridgeDetails.protocol.displayName);
    head.appendChild(prov);
    if (isSocket) head.appendChild(el("span", "pill", "SOCKET"));
    for (const t of route.routeTags || []) head.appendChild(el("span", "pill ghost", t));
    const outEl = el("span", "out", (fixed ? "pay " : "≈ ") + out + " " + destToken.symbol);
    head.appendChild(outEl);
    node.appendChild(head);
    const meta = el("div", "meta");
    meta.appendChild(el("span", null, "time " + fmtTime(route.estimatedTime)));
    meta.appendChild(el("span", null, "min out " + fmtAmount(route.output.minAmountOut, destToken.decimals) + " " + destToken.symbol));
    if (route.gasFee && route.gasFee.feeInUsd !== undefined) {
      meta.appendChild(el("span", null, "gas ≈ $" + Number(route.gasFee.feeInUsd).toFixed(3)));
    }
    node.appendChild(meta);
    node.addEventListener("click", () => {
      state.selectedRoute = route;
      state.selectedQuoteId = route.quoteId;
      renderRoutes();
    });
    wrap.appendChild(node);
  }
  renderExec();
}

function renderExec() {
  const execCard = $("execCard");
  const route = state.selectedRoute;
  if (!route) { execCard.hidden = true; return; }
  execCard.hidden = false;
  const destChainId = Number($("destChain").value);
  const destToken = TOKENS[destChainId];
  const isSocket = isSocketIntents(route);
  const summary = $("selectedSummary");
  summary.innerHTML = "";
  const provider = route.routeDetails.bridgeDetails.protocol.displayName;
  summary.appendChild(el("div", null, "Route: " + provider + (isSocket ? " (Socket-native)" : " (not Socket-native)")));
  summary.appendChild(el("div", null, "You receive ≈ " + fmtAmount(route.output.amount, destToken.decimals) + " " + destToken.symbol + " on " + CHAINS[destChainId].name));
  summary.appendChild(el("div", null, "Minimum received: " + fmtAmount(route.output.minAmountOut, destToken.decimals) + " " + destToken.symbol));
  summary.appendChild(el("div", null, "Estimated time: " + fmtTime(route.estimatedTime)));
  const btn = $("swapBtn");
  btn.textContent = isSocket ? "Swap with Socket Intents" : "Swap via " + provider + " (not Socket)";
  btn.disabled = state.executing;
}

function setStep(id, label, status) {
  let li = document.getElementById("step-" + id);
  if (!li) {
    li = el("li");
    li.id = "step-" + id;
    li.appendChild(el("span", "dot"));
    li.appendChild(el("span", "step-label", label));
    $("steps").appendChild(li);
  }
  li.className = status || "";
  li.querySelector(".step-label").textContent = label;
}

async function ethCall(to, data) {
  return window.ethereum.request({
    method: "eth_call",
    params: [{ to, data }, "latest"],
  });
}
async function waitReceipt(hash, timeoutSec) {
  const deadline = Date.now() + timeoutSec * 1000;
  while (Date.now() < deadline) {
    const r = await window.ethereum.request({
      method: "eth_getTransactionReceipt",
      params: [hash],
    });
    if (r) return r;
    await new Promise((r2) => setTimeout(r2, 2000));
  }
  return null;
}

async function connectWallet() {
  if (!window.ethereum) {
    showError("No wallet found. Install MetaMask, Rabby or Coinbase Wallet, then try again.");
    return false;
  }
  try {
    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    state.account = accounts[0];
    $("connectBtn").textContent = short(state.account);
    // Make sure we are on the origin chain (Base).
    const chainHex = await window.ethereum.request({ method: "eth_chainId" });
    if (Number(chainHex) !== ORIGIN_CHAIN) {
      try {
        await window.ethereum.request({
          method: "wallet_switchEthereumChain",
          params: [{ chainId: "0x2105" }],
        });
      } catch (switchErr) {
        if (switchErr && switchErr.code === 4902) {
          await window.ethereum.request({
            method: "wallet_addEthereumChain",
            params: [{
              chainId: "0x2105",
              chainName: "Base",
              nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
              rpcUrls: ["https://mainnet.base.org"],
              blockExplorerUrls: ["https://basescan.org"],
            }],
          });
        } else {
          throw switchErr;
        }
      }
    }
    await fetchQuote();
    return true;
  } catch (e) {
    showError("Wallet connect failed: " + (e.message || e));
    return false;
  }
}

async function executeSwap() {
  if (state.executing) return;
  if (!window.ethereum) {
    showError("No wallet found. Install MetaMask, Rabby or Coinbase Wallet, then try again.");
    return;
  }
  if (!state.account) {
    const ok = await connectWallet();
    if (!ok) return;
  }
  const route = state.selectedRoute;
  if (!route) { showError("Get a quote first."); return; }
  if (route.expiresAt && route.expiresAt * 1000 < Date.now()) {
    showError("This quote expired — getting a fresh one.");
    await fetchQuote();
    return;
  }

  state.executing = true;
  $("swapBtn").disabled = true;
  $("steps").innerHTML = "";
  $("txLinks").innerHTML = "";
  showError("");

  try {
    // Re-quote with the real wallet address: quotes are per-address.
    await fetchQuote();
    const fresh = state.routes.find((r) => r.quoteId === route.quoteId) || state.selectedRoute;
    if (!fresh) throw new Error("Quote no longer available — try again.");
    state.selectedRoute = fresh;
    const { token } = currentParams();
    const approval = fresh.approval;
    const spender = (approval && approval.spenderAddress) || ALLOWANCE_HOLDER;
    const inputAmount = BigInt(fresh.routeDetails.bridgeDetails.amountIn);

    // 1. Allowance — approve the exact amount only, never unlimited.
    const allowanceHex = await ethCall(
      token.address,
      "0xdd62ed3e" + pad32(state.account) + pad32(spender)
    );
    const allowance = BigInt(allowanceHex);
    if (allowance < inputAmount) {
      setStep("approval", "Approving " + fmtAmount(inputAmount, token.decimals) + " USDC (exact amount)…", "active");
      const approveData = "0x095ea7b3" + pad32(spender) + pad32("0x" + inputAmount.toString(16));
      const approveHash = await window.ethereum.request({
        method: "eth_sendTransaction",
        params: [{ from: state.account, to: token.address, data: approveData, value: "0x0" }],
      });
      const receipt = await waitReceipt(approveHash, 120);
      if (!receipt || receipt.status !== "0x1") throw new Error("Approval transaction failed.");
      setStep("approval", "Approved " + fmtAmount(inputAmount, token.decimals) + " USDC", "done");
    } else {
      setStep("approval", "Allowance already sufficient", "done");
    }

    // 2. Send the route transaction.
    const tx = fresh.txData.object;
    setStep("send", "Sending swap transaction…", "active");
    const txHash = await window.ethereum.request({
      method: "eth_sendTransaction",
      params: [{
        from: state.account,
        to: tx.to,
        data: tx.data,
        value: tx.value ? "0x" + BigInt(tx.value).toString(16) : "0x0",
        gas: "0x" + BigInt(fresh.gasFee.gasLimit).toString(16),
      }],
    });
    setStep("send", "Swap transaction sent", "done");
    const links = $("txLinks");
    links.appendChild(txLink(ORIGIN_CHAIN, txHash, "Origin tx:"));

    // 3. Wait for the origin receipt, then poll Socket status.
    setStep("origin", "Waiting for origin confirmation…", "active");
    const originReceipt = await waitReceipt(txHash, 180);
    if (!originReceipt || originReceipt.status !== "0x1") {
      setStep("origin", "Origin transaction failed — check the explorer.", "failed");
      throw new Error("Origin transaction failed.");
    }
    setStep("origin", "Origin confirmed", "done");

    setStep("dest", "Waiting for destination (Socket status)…", "active");
    const quoteId = fresh.quoteId;
    const maxSec = (fresh.statusCheck && fresh.statusCheck.maxDurationSec) || 600;
    const deadline = Date.now() + maxSec * 1000;
    let lastStatus = null;
    while (Date.now() < deadline) {
      const res = await fetch("/api/status?quoteId=" + encodeURIComponent(quoteId));
      const data = await res.json();
      const result = data.result || {};
      lastStatus = result.status || lastStatus;
      if (result.origin && result.origin.txHash && result.origin.txHash !== txHash) {
        // origin hash from status (same tx)
      }
      if (result.destination && result.destination.txHash) {
        const destChainId = Number($("destChain").value);
        const l = $("txLinks");
        if (!l.querySelector("[data-dest]")) {
          const a = txLink(destChainId, result.destination.txHash, "Destination tx:");
          a.setAttribute("data-dest", "1");
          l.appendChild(a);
        }
      }
      if (lastStatus && lastStatus !== "PENDING") break;
      setStep("dest", "Status: " + (lastStatus || "PENDING") + "…", "active");
      await new Promise((r) => setTimeout(r, 5000));
    }
    if (lastStatus === "COMPLETED" || (lastStatus && lastStatus !== "PENDING")) {
      setStep("dest", "Done — status: " + lastStatus, "done");
    } else {
      setStep("dest", "Still pending after " + maxSec + "s — check status with the quote ID.", "failed");
    }
  } catch (e) {
    showError("Swap failed: " + (e.message || e));
  } finally {
    state.executing = false;
    $("swapBtn").disabled = false;
    renderExec();
  }
}

function init() {
  $("quoteBtn").addEventListener("click", fetchQuote);
  $("destChain").addEventListener("change", fetchQuote);
  $("fixedSwap").addEventListener("change", () => {
    $("amountLabel").textContent = $("fixedSwap").checked ? "You receive (exact)" : "You pay";
    $("amountHint").textContent = $("fixedSwap").checked
      ? "Exact amount of USDC you receive on the destination chain."
      : "Amount of USDC sent from Base. A real swap costs $1–$2 plus Base gas.";
    fetchQuote();
  });
  $("refuel").addEventListener("change", fetchQuote);
  let debounce = null;
  $("amount").addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = setTimeout(fetchQuote, 400);
  });
  $("connectBtn").addEventListener("click", connectWallet);
  $("swapBtn").addEventListener("click", executeSwap);
  if (window.ethereum) {
    window.ethereum.request({ method: "eth_accounts" }).then((accs) => {
      if (accs && accs[0]) {
        state.account = accs[0];
        $("connectBtn").textContent = short(state.account);
      }
    }).catch(() => {});
  }
  fetchQuote();
}

document.addEventListener("DOMContentLoaded", init);
