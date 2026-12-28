import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { validContractId, optionsFrom, decodeSymbol, decodeBool, decodeU32, normalizeEvent, evaluate, RPC_URL } from "../lib/core.mjs";
import { scan, createRpc } from "../lib/rpc.mjs";
import { handleScan } from "../lib/http.mjs";

const ID = "CCAXM4LOLPA77AWMC4QKSINHZHUZQ47KUPOC46L6JLZXSMZEXCBD6RNJ";
const OTHER = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const opts = optionsFrom({ contracts: ID, lookback: "240", threshold: "1000" });
function symbol(s) {
  const b = Buffer.alloc(8 + Math.ceil(s.length / 4) * 4);
  b.writeUInt32BE(15); b.writeUInt32BE(s.length, 4); b.write(s, 8);
  return b.toString("base64");
}
function scalar(type, n) {
  const b = Buffer.alloc(8);
  b.writeUInt32BE(type); b.writeUInt32BE(n, 4);
  return b.toString("base64");
}
function address() {
  const b = Buffer.alloc(44); b.writeUInt32BE(18); b.fill(9, 12);
  return b.toString("base64");
}
function event(i = 1, topic = "demo_volume", value = scalar(3, 1500), ledger = 100) {
  return { type: "contract", ledger, ledgerClosedAt: "2026-12-28T10:00:00Z",
    contractId: ID, id: String(i).padStart(19, "0") + "-0000000001",
    txHash: i.toString(16).padStart(64, "0"), topic: [symbol(topic)], value };
}
function stub(pages, { latestLedger = 100, oldestLedger = 1 } = {}) {
  let i = 0;
  return async (method, params) => {
    if (method === "getHealth") return { status: "healthy", latestLedger, oldestLedger };
    assert.equal(method, "getEvents");
    assert.deepEqual(params.filters, [{ type: "contract", contractIds: [ID] }]);
    assert.equal(params.xdrFormat, "base64");
    assert.equal(params.pagination.limit, 100);
    if (i === 0) assert.equal(params.startLedger, Math.max(oldestLedger, latestLedger - opts.lookback + 1, 1));
    else {
      assert.equal(params.pagination.cursor, "cursor-" + i);
      assert.equal(params.startLedger, undefined);
    }
    const events = pages[i++];
    if (!events) throw new Error("Unexpected page");
    return { events, cursor: "cursor-" + i, latestLedger };
  };
}

