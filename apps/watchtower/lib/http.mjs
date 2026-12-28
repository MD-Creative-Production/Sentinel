import { optionsFrom } from "./core.mjs";
import { scan } from "./rpc.mjs";
let lastScan = null;
// Small best-effort instance cache + in-flight coalescing; not a distributed rate limiter.
const inFlight = new Map();
export async function handleScan(req, res, { scanner = scan, cache = true } = {}) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return send(res, 405, { error: "Method not allowed." }); }
  let options;
  try {
    const url = new URL(req.url, "http://localhost");
    const keys = [...url.searchParams.keys()];
    if (keys.some(k => !["contracts", "lookback", "threshold"].includes(k)) || new Set(keys).size !== keys.length) throw new Error("Unsupported or repeated query argument.");
    options = optionsFrom(Object.fromEntries(url.searchParams));
  } catch (err) { return send(res, 400, { error: err.message }); }
  const key = JSON.stringify(options);
  if (cache && lastScan?.key === key && Date.now() - lastScan.at < 5000) return send(res, 200, lastScan.value);
  if (!inFlight.has(key)) {
    if (inFlight.size >= 2) return send(res, 429, { error: "Monitor is busy. Please retry shortly." });
    inFlight.set(key, Promise.resolve().then(() => scanner(options)));
  }
  const task = inFlight.get(key);
  try {
    const result = await task;
    if (cache) lastScan = { key, at: Date.now(), value: result };
    return send(res, 200, result);
  } catch (err) {
    console.error("Watchtower scan failed:", err instanceof Error ? err.message : "Unknown error");
    return send(res, 502, { error: "Unable to complete the Testnet scan. Retry; no successful coverage is claimed." });
  } finally { if (inFlight.get(key) === task) inFlight.delete(key); }
}
function send(res, code, data) {
  res.statusCode = code;
  res.end(JSON.stringify(data));
}
