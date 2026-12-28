// Deliberately narrow, dependency-free XDR reader for our documented event schema.
// Other ScVals remain opaque; they are not interpreted as threats.
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const RPC_URL = "https://soroban-testnet.stellar.org";
export const MAX_LOOKBACK = 2000;
export const MAX_CONTRACTS = 3;
export const MAX_PAGE = 100;
export const MAX_PAGES = 5;
export const DEFAULT_LOOKBACK = 240;
export const DEFAULT_THRESHOLD = 1000;
export const HASH = /^[0-9a-f]{64}$/i;
const B64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function crc16(bytes) {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ ((crc & 0x8000) ? 0x1021 : 0)) & 0xffff;
  }
  return crc;
}
export function validContractId(value) {
  if (typeof value !== "string" || !/^C[A-Z2-7]{55}$/.test(value)) return false;
  let bits = 0, buffer = 0;
  const bytes = [];
  for (const char of value) {
    buffer = (buffer << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((buffer >> bits) & 255); }
  }
  if (bytes.length !== 35 || bits !== 0 || bytes[0] !== 16) return false;
  const checksum = crc16(bytes.slice(0, 33));
  return bytes[33] === (checksum & 255) && bytes[34] === (checksum >> 8);
}
function bytes(value, maximum = 8192) {
  if (typeof value !== "string" || value.length === 0 || value.length > maximum || !B64.test(value)) return null;
  const b = Buffer.from(value, "base64");
  return b.toString("base64") === value ? b : null;
}
export function decodeSymbol(xdr) {
  const b = bytes(xdr, 64);
  if (!b || b.length < 8 || b.readUInt32BE(0) !== 15) return null; // SCV_SYMBOL
  const n = b.readUInt32BE(4);
  if (n === 0 || n > 32 || b.length !== 8 + Math.ceil(n / 4) * 4) return null;
  if (b.subarray(8 + n).some(x => x !== 0)) return null;
  const s = b.subarray(8, 8 + n).toString("ascii");
  if (!/^[A-Za-z0-9_]+$/.test(s) || b.subarray(8, 8 + n).some(x => x > 127)) return null;
  return s;
}
export function decodeU32(xdr) {
  const b = bytes(xdr, 16);
  return b?.length === 8 && b.readUInt32BE(0) === 3 ? b.readUInt32BE(4) : null; // SCV_U32
}
export function decodeBool(xdr) {
  const b = bytes(xdr, 16);
  if (b?.length !== 8 || b.readUInt32BE(0) !== 0) return null;
  const n = b.readUInt32BE(4);
  return n === 0 ? false : n === 1 ? true : null;
}
function decodeAddressType(xdr) {
  const b = bytes(xdr, 80);
  if (!b || b.length < 8 || b.readUInt32BE(0) !== 18) return false; // SCV_ADDRESS
  const type = b.readUInt32BE(4);
  // Accept only classic account/contract address forms, not arbitrary SCVal data.
  return (type === 0 && b.length === 44 && b.readUInt32BE(8) === 0) || (type === 1 && b.length === 40);
}
export function optionsFrom(input) {
  const ids = typeof input.contracts === "string" ? input.contracts.split(",").map(s => s.trim()) : [];
  if (!ids.length || ids.length > MAX_CONTRACTS || ids.some(id => !validContractId(id)) || new Set(ids).size !== ids.length) {
    throw new Error("Enter 1–3 distinct valid Stellar contract C-addresses.");
  }
  function integer(v, def, min, max, label) {
    if (v === undefined || v === null || v === "") return def;
    if (typeof v !== "string" || !/^\d{1,10}$/.test(v)) throw new Error(label + " must be a whole number.");
    const n = Number(v);
    if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error(label + ` must be between ${min} and ${max}.`);
    return n;
  }
  return {
    contracts: ids,
    lookback: integer(input.lookback, DEFAULT_LOOKBACK, 1, MAX_LOOKBACK, "Ledger lookback"),
    threshold: integer(input.threshold, DEFAULT_THRESHOLD, 1, 4294967295, "Demo volume threshold")
  };
}
export function normalizeEvent(raw, contracts) {
  if (!raw || raw.type !== "contract" || raw.inSuccessfulContractCall === false ||
      !contracts.includes(raw.contractId) || !Number.isSafeInteger(raw.ledger) || raw.ledger < 1 ||
      typeof raw.id !== "string" || !/^\d{19}-\d{10}$/.test(raw.id) ||
      typeof raw.txHash !== "string" || !HASH.test(raw.txHash) ||
      typeof raw.ledgerClosedAt !== "string" || !Number.isFinite(Date.parse(raw.ledgerClosedAt)) ||
      !Array.isArray(raw.topic) || raw.topic.length > 4 || raw.topic.some(t => !bytes(t)) ||
      !bytes(raw.value)) {
    throw new Error("RPC returned an invalid or out-of-scope contract event.");
  }
  return {
    id: raw.id, contractId: raw.contractId, ledger: raw.ledger,
    closedAt: raw.ledgerClosedAt, txHash: raw.txHash.toLowerCase(),
    topic: decodeSymbol(raw.topic[0]), topicCount: raw.topic.length, topicsXdr: raw.topic.slice(),
    valueXdr: raw.value, unsignedValue: decodeU32(raw.value),
    booleanValue: decodeBool(raw.value), addressValue: decodeAddressType(raw.value)
  };
}
export function evaluate(event, threshold) {
  let rule = null;
  // Explicit topic + payload shape, not a general contract-audit claim.
  if (event.topicCount === 1) {
    switch (event.topic) {
      case "admin_changed":
        if (event.addressValue) rule = ["STL-ADMIN-CHANGE", "high", "Administrator changed", "Review the new administrator against the authorized governance decision."];
        break;
      case "paused":
        if (event.booleanValue === true) rule = ["STL-PAUSE", "high", "Contract paused", "Review the incident or maintenance decision and assess service availability."];
        break;
      case "resumed":
        if (event.booleanValue === false) rule = ["STL-RESUME", "medium", "Contract resumed", "Confirm the operator approved resuming normal operations."];
        break;
      case "demo_volume":
        if (event.unsignedValue !== null && event.unsignedValue >= threshold) {
          rule = ["STL-DEMO-VOLUME", "medium", "Demo volume threshold exceeded", `Observed ${event.unsignedValue} demo units; configured threshold ${threshold}. No real payment is implied.`];
        }
    }
  }
  if (!rule) return null;
  const [ruleId, severity, title, reason] = rule;
  return { id: event.id + ":" + ruleId, eventId: event.id, ruleId, severity, title, reason };
}