test("validates contract StrKeys including checksum", () => {
  assert.equal(validContractId(ID), true);
  assert.equal(validContractId(OTHER), true);
  assert.equal(validContractId(ID.slice(0, -1) + "A"), false);
  assert.equal(validContractId(ID.toLowerCase()), false);
  assert.equal(validContractId("G" + ID.slice(1)), false);
});
test("options are bounded and fail closed", () => {
  assert.equal(optionsFrom({ contracts: ID + "," + OTHER }).contracts.length, 2);
  for (const input of [
    { contracts: ID + "," + ID }, { contracts: ID, lookback: "2001" },
    { contracts: ID, threshold: "4294967296" }, { contracts: ID, threshold: "0" },
    { contracts: ID, lookback: "1.5" }, { contracts: "https://evil.example" },
  ]) assert.throws(() => optionsFrom(input));
});
test("strict XDR scalar and symbol decoding", () => {
  assert.equal(decodeSymbol(symbol("demo_volume")), "demo_volume");
  assert.equal(decodeSymbol(symbol("invalid symbol")), null);
  assert.equal(decodeSymbol(scalar(3, 1)), null);
  assert.equal(decodeSymbol(Buffer.concat([Buffer.from(symbol("paused"), "base64"), Buffer.alloc(4)]).toString("base64")), null);
  assert.equal(decodeU32(scalar(3, 4294967295)), 4294967295);
  assert.equal(decodeU32(scalar(4, 1)), null);
  assert.equal(decodeBool(scalar(0, 0)), false);
  assert.equal(decodeBool(scalar(0, 1)), true);
  assert.equal(decodeBool(scalar(0, 2)), null);
  assert.equal(decodeBool("garbage"), null);
});
test("deterministic volume threshold, inclusive boundary and typed rules", () => {
  const rule = (topic, value) => evaluate(normalizeEvent(event(1, topic, value), [ID]), 1000);
  assert.equal(rule("demo_volume", scalar(3, 999)), null);
  assert.equal(rule("demo_volume", scalar(3, 1000)).ruleId, "STL-DEMO-VOLUME");
  assert.equal(rule("paused", scalar(0, 1)).severity, "high");
  assert.equal(rule("paused", scalar(0, 0)), null);
  assert.equal(rule("paused", scalar(3, 1)), null);
  assert.equal(rule("resumed", scalar(0, 0)).ruleId, "STL-RESUME");
  assert.equal(rule("admin_changed", address()).ruleId, "STL-ADMIN-CHANGE");
  assert.equal(rule("admin_changed", scalar(3, 1)), null);
  assert.equal(rule("transfer", scalar(3, 1500)), null);
  const mult = event(); mult.topic.push(symbol("Extra"));
  assert.equal(evaluate(normalizeEvent(mult, [ID]), 1000), null);
});
test("malformed, unsuccessful or out-of-scope events rejected", () => {
  for (const update of [
    { type: "system" }, { contractId: OTHER }, { ledger: -1 }, { txHash: "wrong" }, { id: "bad" },
    { ledgerClosedAt: "NOT_DATE" }, { topic: ["!bad!"] }, { inSuccessfulContractCall: false },
  ]) assert.throws(() => normalizeEvent({ ...event(), ...update }, [ID]));
});
test("scan retains unknown events and sorts confirmed evidence", async () => {
  const result = await scan(opts, stub([[event(1, "other", scalar(3, 2), 99), event(2)]]));
  assert.equal(result.network, "testnet");
  assert.equal(result.coverage.complete, true);
  assert.equal(result.events.length, 2);
  assert.equal(result.events[0].ledger, 100);
  assert.equal(result.alerts.length, 1);
  assert.equal(result.alerts[0].eventId, result.events[0].id);
});
test("empty window is distinct from an RPC error", async () => {
  const result = await scan(opts, stub([[]]));
  assert.equal(result.events.length, 0);
  assert.equal(result.coverage.complete, true);
  await assert.rejects(scan(opts, async () => { throw new Error("offline"); }), /offline/);
});
test("cursor pagination deduplicates repeated identical evidence", async () => {
  const first = Array.from({ length: 100 }, (_, i) => event(i+1));
  const result = await scan(opts, stub([first, [first[99], event(101)]]));
  assert.equal(result.coverage.pages, 2);
  assert.equal(result.coverage.complete, true);
  assert.equal(result.events.length, 101);
});
test("inconsistent duplicate evidence is rejected", async () => {
  const first = Array.from({ length: 100 }, (_, i) => event(i+1));
  await assert.rejects(scan(opts, stub([first, [{ ...first[99], value: scalar(3, 1) }]])), /Conflicting duplicate/);
});
test("late ledgers do not enter the pinned window", async () => {
  const result = await scan(opts, stub([[event(1), event(2, "demo_volume", scalar(3, 1500), 101)]]));
  assert.equal(result.events.length, 1);
  assert.equal(result.coverage.endLedger, 100);
});
test("retention clipping is disclosed", async () => {
  const result = await scan(opts, stub([[]], { latestLedger: 500, oldestLedger: 480 }));
  assert.equal(result.coverage.retainedWindowClipped, true);
  assert.equal(result.coverage.complete, false);
  assert.equal(result.coverage.startLedger, 480);
});
test("full page budget is not claimed as complete", async () => {
  const pages = Array.from({ length: 5 }, (_, p) => Array.from({ length: 100 }, (_, i) => event(p*100 + i + 1)));
  const result = await scan(opts, stub(pages));
  assert.equal(result.events.length, 500);
  assert.equal(result.coverage.complete, false);
  assert.equal(result.coverage.paginationComplete, false);
});
test("missing cursor on full page is a failure", async () => {
  const rpc = async method => method === "getHealth"
    ? { status: "healthy", oldestLedger: 1, latestLedger: 100 }
    : { events: Array.from({ length: 100 }, (_, i) => event(i+1)) };
  await assert.rejects(scan(opts, rpc), /pagination/);
});
test("RPC client uses fixed read-only endpoint and checks envelope", async () => {
  const rpc = createRpc(async (url, init) => {
    assert.equal(url, RPC_URL);
    assert.equal(init.method, "POST");
    const req = JSON.parse(init.body);
    assert.equal(req.method, "getHealth");
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: req.id, result: { status: "healthy" } }));
  });
  assert.equal((await rpc("getHealth")).status, "healthy");
  await assert.rejects(rpc("sendTransaction"), /Unsupported/);
  const wrong = createRpc(async () => new Response(JSON.stringify({ jsonrpc: "2.0", id: 9, result: {} })));
  await assert.rejects(wrong("getHealth"), /Mismatched/);
});
test("RPC HTTP/JSON-RPC error responses fail closed", async () => {
  await assert.rejects(createRpc(async () => new Response("bad", {status: 503}))("getHealth"), /HTTP 503/);
  const rpc = createRpc(async () => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32602 } })));
  await assert.rejects(rpc("getEvents"), /-32602/);
});
test("HTTP endpoint validates input, permits only GET, and returns mock confirmed evidence", async t => {
  const server = createServer((req, res) => handleScan(req, res, { cache: false, scanner: o => scan(o, stub([[event()]])) }));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const root = "http://127.0.0.1:" + server.address().port;
  assert.equal((await fetch(root + "/api/scan")).status, 400);
  assert.equal((await fetch(root + "/api/scan?contracts=" + ID + "&extra=1")).status, 400);
  assert.equal((await fetch(root + "/api/scan", { method: "POST" })).status, 405);
  const response = await fetch(root + "/api/scan?contracts=" + ID);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal((await response.json()).alerts.length, 1);
});
