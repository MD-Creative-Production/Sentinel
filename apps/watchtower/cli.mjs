import { optionsFrom } from "./lib/core.mjs";
import { scan } from "./lib/rpc.mjs";
try {
  const [contracts, lookback, threshold, ...extra] = process.argv.slice(2);
  if (!contracts || extra.length) throw new Error("Usage: node cli.mjs CONTRACT[,CONTRACT] [LOOKBACK] [DEMO_THRESHOLD]");
  const report = await scan(optionsFrom({ contracts, lookback, threshold }));
  console.log(JSON.stringify(report,null,2));
  if (!report.coverage.complete) process.exitCode=2;
} catch (err) { console.error(err.message); process.exitCode=1; }
