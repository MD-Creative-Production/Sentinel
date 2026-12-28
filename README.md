# Sentinel — Smart Contract Watchtower

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Watchtower CI](https://github.com/MD-Creative-Production/Sentinel/actions/workflows/watchtower.yml/badge.svg?branch=main)](https://github.com/MD-Creative-Production/Sentinel/actions/workflows/watchtower.yml)
[![Network: Stellar Testnet](https://img.shields.io/badge/Network-Stellar%20Testnet-7C3AED.svg)](https://stellar.org)
[![Live Demo](https://img.shields.io/badge/Demo-Live-16A34A.svg)](https://sentinel-ten-ebon.vercel.app/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](./CONTRIBUTING.md)

**Know when your contract changes.**

Sentinel is an open-source smart contract security observability project for developers, protocol operators, maintainers and ecosystem teams. Its **Stellar Watchtower** monitors confirmed Soroban contract events, identifies security-sensitive activity using deterministic rules, and presents transaction-level evidence for human review.

Built as an independently runnable milestone for **Stellar Hacks: Full Orbit**, Watchtower is deployed on Stellar Testnet and has a public, interactive dashboard. It provides a concrete foundation for Sentinel's broader multi-chain monitoring vision.

**[Launch the live dashboard](https://sentinel-ten-ebon.vercel.app/) · [Inspect the deployed contract](https://lab.stellar.org/r/testnet/contract/CB276AGEXOVF3RUCFSFLL4KJER4XGNLQDSIQIYE2AUW7S7T55ULFT673) · [View recorded Testnet evidence](./docs/evidence/testnet-watchtower-2026-12-28.json)**

## Full Orbit submission at a glance

| Resource               | Details                                                                                                                       |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Live application       | [sentinel-ten-ebon.vercel.app](https://sentinel-ten-ebon.vercel.app/)                                                         |
| Source code            | [MD-Creative-Production/Sentinel](https://github.com/MD-Creative-Production/Sentinel)                                         |
| Network                | Stellar Testnet (Soroban)                                                                                                     |
| Deployed contract      | [Stellar Lab](https://lab.stellar.org/r/testnet/contract/CB276AGEXOVF3RUCFSFLL4KJER4XGNLQDSIQIYE2AUW7S7T55ULFT673)            |
| Deployment transaction | [Stellar Expert](https://stellar.expert/explorer/testnet/tx/d31f4c3fa4d697a6e6d6e31ccdcbb3166410d3b2280be40bf7b047e6700208b6) |
| Recorded live scan     | [28 December 2026 — 4 events, 3 review alerts](./docs/evidence/testnet-watchtower-2026-12-28.json)                            |
| Reproduction guide     | [Testnet deployment and verification](./docs/WATCHTOWER_TESTNET.md)                                                           |
| License                | [MIT](./LICENSE)                                                                                                              |

**Testnet contract ID:**

```text
CB276AGEXOVF3RUCFSFLL4KJER4XGNLQDSIQIYE2AUW7S7T55ULFT673
```

> Scope: Watchtower monitors confirmed events, not pending transactions. It is a read-only review tool, not an exploit predictor, automated incident response system, security audit or guarantee of contract safety. The demonstration contract does not hold or transfer funds.

## Table of contents

- [The problem](#the-problem)
- [How it works](#how-it-works)
- [Key features](#key-features)
- [Detection rules](#detection-rules)
- [On-chain verification](#on-chain-verification)
- [How to run](#how-to-run)
- [Architecture and technology](#architecture-and-technology)
- [Testing and quality](#testing-and-quality)
- [Project structure](#project-structure)
- [Existing Sentinel platform](#existing-sentinel-platform)
- [Current limitations](#current-limitations)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [Security](#security)
- [License](#license)

## The problem

Smart contract teams need to understand when important administrative or operational changes take place on-chain. A contract may be paused, resumed, or assigned a new administrator, but manually inspecting individual transactions makes it difficult to maintain an actionable view of that activity.

Raw blockchain events also require decoding and context. Smaller teams may not have the resources to build and maintain a dedicated monitoring pipeline.

Sentinel Watchtower addresses this gap by turning confirmed Soroban events into understandable review signals with supporting on-chain evidence.

| Challenge                             | Watchtower approach                                                                          |
| ------------------------------------- | -------------------------------------------------------------------------------------------- |
| Fragmented contract activity          | A dashboard and CLI for inspecting a bounded window of confirmed events                      |
| Difficult-to-interpret event data     | Typed XDR decoding and explicit, explainable rules                                           |
| Limited evidence for incident review  | Event IDs, ledger numbers, transaction hashes, explorer links and JSON export                |
| Risk of misleading monitoring results | Visible scan coverage, clear rule matches and explicit separation of live and synthetic data |

## How it works

1. Enter one to three Stellar Testnet contract IDs and choose a ledger lookback and demo volume threshold.
2. Watchtower queries the Stellar RPC using `getHealth` to determine the available ledger range and `getEvents` to retrieve confirmed contract events.
3. The scanner validates and deduplicates events, decodes supported XDR values and tracks pagination and ledger coverage.
4. Deterministic rules generate review alerts when a supported event topic and its typed payload match.
5. The dashboard displays the event stream, alert severity, evidence and coverage. Operators can inspect transaction links and export live scan results as JSON.

The demo contract emits controlled administrative and operational events to exercise this pipeline against real Stellar Testnet transactions.

## Key features

- **Live Soroban event monitoring:** Scan confirmed activity for up to three public Testnet contracts without connecting a wallet.
- **Explainable alert rules:** Identify supported administrator changes, pause/resume events and demo volume threshold matches.
- **Evidence-backed alerts:** Inspect event IDs, transaction hashes, ledger numbers, timestamps, raw XDR and decoded values.
- **Coverage-aware scans:** Display whether a requested ledger window was fully scanned, clipped by RPC retention or truncated by pagination limits.
- **Automatic refresh:** Optionally repeat a scan 15 seconds after the previous scan completes; this is browser-driven polling, not a persistent background monitoring service.
- **Evidence export and CLI:** Download live reports as JSON or consume the same scanning pipeline from the terminal.
- **Clearly labeled sample mode:** Explore the interface with synthetic data without confusing it with on-chain evidence.
- **Simple integration:** The standalone monitor uses Node.js built-in modules and requires no database, third-party packages, API key or private key.

## Detection rules

Alerts require an exact supported event topic and the corresponding XDR payload type.

| Rule ID            | Event topic     | Matching payload                                             | Priority |
| ------------------ | --------------- | ------------------------------------------------------------ | -------- |
| `STL-ADMIN-CHANGE` | `admin_changed` | Account or contract address                                  | High     |
| `STL-PAUSE`        | `paused`        | Boolean `true`                                               | High     |
| `STL-RESUME`       | `resumed`       | Boolean `false`                                              | Medium   |
| `STL-DEMO-VOLUME`  | `demo_volume`   | Unsigned 32-bit integer at or above the configured threshold | Medium   |

Unrecognized event types remain visible in the event stream without classification.

These rules are review signals, not proof of malicious behavior. A legitimate maintenance operation may trigger an alert, and other contracts may emit events with different semantics or formats.

## On-chain verification

The demonstration contract was built in Rust with the Soroban SDK and deployed to Stellar Testnet. It implements administrative state changes and controlled volume event generation, with authorization checks. It has no token custody or payment functionality.

### Recorded Testnet results

The following is a real, reproducible evidence trail from the scan recorded on **28 December 2026 at 13:34:20 UTC**.

| Observed event      |  Ledger | Result                     | Transaction                                                                                                                     |
| ------------------- | ------: | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `demo_volume(10)`   | 6488020 | Observed; no alert         | [View transaction](https://stellar.expert/explorer/testnet/tx/59c4991c2e4e2c660da4d16f61c388006ccd2f35d8c60cd2fd8dc386f50e5dd5) |
| `demo_volume(1500)` | 6488023 | Medium — threshold matched | [View transaction](https://stellar.expert/explorer/testnet/tx/1fab8ad2d72b3ca55d4c61e9d215e5ba4f2eefae134557be73ddfee7e9f1f11d) |
| `paused(true)`      | 6488026 | High — contract paused     | [View transaction](https://stellar.expert/explorer/testnet/tx/e680f8813e57e75ae1abb81409215af8e16d18a88ad82c3dd7cd38532e813b10) |
| `resumed(false)`    | 6488235 | Medium — contract resumed  | [View transaction](https://stellar.expert/explorer/testnet/tx/e4f105bf909adedcec809fc9d550edce57753de811b627d1d0892b4646a0065e) |

**Recorded scan summary:**

- 4 confirmed events
- 3 rule-based review alerts: 1 high and 2 medium
- Demo volume threshold: 1,000 synthetic units
- Ledger lookback: 2,000
- Ledger window: 6486240–6488239
- Complete coverage of the requested window, with no retention clipping and one fetched page

The full scan result, including transaction hashes, event identifiers, XDR and rule explanations, is available in [the committed JSON evidence](./docs/evidence/testnet-watchtower-2026-12-28.json).

The administrator-change rule is implemented and tested, but was not exercised in this particular live event sequence. All volume values shown above are synthetic demonstration units emitted in real on-chain transactions, not actual transfers or payments.

**Historical evidence versus live results:** Stellar RPC retains a limited event history, and Testnet may reset. A future live scan may return fewer or no historical events. The committed report records what Watchtower retrieved on the stated date. To generate fresh events, deploy your own Testnet demo contract using the [verification guide](./docs/WATCHTOWER_TESTNET.md).

## How to run

### Option 1 — Public demo (recommended for judges)

1. Open [Sentinel Watchtower](https://sentinel-ten-ebon.vercel.app/).
2. Paste the deployed contract ID into the watchlist:

   ```text
   CB276AGEXOVF3RUCFSFLL4KJER4XGNLQDSIQIYE2AUW7S7T55ULFT673
   ```

3. Set **Ledger lookback** to `2000` and **Demo volume threshold** to `1000`.
4. Select **Scan Testnet** to retrieve available confirmed events.
5. Review the coverage indicator, alert reasons and transaction links, or export the live report.

If the original demonstration events are no longer available, use the committed evidence above to inspect the historical scan. **Explore sample** is a separate, explicitly synthetic interface demonstration.

### Option 2 — Run locally

**Prerequisites:** Git, Node.js 22 or later (Node.js 24 recommended), npm, and internet access to the Stellar Testnet RPC for live scanning.

```bash
git clone https://github.com/MD-Creative-Production/Sentinel.git
cd Sentinel/apps/watchtower
npm start
```

Open [http://localhost:3000](http://localhost:3000).

No package installation, database setup, wallet connection or environment file is required for this standalone application. To run the tests before starting the server:

```bash
npm test
```

In GitHub Codespaces, start the app from `apps/watchtower` with:

```bash
HOST=0.0.0.0 npm start
```

Forward port 3000 to open the application.

### Option 3 — Command-line monitoring

From `apps/watchtower`:

```bash
node cli.mjs CB276AGEXOVF3RUCFSFLL4KJER4XGNLQDSIQIYE2AUW7S7T55ULFT673 2000 1000
```

The arguments are the comma-separated contract IDs, ledger lookback and demo volume threshold. The CLI writes a JSON report to standard output.

- Exit code `0`: complete scan
- Exit code `2`: partial coverage
- Exit code `1`: error

### Environment variables and hosting

The monitor runs with defaults and needs no secrets.

| Variable                   | Purpose                                                                           |
| -------------------------- | --------------------------------------------------------------------------------- |
| `WATCHTOWER_DEMO_CONTRACT` | Optional public Testnet contract ID that enables the deployed-demo shortcut       |
| `HOST`                     | Optional local bind address; defaults to `127.0.0.1`; use `0.0.0.0` in Codespaces |
| `PORT`                     | Optional local HTTP port; defaults to `3000`                                      |

For Vercel, deploy the standalone app from root directory `apps/watchtower`. The included [Vercel configuration](./apps/watchtower/vercel.json) specifies the static output directory and scan function configuration. See the [hosting guide](./docs/WATCHTOWER_TESTNET.md) for the complete setup.

### Build and test the Soroban contract

This is optional for running the dashboard. For contract development, install stable Rust and Stellar CLI (CI uses v28.1.0, meeting the Soroban SDK's minimum CLI requirement).

From the repository root:

```bash
rustup target add wasm32v1-none
cd contracts/watchtower-demo
cargo test --locked
stellar contract build --locked
```

The compiled artifact is `target/wasm32v1-none/release/watchtower_demo.wasm`.

Follow the [Testnet deployment and verification guide](./docs/WATCHTOWER_TESTNET.md) to deploy a fresh instance, emit events and independently reproduce a live report using your own Testnet-only identity.

## Architecture and technology

```mermaid
flowchart TD
    C["Soroban demo contract / watched contracts"] --> L["Stellar Testnet ledger"]
    L --> R["Stellar RPC: getHealth + getEvents"]
    R --> S["Bounded scanner: validation, pagination, deduplication"]
    S --> D["Typed XDR event decoding"]
    D --> E["Deterministic review rules"]
    E --> O["Events, alerts and coverage report"]
    O --> W["Watchtower dashboard and JSON export"]
    O --> CLI["Command-line JSON output"]
```

| Layer                  | Technology                                               |
| ---------------------- | -------------------------------------------------------- |
| Smart contract         | Rust, Soroban SDK 29, WebAssembly                        |
| Blockchain             | Stellar Testnet, Stellar RPC and XDR                     |
| Event scanner and CLI  | Node.js, JavaScript ES modules                           |
| Dashboard              | HTML, CSS and JavaScript                                 |
| HTTP delivery          | Local Node server and Vercel functions                   |
| Testing and automation | Node.js test runner, Rust contract tests, GitHub Actions |

Watchtower runs independently of the broader Sentinel architecture. Its live RPC reads do not require signed transactions. The separate demo contract's state-changing functions require authorization; Watchtower does not invoke them on behalf of its users.

## Testing and quality

The [Watchtower CI workflow](./.github/workflows/watchtower.yml) runs:

- 16 Node.js scanner and HTTP tests.
- JavaScript dashboard syntax validation.
- Rust/Soroban contract tests using the locked dependencies.
- Soroban WASM compilation using the Stellar CLI.

The monitor tests cover input validation, event decoding, rule matching, RPC scan behavior and error handling. The contract tests cover administrative state and event formats, and rejection of invalid operations. The recorded Testnet scan provides a separate end-to-end demonstration against live blockchain data.

Run the monitor test suite with `npm test` from `apps/watchtower`. Run the contract suite with `cargo test --locked` from `contracts/watchtower-demo`.

## Project structure

```text
Sentinel/
├── apps/
│   ├── watchtower/                # Standalone Full Orbit milestone
│   │   ├── api/                   # Vercel API functions
│   │   ├── lib/                   # Scanner, rules and HTTP helpers
│   │   ├── public/                # Dashboard and browser assets
│   │   ├── test/                  # Automated Watchtower tests
│   │   ├── cli.mjs                # JSON monitoring CLI
│   │   ├── server.mjs             # Local development server
│   │   ├── package.json
│   │   └── vercel.json
│   ├── backend/                   # Existing Sentinel backend
│   └── dashboard/                 # Existing Next.js dashboard
├── contracts/
│   └── watchtower-demo/           # Rust/Soroban controlled event emitter
├── docs/
│   ├── evidence/
│   │   └── testnet-watchtower-2026-12-28.json
│   └── WATCHTOWER_TESTNET.md        # Deployment and verification guide
├── .github/workflows/
│   └── watchtower.yml             # Watchtower CI
├── CONTRIBUTING.md
├── SECURITY.md
├── ROADMAP.md
├── LICENSE
└── README.md
```

The structure above highlights the Full Orbit deliverables and the existing application entry points; it is not an exhaustive repository listing.

## Existing Sentinel platform

Sentinel began as a broader smart contract monitoring and security tooling project. The existing NestJS backend, Next.js dashboard, database-related code, blockchain scanning and notification infrastructure, and observability configuration remain part of that effort.

The Full Orbit submission builds on this vision with a standalone, verifiable Stellar integration. The existing EVM/multi-chain implementation and any pending-transaction monitoring, external notification or automated intervention capabilities are **separate from the validated Watchtower milestone**. Their production readiness and coverage are not established by the Testnet demonstration.

For contributors working on the broader platform, the root package provides separate build, test, lint, Prisma and Docker scripts. This stack is not required to run the hackathon demo.

### Existing platform development

From the repository root, install dependencies and create a local environment file:

```bash
npm ci
cp .env.example .env
```

For database-dependent development, configure a local PostgreSQL database and update the database connection values in `.env` before running the appropriate Prisma migrations. Never commit real credentials. See the [environment template](./.env.example) and [root package configuration](./package.json) for all supported settings and scripts.

Available root scripts include:

```bash
npm run build
npm run build:dashboard
npm test
npm run lint
```

The existing Next.js dashboard also has its own development script in `apps/dashboard` (port 3001). These legacy development commands are distinct from the standalone Watchtower quick start and were not exercised in the Full Orbit live verification.

## Current limitations

- Live monitoring is limited to Stellar Testnet and confirmed contract events.
- Each scan covers up to three contracts, 2,000 ledgers and five pages of 100 events. RPC retention, errors, or pagination limits can result in partial coverage.
- The rule engine supports specific topic/payload shapes. It is not a general-purpose exploit detector or a universal interpreter of Soroban events.
- Alerts support human review; neither an alert nor the lack of alerts establishes that a contract is compromised or safe.
- The dashboard has no permanent event database, continuous background indexing, multi-tenant authentication or automated contract intervention.
- The demo contract emits synthetic volume units and controls its own administrative state. It is not a financial protocol or audited production contract.
- Synthetic sample data is separate from live data and cannot be exported as live evidence.

## Roadmap

The next development priorities are:

- Durable, cursor-based event ingestion and historical search.
- Configurable, contract-specific rule definitions and event schema adapters.
- Persistent watchlists, alert history and notification delivery.
- Broader Soroban contract lifecycle and governance monitoring.
- Additional network support, stronger operational controls and community threat intelligence.

See the [project roadmap](./ROADMAP.md) for Sentinel's broader development direction. These items are future work, not claims about the deployed demo.

## Contributing

Sentinel welcomes contributions from developers, security researchers and Stellar ecosystem builders.

- Read the [contribution guidelines](./CONTRIBUTING.md).
- [Report bugs or propose improvements](https://github.com/MD-Creative-Production/Sentinel/issues).
- Submit focused pull requests with tests and clear documentation.

Contributions that improve event decoding, rule accuracy, scan reliability, evidence verification and reproducibility are particularly welcome.

## Security

Report security vulnerabilities using the process in [SECURITY.md](./SECURITY.md). Please do not disclose potential vulnerabilities in public issues.

Use Testnet-only identities for the demonstration. Never commit private keys, seed phrases or deployment credentials. Sentinel is experimental security observability software and does not replace independent contract audits or a protocol's incident response process.

## License

Sentinel is distributed under the [MIT License](./LICENSE).

---

Built by the Sentinel team for an accessible, verifiable smart contract monitoring ecosystem.
