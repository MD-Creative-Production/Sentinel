import { RPC_URL, MAX_PAGE, MAX_PAGES, normalizeEvent, evaluate } from "./core.mjs";

export function createRpc(fetcher = fetch) {
  let id = 0;
  return async function rpc(method, params = {}) {
    if (!["getHealth", "getEvents"].includes(method)) throw new Error("Unsupported read-only RPC method.");
    const requestId = ++id;
    const response = await fetcher(RPC_URL, {
      method: "POST", redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error("Stellar Testnet RPC returned HTTP " + response.status + ".");
    // Bound decoded body too, including when transfer encoding has no length.
    const max = 2 * 1024 * 1024;
    const declared = Number(response.headers.get("content-length") ?? 0);
    if (declared > max || !response.body) throw new Error("RPC response is too large or empty.");
    const reader = response.body.getReader();
    const chunks = []; let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > max) { await reader.cancel(); throw new Error("RPC response exceeds the size limit."); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (payload.jsonrpc !== "2.0" || payload.id !== requestId) throw new Error("Mismatched RPC response.");
    if (payload.error) throw new Error("Stellar RPC rejected the request (code " + (Number.isInteger(payload.error.code) ? payload.error.code : "unknown") + ").");
    if (typeof payload.result !== "object" || !payload.result) throw new Error("RPC result missing.");
    return payload.result;
  };
}
const validLedger = n => Number.isSafeInteger(n) && n > 0;
export async function scan(options, rpc = createRpc()) {
  const health = await rpc("getHealth");
  if (health.status !== "healthy" || !validLedger(health.latestLedger) ||
      !validLedger(health.oldestLedger) || health.oldestLedger > health.latestLedger) {
    throw new Error("Stellar Testnet RPC health or retained ledger range unavailable.");
  }
  const end = health.latestLedger;
  const requestedStart = Math.max(1, end - options.lookback + 1);
  const start = Math.max(health.oldestLedger, requestedStart);
  const retainedWindowClipped = start !== requestedStart;
  let cursor;
  let coverageComplete = false;
  const seen = new Map();
  let pages = 0;
  let previousLedger = 0;
  // Pin coverage at the known latest ledger locally. Cursor requests omit
  // startLedger; filter subsequent newer events against the pinned end.
  for (; pages < MAX_PAGES; pages++) {
    const args = {
      filters: [{ type: "contract", contractIds: options.contracts }],
      pagination: { limit: MAX_PAGE, ...(cursor ? { cursor } : {}) },
      xdrFormat: "base64",
      ...(!cursor ? { startLedger: start } : {})
    };
    const page = await rpc("getEvents", args);
    if (!Array.isArray(page.events) || page.events.length > MAX_PAGE) throw new Error("Invalid event page.");
    let crossedEnd = false;
    for (const raw of page.events) {
      const e = normalizeEvent(raw, options.contracts);
      if (e.ledger < start || e.ledger < previousLedger) throw new Error("RPC returned events outside the requested/order range.");
      previousLedger = e.ledger;
      if (e.ledger > end) { crossedEnd = true; continue; }
      const previous = seen.get(e.id);
      if (previous && JSON.stringify(previous) !== JSON.stringify(e)) throw new Error("Conflicting duplicate event evidence.");
      seen.set(e.id, e);
    }
    if (crossedEnd || page.events.length < MAX_PAGE) { coverageComplete = true; pages++; break; }
    if (typeof page.cursor !== "string" || !page.cursor || page.cursor.length > 256 || page.cursor === cursor) {
      throw new Error("RPC pagination did not advance.");
    }
    cursor = page.cursor;
  }
  const events = [...seen.values()].sort((a, b) => b.ledger - a.ledger || b.id.localeCompare(a.id));
  const alerts = events.map(e => evaluate(e, options.threshold)).filter(Boolean);
  return {
    network: "testnet", rpc: RPC_URL, scannedAt: new Date().toISOString(),
    contracts: options.contracts, threshold: options.threshold, lookback: options.lookback,
    coverage: { startLedger: start, endLedger: end, requestedStartLedger: requestedStart,
      complete: coverageComplete && !retainedWindowClipped, paginationComplete: coverageComplete,
      retainedWindowClipped, pages },
    events, alerts,
  };
}
