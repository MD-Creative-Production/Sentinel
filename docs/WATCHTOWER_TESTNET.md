# Sentinel Watchtower: Testnet demo and verification

## Scope and architecture

This standalone Full Orbit milestone uses Node.js 22+ and a small Rust/Soroban contract. It is separate from the existing backend, database, notification services and EVM integrations.

The dashboard (or JSON CLI) requests a bounded scan from a local Node server or Vercel function. The server reads `getHealth` to obtain the retained ledger range and `getEvents` for confirmed contract events from the fixed Stellar Testnet RPC. It validates the contract StrKeys, RPC response, event envelope, transaction hash and schema; paginates and deduplicates, and evaluates explicit typed rules. Results include the pinned ledger window, completeness status, raw base64 topics/value, source contract and transaction hash. The browser can rescan every 15 seconds after a scan completes and export live evidence. It is not a background indexer or historical audit system. RPC retention, errors and scan limits are visible; the absence of matching alerts is not assurance that a contract is safe.

| Topic (one SCV_SYMBOL) | SCVal data | Review severity |
| --- | --- | --- |
| `admin_changed` | account or contract address | High |
| `paused` | true (bool) | High |
| `resumed` | false (bool) | Medium |
| `demo_volume` | u32 at or above the configured threshold | Medium |

Rules apply only to these specific topic and data shapes. They are not exploit detectors, and a self-reported event does not establish that another contract really performed the named action. Unknown events are retained, not classified. The demo only emits events and updates its administrative metadata; no asset transfer, token custody or emergency intervention occurs. Only confirmed events are scanned; this is not a mempool listener. Sample mode is clearly synthetic and cannot export live evidence.

Limits: 1–3 contract addresses, at most 2,000 ledgers per request, up to five pages of 100 events, eight seconds per RPC request, bounded response size, a small per-instance cache and two concurrent scans. A full final page or a clipped retention range sets partial coverage. No permanent event store, independent consensus verification, SMS/email notification, multi-tenant auth, or production rate limiter is included.

## 1. Run the monitor

From the repository root:

```bash
cd apps/watchtower
npm test
npm start
```

Use http://localhost:3000. If using Codespaces and port forwarding, start it with `HOST=0.0.0.0 npm start` and keep the port private while developing. No dependencies need installing. The JSON API can also be used directly (`CONTRACT_ID` is the actual Testnet deployment):

```bash
curl --get http://localhost:3000/api/scan \
  --data-urlencode "contracts=$CONTRACT_ID" \
  --data-urlencode "lookback=240" \
  --data-urlencode "threshold=1000"
```

## 2. Build and deploy the demo contract

Prerequisites: stable Rust, cargo, the Stellar CLI, and access to public Testnet RPC. Use Testnet-only keys; never commit a seed or environment secret.

From repository root:

```bash
rustup target add wasm32v1-none
cd contracts/watchtower-demo
cargo test --locked
stellar contract build
```

Generate/fund a fresh Testnet identity once (if it already exists, reuse it):

```bash
stellar keys generate sentinel-watchtower-admin --network testnet --fund
ADMIN=$(stellar keys address sentinel-watchtower-admin)
stellar contract deploy \
  --wasm target/wasm32v1-none/release/watchtower_demo.wasm \
  --source-account sentinel-watchtower-admin \
  --network testnet \
  --alias sentinel-watchtower-demo \
  -- --admin "$ADMIN"
```

Copy the contract C-address from the successful deployment. Set it in your shell; replace the placeholder, don't paste it literally:

```bash
CONTRACT_ID="YOUR_ACTUAL_DEPLOYED_C_ADDRESS"
```

## 3. Produce confirmed event evidence

Run the following transactions sequentially, with the Testnet-only admin. The contract never handles assets. Record each successful transaction link printed by the Stellar CLI.

```bash
stellar contract invoke --id "$CONTRACT_ID" --source-account sentinel-watchtower-admin --network testnet -- record_volume --units 10
stellar contract invoke --id "$CONTRACT_ID" --source-account sentinel-watchtower-admin --network testnet -- record_volume --units 1500
stellar contract invoke --id "$CONTRACT_ID" --source-account sentinel-watchtower-admin --network testnet -- set_paused --paused true
stellar contract invoke --id "$CONTRACT_ID" --source-account sentinel-watchtower-admin --network testnet -- set_paused --paused false
```

After confirmation, return to the monitor:

```bash
cd ../../apps/watchtower
node cli.mjs "$CONTRACT_ID" 240 1000
WATCHTOWER_DEMO_CONTRACT="$CONTRACT_ID" HOST=0.0.0.0 npm start
```

Expected: four events and three alerts if the four transactions are within the scanned window. The 10-unit event should remain visible without an alert. This is an expectation, not a claim that the transactions have already happened. A scan can show other valid events from the same contract. Increase the bounded lookback if needed; Testnet retention and resets can remove historical events. The CLI prints JSON (exit code 0 for complete, 2 for partial, 1 for error).

Open the dashboard, select “Use deployed demo”, scan, click the explorer links and export a live JSON report. For a submitted build, update this guide with the actual contract, transaction hashes, ledger numbers, evidence file, date, and live deployment URL. Include the deployment contract link in the submission, even if the events later age out of RPC retention.

## 4. Host the standalone dashboard

Import the repository into Vercel as a separate project. Use root directory `apps/watchtower`, Framework Preset **Other**, Node 24, output directory `public` and build command `node --check public/app.js` (also provided in vercel.json). If the monorepo installation step is unnecessarily installing packages, override the install command to `echo "No third-party dependencies"` for this project. Set the public, non-secret variable `WATCHTOWER_DEMO_CONTRACT` to the successfully deployed Testnet contract address. No other environment variables are required for the monitor. Redeploy after setting it. Verify the public page and `/api/config` and perform a real scan before using that URL in a submission.

## References

- [Stellar RPC getEvents](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getEvents)
- [Stellar RPC getHealth](https://developers.stellar.org/docs/data/apis/rpc/api-reference/methods/getHealth)
- [Soroban smart contract examples](https://developers.stellar.org/docs/build/smart-contracts/example-contracts)
